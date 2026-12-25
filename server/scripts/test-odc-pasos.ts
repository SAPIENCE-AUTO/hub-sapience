// Pruebas de la pantalla de órdenes de compra por pasos (24-dic-2026): en qué paso va cada ODC, qué le falta, filtros, búsqueda,
// orden, totales por moneda, «Te toca», la lista que se baja por partes (getOdcPasos), que dé lo mismo que la lista de antes
// (getPurchaseOrders) y el Excel. Reglas puras de src/lib/compras/pasos.ts y los endpoints contra una base en memoria (PGlite)
// con el esquema real. Datos inventados (@ejemplo.test); el tipo de cambio es de mentira y nada sale a internet.
// uso: env -u DATABASE_URL node server/node_modules/.bin/tsx server/scripts/test-odc-pasos.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import ExcelJS from 'exceljs';
import { pool } from '../compat';
import { DATE_OID, NUMERIC_OID, TIMESTAMPTZ_OID, parseDate, parseNumeric, parseTimestamptz } from '../compat/datetimeParsers';

process.env.STRICT_OUTPUT = 'true';
delete process.env.ZITE_ABLY_API_KEY;

const P = await import('../../src/lib/compras/pasos');
const T = await import('../../src/lib/compras/topes');
const A = await import('../../src/serverUtils/compras/aprobacion');
const X = await import('../../src/components/purchases/excelOdc');
const ep = {
  pasos: (await import('../../src/api/getOdcPasos')).default,
  vieja: (await import('../../src/api/getPurchaseOrders')).default,
};
A._cambiarTipoDeCambioParaPruebas(async (m) => (m === 'USD' ? 20 : null));

let n = 0;
let fallas = 0;
async function prueba(nombre: string, fn: () => void | Promise<void>) {
  n++;
  try {
    await fn();
    console.log(`ok   ${nombre}`);
  } catch (e) {
    fallas++;
    console.log(`FALLA ${nombre}: ${process.env.VERBOSO ? (e as Error).stack : (e as Error).message.split('\n')[0]}`);
  }
}

const HOY = '2026-12-24';

// ── Reglas puras ───────────────────────────────────────────────────────────

await prueba('paso: cada estatus cae en su paso, y lo que no se manda va aparte', () => {
  const p = P.pasoDeOdc;
  assert.equal(p({}), 'borrador');
  assert.equal(p({ status: 'Borrador' }), 'borrador');
  assert.equal(p({ status: 'Enviada a aprobación' }), 'por_aprobar');
  assert.equal(p({ status: 'Aprobada' }), 'por_mandar');
  // Ya mandadas: un solo paso, «Enviadas, pendientes de pago», con tres partes adentro.
  assert.equal(p({ status: 'Aprobada', emailSentAt: '2026-12-01T10:00:00Z' }), 'enviadas');
  assert.equal(p({ status: 'Aprobada', enrichedStatus: 'Factura recibida', emailSentAt: 'x', invoiceStatus: 'Pendiente' }), 'enviadas');
  assert.equal(p({ status: 'Aprobada', enrichedStatus: 'Factura validada', emailSentAt: 'x', invoiceStatus: 'Validada' }), 'enviadas');
  assert.equal(p({ status: 'Aprobada', enrichedStatus: 'Pago programado', emailSentAt: 'x', paymentStatus: 'Programado' }), 'enviadas');
  const parte = P.parteDeEnviada;
  assert.equal(parte({ status: 'Aprobada', emailSentAt: 'x' }), 'sin_factura');
  assert.equal(parte({ status: 'Aprobada', emailSentAt: 'x', invoiceStatus: 'Rechazada' }), 'sin_factura');
  assert.equal(parte({ status: 'Aprobada', enrichedStatus: 'Factura recibida', emailSentAt: 'x' }), 'por_revisar');
  assert.equal(parte({ status: 'Aprobada', enrichedStatus: 'Factura validada', emailSentAt: 'x' }), 'por_pagar');
  assert.equal(parte({ status: 'Aprobada', enrichedStatus: 'Pago programado', emailSentAt: 'x' }), 'por_pagar');
  assert.equal(P.pasaFiltroEnviadas({ status: 'Aprobada', emailSentAt: 'x' }, 'sin_factura'), true);
  assert.equal(P.pasaFiltroEnviadas({ status: 'Aprobada', emailSentAt: 'x' }, 'con_factura'), false);
  assert.equal(P.pasaFiltroEnviadas({ status: 'Aprobada', enrichedStatus: 'Factura recibida', emailSentAt: 'x' }, 'con_factura'), true);
  assert.equal(P.pasaFiltroEnviadas({ status: 'Aprobada', enrichedStatus: 'Pago programado', emailSentAt: 'x' }, 'todas'), true);
  assert.equal(p({ status: 'Pagada', enrichedStatus: 'Pagada', emailSentAt: 'x', paymentStatus: 'Realizado' }), 'pagada');
  assert.equal(p({ status: 'Cancelada', emailSentAt: 'x' }), 'cancelada');
  assert.equal(p({ status: 'Aprobada', category: 'Moderaciones' }), 'moderacion');
  assert.equal(p({ status: 'Aprobada', paraEquipo: 'Lía' }), 'equipo');
  assert.equal(p({ status: 'Aprobada', origen: 'Migrada' }), 'monday');
  // Una de moderación que sí se mandó al proveedor sigue su camino normal.
  assert.equal(p({ status: 'Aprobada', category: 'Moderaciones', emailSentAt: 'x' }), 'enviadas');
});

await prueba('paso: lo traído de Monday sin factura ni pago en el Hub es historia, aunque Monday diga «Factura recibida»', () => {
  assert.equal(P.pasoDeOdc({ status: 'Factura recibida', origen: 'Migrada', emailSentAt: 'x' }), 'monday');
  assert.equal(P.pasoDeOdc({ status: 'Pagada', origen: 'Migrada', emailSentAt: 'x' }), 'monday');
  // Con una factura subida en el Hub, ya cuenta.
  assert.equal(P.pasoDeOdc({ status: 'Aprobada', enrichedStatus: 'Factura recibida', origen: 'Migrada', emailSentAt: 'x', invoiceStatus: 'Pendiente' }), 'enviadas');
});

await prueba('línea de puntos: en qué momento va cada ODC, en rojo si se atrasó, y sin línea las canceladas', () => {
  const l = (o: Parameters<typeof P.lineaDeOdc>[0]) => P.lineaDeOdc(o, HOY);
  assert.equal(l({ status: 'Borrador' })?.actual, 0);
  assert.equal(l({ status: 'Enviada a aprobación' })?.actual, 0);
  assert.equal(l({ status: 'Aprobada' })?.actual, 1);
  assert.deepEqual(l({ status: 'Aprobada', emailSentAt: '2026-12-20T15:00:00Z' }), { actual: 2, estado: 'en_curso', texto: 'Va en: Mandada al proveedor' });
  assert.equal(l({ status: 'Aprobada', emailSentAt: '2026-11-30T15:00:00Z' })?.estado, 'atrasada', '24 días sin factura');
  assert.equal(l({ status: 'Aprobada', enrichedStatus: 'Factura recibida', emailSentAt: 'x' })?.actual, 3);
  assert.deepEqual(l({ status: 'Pagada', enrichedStatus: 'Pagada', emailSentAt: 'x' }), { actual: 4, estado: 'pagada', texto: 'Pagada' });
  assert.equal(l({ status: 'Cancelada' }), null);
});

await prueba('qué le falta: cada paso dice lo que sigue, y en rojo solo lo atrasado', () => {
  const f = (o: Parameters<typeof P.queLeFalta>[0]) => P.queLeFalta(o, HOY);
  assert.deepEqual(f({ status: 'Borrador', rejectionReason: 'Falta el concepto' }), { texto: 'Te la regresaron: Falta el concepto', tono: 'alerta' });
  assert.equal(f({ status: 'Borrador', createdAt: '2026-12-20T15:00:00Z' }).texto, 'Borrador desde hace 4 días; falta mandarla a aprobación');
  assert.equal(f({ status: 'Enviada a aprobación', aprobacion: { puedo: true, aprueban: [] }, enviadaAprobacionAt: '2026-12-23T15:00:00Z' }).texto, 'Te toca aprobarla desde ayer');
  assert.equal(f({ status: 'Enviada a aprobación', aprobacion: { puedo: false, aprueban: ['Lía', 'Ramón'] } }).texto, 'La aprueba Lía o Ramón');
  assert.equal(f({ status: 'Aprobada', aprobadaAt: '2026-12-23T15:00:00Z' }).tono, 'normal');
  assert.deepEqual(f({ status: 'Aprobada', aprobadaAt: '2026-12-15T15:00:00Z' }), { texto: 'Aprobada hace 9 días; falta mandarla al proveedor', tono: 'alerta' });
  assert.deepEqual(f({ status: 'Aprobada', emailSentAt: '2026-12-20T15:00:00Z' }), { texto: 'Se mandó hace 4 días', tono: 'normal' });
  assert.deepEqual(f({ status: 'Aprobada', emailSentAt: '2026-11-30T15:00:00Z' }), { texto: 'Se mandó hace 24 días, sin factura', tono: 'alerta' });
  assert.equal(f({ status: 'Aprobada', emailSentAt: 'x', invoiceStatus: 'Rechazada' }).texto, 'Se rechazó su factura; falta la correcta');
  const porPagar = { status: 'Aprobada', enrichedStatus: 'Pago programado', emailSentAt: 'x', paymentStatus: 'Programado' };
  assert.deepEqual(f({ ...porPagar, pagoProgramadoPara: '2026-12-30' }), { texto: 'Pago programado para el 30 dic', tono: 'normal' });
  assert.deepEqual(f({ ...porPagar, pagoProgramadoPara: '2026-12-10' }), { texto: 'El pago era para el 10 dic', tono: 'alerta' });
  assert.deepEqual(f({ status: 'Pagada', enrichedStatus: 'Pagada', emailSentAt: 'x', paymentStatus: 'Realizado', pagadaAt: '2025-12-02' }), { texto: 'Pagada el 2 dic 2025', tono: 'bien' });
});

await prueba('fechas: en hora de México (las 11 de la noche del 23 siguen siendo el 23)', () => {
  assert.equal(P.diaLocal('2026-12-24T05:00:00Z'), '2026-12-23');
  assert.equal(P.diaLocal('2026-12-24'), '2026-12-24');
  assert.equal(P.hace('2026-12-24', HOY), 'hoy');
  assert.equal(P.fechaCorta('2026-01-05', HOY), '5 ene');
});

await prueba('búsqueda: por número con o sin prefijo y ceros, y por proveedor, proyecto o concepto', () => {
  const o = { poNumber: 'RI-03293', supplierName: 'Incentivos Polar', projectCode: 'PJT-120', category: 'Reclutamiento e Incentivos', serviceDescription: 'Incentivos sesión 2' };
  for (const q of ['3293', '03293', 'RI-3293', 'ri 03293', '#3293', 'polar', 'pjt-120', 'sesión']) assert.ok(P.coincideBusqueda({ ...o, poNumber: 'RI-3293' }, q), `sin ceros: ${q}`);
  for (const q of ['3293', '03293', 'RI-3293', 'ri 03293', '#3293', 'polar', 'pjt-120', 'sesión']) assert.ok(P.coincideBusqueda(o, q), q);
  // «Café 2» no trae todas las ODC que llevan un 2 en el número.
  assert.equal(P.coincideBusqueda(o, 'Café 2'), false);
  assert.equal(P.coincideBusqueda(o, '9999'), false);
});

await prueba('filtros: proyecto, rubro, proveedor (sin importar mayúsculas) y rango de fechas', () => {
  const o = { projectCode: 'PJT-120', category: 'Logística', supplierName: 'Taxis Uno', issueDate: '2026-12-10' };
  assert.ok(P.pasaFiltros(o, { proyectos: ['PJT-120', 'PJT-9'], rubro: 'Logística', proveedor: 'taxis uno', desde: '2026-12-01', hasta: '2026-12-10' }));
  assert.equal(P.pasaFiltros(o, { proyectos: ['PJT-9'] }), false);
  assert.equal(P.pasaFiltros(o, { rubro: 'Moderaciones' }), false);
  assert.equal(P.pasaFiltros(o, { desde: '2026-12-11' }), false);
  assert.equal(P.pasaFiltros(o, { hasta: '2026-12-09' }), false);
});

await prueba('orden: en lo que hay que hacer, lo más viejo primero; las que tú apruebas van arriba', () => {
  assert.equal(P.ordenDeOmision('por_aprobar'), 'antiguas');
  assert.equal(P.ordenDeOmision('pagada'), 'recientes');
  assert.equal(P.ordenDeOmision('todas'), 'recientes');
  const l = [
    { id: 'a', paso: 'por_aprobar' as const, enviadaAprobacionAt: '2026-12-01', totalAmount: 5 },
    { id: 'b', paso: 'por_aprobar' as const, enviadaAprobacionAt: '2026-12-10', totalAmount: 50, aprobacion: { puedo: true, aprueban: [] } },
    { id: 'c', paso: 'por_aprobar' as const, enviadaAprobacionAt: '2026-11-01', totalAmount: 20 },
  ];
  assert.deepEqual(P.ordenarOdc(l, 'antiguas').map((o) => o.id), ['b', 'c', 'a']);
  assert.deepEqual(P.ordenarOdc(l, 'monto_menor').map((o) => o.id), ['b', 'a', 'c']);
  const g = [{ id: 'x', projectCode: 'PJT-2', issueDate: '2026-12-01' }, { id: 'y', projectCode: 'PJT-1', issueDate: '2026-11-01' }, { id: 'z', projectCode: 'PJT-2', issueDate: '2026-12-05' }];
  assert.deepEqual(P.ordenarOdc(g, 'recientes', true).map((o) => o.id), ['y', 'z', 'x']);
});

await prueba('totales: nunca se suman pesos con dólares; pesos primero', () => {
  const m = P.sumarPorMoneda([{ totalAmount: 1000, currency: 'MXN' }, { totalAmount: 50, currency: 'USD' }, { totalAmount: 500 }]);
  assert.deepEqual(m, [{ moneda: 'MXN', total: 1500 }, { moneda: 'USD', total: 50 }]);
  assert.equal(P.textoMontos(m), '$1,500 y USD 50');
  assert.equal(P.textoMontos([]), '$0');
});

await prueba('pagadas: este mes, el mes pasado (también en enero) y todas', () => {
  assert.ok(P.enPeriodo('2026-12-03', 'mes', HOY));
  assert.equal(P.enPeriodo('2026-11-30', 'mes', HOY), false);
  assert.ok(P.enPeriodo('2026-11-30', 'mes_pasado', HOY));
  assert.ok(P.enPeriodo('2025-12-15', 'mes_pasado', '2026-01-04'));
  assert.equal(P.enPeriodo(undefined, 'mes', HOY), false);
  assert.ok(P.enPeriodo(undefined, 'todas', HOY));
});

await prueba('«Te toca»: las que tú puedes aprobar, tus devueltas y tus borradores', () => {
  const l = [
    { paso: 'por_aprobar' as const, aprobacion: { puedo: true, aprueban: [] }, totalAmount: 100 },
    { paso: 'por_aprobar' as const, aprobacion: { puedo: false, aprueban: ['X'] }, totalAmount: 900 },
    { paso: 'borrador' as const, createdBy: 'Yo@Ejemplo.test', rejectionReason: 'Corregir' },
    { paso: 'borrador' as const, createdBy: 'yo@ejemplo.test' },
    { paso: 'borrador' as const, createdBy: 'otra@ejemplo.test' },
  ];
  assert.deepEqual(P.queTeToca(l, 'yo@ejemplo.test'), { porAprobar: 1, montosPorAprobar: [{ moneda: 'MXN', total: 100 }], devueltas: 1, borradores: 1 });
});

// ── Con base de datos ───────────────────────────────────────────────────────
const pg = await PGlite.create({ parsers: { [DATE_OID]: parseDate, [TIMESTAMPTZ_OID]: parseTimestamptz, [NUMERIC_OID]: parseNumeric } });
const q = async (sql: string, params?: unknown[]) => {
  const r = await pg.query(sql, params as any);
  return { ...r, rowCount: r.affectedRows ?? r.rows.length };
};
(pool as any).query = q;
(pool as any).connect = async () => ({ query: q, release: () => {} });
await pg.exec(
  fs.readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8')
    .replace(/create extension if not exists pg_trgm;.*/g, '')
    .replace(/create index on recruitment_rows using gin \(participant_name gin_trgm_ops\);/, ''),
);
const { crearAprobacionesOdc } = await import('./add-odc-aprobaciones');
await crearAprobacionesOdc(pool as any);

const RECL = 'Reclutamiento e Incentivos';
type Persona = { email: string; first_name: string; last_name: string; role: string; purchase_level: string; cost_centers: string[] };
const gente: Record<string, Persona> = {
  head: { email: 'headr@ejemplo.test', first_name: 'Lía', last_name: 'Reclutamiento', role: 'Head', purchase_level: 'Aprobador', cost_centers: [RECL] },
  coord: { email: 'coord@ejemplo.test', first_name: 'Kari', last_name: 'Coordinadora', role: 'Coordinador', purchase_level: 'Creador', cost_centers: [RECL] },
  visor: { email: 'visor@ejemplo.test', first_name: 'Vico', last_name: 'Visor', role: 'Head', purchase_level: 'Visor', cost_centers: ['Logística'] },
  socia: { email: 'socia@ejemplo.test', first_name: 'Socia', last_name: 'Uno', role: 'Socio', purchase_level: 'Socios', cost_centers: [...T.AREAS_ODC] },
};
const ctx: Record<string, any> = {};
for (const [k, p] of Object.entries(gente)) {
  const r = await pg.query<{ id: string }>(
    `insert into users (email, first_name, last_name, role, purchase_level, cost_centers) values ($1,$2,$3,$4,$5,$6) returning id`,
    [p.email, p.first_name, p.last_name, p.role, p.purchase_level, p.cost_centers],
  );
  ctx[k] = { user: { id: r.rows[0].id, email: p.email, firstName: p.first_name, lastName: p.last_name, role: p.role, purchaseLevel: p.purchase_level, costCenters: p.cost_centers } };
}
let num = 700;
const odc = async (extra: Record<string, unknown> = {}) => {
  const c = { po_number: `RI-${++num}`, supplier_name: 'Incentivos Polar', status: 'Aprobada', category: RECL, currency: 'MXN', total_amount: 1_000, created_by: gente.coord.email, issue_date: '2026-12-01', ...extra };
  const cols = Object.keys(c);
  return (await pg.query<{ id: string }>(`insert into purchase_orders (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning id`, Object.values(c) as any)).rows[0].id;
};
const ahora = new Date();
const haceDias = (d: number) => new Date(ahora.getTime() - d * 86_400_000).toISOString();

const ids = {
  borrador: await odc({ status: 'Borrador', total_amount: 300 }),
  devuelta: await odc({ status: 'Borrador', rejection_reason: 'Falta el concepto', total_amount: 400 }),
  porAprobar: await odc({ status: 'Enviada a aprobación', total_amount: 5_000, project_code: 'PJT-2' }),
  porAprobarUsd: await odc({ status: 'Enviada a aprobación', total_amount: 100, currency: 'USD', project_code: 'PJT-1' }),
  porMandar: await odc({ status: 'Aprobada', total_amount: 2_000, supplier_name: 'Taxis Uno', category: 'Logística' }),
  esperando: await odc({ status: 'Aprobada', email_sent_at: haceDias(20), total_amount: 3_000 }),
  facturaPorRevisar: await odc({ status: 'Aprobada', email_sent_at: haceDias(5), total_amount: 700 }),
  porPagar: await odc({ status: 'Aprobada', email_sent_at: haceDias(30), total_amount: 900 }),
  pagada: await odc({ status: 'Pagada', email_sent_at: haceDias(40), total_amount: 1_100 }),
  moderacion: await odc({ status: 'Aprobada', category: 'Moderaciones', total_amount: 8_000 }),
  monday: await odc({ status: 'Factura recibida', origen: 'Migrada', email_sent_at: haceDias(300), total_amount: 9_000 }),
  cancelada: await odc({ status: 'Cancelada', total_amount: 50 }),
};
await pg.query(`insert into supplier_invoices (po_id, status) values ($1, 'Pendiente')`, [ids.facturaPorRevisar]);
await pg.query(`insert into supplier_invoices (po_id, status) values ($1, 'Validada')`, [ids.porPagar]);
await pg.query(`insert into payments (po_id, type, status, payment_date, amount) values ($1, 'Pago a proveedor', 'Programado', $2, 900)`, [ids.porPagar, '2026-01-02']);
await pg.query(`insert into supplier_invoices (po_id, status) values ($1, 'Validada')`, [ids.pagada]);
await pg.query(`insert into payments (po_id, type, status, payment_date, amount) values ($1, 'Pago a proveedor', 'Realizado', $2, 1100)`, [ids.pagada, P.hoyLocal()]);
await pg.query(`insert into po_audit_logs (purchase_order_id, action, "timestamp") values ($1, 'Enviada a aprobación', $2)`, [ids.porAprobar, haceDias(2)]);
await pg.query(`insert into po_audit_logs (purchase_order_id, action, "timestamp") values ($1, 'Aprobada', $2)`, [ids.porMandar, haceDias(6)]);

const correr = (input: any, quien = 'socia') => ep.pasos.run(input, ctx[quien]);
const pasoDe = (r: any, clave: string) => r.resumen.pasos.find((p: any) => p.clave === clave);

await prueba('getOdcPasos: el resumen cuenta cada paso con lo que suma, y lo atrasado en rojo', async () => {
  const r = await correr({ resumen: true });
  const c = (k: string) => pasoDe(r, k).cantidad;
  assert.deepEqual(
    ['borrador', 'por_aprobar', 'por_mandar', 'enviadas', 'pagada', 'moderacion', 'monday', 'cancelada'].map(c),
    [2, 2, 1, 3, 1, 1, 1, 1],
  );
  assert.deepEqual(pasoDe(r, 'enviadas').partes, [
    { clave: 'sin_factura', cantidad: 1, atrasadas: 1 },
    { clave: 'por_revisar', cantidad: 1, atrasadas: 0 },
    { clave: 'por_pagar', cantidad: 1, atrasadas: 1 },
  ]);
  assert.equal(pasoDe(r, 'por_mandar').partes, undefined, 'solo «Enviadas» trae partes');
  assert.deepEqual(pasoDe(r, 'por_aprobar').montos, [{ moneda: 'MXN', total: 5_000 }, { moneda: 'USD', total: 100 }]);
  assert.equal(pasoDe(r, 'enviadas').atrasadas, 2, '20 días sin factura, y un pago que era para el 2 de enero');
  assert.equal(pasoDe(r, 'por_mandar').atrasadas, 1, 'aprobada hace 6 días sin mandar');
  assert.equal(pasoDe(r, 'borrador').atrasadas, 1, 'la devuelta');
  assert.equal(r.lista, undefined, 'sin lista si no se pide');
  assert.equal(r.opciones, undefined, 'sin catálogos si no se piden');
});

await prueba('getOdcPasos: la lista de un paso trae qué le falta y las fechas del paso', async () => {
  const r = await correr({ lista: { paso: 'enviadas', parte: 'con_factura' } });
  assert.equal(r.lista.total, 2, 'con factura: la por revisar y la por pagar');
  const o = r.lista.pos.find((x: any) => x.id === ids.porPagar);
  assert.equal(o.paso, 'enviadas');
  assert.equal((await correr({ lista: { paso: 'enviadas', parte: 'sin_factura' } })).lista.total, 1);
  assert.equal((await correr({ lista: { paso: 'enviadas' } })).lista.total, 3);
  assert.equal(o.pagoProgramadoPara, '2026-01-02');
  const m = (await correr({ lista: { paso: 'por_mandar' } })).lista.pos[0];
  assert.ok(m.aprobadaAt, 'la fecha de aprobación sale de la bitácora');
  const a = (await correr({ lista: { paso: 'por_aprobar' } })).lista.pos.find((x: any) => x.id === ids.porAprobar);
  assert.ok(a.enviadaAprobacionAt);
});

await prueba('getOdcPasos: se baja por partes y «hayMas» dice si falta', async () => {
  const uno = await correr({ lista: { paso: 'borrador', limite: 1 } });
  assert.equal(uno.lista.total, 2);
  assert.equal(uno.lista.pos.length, 1);
  assert.equal(uno.lista.hayMas, true);
  const dos = await correr({ lista: { paso: 'borrador', limite: 1, desde: 1 } });
  assert.equal(dos.lista.hayMas, false);
  assert.notEqual(dos.lista.pos[0].id, uno.lista.pos[0].id);
});

await prueba('getOdcPasos: los filtros valen para el resumen y la lista; la búsqueda recorre todos los pasos', async () => {
  const r = await correr({ filtros: { proveedor: 'taxis uno' }, resumen: true, lista: { paso: 'todas' } });
  assert.equal(r.lista.total, 1);
  assert.equal(pasoDe(r, 'por_mandar').cantidad, 1);
  assert.equal(pasoDe(r, 'borrador').cantidad, 0);
  const b = await correr({ lista: { paso: 'todas', buscar: String(num - 11).padStart(5, '0') } });
  assert.equal(b.lista.total, 1, 'por número, con ceros');
  const p = await correr({ filtros: { proyectos: ['PJT-1', 'PJT-2'] }, lista: { paso: 'por_aprobar', agrupar: true } });
  assert.deepEqual(p.lista.grupos.map((g: any) => g.proyecto), ['PJT-1', 'PJT-2']);
  assert.deepEqual(p.lista.montos, [{ moneda: 'MXN', total: 5_000 }, { moneda: 'USD', total: 100 }]);
});

await prueba('getOdcPasos: pagadas por periodo (este mes por omisión)', async () => {
  assert.equal((await correr({ lista: { paso: 'pagada' } })).lista.total, 1);
  assert.equal((await correr({ lista: { paso: 'pagada', periodo: 'mes_pasado' } })).lista.total, 0);
  assert.equal((await correr({ lista: { paso: 'pagada', periodo: 'todas' } })).lista.total, 1);
});

await prueba('getOdcPasos: «Te toca» del jefe de área y la liga directa a una ODC', async () => {
  const r = await correr({ resumen: true }, 'head');
  assert.equal(r.resumen.teToca.porAprobar, 2, 'las dos de su área por debajo de su tope');
  const c = await correr({ resumen: true }, 'coord');
  assert.equal(c.resumen.teToca.devueltas, 1);
  assert.equal(c.resumen.teToca.borradores, 1);
  const una = await correr({ lista: { id: ids.esperando } });
  assert.equal(una.lista.pos.length, 1);
  assert.equal(una.lista.pos[0].id, ids.esperando);
});

await prueba('getOdcPasos: quien solo ve un área no ve las demás, ni por liga directa', async () => {
  const r = await correr({ resumen: true, lista: { paso: 'todas' } }, 'visor');
  assert.deepEqual(r.lista.pos.map((o: any) => o.id), [ids.porMandar], 'solo Logística');
  assert.equal((await correr({ lista: { id: ids.esperando } }, 'visor')).lista.pos.length, 0);
});

await prueba('getOdcPasos: los catálogos de filtros salen solo cuando se piden', async () => {
  const r = await correr({ catalogos: true });
  assert.ok(r.opciones.proveedores.includes('Taxis Uno'));
  assert.ok(r.opciones.rubros.includes('Logística'));
  assert.ok(Array.isArray(r.suppliers));
});

await prueba('getOdcPasos da las mismas ODC, con los mismos estatus, que la lista de antes', async () => {
  for (const quien of ['socia', 'head', 'coord', 'visor']) {
    const nueva = (await correr({ lista: { paso: 'todas', periodo: 'todas', limite: 10000 } }, quien)).lista.pos;
    const vieja = (await ep.vieja.run({}, ctx[quien])).pos;
    const clave = (o: any) => `${o.id} ${o.enrichedStatus} ${o.readOnly ?? false}`;
    assert.deepEqual(nueva.map(clave).sort(), vieja.map(clave).sort(), quien);
  }
});

await prueba('Excel: título, filtros, totales por moneda con fórmula y la liga de cada ODC', async () => {
  const r = await correr({ lista: { paso: 'por_aprobar' } });
  const wb = X.armarLibroOdc(ExcelJS, { pos: r.lista.pos, paso: 'por_aprobar', filtros: 'Proyecto PJT-1', hoy: HOY, origen: 'https://hub.ejemplo.test', ahora: new Date('2026-12-24T18:00:00Z') });
  const ws = wb.getWorksheet('Órdenes de compra');
  assert.equal(ws.getCell('A1').value, 'Órdenes de compra: Por aprobar');
  assert.equal(ws.getCell('A3').value, 'Filtros: Proyecto PJT-1');
  const formulas: string[] = [];
  ws.eachRow((row: any) => row.eachCell((c: any) => { if (c.value && typeof c.value === 'object' && 'formula' in c.value) formulas.push(c.value.formula); }));
  assert.equal(formulas.length, 2, 'una suma en pesos y otra en dólares');
  assert.ok(formulas.every((f) => f.startsWith('SUMIFS(')));
  const ligas: string[] = [];
  ws.eachRow((row: any) => row.eachCell((c: any) => { if (c.value?.hyperlink) ligas.push(c.value.hyperlink); }));
  assert.equal(ligas.length, 2);
  assert.ok(ligas.every((l) => l.startsWith('https://hub.ejemplo.test/admin/ordenes?abrir=')));
  let conPunto = false;
  ws.eachRow((row: any) => row.eachCell((c: any) => { if (typeof c.value === 'string' && c.value.includes('·')) conPunto = true; }));
  assert.equal(conPunto, false, 'sin «·»');
  assert.equal(X.nombreDelExcel({ paso: 'por_aprobar', hoy: HOY }), 'ODC Por aprobar 2026-12-24.xlsx');
  await wb.xlsx.writeBuffer();
});

console.log(`\n${n - fallas}/${n} pruebas pasan`);
await pg.close();
process.exit(fallas ? 1 : 0);
