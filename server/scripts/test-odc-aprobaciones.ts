// Pruebas de las reglas de aprobación de órdenes de compra (dic 2026): topes por área y nivel, excepciones con motivo,
// libertad total, dólares a pesos, quien recibe el dinero no aprueba, «Guardar y aprobar» y el aviso a quien sigue.
// Reglas puras de src/lib/compras/topes.ts y los endpoints contra una base en memoria (PGlite) con el esquema real.
// Datos inventados; el tipo de cambio y los avisos son de mentira (ninguna llamada sale a internet).
// uso: env -u DATABASE_URL node server/node_modules/.bin/tsx server/scripts/test-odc-aprobaciones.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { DATE_OID, NUMERIC_OID, TIMESTAMPTZ_OID, parseDate, parseNumeric, parseTimestamptz } from '../compat/datetimeParsers';

process.env.STRICT_OUTPUT = 'true';
delete process.env.ZITE_ABLY_API_KEY;
process.env.VAPID_PUBLIC_KEY = 'publica-de-prueba';
process.env.VAPID_PRIVATE_KEY = 'privada-de-prueba';

const T = await import('../../src/lib/compras/topes');
const A = await import('../../src/serverUtils/compras/aprobacion');
const avisos = await import('../avisos/push');
const ep = {
  aprobar: (await import('../../src/api/approvePurchaseOrder')).default,
  devolver: (await import('../../src/api/rejectPurchaseOrder')).default,
  mandar: (await import('../../src/api/submitPurchaseOrder')).default,
  lista: (await import('../../src/api/getPurchaseOrders')).default,
  topes: (await import('../../src/api/getTopesAprobacion')).default,
  guardarTope: (await import('../../src/api/saveTopeAprobacion')).default,
  usuario: (await import('../../src/api/updateUser')).default,
  proveedor: (await import('../../src/api/saveSupplier')).default,
  admin: (await import('../../src/api/getAdminData')).default,
};

// Tipo de cambio de mentira: 20 pesos por dólar. Nada sale a internet.
const tipoUsd = 20;
A._cambiarTipoDeCambioParaPruebas(async (m) => (m === 'USD' ? tipoUsd : null));
// Avisos de mentira: se guarda a quién le llegó.
const llegaron: { endpoint: string; aviso: any }[] = [];
avisos._cambiarEnvioParaPruebas(async (s, cuerpo) => { llegaron.push({ endpoint: s.endpoint, aviso: JSON.parse(cuerpo) }); });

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

// ── Personas inventadas ─────────────────────────────────────────────────────
const LIBRE = T.LIBERTAD_TOTAL_PARA[0];
const RECL = 'Reclutamiento e Incentivos';
const TODAS = [...T.AREAS_ODC];
type P = { email: string; firstName: string; lastName: string; role: string; purchaseLevel: string; costCenters: string[]; maxApprovalAmount?: number | null; topeMotivo?: string | null };
const gente: Record<string, P> = {
  libre: { email: LIBRE, firstName: 'Dueño', lastName: 'Libre', role: 'Owner', purchaseLevel: 'Aprobador', costCenters: TODAS },
  prueba: { email: 'admin@ejemplo.test', firstName: 'Cuenta', lastName: 'Prueba', role: 'Owner', purchaseLevel: 'Socios', costCenters: TODAS, maxApprovalAmount: 0, topeMotivo: 'Cuenta de prueba' },
  socia: { email: 'socia@ejemplo.test', firstName: 'Socia', lastName: 'Uno', role: 'Socio', purchaseLevel: 'Aprobador', costCenters: TODAS, maxApprovalAmount: 1_000_000 },
  headRecl: { email: 'headr@ejemplo.test', firstName: 'Lía', lastName: 'Reclutamiento', role: 'Head', purchaseLevel: 'Aprobador', costCenters: [RECL] },
  headTodas: { email: 'headt@ejemplo.test', firstName: 'Ramón', lastName: 'Todas Áreas', role: 'Head', purchaseLevel: 'Aprobador', costCenters: TODAS, maxApprovalAmount: 50_000, topeMotivo: 'Aprueba en todas las áreas' },
  headLog: { email: 'headl@ejemplo.test', firstName: 'Bea', lastName: 'Logística', role: 'Head', purchaseLevel: 'Aprobador', costCenters: ['Logística', 'Moderaciones', 'Otros'] },
  analista: { email: 'analista@ejemplo.test', firstName: 'Gabo', lastName: 'Analista', role: 'Analista', purchaseLevel: 'Creador', costCenters: [RECL], maxApprovalAmount: 50_000 },
  coord: { email: 'coord@ejemplo.test', firstName: 'Kari', lastName: 'Coordinadora', role: 'Coordinador', purchaseLevel: 'Creador', costCenters: [RECL] },
  visor: { email: 'visor@ejemplo.test', firstName: 'Vico', lastName: 'Visor', role: 'Head', purchaseLevel: 'Visor', costCenters: [RECL] },
};
const tabla = T.TOPES_DE_ARRANQUE;

// ── Reglas puras ───────────────────────────────────────────────────────────

await prueba('A1: el tope sale del nivel y del área; fuera de sus áreas no aprueba', () => {
  assert.deepEqual(T.topeEnArea(gente.headRecl, RECL, tabla), { monto: 30_000, fuente: 'tabla' });
  assert.equal(T.topeEnArea(gente.headRecl, 'Logística', tabla).fuente, 'fuera-de-area');
  assert.equal(T.topeEnArea(gente.headLog, 'Logística', tabla).monto, 40_000);
  assert.equal(T.topeEnArea(gente.socia, 'Management', tabla).monto, 1_000_000);
  assert.equal(T.topeEnArea({ ...gente.socia, role: 'Owner' }, 'Management', tabla).monto, null, 'Owner = sin límite');
});

await prueba('A2: una excepción personal cuenta solo con motivo; sin motivo manda la tabla', () => {
  assert.deepEqual(T.topeEnArea(gente.headTodas, 'Logística', tabla), { monto: 50_000, fuente: 'excepcion', motivo: 'Aprueba en todas las áreas' });
  assert.equal(T.topeEnArea(gente.analista, RECL, tabla).monto, 0, 'los $50,000 capturados sin motivo no hacen nada');
  assert.equal(T.topeEnArea(gente.socia, RECL, tabla).fuente, 'tabla');
});

await prueba('A5 y A7: libertad total solo para Sergio; la cuenta de prueba no aprueba; Visor nunca', () => {
  assert.equal(T.topeEnArea(gente.libre, RECL, tabla).fuente, 'libertad');
  assert.equal(T.tieneLibertadTotal(LIBRE.toUpperCase()), true);
  assert.equal(T.revisarAprobacion(gente.prueba, { categoria: RECL, montoEnPesos: 1 }, tabla).puede, false);
  assert.match(T.revisarAprobacion(gente.visor, { categoria: RECL, montoEnPesos: 1 }, tabla).motivo!, /consulta/);
});

await prueba('A6: coordinadores y analistas crean pero no aprueban', () => {
  for (const p of [gente.coord, gente.analista]) {
    const r = T.revisarAprobacion(p, { categoria: RECL, montoEnPesos: 100 }, tabla);
    assert.equal(r.puede, false);
    assert.match(r.motivo!, /no aprueba ODC de Reclutamiento/);
    assert.equal(T.apruebaAlgo(p, tabla), false);
  }
  assert.equal(T.apruebaAlgo(gente.headRecl, tabla), true);
});

await prueba('topes: dentro aprueba, arriba le toca a alguien con tope mayor', () => {
  assert.equal(T.revisarAprobacion(gente.headRecl, { categoria: RECL, montoEnPesos: 30_000 }, tabla).puede, true, 'justo el tope');
  const r = T.revisarAprobacion(gente.headRecl, { categoria: RECL, montoEnPesos: 30_001, totalTexto: '$30,001' }, tabla);
  assert.match(r.motivo!, /\$30,001\) pasa tu tope de \$30,000 en Reclutamiento e Incentivos/);
});

await prueba('P1: quien recibe el dinero no la aprueba, aunque tenga tope; Sergio sí', () => {
  const odc = { categoria: RECL, montoEnPesos: 1000, paraCorreo: gente.headRecl.email.toUpperCase() };
  assert.match(T.revisarAprobacion(gente.headRecl, odc, tabla).motivo!, /es para ti/);
  assert.equal(T.revisarAprobacion(gente.headTodas, odc, tabla).puede, true, 'otra persona con tope sí');
  assert.equal(T.revisarAprobacion(gente.libre, { ...odc, paraCorreo: LIBRE }, tabla).puede, true);
});

await prueba('P1: quién recibe el dinero, por proveedor ligado o por nombre completo idéntico (sin acentos ni mayúsculas)', () => {
  const equipo = [
    { email: 'a@ejemplo.test', nombre: 'Ramón Todas Áreas', proveedores: [] },
    { email: 'b@ejemplo.test', nombre: 'Lía Reclutamiento', proveedores: ['LIA RECLUTAMIENTO SERVICIOS'] },
  ];
  assert.equal(T.quienRecibe('ramon  todas areas', equipo)?.email, 'a@ejemplo.test');
  assert.equal(T.quienRecibe('Lía Reclutamiento Servicios', equipo)?.email, 'b@ejemplo.test');
  assert.equal(T.quienRecibe('Ramón', equipo), null, 'un pedazo del nombre no cuenta');
  assert.equal(T.quienRecibe('', equipo), null);
});

await prueba('A8: dólares a pesos; sin tipo de cambio no hay monto', () => {
  assert.equal(T.enPesos(100, 'MXN', {}), 100);
  assert.equal(T.enPesos(100, null, {}), 100);
  assert.equal(T.enPesos(100, 'USD 🇺🇸', { USD: 20 }), 2000);
  assert.equal(T.enPesos(100, 'USD', {}), null);
  assert.equal(T.areaDeOdc('RECLUTAMIENTO'), 'Otros');
});

await prueba('A4: le llega al siguiente escalón, no a todos; si nadie alcanza, a quien tiene libertad total', () => {
  const todos = Object.values(gente);
  const nombres = (o: Parameters<typeof T.quienesSigue>[1], excepto: string[] = []) => T.quienesSigue(todos, o, tabla, excepto).map((p) => p.email).sort();
  assert.deepEqual(nombres({ categoria: RECL, montoEnPesos: 10_000 }), [gente.headRecl.email], 'el Head del área');
  assert.deepEqual(nombres({ categoria: RECL, montoEnPesos: 10_000, paraCorreo: gente.headRecl.email }), [gente.headTodas.email], 'si es para el Head, sube');
  assert.deepEqual(nombres({ categoria: RECL, montoEnPesos: 45_000 }), [gente.headTodas.email]);
  assert.deepEqual(nombres({ categoria: RECL, montoEnPesos: 80_000 }), [gente.socia.email]);
  assert.deepEqual(nombres({ categoria: RECL, montoEnPesos: 2_000_000 }), [LIBRE]);
  assert.deepEqual(nombres({ categoria: RECL, montoEnPesos: 10_000 }, [gente.headRecl.email]), [gente.headTodas.email], 'sin quien la manda');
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
await pg.exec(`create table push_subscriptions (id uuid primary key default gen_random_uuid(), user_email text, endpoint text, p256dh text, auth text, last_sent_at timestamptz)`);
const { crearAprobacionesOdc } = await import('./add-odc-aprobaciones');
await crearAprobacionesOdc(pool as any);

const ctxDe: Record<string, any> = {};
for (const [k, p] of Object.entries(gente)) {
  const r = await pg.query<{ id: string }>(
    `insert into users (email, first_name, last_name, role, purchase_level, cost_centers, max_approval_amount, tope_motivo) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
    [p.email, p.firstName, p.lastName, p.role, p.purchaseLevel, p.costCenters, p.maxApprovalAmount ?? null, p.topeMotivo ?? null],
  );
  ctxDe[k] = { user: { id: r.rows[0].id, ...p } };
  await pg.query(`insert into push_subscriptions (user_email, endpoint, p256dh, auth) values ($1, $2, 'x', 'y')`, [p.email, `aparato-${k}`]);
}
const una = async (sql: string, params: unknown[] = []) => (await pg.query<any>(sql, params as any)).rows[0];
let num = 500;
const odc = async (extra: Record<string, unknown> = {}, conLinea = true) => {
  const c = { po_number: `RI-${++num}`, supplier_name: 'Incentivos Polar', status: 'Enviada a aprobación', category: RECL, currency: 'MXN', total_amount: 10_000, created_by: gente.coord.email, ...extra };
  const cols = Object.keys(c);
  const id = (await pg.query<{ id: string }>(`insert into purchase_orders (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning id`, Object.values(c) as any)).rows[0].id;
  if (conLinea) await pg.query(`insert into po_line_items (po_id, description, quantity, unit_price, total) values ($1, 'Incentivos', 1, $2, $2)`, [id, c.total_amount]);
  return id;
};
const estatus = async (id: string) => (await una(`select status from purchase_orders where id = $1`, [id])).status;

await prueba('aprobar: dentro de su tope y su área sí; arriba de su tope o fuera de su área no', async () => {
  const p = await odc({ total_amount: 20_000 });
  await ep.aprobar.run({ id: p }, ctxDe.headRecl);
  assert.equal(await estatus(p), 'Aprobada');
  await rechaza(async () => ep.aprobar.run({ id: await odc({ total_amount: 40_000 }) }, ctxDe.headRecl), 'pasa tu tope de $30,000');
  await rechaza(async () => ep.aprobar.run({ id: await odc({ category: 'Logística' }) }, ctxDe.headRecl), 'Solo apruebas ODC de tus áreas');
  await rechaza(async () => ep.aprobar.run({ id: await odc() }, ctxDe.coord), 'no aprueba ODC');
  await rechaza(async () => ep.aprobar.run({ id: await odc() }, ctxDe.prueba), 'no aprueba ODC');
});

await prueba('aprobar: con excepción personal (Ramón, $50,000 en todas sus áreas) y Socio hasta un millón', async () => {
  await ep.aprobar.run({ id: await odc({ total_amount: 45_000, category: 'Logística' }) }, ctxDe.headTodas);
  await rechaza(async () => ep.aprobar.run({ id: await odc({ total_amount: 60_000 }) }, ctxDe.headTodas), 'pasa tu tope de $50,000');
  await ep.aprobar.run({ id: await odc({ total_amount: 900_000 }) }, ctxDe.socia);
  await rechaza(async () => ep.aprobar.run({ id: await odc({ total_amount: 1_200_000 }) }, ctxDe.socia), 'pasa tu tope');
  await ep.aprobar.run({ id: await odc({ total_amount: 5_000_000 }) }, ctxDe.libre);
});

await prueba('aprobar: los dólares se pasan a pesos; sin tipo de cambio no se aprueba a ciegas', async () => {
  await rechaza(async () => ep.aprobar.run({ id: await odc({ total_amount: 2_000, currency: 'USD' }) }, ctxDe.headRecl), 'pasa tu tope');
  await ep.aprobar.run({ id: await odc({ total_amount: 1_000, currency: 'USD' }) }, ctxDe.headRecl);
  A._cambiarTipoDeCambioParaPruebas(async () => null); // la fuente del tipo de cambio no contesta
  try {
    await rechaza(async () => ep.aprobar.run({ id: await odc({ total_amount: 10, currency: 'USD' }) }, ctxDe.headRecl), 'tipo de cambio');
    await ep.aprobar.run({ id: await odc({ total_amount: 10, currency: 'USD' }) }, ctxDe.libre);
  } finally {
    A._cambiarTipoDeCambioParaPruebas(async (m) => (m === 'USD' ? tipoUsd : null));
  }
});

await prueba('P1: la ODC para alguien del equipo (proveedor ligado a su usuario) no la aprueba esa persona', async () => {
  await pg.query(`insert into suppliers (supplier_name, user_id) values ('Servicios Lía SC', $1)`, [ctxDe.headRecl.user.id]);
  const p = await odc({ supplier_name: 'SERVICIOS LIA SC', created_by: gente.headRecl.email });
  await rechaza(() => ep.aprobar.run({ id: p }, ctxDe.headRecl), 'Esta ODC es para ti');
  await ep.aprobar.run({ id: p }, ctxDe.headTodas);
  assert.equal(await estatus(p), 'Aprobada');
  const r = await ep.lista.run({}, ctxDe.headRecl) as any;
  assert.equal(r.pos.find((x: any) => x.id === p).paraEquipo, 'Lía Reclutamiento');
});

await prueba('«Guardar y aprobar»: un borrador propio que cabe se aprueba directo y queda en su historial; uno ajeno o sin líneas no', async () => {
  const mio = await odc({ status: 'Borrador', created_by: gente.headRecl.email, total_amount: 5_000 });
  await ep.aprobar.run({ id: mio }, ctxDe.headRecl);
  assert.equal(await estatus(mio), 'Aprobada');
  assert.match((await una(`select comments from po_audit_logs where purchase_order_id = $1 and action = 'Aprobada'`, [mio])).comments, /en un paso/);
  await rechaza(async () => ep.aprobar.run({ id: await odc({ status: 'Borrador' }) }, ctxDe.headRecl), 'un borrador tuyo');
  await rechaza(async () => ep.aprobar.run({ id: await odc({ status: 'Borrador', created_by: gente.headRecl.email }, false) }, ctxDe.headRecl), 'al menos una línea');
});

await prueba('mandar a aprobación: le llega aviso al celular al siguiente escalón, con liga a la ODC', async () => {
  llegaron.length = 0;
  const p = await odc({ status: 'Borrador', total_amount: 45_000 });
  const r = await ep.mandar.run({ id: p }, ctxDe.coord) as any;
  assert.deepEqual(r.aprueban, ['Ramón Todas Áreas']);
  await new Promise((res) => setTimeout(res, 50));
  assert.deepEqual(llegaron.map((x) => x.endpoint), ['aparato-headTodas']);
  assert.equal(llegaron[0].aviso.ruta, `/admin/ordenes?abrir=${p}`);
  assert.match(llegaron[0].aviso.titulo, /ODC RI-\d+ por aprobar/);
  assert.match(llegaron[0].aviso.cuerpo, /Incentivos Polar, \$45,000 \(Reclutamiento e Incentivos\)/);
});

await prueba('aviso a quien la creó (D4): al aprobarla y al regresarla, con el motivo; nunca a uno mismo', async () => {
  llegaron.length = 0;
  const a = await odc();
  await ep.aprobar.run({ id: a }, ctxDe.headRecl);
  await new Promise((res) => setTimeout(res, 50));
  assert.deepEqual(llegaron.map((x) => x.endpoint), ['aparato-coord']);
  assert.match(llegaron[0].aviso.titulo, /^ODC RI-\d+ aprobada$/);
  assert.match(llegaron[0].aviso.cuerpo, /la aprobó\. Sigue mandarla al proveedor\./);
  assert.equal(llegaron[0].aviso.ruta, `/admin/ordenes?abrir=${a}`);

  llegaron.length = 0;
  const r = await odc();
  await ep.devolver.run({ id: r, comments: 'Falta la cotización del proveedor' }, ctxDe.headRecl);
  await new Promise((res) => setTimeout(res, 50));
  assert.deepEqual(llegaron.map((x) => x.endpoint), ['aparato-coord']);
  assert.match(llegaron[0].aviso.titulo, /te la regresaron para corregir/);
  assert.match(llegaron[0].aviso.cuerpo, /: Falta la cotización del proveedor$/);

  llegaron.length = 0;
  const mia = await odc({ status: 'Borrador', created_by: gente.headRecl.email, total_amount: 5_000 });
  await ep.aprobar.run({ id: mia }, ctxDe.headRecl);
  await new Promise((res) => setTimeout(res, 50));
  assert.deepEqual(llegaron, [], 'quien la creó y la aprobó no recibe aviso de sí mismo');
});

await prueba('devolver: con las mismas reglas que aprobar', async () => {
  await rechaza(async () => ep.devolver.run({ id: await odc({ total_amount: 40_000 }), comments: 'falta algo' }, ctxDe.headRecl), 'La revisa alguien con tope mayor');
  const p = await odc();
  await ep.devolver.run({ id: p, comments: 'falta la cotización' }, ctxDe.headRecl);
  assert.equal(await estatus(p), 'Borrador');
});

await prueba('lista: dice quién puede aprobar cada una y si tú puedes; y tus topes para la pantalla', async () => {
  const p = await odc({ total_amount: 45_000 });
  const r = await ep.lista.run({}, ctxDe.headRecl) as any;
  const fila = r.pos.find((x: any) => x.id === p);
  assert.equal(fila.aprobacion.puedo, false);
  assert.match(fila.aprobacion.motivo, /pasa tu tope/);
  assert.deepEqual(fila.aprobacion.aprueban, ['Ramón Todas Áreas', 'Socia Uno', 'Dueño Libre']);
  assert.equal(r.miAprobacion.topes[RECL].monto, 30_000);
  assert.equal(r.miAprobacion.topes['Logística'].fuente, 'fuera-de-area');
  assert.equal(r.miAprobacion.tiposDeCambio.USD, 20);
  assert.equal(r.miAprobacion.libertadTotal, false);
});

await prueba('Configuración: Owner o Socio cambia un tope y se aplica; un Head no puede', async () => {
  await rechaza(() => ep.guardarTope.run({ area: RECL, rol: 'Head', monto: 99_000 }, ctxDe.headTodas), 'Owner o un Socio');
  await ep.guardarTope.run({ area: RECL, rol: 'Head', monto: 45_000 }, ctxDe.socia);
  await ep.aprobar.run({ id: await odc({ total_amount: 40_000 }) }, ctxDe.headRecl);
  const t = await ep.topes.run({}, ctxDe.coord) as any;
  assert.equal(t.topes.find((x: any) => x.area === RECL && x.rol === 'Head').monto, 45_000);
  assert.equal(t.puedeEditar, false);
  assert.deepEqual(t.excepciones.map((x: any) => x.nombre), ['Cuenta Prueba', 'Ramón Todas Áreas'], 'los $50,000 sin motivo del analista no salen');
  await ep.guardarTope.run({ area: RECL, rol: 'Head', monto: null }, ctxDe.libre);
  assert.equal((await una(`select monto from topes_aprobacion where area = $1 and rol = 'Head'`, [RECL])).monto, null);
  await ep.guardarTope.run({ area: RECL, rol: 'Head', monto: 30_000 }, ctxDe.libre);
});

await prueba('usuarios: la excepción personal (motivo o monto) la cambia un Owner o un Socio', async () => {
  const adminArea = { user: { ...ctxDe.headLog.user, role: 'Head', accessAdmin: 'Administrar' } };
  await rechaza(() => ep.usuario.run({ id: ctxDe.analista.user.id, topeMotivo: 'porque sí' }, adminArea), 'Owner o un Socio');
  await rechaza(() => ep.usuario.run({ id: ctxDe.headTodas.user.id, maxApprovalAmount: 90_000 }, adminArea), 'Owner o un Socio');
  await ep.usuario.run({ id: ctxDe.analista.user.id, maxApprovalAmount: 20_000 }, adminArea);
  await ep.usuario.run({ id: ctxDe.analista.user.id, topeMotivo: 'Cubre vacaciones' }, ctxDe.socia);
  assert.equal((await una(`select tope_motivo, max_approval_amount from users where id = $1`, [ctxDe.analista.user.id])).tope_motivo, 'Cubre vacaciones');
  await ep.usuario.run({ id: ctxDe.analista.user.id, topeMotivo: '' }, ctxDe.socia);
  assert.equal((await una(`select tope_motivo from users where id = $1`, [ctxDe.analista.user.id])).tope_motivo, null);
});

await prueba('«Es del equipo»: marcarlo lo hace cualquiera; quitarlo o cambiarlo, solo un Owner o un Socio', async () => {
  const r = await ep.proveedor.run({ supplierName: 'Viáticos Kari', userId: ctxDe.coord.user.id }, ctxDe.coord) as any;
  assert.equal((await una(`select user_id from suppliers where id = $1`, [r.id])).user_id, ctxDe.coord.user.id);
  await rechaza(() => ep.proveedor.run({ id: r.id, userId: null }, ctxDe.coord), 'Owner o un Socio');
  await rechaza(() => ep.proveedor.run({ id: r.id, userId: ctxDe.analista.user.id }, ctxDe.headTodas), 'Owner o un Socio');
  await ep.proveedor.run({ id: r.id, notes: 'sin tocar el equipo' }, ctxDe.coord);
  assert.equal((await una(`select user_id, notes from suppliers where id = $1`, [r.id])).user_id, ctxDe.coord.user.id, 'editar otra cosa no lo quita');
  await rechaza(() => ep.proveedor.run({ id: r.id, userId: '00000000-0000-0000-0000-000000000000' }, ctxDe.socia), 'no está en el Hub');
  const ad = await ep.admin.run({}, ctxDe.coord) as any;
  assert.equal(ad.suppliers.find((x: any) => x.id === r.id).userId, ctxDe.coord.user.id);
  assert.ok(ad.equipo.some((x: any) => x.nombre === 'Kari Coordinadora'));
  assert.ok(!('email' in ad.equipo[0]), 'la lista de gente solo lleva id y nombre');
  await ep.proveedor.run({ id: r.id, userId: null }, ctxDe.socia);
  assert.equal((await una(`select user_id from suppliers where id = $1`, [r.id])).user_id, null);
});

console.log(`\n${n - fallas}/${n} pruebas pasan`);
process.exit(fallas ? 1 : 0);
