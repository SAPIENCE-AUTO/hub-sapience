// Pruebas de anticipos que se descuentan (D6, dic 2026): qué anticipos se pueden descontar en una orden (cierre o normal),
// guardar la orden con uno o varios anticipos (y lo que no se deja), soltarlos, lo que se ve en «Factura y pagos», y la
// papelera y las canceladas. Datos inventados; base en memoria (PGlite).
// uso: env -u DATABASE_URL node server/node_modules/.bin/tsx server/scripts/test-odc-anticipo.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { DATE_OID, NUMERIC_OID, TIMESTAMPTZ_OID, parseDate, parseNumeric, parseTimestamptz } from '../compat/datetimeParsers';

process.env.STRICT_OUTPUT = 'true';
delete process.env.ZITE_ABLY_API_KEY;

const A = await import('../../src/lib/compras/anticipo');
const ep = {
  anticipos: (await import('../../src/api/getOdcAnticipos')).default,
  guardar: (await import('../../src/api/savePurchaseOrder')).default,
  factura: (await import('../../src/api/getOdcFacturaYPagos')).default,
  pasos: (await import('../../src/api/getOdcPasos')).default,
  borrar: (await import('../../src/api/deletePurchaseOrder')).default,
  regresar: (await import('../../src/api/regresarOdcDePapelera')).default,
};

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
const rechaza = (fn: () => Promise<unknown>, texto: string) => assert.rejects(fn, (e: Error) => { assert.ok(e.message.includes(texto), `esperaba «${texto}» y salió «${e.message}»`); return true; });
const callado = async <T,>(fn: () => Promise<T>): Promise<T> => { const l = console.log; console.log = () => {}; try { return await fn(); } finally { console.log = l; } };

// ── Reglas puras ───────────────────────────────────────────────────────────
await prueba('regla: qué anticipo no se descuenta y por qué', () => {
  const bien = { existe: true, poNumber: 'RI-09001', tipo: 'Anticipo', status: 'Aprobada', supplierName: 'Incentivos Polar' };
  assert.equal(A.motivoNoSeLiga(bien, { supplierName: ' incentivos polar ' }), null);
  assert.match(A.motivoNoSeLiga({ ...bien, existe: false }, { supplierName: 'Incentivos Polar' })!, /ya no existe/);
  assert.match(A.motivoNoSeLiga({ ...bien, tipo: 'Cierre' }, { supplierName: 'Incentivos Polar' })!, /RI-09001 no es un anticipo/);
  assert.match(A.motivoNoSeLiga({ ...bien, status: 'Cancelada' }, { supplierName: 'Incentivos Polar' })!, /cancelado/);
  assert.match(A.motivoNoSeLiga(bien, { supplierName: 'Otro Proveedor' })!, /otro proveedor/);
  assert.match(A.motivoNoSeLiga(bien, { supplierName: 'Incentivos Polar' }, 'RI-09009')!, /otra orden \(RI-09009\)/);
  assert.equal(A.puedeDescontarAnticipos('Anticipo'), false);
  assert.equal(A.puedeDescontarAnticipos('Normal'), true);
  assert.equal(A.puedeDescontarAnticipos(undefined), true);
});

await prueba('regla: el servicio completo suma lo de los anticipos y lo de la orden', () => {
  assert.deepEqual(A.servicioCompleto([{ seDebe: 2400, pagado: 2400, falta: 0 }, { seDebe: 1000, pagado: 0, falta: 1000 }, { seDebe: 8000, pagado: 0, falta: 8000 }]),
    { seDebe: 11400, pagado: 2400, falta: 9000 });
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
const { crearAnticipoOdc } = await import('./add-odc-anticipo');
await crearAnticipoOdc(pool as any);
await crearAnticipoOdc(pool as any); // se puede correr dos veces
const una = async (sql: string, params: unknown[] = []) => (await pg.query<any>(sql, params as any)).rows[0];

const RECL = 'Reclutamiento e Incentivos';
const gente: Record<string, any> = {
  coord: { email: 'coord@ejemplo.test', firstName: 'Kari', lastName: 'Coordinadora', role: 'Coordinador', purchaseLevel: 'Creador', costCenters: [RECL] },
  logistica: { email: 'log@ejemplo.test', firstName: 'Lalo', lastName: 'Logística', role: 'Coordinador', purchaseLevel: 'Creador', costCenters: ['Logística'] },
  socia: { email: 'socia@ejemplo.test', firstName: 'Socia', lastName: 'Uno', role: 'Socio', purchaseLevel: 'Socios', costCenters: [RECL] },
};
const ctxDe: Record<string, any> = {};
for (const [k, p] of Object.entries(gente)) {
  const r = await pg.query<{ id: string }>(`insert into users (email, first_name, last_name, role, purchase_level, cost_centers) values ($1,$2,$3,$4,$5,$6) returning id`,
    [p.email, p.firstName, p.lastName, p.role, p.purchaseLevel, p.costCenters]);
  ctxDe[k] = { user: { id: r.rows[0].id, ...p } };
}
let num = 9000;
const odc = async (extra: Record<string, unknown>) => {
  const c = { po_number: `RI-0${++num}`, supplier_name: 'Incentivos Polar', status: 'Aprobada', category: RECL, currency: 'MXN', total_amount: 2400, created_by: gente.coord.email, project_code: 'PJT-120', tipo_de_oc: 'Anticipo', ...extra };
  const cols = Object.keys(c);
  return (await pg.query<{ id: string }>(`insert into purchase_orders (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning id`, Object.values(c) as any)).rows[0].id;
};
const pagar = (poId: string, amount: number) => pg.query(`insert into payments (po_id, type, status, amount, currency, payment_date) values ($1, 'Pago a proveedor', 'Realizado', $2, 'MXN', '2026-12-10')`, [poId, amount]);

const antPagado = await odc({});
await pagar(antPagado, 2400);
await pg.query(`insert into projects (project_code, full_name) values ('PJT-120', 'Estudio de incentivos de prueba')`);
const antSegundo = await odc({ total_amount: 1000, service_description: 'Incentivos de la segunda ola', issue_date: '2026-12-12' });
await pg.query(`insert into po_line_items (po_id, description, quantity, unit_price, total) values ($1, 'Incentivo sesión 1', 1, 1200, 1200), ($1, 'Incentivo sesión 2', 1, 1200, 1200)`, [antPagado]);
const antOtroProyecto = await odc({ project_code: 'PJT-131', total_amount: 3000 });
const antCancelado = await odc({ status: 'Cancelada' });
const antOtroProveedor = await odc({ supplier_name: 'Taxis Ruta Norte' });
const antDeLogistica = await odc({ category: 'Logística', created_by: gente.logistica.email });
const ordenVieja = await odc({ tipo_de_oc: 'Cierre', total_amount: 1000 });
const antTomado = await odc({ total_amount: 1000, descuenta_en: ordenVieja });
const ordenCancelada = await odc({ tipo_de_oc: 'Normal', status: 'Cancelada' });
const antDeCancelada = await odc({ total_amount: 500, descuenta_en: ordenCancelada });
const base = { supplierName: 'Incentivos Polar', category: RECL, projectCode: 'PJT-120', currency: 'MXN' };
const ligados = async (ordenId: string) => (await pg.query<{ id: string }>(`select id::text as id from purchase_orders where descuenta_en::text = $1 order by po_number`, [ordenId])).rows.map((r) => r.id).sort();

await prueba('anticipos posibles: mismo proveedor, sin cancelar, libres y que la persona ve; primero el mismo proyecto', async () => {
  const r = await ep.anticipos.run({ supplierName: 'incentivos polar', projectCode: 'PJT-120' }, ctxDe.coord) as any;
  const ids = r.anticipos.map((a: any) => a.id);
  assert.ok(ids.indexOf(antPagado) < ids.indexOf(antOtroProyecto), 'el del mismo proyecto va antes');
  assert.ok(ids.includes(antDeCancelada), 'un anticipo cuya orden se canceló queda libre');
  for (const fuera of [antCancelado, antOtroProveedor, antDeLogistica, antTomado]) assert.ok(!ids.includes(fuera));
  const pag = r.anticipos.find((a: any) => a.id === antPagado);
  assert.equal(pag.pagado, 2400);
  assert.equal(pag.falta, 0);
  assert.equal(pag.ligado, false);
  assert.match(pag.concepto, /^Incentivo sesión 1, Incentivo sesión 2$/, 'sin descripción, el concepto sale de sus líneas');
  const seg = r.anticipos.find((a: any) => a.id === antSegundo);
  assert.equal(seg.concepto, 'Incentivos de la segunda ola');
  assert.equal(seg.fecha, '2026-12-12');
  assert.equal(seg.proyectoNombre, 'Estudio de incentivos de prueba', 'trae el nombre del proyecto');
  const propio = await ep.anticipos.run({ supplierName: 'Incentivos Polar', ordenId: ordenVieja }, ctxDe.coord) as any;
  assert.equal(propio.anticipos[0].id, antTomado, 'al editar la orden, los que ya descuenta salen primero');
  assert.equal(propio.anticipos[0].ligado, true);
  const socia = await ep.anticipos.run({ supplierName: 'Incentivos Polar' }, ctxDe.socia) as any;
  assert.ok(socia.anticipos.some((a: any) => a.id === antDeLogistica), 'Socios ven los de todas las áreas');
});

let cierre = '';
await prueba('guardar: un cierre nuevo descuenta dos anticipos', async () => {
  const r = await callado(() => ep.guardar.run({ ...base, orderType: 'Cierre', totalAmount: 8000, anticipoIds: [antPagado, antSegundo] }, ctxDe.coord)) as any;
  cierre = r.id;
  assert.deepEqual(await ligados(cierre), [antPagado, antSegundo].sort());
});

await prueba('guardar: una orden normal también descuenta anticipos (el de una orden cancelada se puede usar)', async () => {
  const r = await callado(() => ep.guardar.run({ ...base, orderType: 'Normal', totalAmount: 500, anticipoIds: [antDeCancelada] }, ctxDe.coord)) as any;
  assert.deepEqual(await ligados(r.id), [antDeCancelada]);
});

await prueba('guardar: no se descuenta un anticipo de otro proveedor, cancelado, ya usado, que no ves o que no es anticipo', async () => {
  const b = { ...base, orderType: 'Cierre', totalAmount: 100 };
  await rechaza(() => callado(() => ep.guardar.run({ ...b, anticipoIds: [antOtroProveedor] }, ctxDe.coord)), 'otro proveedor');
  await rechaza(() => callado(() => ep.guardar.run({ ...b, anticipoIds: [antCancelado] }, ctxDe.coord)), 'cancelado');
  await rechaza(() => callado(() => ep.guardar.run({ ...b, anticipoIds: [antPagado] }, ctxDe.coord)), 'ya se descuenta en otra orden');
  await rechaza(() => callado(() => ep.guardar.run({ ...b, anticipoIds: [antDeLogistica] }, ctxDe.coord)), 'No tienes acceso');
  await rechaza(() => callado(() => ep.guardar.run({ ...b, anticipoIds: [ordenVieja] }, ctxDe.coord)), 'no es un anticipo');
  await rechaza(() => callado(() => ep.guardar.run({ ...b, orderType: 'Anticipo', anticipoIds: [antOtroProyecto] }, ctxDe.coord)), 'no descuenta otros anticipos');
  const n = (await una(`select count(*)::int as n from purchase_orders where total_amount = 100`)).n;
  assert.equal(n, 0, 'si un anticipo no se puede, la orden no se crea');
});

await prueba('guardar: sin anticipoIds no se tocan; con otra lista se cambian; vacía los suelta; volverse anticipo los suelta', async () => {
  const otra = await callado(() => ep.guardar.run({ ...base, orderType: 'Cierre', totalAmount: 500, anticipoIds: [antOtroProyecto] }, ctxDe.coord)) as any;
  await callado(() => ep.guardar.run({ id: otra.id, notes: 'sin tocar los anticipos' }, ctxDe.coord));
  assert.deepEqual(await ligados(otra.id), [antOtroProyecto]);
  await callado(() => ep.guardar.run({ id: otra.id, anticipoIds: [] }, ctxDe.coord));
  assert.deepEqual(await ligados(otra.id), []);
  await callado(() => ep.guardar.run({ id: otra.id, orderType: 'Normal', anticipoIds: [antOtroProyecto] }, ctxDe.coord));
  assert.deepEqual(await ligados(otra.id), [antOtroProyecto]);
  await callado(() => ep.guardar.run({ id: otra.id, orderType: 'Anticipo' }, ctxDe.coord));
  assert.deepEqual(await ligados(otra.id), [], 'una orden que se vuelve anticipo suelta los suyos');
});

await prueba('factura y pagos: la orden trae sus anticipos con lo pagado; el anticipo trae la orden donde se descuenta', async () => {
  const c = await ep.factura.run({ poId: cierre }, ctxDe.coord) as any;
  assert.deepEqual(c.anticipos.map((a: any) => a.id).sort(), [antPagado, antSegundo].sort());
  const pag = c.anticipos.find((a: any) => a.id === antPagado);
  assert.equal(pag.saldo.estado, 'pagada');
  assert.equal(pag.saldo.pagado, 2400);
  assert.equal(c.anticipos.find((a: any) => a.id === antSegundo).concepto, 'Incentivos de la segunda ola');
  assert.equal(c.descuentaEn, undefined);
  const a = await ep.factura.run({ poId: antPagado }, ctxDe.coord) as any;
  assert.equal(a.descuentaEn.id, cierre);
  assert.equal(a.descuentaEn.saldo.falta, 8000);
  assert.equal(a.anticipos, undefined);
  const normal = await odc({ tipo_de_oc: 'Normal' });
  const sin = await ep.factura.run({ poId: normal }, ctxDe.coord) as any;
  assert.equal(sin.anticipos, undefined);
  assert.equal(sin.descuentaEn, undefined);
});

await prueba('papelera: si la orden se borra, sus anticipos quedan libres; si regresa, los recupera', async () => {
  const ant = await odc({ total_amount: 700 });
  const orden = await odc({ tipo_de_oc: 'Cierre', status: 'Borrador', total_amount: 700 });
  await pg.query(`update purchase_orders set descuenta_en = $1 where id = $2`, [orden, ant]);
  const b = await callado(() => ep.borrar.run({ id: orden }, ctxDe.coord)) as any;
  const libres = await ep.anticipos.run({ supplierName: 'Incentivos Polar' }, ctxDe.coord) as any;
  assert.ok(libres.anticipos.some((a: any) => a.id === ant), 'con la orden en la papelera, el anticipo se puede usar');
  await callado(() => ep.regresar.run({ id: b.papeleraId }, ctxDe.coord));
  const c = await ep.factura.run({ poId: orden }, ctxDe.coord) as any;
  assert.deepEqual(c.anticipos.map((a: any) => a.id), [ant]);
});

console.log(`\n${n - fallas}/${n} pruebas pasan`);
process.exit(fallas ? 1 : 0);
