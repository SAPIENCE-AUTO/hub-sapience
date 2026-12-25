// Pruebas de la papelera de órdenes de compra y de «Retirar de aprobación» (E8 y D7, 24-dic-2026).
// Borrar manda la ODC completa a la papelera; regresarla la deja igual (mismo id, líneas, historial y adjuntos);
// si su número ya lo tomó otra, regresa con el siguiente libre. Contra una base en memoria (PGlite) con el esquema real.
// Datos inventados; ninguna llamada sale a internet.
// uso: env -u DATABASE_URL node server/node_modules/.bin/tsx server/scripts/test-odc-papelera.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { DATE_OID, NUMERIC_OID, TIMESTAMPTZ_OID, parseDate, parseNumeric, parseTimestamptz } from '../compat/datetimeParsers';

process.env.STRICT_OUTPUT = 'true';
delete process.env.ZITE_ABLY_API_KEY;

const T = await import('../../src/lib/compras/topes');
const R = await import('../../src/lib/compras/odcReglas');
const ep = {
  borrar: (await import('../../src/api/deletePurchaseOrder')).default,
  papelera: (await import('../../src/api/getOdcPapelera')).default,
  regresar: (await import('../../src/api/regresarOdcDePapelera')).default,
  retirar: (await import('../../src/api/withdrawPurchaseOrder')).default,
  pasos: (await import('../../src/api/getOdcPasos')).default,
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

// ── Reglas puras ───────────────────────────────────────────────────────────
await prueba('D7: retira quien la creó (o Socios) y solo mientras espera aprobación', () => {
  const base = { status: 'Enviada a aprobación', createdBy: 'Coord@Ejemplo.test', email: 'coord@ejemplo.test', nivel: 'Creador' };
  assert.equal(R.motivoNoSePuedeRetirar(base), null);
  assert.match(R.motivoNoSePuedeRetirar({ ...base, email: 'otra@ejemplo.test' }) ?? '', /quien la creó/);
  assert.equal(R.motivoNoSePuedeRetirar({ ...base, email: 'otra@ejemplo.test', nivel: 'Socios' }), null);
  assert.match(R.motivoNoSePuedeRetirar({ ...base, status: 'Aprobada' }) ?? '', /esperando aprobación/);
  assert.match(R.motivoNoSePuedeRetirar({ ...base, status: 'Borrador' }) ?? '', /esperando aprobación/);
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
type P = { email: string; firstName: string; lastName: string; role: string; purchaseLevel: string; costCenters: string[] };
const gente: Record<string, P> = {
  coord: { email: 'coord@ejemplo.test', firstName: 'Kari', lastName: 'Coordinadora', role: 'Coordinador', purchaseLevel: 'Creador', costCenters: [RECL] },
  otra: { email: 'otra@ejemplo.test', firstName: 'Olga', lastName: 'Otra', role: 'Coordinador', purchaseLevel: 'Creador', costCenters: [RECL] },
  socia: { email: 'socia@ejemplo.test', firstName: 'Socia', lastName: 'Uno', role: 'Socio', purchaseLevel: 'Socios', costCenters: [...T.AREAS_ODC] },
};
const ctxDe: Record<string, any> = {};
for (const [k, p] of Object.entries(gente)) {
  const r = await pg.query<{ id: string }>(
    `insert into users (email, first_name, last_name, role, purchase_level, cost_centers) values ($1,$2,$3,$4,$5,$6) returning id`,
    [p.email, p.firstName, p.lastName, p.role, p.purchaseLevel, p.costCenters],
  );
  ctxDe[k] = { user: { id: r.rows[0].id, ...p } };
}
const una = async (sql: string, params: unknown[] = []) => (await pg.query<any>(sql, params as any)).rows[0];
const cuantas = async (sql: string, params: unknown[] = []) => Number((await una(sql, params)).n);
let num = 700;
const odc = async (extra: Record<string, unknown> = {}) => {
  const c = { po_number: `RI-${String(++num).padStart(5, '0')}`, supplier_name: 'Incentivos Polar', status: 'Borrador', category: RECL, currency: 'MXN', total_amount: 12_500, created_by: gente.coord.email, notes: 'Incentivos de la ola 2', ...extra };
  const cols = Object.keys(c);
  const id = (await pg.query<{ id: string }>(`insert into purchase_orders (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning id`, Object.values(c) as any)).rows[0].id;
  await pg.query(`insert into po_line_items (po_id, description, quantity, unit_price, total) values ($1, 'Incentivo sesión 1', 5, 1500, 7500), ($1, 'Incentivo sesión 2', 4, 1250, 5000)`, [id]);
  await pg.query(`insert into po_audit_logs ("timestamp", purchase_order_id, action, user_email, po_number) values (now(), $1, 'Creada', $2, $3)`, [id, c.created_by, c.po_number]);
  await pg.query(`insert into po_attachments (name, purchase_order_id, file_url) values ('cotizacion.pdf', $1, 'https://archivos.ejemplo.test/cotizacion.pdf')`, [id]);
  return { id, numero: c.po_number };
};

await prueba('borrar: la ODC sale de la lista y queda completa en la papelera', async () => {
  const { id, numero } = await odc();
  const r = await ep.borrar.run({ id }, ctxDe.coord) as any;
  assert.ok(r.papeleraId);
  assert.equal(await cuantas(`select count(*) n from purchase_orders where id = $1`, [id]), 0);
  assert.equal(await cuantas(`select count(*) n from po_line_items where po_id = $1`, [id]), 0);
  const p = await una(`select * from odc_papelera where id = $1`, [r.papeleraId]);
  assert.equal(p.po_id, id);
  assert.equal(p.po_number, numero);
  assert.equal(p.borrada_por, gente.coord.email);
  assert.equal(p.datos.notes, 'Incentivos de la ola 2');
  assert.equal(p.lineas.length, 2);
  assert.equal(p.datos._bitacora.length, 2, 'Creada y Eliminada');
  assert.equal(p.datos._adjuntos.length, 1);
});

await prueba('regresar: vuelve igual, con el mismo id, sus líneas, su historial y sus adjuntos', async () => {
  const { id, numero } = await odc();
  const antes = await una(`select row_to_json(o)::jsonb as o from purchase_orders o where id = $1`, [id]);
  const r = await ep.borrar.run({ id }, ctxDe.coord) as any;
  const v = await ep.regresar.run({ id: r.papeleraId }, ctxDe.coord) as any;
  assert.deepEqual(v, { poId: id, poNumber: numero, numeroAnterior: null });
  const despues = await una(`select row_to_json(o)::jsonb as o from purchase_orders o where id = $1`, [id]);
  for (const k of ['po_number', 'supplier_name', 'status', 'category', 'currency', 'total_amount', 'created_by', 'notes', 'created_at']) {
    assert.deepEqual(despues.o[k], antes.o[k], k);
  }
  assert.equal(await cuantas(`select count(*) n from po_line_items where po_id = $1`, [id]), 2);
  assert.equal(await cuantas(`select count(*) n from po_attachments where purchase_order_id = $1`, [id]), 1);
  const acciones = (await pg.query<any>(`select action, comments from po_audit_logs where purchase_order_id = $1 order by "timestamp", created_at`, [id])).rows;
  assert.deepEqual(acciones.map((a) => a.action), ['Creada', 'Eliminada', 'Editada']);
  assert.equal(acciones[2].comments, 'La regresó de la papelera.');
  assert.ok((await una(`select restaurada_en from odc_papelera where id = $1`, [r.papeleraId])).restaurada_en);
  await rechaza(() => ep.regresar.run({ id: r.papeleraId }, ctxDe.coord), 'ya no está en la papelera');
});

await prueba('regresar: si otra ODC tomó su número, regresa con el siguiente libre y lo dice', async () => {
  const { id, numero } = await odc();
  const r = await ep.borrar.run({ id }, ctxDe.coord) as any;
  await odc({ po_number: numero });
  const v = await ep.regresar.run({ id: r.papeleraId }, ctxDe.coord) as any;
  assert.equal(v.numeroAnterior, numero);
  assert.notEqual(v.poNumber, numero);
  assert.match(v.poNumber, /^RI-\d+$/);
  assert.equal(await cuantas(`select count(*) n from purchase_orders where po_number = $1`, [v.poNumber]), 1);
  const ultimo = await una(`select comments from po_audit_logs where purchase_order_id = $1 and action = 'Editada'`, [id]);
  assert.ok(ultimo.comments.includes(`regresó como ${v.poNumber}`));
});

await prueba('papelera: cada quien ve lo que borró; Socios ve todo y regresa lo de otros', async () => {
  await pg.query(`delete from odc_papelera`);
  const a = await odc();
  const b = await odc({ created_by: gente.otra.email });
  const ra = await ep.borrar.run({ id: a.id }, ctxDe.coord) as any;
  const rb = await ep.borrar.run({ id: b.id }, ctxDe.otra) as any;
  const deCoord = await ep.papelera.run({}, ctxDe.coord) as any;
  assert.deepEqual(deCoord.items.map((x: any) => x.poNumber), [a.numero]);
  assert.equal(deCoord.veTodo, false);
  assert.equal(deCoord.items[0].borradaPorNombre, 'Kari Coordinadora');
  assert.equal(deCoord.items[0].totalAmount, 12_500);
  const deSocia = await ep.papelera.run({}, ctxDe.socia) as any;
  assert.equal(deSocia.items.length, 2);
  assert.equal(deSocia.veTodo, true);
  await rechaza(() => ep.regresar.run({ id: rb.papeleraId }, ctxDe.coord), 'quien la borró');
  await ep.regresar.run({ id: rb.papeleraId }, ctxDe.socia);
  await ep.regresar.run({ id: ra.papeleraId }, ctxDe.coord);
  assert.equal((await ep.papelera.run({}, ctxDe.socia) as any).items.length, 0);
});

await prueba('borrar: lo que ya se mandó, tiene factura o tiene pago no va a la papelera', async () => {
  const mandada = await odc({ status: 'Aprobada', email_sent_at: new Date().toISOString() });
  await rechaza(() => ep.borrar.run({ id: mandada.id }, ctxDe.socia), 'ya se le mandó al proveedor');
  const conPago = await odc({ status: 'Aprobada' });
  await pg.query(`insert into payments (po_id, amount, status) values ($1, 100, 'Programado')`, [conPago.id]);
  await rechaza(() => ep.borrar.run({ id: conPago.id }, ctxDe.socia), 'cancélala');
  const ajena = await odc();
  await rechaza(() => ep.borrar.run({ id: ajena.id }, ctxDe.otra), 'permiso');
  assert.equal(await cuantas(`select count(*) n from odc_papelera where po_id = any($1::uuid[])`, [[mandada.id, conPago.id, ajena.id]]), 0);
});

await prueba('resumen: la pantalla trae cuántas hay en la papelera', async () => {
  await pg.query(`delete from odc_papelera`);
  const a = await odc();
  await ep.borrar.run({ id: a.id }, ctxDe.coord);
  const r = await ep.pasos.run({ resumen: true }, ctxDe.coord) as any;
  assert.equal(r.resumen.papelera, 1);
  const s = await ep.pasos.run({ resumen: true }, ctxDe.otra) as any;
  assert.equal(s.resumen.papelera, 0);
});

await prueba('retirar: quien la creó la regresa a borrador para corregirla, y queda en el historial', async () => {
  const p = await odc({ status: 'Enviada a aprobación', rejection_reason: 'viejo' });
  await rechaza(() => ep.retirar.run({ id: p.id }, ctxDe.otra), 'quien la creó');
  await ep.retirar.run({ id: p.id }, ctxDe.coord);
  const o = await una(`select status, rejection_reason from purchase_orders where id = $1`, [p.id]);
  assert.equal(o.status, 'Borrador');
  assert.ok(!o.rejection_reason);
  const h = await una(`select action, comments from po_audit_logs where purchase_order_id = $1 order by created_at desc limit 1`, [p.id]);
  assert.deepEqual(h, { action: 'Editada', comments: 'La retiró de aprobación para corregirla.' });
  await rechaza(() => ep.retirar.run({ id: p.id }, ctxDe.coord), 'esperando aprobación');
});

console.log(`\n${n - fallas}/${n} pruebas pasan`);
process.exit(fallas ? 1 : 0);
