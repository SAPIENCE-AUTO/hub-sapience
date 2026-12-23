// Pruebas de las facturas por deal de Cobranza: un proceso de cobranza es UNA factura colgada de un deal (el proyecto es una etiqueta opcional). Cubre la lógica de «por deal»
// (facturado, cobrado, falta facturar, orden, filtros y resumen global), registrar una factura (varias por deal y por proyecto, folios que no se repiten), editarla y cancelarla,
// la lista de deals de Cobranza y el script que agrega las columnas. Contra una base en memoria (PGlite) con el esquema real; todo con datos inventados.
// uso: node server/node_modules/.bin/tsx server/scripts/test-facturas-por-deal.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { DATE_OID, NUMERIC_OID, TIMESTAMPTZ_OID, parseDate, parseNumeric, parseTimestamptz } from '../compat/datetimeParsers';
// La bitácora con la misma regla que la base real: un movimiento que la base no acepta debe fallar aquí también.
import { reglaDeAccionesSql } from '../../src/lib/cobranza/bitacora';

process.env.STRICT_OUTPUT = 'true';

const D = await import('../../src/lib/cobranza/porDeal');
const ep = {
  deals: (await import('../../src/api/getCobranzaDeals')).default,
  lista: (await import('../../src/api/getCollectionProcesses')).default,
  detalle: (await import('../../src/api/getCollectionProcessDetail')).default,
  registrar: (await import('../../src/api/startCollectionProcess')).default,
  guardar: (await import('../../src/api/saveCollectionProcess')).default,
  ficha: (await import('../../src/api/getClientDetail')).default,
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

// ── Lógica pura, con «hoy» fijo ──────────────────────────────────────────────
const HOY = '2026-11-01';
const deal = (extra: Partial<import('../../src/lib/cobranza/porDeal').DealFacturable> = {}) => ({ id: 'd1', name: 'Deal Uno', currency: 'MXN', price: 300000, projects: [], ...extra });
const fac = (extra: Partial<import('../../src/lib/cobranza/porDeal').FacturaSuma> = {}) => ({ dealId: 'd1', phase: 'Factura enviada', currency: 'MXN', subtotal: 100000, collectionAmount: 116000, scheduledPaymentDate: '2026-12-01', ...extra });

await prueba('por deal: facturado, cobrado, por cobrar, atrasado y falta facturar, en montos sin IVA (las canceladas, las sin iniciar y las de otra moneda no suman)', () => {
  const r = D.resumenDeDeal(deal(), [
    fac({ status: 'Pagado', paidAt: '2026-10-20' }),
    fac({ scheduledPaymentDate: '2026-10-12' }),
    fac({ subtotal: 50000, collectionAmount: 58000 }),
    fac({ subtotal: 40000, cancelledAt: '2026-10-25T00:00:00Z' }),
    fac({ phase: 'Por iniciar', subtotal: 999 }),
    fac({ currency: 'USD', subtotal: 30000 }),
  ], HOY);
  assert.equal(r.facturas, 3);
  assert.equal(r.facturado, 250000);
  assert.equal(r.cobrado, 100000);
  assert.equal(r.porCobrar, 150000);
  assert.equal(r.atrasado, 100000);
  assert.equal(r.porFacturar, 50000);
  assert.equal(r.mezclaMonedas, true, 'se avisa de la factura en otra moneda');
  assert.equal(r.sobrefacturado, false);
  assert.deepEqual(r.barra, { cobrado: 100000, atrasado: 100000, porVencer: 50000, porFacturar: 50000, base: 300000 });
});
await prueba('por deal: una factura en otra moneda cuenta con su valor en la del deal (facturado, cobrado y falta)', () => {
  const r = D.resumenDeDeal(deal({ price: 334800 }), [fac({ currency: 'USD', subtotal: 19408.7, dealSubtotal: 334800, status: 'Pagado', paidAt: '2026-10-20' })], HOY);
  assert.deepEqual([r.facturas, r.facturado, r.cobrado, r.porFacturar, r.mezclaMonedas], [1, 334800, 334800, 0, false]);
  const misma = D.resumenDeDeal(deal(), [fac({ dealSubtotal: 5 })], HOY);
  assert.equal(misma.facturado, 100000, 'en la moneda del deal manda su monto, no el valor anotado');
});

await prueba('por deal: una factura heredada sin desglose de IVA suma su monto a cobrar', () => {
  const r = D.resumenDeDeal(deal(), [fac({ subtotal: undefined, collectionAmount: 80000 })], HOY);
  assert.equal(r.facturado, 80000);
});
await prueba('por deal: sin precio no hay «falta facturar»; facturar de más se avisa; menos de un peso de diferencia es redondeo', () => {
  const sin = D.resumenDeDeal(deal({ price: undefined }), [fac()], HOY);
  assert.equal(sin.sinPrecio, true);
  assert.equal(sin.porFacturar, 0);
  const demas = D.resumenDeDeal(deal({ price: 100000 }), [fac({ subtotal: 101000 })], HOY);
  assert.equal(demas.sobrefacturado, true);
  assert.equal(demas.porFacturar, 0);
  assert.equal(demas.barra.base, 101000, 'la barra se mide contra lo mayor entre el precio y lo facturado');
  const redondeo = D.resumenDeDeal(deal({ price: 100000 }), [fac({ subtotal: 99999.5 })], HOY);
  assert.equal(redondeo.porFacturar, 0);
  assert.equal(redondeo.sobrefacturado, false);
  const sinFacturas = D.resumenDeDeal(deal(), [], HOY);
  assert.equal(sinFacturas.porFacturar, 300000, 'sin facturas falta todo el precio');
});
await prueba('por deal: terminado cuando tiene proyectos y todos acabaron', () => {
  const p = (status: string) => ({ projectCode: `P-${status}`, status });
  assert.equal(D.resumenDeDeal(deal({ projects: [p('Finalizado'), p('Finalizado')] }), [], HOY).terminado, true);
  assert.equal(D.resumenDeDeal(deal({ projects: [p('Finalizado'), p('En curso')] }), [], HOY).terminado, false);
  assert.equal(D.resumenDeDeal(deal({ projects: [] }), [], HOY).terminado, false, 'sin proyectos no se sabe si terminó');
});
await prueba('agrupar: cada deal con sus facturas; los deals sin facturas entran con todo su precio por facturar', () => {
  const rs = D.agruparPorDeal([deal({ id: 'd1' }), deal({ id: 'd2', name: 'Deal Dos', price: 50000 })], [fac({ dealId: 'd1' }), fac({ dealId: 'd1' }), fac({ dealId: 'otro' }), fac({ dealId: undefined })], HOY);
  assert.deepEqual(rs.map(r => [r.deal.id, r.facturas, r.facturado]), [['d1', 2, 200000], ['d2', 0, 0]]);
  assert.equal(rs[1].porFacturar, 50000);
});

const lote = [
  deal({ id: 'completo', name: 'Completo', price: 100000 }),
  deal({ id: 'cobrar', name: 'Por cobrar', price: 100000 }),
  deal({ id: 'falta', name: 'Falta poco', price: 100000 }),
  deal({ id: 'termfalta', name: 'Terminado con falta', price: 100000, projects: [{ projectCode: 'T-1', status: 'Finalizado' }] }),
  deal({ id: 'atraso', name: 'Con atraso', price: 100000 }),
  deal({ id: 'atraso2', name: 'Atraso más grande', price: 500000 }),
  deal({ id: 'usd', name: 'En dólares', currency: 'USD', price: 20000 }),
  deal({ id: 'sinprecio', name: 'Sin precio', price: undefined }),
];
const facLote = [
  fac({ dealId: 'completo', subtotal: 100000, status: 'Pagado', paidAt: '2026-10-05' }),
  fac({ dealId: 'cobrar', subtotal: 100000, scheduledPaymentDate: '2026-12-15' }),
  fac({ dealId: 'falta', subtotal: 60000, status: 'Pagado', paidAt: '2026-10-05' }),
  fac({ dealId: 'termfalta', subtotal: 30000, status: 'Pagado', paidAt: '2026-10-05' }),
  fac({ dealId: 'atraso', subtotal: 100000, scheduledPaymentDate: '2026-10-01' }),
  fac({ dealId: 'atraso2', subtotal: 200000, scheduledPaymentDate: '2026-09-01' }),
  fac({ dealId: 'usd', currency: 'USD', subtotal: 5000, scheduledPaymentDate: '2026-12-01' }),
  fac({ dealId: 'sinprecio', subtotal: 7000, scheduledPaymentDate: '2026-12-01' }),
];
const resumenes = D.agruparPorDeal(lote, facLote, HOY);
await prueba('orden: lo atrasado primero (el de más monto arriba), luego lo terminado a lo que falta facturar, lo que falta facturar, lo que falta cobrar y al final lo completo', () => {
  const orden = D.ordenarDeals(resumenes).map(r => r.deal.id);
  assert.deepEqual(orden, ['atraso2', 'atraso', 'termfalta', 'falta', 'usd', 'cobrar', 'sinprecio', 'completo']);
  const antes = resumenes.map(r => r.deal.id);
  D.ordenarDeals(resumenes);
  assert.deepEqual(resumenes.map(r => r.deal.id), antes, 'no cambia el arreglo original');
});
await prueba('fichas: falta facturar, terminados por facturar, con atraso y completos', () => {
  const ids = (f: import('../../src/lib/cobranza/porDeal').FiltroDeals) => resumenes.filter(r => D.cumpleFiltroDeal(r, f)).map(r => r.deal.id).sort();
  assert.deepEqual(ids('todos').length, 8);
  assert.deepEqual(ids('falta_facturar'), ['atraso2', 'falta', 'termfalta', 'usd']);
  // Los mismos que cuenta el aviso «N deals terminados por facturar» del banner.
  assert.deepEqual(ids('terminados'), resumenes.filter(r => r.terminado && r.porFacturar > 0).map(r => r.deal.id).sort());
  assert.ok(ids('terminados').includes('termfalta') && !ids('terminados').includes('falta'));
  assert.equal(ids('terminados').length, D.resumenGlobalDeals(resumenes, 'MXN').terminadosConFalta.cuenta + D.resumenGlobalDeals(resumenes, 'USD').terminadosConFalta.cuenta);
  assert.deepEqual(ids('con_atraso'), ['atraso', 'atraso2']);
  assert.deepEqual(ids('completos'), ['completo']);
});
await prueba('resumen global por moneda: precio, facturado, cobrado, por cobrar, atrasado, falta facturar, % facturado y los terminados con falta', () => {
  const g = D.resumenGlobalDeals(resumenes, 'MXN');
  assert.equal(g.deals, 7);
  assert.equal(g.precio, 100000 * 5 + 500000 + 0, 'los 5 de 100 mil y el de 500 mil; el que no trae precio no suma al precio');
  assert.equal(g.facturado, 100000 + 100000 + 60000 + 30000 + 100000 + 200000 + 7000);
  assert.equal(g.cobrado, 100000 + 60000 + 30000);
  assert.equal(g.atrasado, 300000);
  assert.equal(g.porFacturar, 0 + 0 + 40000 + 70000 + 0 + 300000);
  assert.equal(g.conFalta, 3);
  assert.deepEqual(g.terminadosConFalta, { cuenta: 1, monto: 70000 });
  assert.equal(g.sinPrecio, 1);
  assert.equal(Math.round(g.pctFacturado * 1000), Math.round(((g.precio - g.porFacturar) / g.precio) * 1000));
  const usd = D.resumenGlobalDeals(resumenes, 'USD');
  assert.deepEqual([usd.deals, usd.precio, usd.facturado, usd.porFacturar], [1, 20000, 5000, 15000]);
});

// ── Con base de datos ───────────────────────────────────────────────────────
const pg = await PGlite.create({ parsers: { [DATE_OID]: parseDate, [TIMESTAMPTZ_OID]: parseTimestamptz, [NUMERIC_OID]: parseNumeric } });
const q = async (sql: string, params?: unknown[]) => {
  const r = await pg.query(sql, params as any);
  return { ...r, rowCount: r.affectedRows ?? r.rows.length };
};
(pool as any).query = q;
(pool as any).connect = async () => ({ query: q, release: () => {} });
const esquema = fs.readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8')
  .replace(/create extension if not exists pg_trgm;.*/g, '')
  .replace(/create index on recruitment_rows using gin \(participant_name gin_trgm_ops\);/, '');
await pg.exec(esquema);
// Las dos tablas de Cobranza que no salen de schema.sql (server/scripts/add-cobranza-tables.ts).
await pg.exec(`
  create table collection_attachments (
    id uuid primary key default gen_random_uuid(),
    collection_process_id uuid not null references collection_processes(id) on delete cascade,
    doc_type text not null, name text, file_url text, description text,
    uploaded_by_email text, uploaded_by_name text, uploaded_at timestamptz, created_at timestamptz not null default now()
  );
  create table collection_audit_log (
    id uuid primary key default gen_random_uuid(),
    "timestamp" timestamptz not null default now(),
    collection_process_id uuid references collection_processes(id) on delete set null,
    action text not null ${reglaDeAccionesSql()}, user_email text, user_name text, comments text, project_code text
  );
`);
const dueno = { user: { id: 'u-dueno', email: 'dueno@ejemplo.test', role: 'Owner', firstName: 'Dueño', lastName: 'Prueba' } } as any;
const otro = { user: { id: 'u-otro', email: 'otro@ejemplo.test', role: 'Líder', purchaseLevel: 'Creador' } } as any;
const id = async (sql: string, params: unknown[] = []) => (await pg.query<{ id: string }>(sql, params as any)).rows[0].id;
const una = async (sql: string, params: unknown[] = []) => (await pg.query<any>(sql, params as any)).rows[0];

const clienteA = await id(`insert into clients (name) values ('Cliente Alfa') returning id`);
const clienteB = await id(`insert into clients (name) values ('Cliente Beta') returning id`);
const entA = await id(`insert into client_entities (client_id, legal_name, rfc, credit_days, requires_portal) values ($1, 'Alfa Facturación SA de CV', 'AFA010101AB1', 45, true) returning id`, [clienteA]);
const entB = await id(`insert into client_entities (client_id, legal_name, rfc, credit_days) values ($1, 'Beta Facturación SA de CV', 'BFA010101AB2', 30) returning id`, [clienteB]);
const emp1 = await id(`insert into billing_entities (company_name) values ('Empresa Uno SA de CV') returning id`);
const emp2 = await id(`insert into billing_entities (company_name) values ('Empresa Dos SA de CV') returning id`);

const dealBD = (nombre: string, fase: string, fecha: string | null, precio: number | null, moneda: string, cliente = clienteA) =>
  id(`insert into deals (deal_name, phase, approval_date, client_price, currency, client, client_id) values ($1, $2, $3, $4, $5, $6, $7) returning id`,
    [nombre, fase, fecha, precio, moneda, cliente === clienteA ? 'Cliente Alfa' : 'Cliente Beta', cliente]);
const proyectoBD = (codigo: string, estatus: string, vinculado: string | null, asignado: string | null = null) =>
  id(`insert into projects (project_code, status, deal_vinculado_id, deal_asignado_id, client, client_id) values ($1, $2, $3, $4, 'Cliente Alfa', $5) returning id`, [codigo, estatus, vinculado, asignado, clienteA]);

const d1 = await dealBD('Deal Uno', 'Ganado', '2026-03-10', 300000, 'MXN 🇲🇽');
const d2 = await dealBD('Deal Dos', 'Ganado', '2026-05-02', 50000, 'USD 🇺🇸', clienteB);
const d3 = await dealBD('Deal Tres', 'Ganado', '2025-12-31', 80000, 'MXN 🇲🇽');
const d4 = await dealBD('Deal Cuatro', 'Perdido', '2026-02-01', 70000, 'MXN 🇲🇽');
const d5 = await dealBD('Deal Cinco', 'Ganado', '2026-02-15', 60000, 'MXN 🇲🇽');
const d6 = await dealBD('Deal Seis', 'Perdido', '2025-06-01', 10000, 'MXN 🇲🇽');
await proyectoBD('P-A', 'Finalizado', d1);
await proyectoBD('P-B', 'En curso', null, d1);          // colgado de Deal Uno por «asignado»
await proyectoBD('P-C', 'Finalizado', d2);
await proyectoBD('P-D', 'En curso', null);              // sin deal
await proyectoBD('P-E', 'Finalizado', d3);
await proyectoBD('P-F', 'En curso', d4, d1);            // vinculado a otro deal, pero asignado a Deal Uno
await pg.query(`update projects set project_code = '  P-C ' where project_code = 'P-C'`); // el código con espacios no estorba

const base = { invoiceDate: '2026-10-01', creditDays: 30, subtotal: 100000, total: 116000 };
const UUID1 = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';
const UUID2 = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const registrar = (extra: Record<string, unknown>, ctx = dueno) => ep.registrar.run({ ...base, invoiceNumber: 'F-1', ...extra }, ctx) as Promise<any>;
const fila = (pid: string) => una(`select project_code, deal_id, client, client_id, client_entity_id, billing_entity_id, currency, quoted_amount, subtotal, collection_amount, client_po, cfdi_uuid, deal_subtotal,
  phase, status, invoice_number, invoice_created_at::text as invoice_created_at, scheduled_payment_date::text as scheduled, credit_days, applicable_phases, cancelled_at
  from collection_processes where id = $1`, [pid]);
const bitacora = async (pid: string) => (await pg.query<any>(`select action, comments from collection_audit_log where collection_process_id = $1 order by "timestamp", action`, [pid])).rows;

// ── La lista de deals de Cobranza ───────────────────────────────────────────
await prueba('deals de Cobranza: los ganados desde 2026 con su precio, moneda sin bandera y proyectos (vinculados o asignados)', async () => {
  const r = (await ep.deals.run({}, dueno)) as any;
  assert.deepEqual(r.deals.map((x: any) => x.name), ['Deal Cinco', 'Deal Dos', 'Deal Uno'], 'sin el de 2025, el perdido ni los que no cuentan');
  const uno = r.deals.find((x: any) => x.name === 'Deal Uno');
  assert.equal(uno.price, 300000);
  assert.equal(uno.currency, 'MXN');
  assert.equal(uno.clientId, clienteA);
  assert.equal(uno.approvalDate, '2026-03-10');
  assert.deepEqual(uno.projects.map((p: any) => p.projectCode), ['P-A', 'P-B', 'P-F']);
  assert.equal(uno.projects.find((p: any) => p.projectCode === 'P-A').status, 'Finalizado');
  assert.equal(r.deals.find((x: any) => x.name === 'Deal Dos').currency, 'USD');
  assert.deepEqual(r.deals.find((x: any) => x.name === 'Deal Dos').projects.map((p: any) => p.projectCode), ['P-C'], 'el código sale sin espacios');
  assert.equal(r.desde, '2026-01-01');
  assert.deepEqual(r.billingEntities.map((e: any) => e.name), ['Empresa Dos SA de CV', 'Empresa Uno SA de CV']);
});
await prueba('deals de Cobranza: con dealId o projectCode sale solo ese deal (el del proyecto es el asignado y, si no, el vinculado), sin importar fase ni fecha', async () => {
  assert.deepEqual(((await ep.deals.run({ dealId: d4 }, dueno)) as any).deals.map((x: any) => x.name), ['Deal Cuatro']);
  assert.deepEqual(((await ep.deals.run({ projectCode: 'P-A' }, dueno)) as any).deals.map((x: any) => x.name), ['Deal Uno']);
  assert.deepEqual(((await ep.deals.run({ projectCode: 'P-B' }, dueno)) as any).deals.map((x: any) => x.name), ['Deal Uno']);
  assert.deepEqual(((await ep.deals.run({ projectCode: 'P-F' }, dueno)) as any).deals.map((x: any) => x.name), ['Deal Uno'], 'asignado le gana a vinculado');
  assert.deepEqual(((await ep.deals.run({ projectCode: ' P-C ' }, dueno)) as any).deals.map((x: any) => x.name), ['Deal Dos']);
  assert.deepEqual(((await ep.deals.run({ projectCode: 'P-D' }, dueno)) as any).deals, [], 'un proyecto sin deal no tiene deal');
  assert.deepEqual(((await ep.deals.run({ projectCode: 'NO-EXISTE' }, dueno)) as any).deals, []);
});
await prueba('deals de Cobranza: solo Owner o Finanzas', async () => {
  await rechaza(() => ep.deals.run({}, otro), 'No tienes permisos');
});

// ── Registrar una factura ───────────────────────────────────────────────────
let primera = '';
await prueba('registrar una factura: queda en su deal, con proyecto, montos, OC, folio fiscal, empresa operadora y razón social; fecha de pago = factura + días de crédito', async () => {
  const r = await registrar({ dealId: d1, projectCode: 'P-A', invoiceNumber: ' F-101 ', clientPo: ' OC-77 ', cfdiUuid: UUID1, billingEntityId: emp1, clientEntityId: entA });
  assert.equal(r.success, true);
  primera = r.collectionProcessId;
  const f = await fila(primera);
  assert.equal(f.deal_id, d1);
  assert.equal(f.project_code, 'P-A');
  assert.equal(f.client, 'Cliente Alfa');
  assert.equal(f.client_id, clienteA);
  assert.equal(f.client_entity_id, entA);
  assert.equal(f.billing_entity_id, emp1);
  assert.equal(f.currency, 'MXN');
  assert.equal(f.quoted_amount, 300000, 'el precio del deal queda de referencia');
  assert.equal(f.subtotal, 100000);
  assert.equal(f.collection_amount, 116000);
  assert.equal(f.client_po, 'OC-77');
  assert.equal(f.cfdi_uuid, UUID1.toUpperCase(), 'el folio fiscal se guarda en mayúsculas');
  assert.equal(f.invoice_number, 'F-101');
  assert.equal(f.phase, 'Factura creada');
  assert.equal(f.status, 'Al día');
  assert.equal(f.scheduled, '2026-10-31');
  assert.equal(f.credit_days, 30);
  assert.ok(JSON.parse(f.applicable_phases).includes('Subida al portal'), 'los pasos salen de la razón social');
  assert.equal(f.cancelled_at, null);
  const b = await bitacora(primera);
  assert.equal(b.length, 1);
  assert.equal(b[0].action, 'Creado');
  assert.ok(b[0].comments.includes('F-101') && b[0].comments.includes('Alfa Facturación SA de CV') && b[0].comments.includes('Deal Uno'));
});
await prueba('registrar: un deal y hasta un mismo proyecto pueden tener varias facturas', async () => {
  const dos = await registrar({ dealId: d1, projectCode: 'P-A', invoiceNumber: 'F-102' });
  const tres = await registrar({ dealId: d1, invoiceNumber: 'F-103' });
  assert.equal(dos.success && tres.success, true);
  assert.equal((await fila(tres.collectionProcessId)).project_code, null, 'el proyecto es opcional');
  const lista = ((await ep.lista.run({ dealId: d1 }, dueno)) as any).processes;
  assert.deepEqual(lista.map((x: any) => x.invoiceNumber).sort(), ['F-101', 'F-102', 'F-103']);
});
await prueba('registrar desde un proyecto: el deal sale del proyecto (el asignado le gana al vinculado) y la factura queda etiquetada con él', async () => {
  const b = await registrar({ projectCode: 'P-B', invoiceNumber: 'F-201' });
  assert.equal((await fila(b.collectionProcessId)).deal_id, d1);
  assert.equal((await fila(b.collectionProcessId)).project_code, 'P-B');
  const f = await registrar({ projectCode: 'P-F', invoiceNumber: 'F-202' });
  assert.equal((await fila(f.collectionProcessId)).deal_id, d1, 'P-F está vinculado a Deal Cuatro pero asignado a Deal Uno');
  const c = await registrar({ projectCode: ' P-C ', invoiceNumber: 'F-203' });
  assert.equal((await fila(c.collectionProcessId)).deal_id, d2);
  assert.equal((await fila(c.collectionProcessId)).currency, 'USD');
});
await prueba('registrar: el deal tiene que existir, el proyecto ser de ese deal, y tiene que haber de dónde sacar el deal', async () => {
  await rechaza(() => registrar({ invoiceNumber: 'X-1' }), 'Falta el deal');
  await rechaza(() => registrar({ projectCode: 'P-D', invoiceNumber: 'X-2' }), 'no está ligado a un deal');
  await rechaza(() => registrar({ dealId: d1, projectCode: 'P-C', invoiceNumber: 'X-3' }), 'no es de este deal');
  await rechaza(() => registrar({ dealId: d2, projectCode: 'P-A', invoiceNumber: 'X-4' }), 'no es de este deal');
  await rechaza(() => registrar({ dealId: d1, projectCode: 'NO-EXISTE', invoiceNumber: 'X-5' }), 'Proyecto no encontrado');
  await rechaza(() => registrar({ dealId: '00000000-0000-0000-0000-000000000000', invoiceNumber: 'X-6' }), 'Deal no encontrado');
});
await prueba('registrar: montos válidos (el de la factura mayor a cero), folio obligatorio y empresa operadora existente', async () => {
  await rechaza(() => registrar({ dealId: d1, invoiceNumber: 'Y-1', subtotal: 0 }), 'mayor a cero');
  await rechaza(() => registrar({ dealId: d1, invoiceNumber: 'Y-2', subtotal: -5 }), 'no es un monto válido');
  await rechaza(() => registrar({ dealId: d1, invoiceNumber: 'Y-3', total: -1 }), 'no es un monto válido');
  await rechaza(() => registrar({ dealId: d1, invoiceNumber: '   ' }), 'Falta el folio');
  await rechaza(() => registrar({ dealId: d1, invoiceNumber: 'Y-4', billingEntityId: '00000000-0000-0000-0000-000000000000' }), 'empresa operadora no existe');
  const r = await registrar({ dealId: d1, invoiceNumber: 'Y-5', subtotal: 1234.567, total: 1432 });
  assert.equal((await fila(r.collectionProcessId)).subtotal, 1234.57, 'se redondea a centavos');
});
await prueba('registrar: la razón social tiene que ser del cliente del deal y estar activa', async () => {
  await rechaza(() => registrar({ dealId: d1, invoiceNumber: 'Z-1', clientEntityId: entB }), 'no es de este cliente');
  await rechaza(() => registrar({ dealId: d1, invoiceNumber: 'Z-2', clientEntityId: '00000000-0000-0000-0000-000000000000' }), 'ya no está disponible');
  const ok = await registrar({ dealId: d2, invoiceNumber: 'Z-3', clientEntityId: entB });
  assert.equal((await fila(ok.collectionProcessId)).client_entity_id, entB);
});
await prueba('registrar: el folio fiscal tiene formato de UUID y no se repite (sin importar mayúsculas)', async () => {
  await rechaza(() => registrar({ dealId: d1, invoiceNumber: 'U-1', cfdiUuid: 'esto-no-es-un-uuid' }), 'formato de un UUID');
  await rechaza(() => registrar({ dealId: d1, invoiceNumber: 'U-2', cfdiUuid: UUID1.toUpperCase() }), 'Ya hay una factura con ese folio fiscal');
  await rechaza(() => registrar({ dealId: d2, invoiceNumber: 'U-3', cfdiUuid: ` ${UUID1} ` }), 'Ya hay una factura con ese folio fiscal');
  const dos = await registrar({ dealId: d1, invoiceNumber: 'U-4', cfdiUuid: UUID2 });
  assert.equal((await fila(dos.collectionProcessId)).cfdi_uuid, UUID2.toUpperCase());
  const sinUuid = await registrar({ dealId: d1, invoiceNumber: 'U-5', cfdiUuid: '   ' });
  assert.equal((await fila(sinUuid.collectionProcessId)).cfdi_uuid, null, 'sin folio fiscal no choca con las demás sin folio fiscal');
});
await prueba('registrar: un folio no se repite entre las facturas vigentes de la misma empresa operadora (otra empresa sí puede usarlo)', async () => {
  await rechaza(() => registrar({ dealId: d1, invoiceNumber: ' f-101 ', billingEntityId: emp1 }), 'Ya hay una factura vigente con ese folio');
  const otraEmpresa = await registrar({ dealId: d1, invoiceNumber: 'F-101', billingEntityId: emp2 });
  assert.equal(otraEmpresa.success, true);
  await registrar({ dealId: d1, invoiceNumber: 'S-1' });
  await rechaza(() => registrar({ dealId: d2, invoiceNumber: 'S-1' }), 'Ya hay una factura vigente con ese folio');
});
await prueba('registrar: solo Owner o Finanzas', async () => {
  await rechaza(() => registrar({ dealId: d1, invoiceNumber: 'P-9' }, otro), 'No tienes permisos');
  const finanzas = { user: { id: 'u-fin', email: 'fin@ejemplo.test', role: 'Líder', purchaseLevel: 'Finanzas' } } as any;
  assert.equal((await registrar({ dealId: d1, invoiceNumber: 'P-10' }, finanzas)).success, true);
});

// ── La lista y el detalle traen lo nuevo ────────────────────────────────────
await prueba('la lista trae montos, OC, folio fiscal, empresa operadora, razón social, fecha de factura y proyecto de cada factura', async () => {
  const f = ((await ep.lista.run({ dealId: d1 }, dueno)) as any).processes.find((x: any) => x.id === primera);
  assert.equal(f.dealId, d1);
  assert.equal(f.dealName, 'Deal Uno');
  assert.equal(f.projectCode, 'P-A');
  assert.equal(f.subtotal, 100000);
  assert.equal(f.collectionAmount, 116000);
  assert.equal(f.clientPo, 'OC-77');
  assert.equal(f.cfdiUuid, UUID1.toUpperCase());
  assert.equal(f.billingEntityId, emp1);
  assert.equal(f.billingEntityName, 'Empresa Uno SA de CV');
  assert.equal(f.legalName, 'Alfa Facturación SA de CV');
  assert.equal(String(f.invoiceCreatedAt).startsWith('2026-10-01'), true);
  assert.equal(f.cancelledAt, undefined);
  assert.equal(((await ep.lista.run({ dealId: d2 }, dueno)) as any).processes.every((x: any) => x.dealId === d2), true, 'con dealId solo salen las de ese deal');
});
await prueba('el detalle trae los campos de la factura, los proyectos de su deal y las empresas operadoras', async () => {
  const d = (await ep.detalle.run({ id: primera }, dueno)) as any;
  assert.equal(d.subtotal, 100000);
  assert.equal(d.clientPo, 'OC-77');
  assert.equal(d.cfdiUuid, UUID1.toUpperCase());
  assert.equal(d.billingEntityId, emp1);
  assert.equal(d.cancelledAt, undefined);
  assert.deepEqual(d.dealProjects.map((p: any) => p.projectCode), ['P-A', 'P-B', 'P-F']);
  assert.deepEqual(d.billingEntities.map((e: any) => e.name), ['Empresa Dos SA de CV', 'Empresa Uno SA de CV']);
  const ausente = (await ep.detalle.run({ id: '00000000-0000-0000-0000-000000000000' }, dueno)) as any;
  assert.deepEqual([ausente.found, ausente.dealProjects, ausente.billingEntities], [false, [], []]);
});

// ── Editar una factura ──────────────────────────────────────────────────────
await prueba('editar: el valor en la moneda del deal se guarda, sale en la lista y el detalle con la moneda del deal, y 0 lo borra', async () => {
  const pid = (await registrar({ dealId: d1, invoiceNumber: 'E-FX' })).collectionProcessId;
  await ep.guardar.run({ id: pid, dealSubtotal: 334800 }, dueno);
  assert.equal((await fila(pid)).deal_subtotal, 334800);
  const det = (await ep.detalle.run({ id: pid }, dueno)) as any;
  assert.deepEqual([det.dealSubtotal, det.dealCurrency], [334800, 'MXN']);
  assert.equal(((await ep.lista.run({ dealId: d1 }, dueno)) as any).processes.find((x: any) => x.id === pid).dealSubtotal, 334800);
  assert.ok((await bitacora(pid)).some((x: any) => x.comments?.includes('valor en la moneda del deal')));
  await ep.guardar.run({ id: pid, dealSubtotal: 0 }, dueno);
  assert.equal((await fila(pid)).deal_subtotal, null);
});
await prueba('editar: montos, OC, folio fiscal, empresa operadora y proyecto se guardan y la bitácora dice qué cambió', async () => {
  const pid = (await registrar({ dealId: d1, invoiceNumber: 'E-1' })).collectionProcessId;
  await ep.guardar.run({ id: pid, subtotal: 150000, collectionAmount: 174000, clientPo: 'OC-99', cfdiUuid: '9b2c1f0e-1111-4222-8333-444455556666', billingEntityId: emp2, projectCode: 'P-B' }, dueno);
  const f = await fila(pid);
  assert.deepEqual([f.subtotal, f.collection_amount, f.client_po, f.cfdi_uuid, f.billing_entity_id, f.project_code],
    [150000, 174000, 'OC-99', '9B2C1F0E-1111-4222-8333-444455556666', emp2, 'P-B']);
  const edit = (await bitacora(pid)).find((x: any) => x.action === 'Editado');
  for (const campo of ['monto sin IVA', 'monto con IVA', 'OC del cliente', 'folio fiscal', 'empresa operadora', 'proyecto']) assert.ok(edit.comments.includes(campo), `la bitácora debía decir «${campo}»: ${edit.comments}`);
});
await prueba('editar: vacío borra la OC, el folio fiscal, la empresa operadora y la etiqueta de proyecto; mandar lo mismo no cambia nada', async () => {
  const pid = (await registrar({ dealId: d1, projectCode: 'P-A', invoiceNumber: 'E-2', clientPo: 'OC-1', cfdiUuid: 'a1b2c3d4-0000-4000-8000-000000000001', billingEntityId: emp1 })).collectionProcessId;
  await ep.guardar.run({ id: pid, clientPo: 'OC-1', cfdiUuid: 'A1B2C3D4-0000-4000-8000-000000000001', billingEntityId: emp1, projectCode: 'P-A', subtotal: 100000 }, dueno);
  const igual = (await bitacora(pid)).find((x: any) => x.action === 'Editado');
  assert.ok(!igual || !igual.comments || !igual.comments.includes('Cambió'), 'lo que no cambió no se anota como cambio');
  await ep.guardar.run({ id: pid, clientPo: '', cfdiUuid: '', billingEntityId: '', projectCode: '' }, dueno);
  const f = await fila(pid);
  assert.deepEqual([f.client_po, f.cfdi_uuid, f.billing_entity_id, f.project_code], [null, null, null, null]);
});
await prueba('editar: el folio fiscal no se puede repetir, el proyecto tiene que ser del deal de la factura y la empresa operadora existir', async () => {
  const pid = (await registrar({ dealId: d1, invoiceNumber: 'E-3' })).collectionProcessId;
  await rechaza(() => ep.guardar.run({ id: pid, cfdiUuid: UUID1 }, dueno), 'Ya hay una factura con ese folio fiscal');
  await rechaza(() => ep.guardar.run({ id: pid, cfdiUuid: 'no-es-uuid' }, dueno), 'formato de un UUID');
  await rechaza(() => ep.guardar.run({ id: pid, projectCode: 'P-C' }, dueno), 'no es de este deal');
  await rechaza(() => ep.guardar.run({ id: pid, projectCode: 'NO-EXISTE' }, dueno), 'Proyecto no encontrado');
  await rechaza(() => ep.guardar.run({ id: pid, billingEntityId: '00000000-0000-0000-0000-000000000000' }, dueno), 'empresa operadora no existe');
  await rechaza(() => ep.guardar.run({ id: pid, subtotal: -1 }, dueno), 'no es un monto válido');
  assert.equal((await fila(pid)).cfdi_uuid, null, 'una edición rechazada no deja nada a medias');
});
await prueba('editar: cambiar el folio o la empresa no puede chocar con otra factura vigente; la propia factura no choca consigo misma', async () => {
  const a = (await registrar({ dealId: d1, invoiceNumber: 'DUP-1', billingEntityId: emp1 })).collectionProcessId;
  const b = (await registrar({ dealId: d1, invoiceNumber: 'DUP-2', billingEntityId: emp1 })).collectionProcessId;
  await rechaza(() => ep.guardar.run({ id: b, invoiceNumber: 'DUP-1' }, dueno), 'Ya hay una factura vigente con ese folio');
  await ep.guardar.run({ id: b, invoiceNumber: 'DUP-1', billingEntityId: emp2 }, dueno);
  await rechaza(() => ep.guardar.run({ id: b, billingEntityId: emp1 }, dueno), 'Ya hay una factura vigente con ese folio');
  await ep.guardar.run({ id: a, invoiceNumber: 'DUP-1', notes: 'solo una nota' }, dueno);
  assert.equal((await fila(a)).invoice_number, 'DUP-1');
});

await prueba('fecha de pago: un guardado cualquiera no pisa la que se puso a mano; se calcula sola solo si no había, si cambian la fecha de factura o los días de crédito, o si se pide vaciándola', async () => {
  const pid = (await registrar({ dealId: d1, invoiceNumber: 'FP-1' })).collectionProcessId; // 1 oct + 30 días = 31 oct
  const fecha = async () => (await fila(pid)).scheduled;
  assert.equal(await fecha(), '2026-10-31');
  await ep.guardar.run({ id: pid, scheduledPaymentDate: '2027-02-15' }, dueno);
  assert.equal(await fecha(), '2027-02-15');
  await ep.guardar.run({ id: pid, notes: 'una nota', invoiceNumber: 'FP-1', invoiceCreatedAt: '2026-10-01', creditDays: 30, subtotal: 100000 }, dueno);
  assert.equal(await fecha(), '2027-02-15', 'guardar una nota (con los mismos datos de factura) no pisa la fecha puesta a mano');
  await ep.guardar.run({ id: pid, creditDays: 60 }, dueno);
  assert.equal(await fecha(), '2026-11-30', 'cambiar los días de crédito la recalcula');
  await ep.guardar.run({ id: pid, scheduledPaymentDate: '2027-02-15' }, dueno);
  await ep.guardar.run({ id: pid, invoiceCreatedAt: '2026-10-10' }, dueno);
  assert.equal(await fecha(), '2026-12-09', 'cambiar la fecha de factura la recalcula');
  await ep.guardar.run({ id: pid, scheduledPaymentDate: '2027-02-15' }, dueno);
  await ep.guardar.run({ id: pid, scheduledPaymentDate: '' }, dueno);
  assert.equal(await fecha(), '2026-12-09', 'vaciarla pide que se calcule sola');
  const sinFecha = await id(`insert into collection_processes (project_code, deal_id, phase, status, currency, invoice_created_at, credit_days) values ('FP-2', $1, 'Factura creada', 'Al día', 'MXN', '2026-10-01', 15) returning id`, [d1]);
  await ep.guardar.run({ id: sinFecha, notes: 'completar' }, dueno);
  assert.equal((await fila(sinFecha)).scheduled, '2026-10-16', 'si no había fecha y ya hay factura y días, se calcula');
});

// ── Cancelar una factura ────────────────────────────────────────────────────
await prueba('cancelar: la factura sale de la lista (salvo que se pidan las canceladas), queda en la bitácora y se puede reactivar', async () => {
  const pid = (await registrar({ dealId: d1, invoiceNumber: 'C-1', billingEntityId: emp1 })).collectionProcessId;
  await ep.guardar.run({ id: pid, cancelled: true }, dueno);
  assert.notEqual((await fila(pid)).cancelled_at, null);
  const sin = ((await ep.lista.run({ dealId: d1 }, dueno)) as any).processes.map((x: any) => x.id);
  assert.ok(!sin.includes(pid), 'cancelada no sale en la lista de siempre');
  const con = ((await ep.lista.run({ dealId: d1, includeCancelled: true }, dueno)) as any).processes.find((x: any) => x.id === pid);
  assert.ok(con && con.cancelledAt, 'con includeCancelled sale marcada');
  assert.equal(((await ep.detalle.run({ id: pid }, dueno)) as any).cancelledAt !== undefined, true);
  await ep.guardar.run({ id: pid, cancelled: true }, dueno); // otra vez: no hace nada nuevo
  await ep.guardar.run({ id: pid, cancelled: false }, dueno);
  assert.equal((await fila(pid)).cancelled_at, null);
  assert.ok(((await ep.lista.run({ dealId: d1 }, dueno)) as any).processes.some((x: any) => x.id === pid), 'reactivada vuelve a la lista');
  const acciones = (await bitacora(pid)).map((x: any) => x.action);
  assert.equal(acciones.filter((a: string) => a === 'Cancelada').length, 1);
  assert.equal(acciones.filter((a: string) => a === 'Reactivada').length, 1);
  assert.ok(!acciones.includes('Editado'), 'cancelar y reactivar no se anotan además como «Editado»');
});
await prueba('cancelar: el folio de una factura cancelada queda libre; reactivarla falla si otra vigente ya lo usa', async () => {
  const vieja = (await registrar({ dealId: d1, invoiceNumber: 'REU-1', billingEntityId: emp1 })).collectionProcessId;
  await ep.guardar.run({ id: vieja, cancelled: true }, dueno);
  const nueva = (await registrar({ dealId: d1, invoiceNumber: 'REU-1', billingEntityId: emp1 })).collectionProcessId;
  assert.ok(nueva);
  await rechaza(() => ep.guardar.run({ id: vieja, cancelled: false }, dueno), 'Ya hay una factura vigente con ese folio');
  assert.notEqual((await fila(vieja)).cancelled_at, null, 'sigue cancelada');
});
await prueba('cancelar: solo Owner o Finanzas', async () => {
  const pid = (await registrar({ dealId: d1, invoiceNumber: 'C-9' })).collectionProcessId;
  await rechaza(() => ep.guardar.run({ id: pid, cancelled: true }, otro), 'No tienes permisos');
});

// ── Lo que sale de las pantallas, de punta a punta ──────────────────────────
await prueba('de punta a punta: los deals y las facturas que mandan los endpoints alimentan la lógica por deal sin adaptaciones', async () => {
  const cobrada = (await registrar({ dealId: d5, invoiceNumber: 'PP-1', subtotal: 20000, total: 23200 })).collectionProcessId;
  await ep.guardar.run({ id: cobrada, phase: 'Pagada' }, dueno);
  await registrar({ dealId: d5, invoiceNumber: 'PP-2', subtotal: 10000, total: 11600, invoiceDate: '2026-08-01', creditDays: 30 });
  const deals = ((await ep.deals.run({}, dueno)) as any).deals;
  const procesos = ((await ep.lista.run({}, dueno)) as any).processes;
  const hoy = new Date().toISOString().split('T')[0];
  const cinco = D.agruparPorDeal(deals, procesos, hoy).find(r => r.deal.id === d5)!;
  assert.equal(cinco.deal.price, 60000);
  assert.equal(cinco.facturas, 2);
  assert.equal(cinco.facturado, 30000);
  assert.equal(cinco.cobrado, 20000);
  assert.equal(cinco.porCobrar, 10000);
  assert.equal(cinco.atrasado, 10000, 'su fecha de pago (1 sep) ya pasó');
  assert.equal(cinco.porFacturar, 30000);
  const dosCuatro = D.agruparPorDeal(deals, procesos, hoy);
  assert.ok(!dosCuatro.some(r => r.deal.id === d4), 'un deal perdido sin facturas no está en la lista');
});
await prueba('un deal fuera de la lista (de antes de 2026 o no ganado) entra en cuanto tiene una factura vigente, y sale si todas se cancelan', async () => {
  const antes = ((await ep.deals.run({}, dueno)) as any).deals.map((x: any) => x.id);
  assert.ok(!antes.includes(d3) && !antes.includes(d6));
  const f3 = (await registrar({ dealId: d3, invoiceNumber: 'OLD-1' })).collectionProcessId;
  const f6 = (await registrar({ dealId: d6, invoiceNumber: 'OLD-2' })).collectionProcessId;
  const con = ((await ep.deals.run({}, dueno)) as any).deals.map((x: any) => x.id);
  assert.ok(con.includes(d3) && con.includes(d6));
  await ep.guardar.run({ id: f3, cancelled: true }, dueno);
  await ep.guardar.run({ id: f6, cancelled: true }, dueno);
  const despues = ((await ep.deals.run({}, dueno)) as any).deals.map((x: any) => x.id);
  assert.ok(!despues.includes(d3) && !despues.includes(d6));
});

await prueba('la ficha del cliente suma como «por cobrar» solo facturas vigentes, ya emitidas y sin pagar', async () => {
  const clienteC = await id(`insert into clients (name) values ('Cliente Gamma') returning id`);
  const dealC = await id(`insert into deals (deal_name, phase, approval_date, client_price, currency, client, client_id) values ('Deal Gamma', 'Ganado', '2026-04-01', 90000, 'MXN 🇲🇽', 'Cliente Gamma', $1) returning id`, [clienteC]);
  const viva = (await registrar({ dealId: dealC, invoiceNumber: 'G-1', subtotal: 10000, total: 11600 })).collectionProcessId;
  const cancelada = (await registrar({ dealId: dealC, invoiceNumber: 'G-2', subtotal: 20000, total: 23200 })).collectionProcessId;
  const pagada = (await registrar({ dealId: dealC, invoiceNumber: 'G-3', subtotal: 30000, total: 34800 })).collectionProcessId;
  await id(`insert into collection_processes (project_code, deal_id, client_id, phase, status, currency, collection_amount) values ('G-HEREDADO', $1, $2, 'Por iniciar', 'Al día', 'MXN', 90000) returning id`, [dealC, clienteC]);
  await ep.guardar.run({ id: cancelada, cancelled: true }, dueno);
  await ep.guardar.run({ id: pagada, phase: 'Pagada' }, dueno);
  const ficha = (await ep.ficha.run({ clientId: clienteC }, dueno)) as any;
  assert.deepEqual(ficha.stats.pending, [{ currency: 'MXN', processes: 1, amount: 11600 }], 'ni la cancelada, ni la pagada, ni el proceso que aún no se factura');
  assert.ok(viva);
});

// ── El script que agrega las columnas ───────────────────────────────────────
await prueba('script de columnas: agrega las 5 columnas y los índices a una tabla que no las tiene, y se puede correr dos veces', async () => {
  const script = fs.readFileSync(new URL('./add-facturas-por-deal-columns.ts', import.meta.url), 'utf8');
  const sentencias = [...script.matchAll(/pool\.query\(`([\s\S]*?)`\)/g)].map(m => m[1]);
  assert.equal(sentencias.length, 3);
  const nuevas = ['subtotal', 'client_po', 'cfdi_uuid', 'billing_entity_id', 'cancelled_at'];
  const copia = await PGlite.create({ parsers: { [DATE_OID]: parseDate, [TIMESTAMPTZ_OID]: parseTimestamptz, [NUMERIC_OID]: parseNumeric } });
  await copia.exec(esquema);
  // La tabla «de antes»: sin las columnas nuevas (al quitarlas se van también sus índices).
  await copia.exec(`alter table collection_processes ${nuevas.map(c => `drop column ${c}`).join(', ')}`);
  await copia.exec(`drop index if exists collection_processes_deal_id_idx`);
  const columnas = async () => (await copia.query<any>(`select column_name, data_type from information_schema.columns where table_name = 'collection_processes' and column_name = any($1::text[]) order by column_name`, [nuevas])).rows;
  assert.equal((await columnas()).length, 0);
  for (let vez = 0; vez < 2; vez++) for (const sql of sentencias) await copia.exec(sql);
  assert.deepEqual((await columnas()).map(c => [c.column_name, c.data_type]), [
    ['billing_entity_id', 'uuid'], ['cancelled_at', 'timestamp with time zone'], ['cfdi_uuid', 'text'], ['client_po', 'text'], ['subtotal', 'numeric'],
  ]);
  const indices = (await copia.query<any>(`select indexname from pg_indexes where tablename = 'collection_processes'`)).rows.map(r => r.indexname);
  assert.ok(indices.includes('collection_processes_cfdi_uuid_uniq') && indices.includes('collection_processes_deal_id_idx'));
  // El índice único: el mismo folio fiscal no se repite (sin importar mayúsculas), pero varias facturas sin folio fiscal sí pueden convivir.
  await copia.exec(`insert into collection_processes (project_code, cfdi_uuid) values ('X-1', 'AAAAAAAA-0000-4000-8000-000000000001'), ('X-2', null), ('X-3', ''), ('X-4', null)`);
  await assert.rejects(() => copia.exec(`insert into collection_processes (project_code, cfdi_uuid) values ('X-5', 'aaaaaaaa-0000-4000-8000-000000000001')`));
  // El script posterior (valor en la moneda del deal), también dos veces.
  const otro = fs.readFileSync(new URL('./add-cobranza-valor-en-deal.ts', import.meta.url), 'utf8');
  await copia.exec('alter table collection_processes drop column deal_subtotal');
  for (let vez = 0; vez < 2; vez++) for (const m of otro.matchAll(/pool\.query\(`([\s\S]*?)`\)/g)) await copia.exec(m[1]);
  // Y las columnas que dejan los scripts son las mismas que describe schema.sql (generado por generate.py).
  const deEsquema = (await pg.query<any>(`select column_name from information_schema.columns where table_name = 'collection_processes' order by column_name`)).rows.map(r => r.column_name);
  const deCopia = (await copia.query<any>(`select column_name from information_schema.columns where table_name = 'collection_processes' order by column_name`)).rows.map(r => r.column_name);
  assert.deepEqual(deCopia, deEsquema);
  await copia.close();
});

console.log(`\n${n - fallas}/${n} pruebas pasan`);
process.exit(fallas ? 1 : 0);
