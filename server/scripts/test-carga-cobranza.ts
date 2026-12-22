// Pruebas de la carga única de facturas del seguimiento comercial a Cobranza (src/serverUtils/cobranza/carga.ts): el plan de solo lectura (qué se carga, qué se salta y qué está mal, sin escribir
// nada), las razones sociales, cada pieza de escritura en UNA transacción (si algo falla no queda nada a medias), que se puede correr dos veces sin duplicar, la verificación contra el plan, el
// borrado de los procesos heredados (con respaldo y a prueba de que alguien los haya llenado en medio) y el SQL para deshacer que trae el encabezado. Contra una base en memoria (PGlite) con el
// esquema real; todo con datos inventados (clientes «Alfa» y «Beta», operadoras de mentira, folios y RFC de ejemplo).
// uso: node server/node_modules/.bin/tsx server/scripts/test-carga-cobranza.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { DATE_OID, NUMERIC_OID, TIMESTAMPTZ_OID, parseDate, parseNumeric, parseTimestamptz } from '../compat/datetimeParsers';
// La bitácora con la misma regla que la base real: un movimiento que la base no acepta debe fallar aquí también.
import { reglaDeAccionesSql } from '../../src/lib/cobranza/bitacora';

process.env.STRICT_OUTPUT = 'true';

const C = await import('../../src/serverUtils/cobranza/carga');
type Archivo = import('../../src/serverUtils/cobranza/carga').ArchivoCarga;
type Factura = import('../../src/serverUtils/cobranza/carga').FacturaCarga;
type Plan = import('../../src/serverUtils/cobranza/carga').PlanCarga;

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

// ── Base en memoria, con la posibilidad de hacer fallar el guardado de una factura ──
const pg = await PGlite.create({ parsers: { [DATE_OID]: parseDate, [TIMESTAMPTZ_OID]: parseTimestamptz, [NUMERIC_OID]: parseNumeric } });
let fallarEnFolio: string | null = null;
const q = async (sql: string, params?: unknown[]) => {
  if (fallarEnFolio && /^\s*insert into collection_processes/.test(sql) && (params ?? []).includes(fallarEnFolio)) throw new Error('falla simulada al guardar la factura');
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
const id = async (sql: string, params: unknown[] = []) => (await pg.query<{ id: string }>(sql, params as any)).rows[0].id;
const todas = async (sql: string, params: unknown[] = []) => (await pg.query<any>(sql, params as any)).rows;
const cuenta = async (tabla: string) => Number((await pg.query<any>(`select count(*) as n from ${tabla}`)).rows[0].n);

const clienteA = await id(`insert into clients (name) values ('Cliente Alfa') returning id`);
const clienteB = await id(`insert into clients (name) values ('Cliente Beta') returning id`);
await id(`insert into client_entities (client_id, legal_name, rfc, requires_portal) values ($1, 'Alfa Facturación SA de CV', 'AFA010101AB1', true) returning id`, [clienteA]);
const opUno = await id(`insert into billing_entities (company_name, rfc) values ('Operadora Uno SA de CV', 'OPU010101AB1') returning id`);
const opDos = await id(`insert into billing_entities (company_name, rfc) values ('Operadora Dos SA de CV', 'OPD020202AB2') returning id`);
const dealA = await id(`insert into deals (deal_name, phase, client, client_id, client_price, currency) values ('Deal Alfa', 'Ganado', 'Cliente Alfa', $1, 100000, 'MXN 🇲🇽') returning id`, [clienteA]);
const dealB = await id(`insert into deals (deal_name, phase, client, client_id, client_price, currency) values ('Deal Beta', 'Ganado', 'Cliente Beta', $1, 50000, 'USD 🇺🇸') returning id`, [clienteB]);
const dealSin = await id(`insert into deals (deal_name, phase, client_price, currency) values ('Deal sin cliente', 'Ganado', null, 'MXN 🇲🇽') returning id`);

// Facturas que ya estaban (capturadas a mano): una vigente con folio, una con folio fiscal, y una cancelada (su folio queda libre).
await pg.query(`insert into collection_processes (deal_id, invoice_number, billing_entity_id, phase, currency, collection_amount) values ($1, 'M-1', $2, 'Factura enviada', 'MXN', 1000)`, [dealA, opUno]);
await pg.query(`insert into collection_processes (deal_id, invoice_number, billing_entity_id, cfdi_uuid, phase, currency, collection_amount) values ($1, 'Z-9', $2, 'CCCCCCCC-0000-4000-8000-000000000009', 'Factura enviada', 'MXN', 2000)`, [dealA, opDos]);
await pg.query(`insert into collection_processes (deal_id, invoice_number, billing_entity_id, phase, currency, collection_amount, cancelled_at) values ($1, 'C-1', $2, 'Factura enviada', 'MXN', 3000, now())`, [dealA, opUno]);
// Procesos heredados de la época de Zite: tres vacíos (con el folio como texto vacío, como los trajo Zite), uno con historial y uno que ya trae folio.
const vacio = (n: number) => id(`insert into collection_processes (deal_id, client, currency, quoted_amount, phase, invoice_number, status) values ($1, 'Cliente Alfa', 'MXN', 100000, 'Por iniciar', '', 'Al día') returning id`, [dealA]);
const [h1, h2, h3] = [await vacio(1), await vacio(2), await vacio(3)];
const h4 = await vacio(4);
await pg.query(`insert into collection_audit_log (collection_process_id, action, user_name) values ($1, 'Editado', 'Alguien')`, [h4]);
const h5 = await id(`insert into collection_processes (deal_id, client, currency, phase, invoice_number) values ($1, 'Cliente Alfa', 'MXN', 'Por iniciar', 'H-5') returning id`, [dealA]);
const fantasma = '11111111-2222-4333-8444-555555555555';

// ── El archivo de carga (lo que Sergio aprobó, pero inventado) ──
const UUID = (k: number) => `a${String(k).padStart(7, '0')}-1111-4111-8111-${String(k).padStart(12, '0')}`;
const fc = (extra: Partial<Factura>): Factura => ({
  ref: 'x', grupo: 'cobradas', dealId: dealA, operadora: 'UNO', folio: null, uuid: null, moneda: 'MXN', subtotal: 100, total: 116, oc: null, fechaFactura: '2026-08-01', fechaPrevista: null,
  fechaPago: null, diasCredito: null, razonSocial: null, cobrada: false, notas: '', ...extra,
});
const buenas: Factura[] = [
  fc({ ref: 'r1', grupo: 'cobradas', folio: 'A-1', uuid: UUID(1).toLowerCase(), subtotal: 100000, total: 116000, oc: ' OC-1 ', fechaFactura: '2026-08-01', fechaPrevista: '2026-09-15', fechaPago: '2026-09-10', diasCredito: 45, razonSocial: 'alfa-1', cobrada: true, notas: ' Cobrada por transferencia ' }),
  fc({ ref: 'r2', grupo: 'por-cobrar', operadora: 'DOS', folio: 'A-2', subtotal: 50000, total: 58000, fechaFactura: '2026-10-01', fechaPrevista: '2026-11-15', diasCredito: 45, razonSocial: 'alfa-2' }),
  fc({ ref: 'r3', grupo: 'A1', dealId: dealB, folio: 'B-1', uuid: UUID(3), moneda: 'USD', subtotal: 1000, total: 1160, fechaFactura: '2026-07-01', fechaPago: '2026-08-05', razonSocial: 'beta-1', cobrada: true }),
  fc({ ref: 'r4', grupo: 'deal-indicado', dealId: dealSin, operadora: '', folio: null, subtotal: null, total: 5800, clienteTexto: ' Cliente Alfa ', fechaFactura: '2026-09-01' }),
  fc({ ref: 'r5', grupo: 'historicas', folio: 'A-0', uuid: UUID(5), subtotal: 20000, total: 23200, fechaFactura: '2026-02-01', fechaPago: '2026-03-01', cobrada: true }),
  fc({ ref: 'r8', grupo: 'cobradas', folio: 'C-1', subtotal: 3000, total: 3480, fechaFactura: '2026-08-10', fechaPago: '2026-09-01', cobrada: true }),
  // No se cargan: grupos que se retienen a propósito (el archivo dice por qué) y facturas que ya estaban.
  fc({ ref: 'r6', grupo: 'espera', motivo: 'Espera la respuesta de Sergio', folio: 'E-1' }),
  fc({ ref: 'r7', grupo: 'sin-deal', dealId: null, motivo: 'Todavía no se sabe el deal', folio: 'E-2' }),
  fc({ ref: 's1', grupo: 'cobradas', folio: ' m-1 ', fechaPago: '2026-09-01', cobrada: true }),
  fc({ ref: 's2', grupo: 'cobradas', operadora: 'DOS', folio: 'N-9', uuid: 'cccccccc-0000-4000-8000-000000000009', fechaPago: '2026-09-01', cobrada: true }),
];
const razones = [
  { clave: 'alfa-1', legalName: 'Alfa Facturación SA de CV', rfc: 'afa010101ab1', clienteHub: 'Cliente Alfa' },
  { clave: 'alfa-2', legalName: ' Alfa Servicios SA de CV ', rfc: 'ASE020202AB2', taxRegime: '601', paymentMethod: 'PPD', paymentForm: '99', creditDays: 30, clienteHub: 'cliente alfa' },
  { clave: 'beta-1', legalName: 'Beta Comercial SA de CV', rfc: 'BCO030303AB3', clienteHub: 'Cliente Beta' },
];
const archivoBueno: Archivo = { operadoras: { UNO: 'opu010101ab1', DOS: 'OPD020202AB2' }, razonesSociales: razones, facturas: buenas, borrar: [{ id: h1 }, { id: h2 }, { id: h3 }, { id: fantasma }] };
const errores: Factura[] = [
  fc({ ref: 'e1', dealId: null, folio: 'X-1' }),
  fc({ ref: 'e2', folio: 'X-2', uuid: 'no-es-un-uuid' }),
  fc({ ref: 'e3', grupo: 'por-cobrar', folio: 'X-3', moneda: 'XXX' }),
  fc({ ref: 'e4', folio: 'X-4', cobrada: true, fechaPago: null }),
  fc({ ref: 'e5', grupo: 'por-cobrar', folio: 'X-5', razonSocial: 'beta-2' }),
  fc({ ref: 'e6', folio: 'a-1' }),
  fc({ ref: 'e7', folio: 'X-7', operadora: 'NOEXISTE' }),
  fc({ ref: 'e8', grupo: 'por-cobrar', folio: 'X-8', total: 0 }),
  fc({ ref: 'e9', folio: 'X-9', dealId: fantasma }),
  fc({ ref: 'e10', folio: 'X-10', razonSocial: 'no-esta' }),
  fc({ ref: 'e11', grupo: 'por-cobrar', folio: 'X-11', fechaFactura: '' }),
  fc({ ref: 'e12', folio: 'X-12', uuid: UUID(1) }),
  fc({ ref: 'e13', grupo: 'por-cobrar', folio: 'X-13', cobrada: false, fechaPago: '2026-09-01' }),
  fc({ ref: 'e14', folio: 'X-14', razonSocial: 'mala' }),
];
const archivoConErrores: Archivo = {
  ...archivoBueno,
  razonesSociales: [...razones,
    { clave: 'mala', legalName: 'Sin cliente SA', rfc: 'SCL040404AB4', clienteHub: 'Cliente Que No Existe' },
    { clave: 'beta-2', legalName: 'Beta Servicios SA de CV', rfc: 'BSE060606AB6', clienteHub: 'Cliente Beta' },   // buena, de otro cliente que el de Deal Alfa
    { clave: 'pago-raro', legalName: 'Pago Raro SA', rfc: 'PRA050505AB5', paymentMethod: 'XXX', clienteHub: 'Cliente Alfa' },
    { clave: 'repetida', legalName: 'Beta Comercial otra vez SA', rfc: 'BCO030303AB3', clienteHub: 'Cliente Beta' }],
  facturas: [...buenas, ...errores],
  borrar: [{ id: h1 }, { id: h2 }, { id: h3 }, { id: h4 }, { id: h5 }, { id: fantasma }],
};
const por = (plan: Plan, ref: string) => plan.facturas.find(f => f.ref === ref)!;
const cargadasPorLaCarga = () => cuenta(`collection_audit_log where user_name = '${C.QUIEN_CARGA}' and action = 'Creado'`);

// ── Plan de solo lectura ────────────────────────────────────────────────────
const conteoAntes = { procesos: await cuenta('collection_processes'), entidades: await cuenta('client_entities'), bitacora: await cuenta('collection_audit_log') };
const planErrores = await C.planearCarga(archivoConErrores);

await prueba('plan: solo lee; no escribe nada en la base', async () => {
  assert.deepEqual({ procesos: await cuenta('collection_processes'), entidades: await cuenta('client_entities'), bitacora: await cuenta('collection_audit_log') }, conteoAntes);
});
await prueba('plan: razones sociales: la que ya existe (el RFC se compara sin importar mayúsculas), las que se crean (el cliente se encuentra sin importar mayúsculas) y las que traen problemas', () => {
  const r = (clave: string) => planErrores.razonesSociales.find(x => x.clave === clave)!;
  assert.equal(r('alfa-1').accion, 'existe');
  assert.ok(r('alfa-1').entidadId);
  assert.equal(r('alfa-2').accion, 'crear');
  assert.equal(r('alfa-2').clienteId, clienteA);
  assert.equal(r('beta-1').accion, 'error', 'el RFC está repetido en el archivo para ese cliente: ninguna de las dos se carga');
  assert.equal(r('repetida').accion, 'error');
  assert.match(r('beta-1').motivo!, /dos razones sociales con el mismo RFC/);
  assert.match(r('mala').motivo!, /No existe el cliente «Cliente Que No Existe»/);
  assert.match(r('pago-raro').motivo!, /PUE o PPD/);
});
await prueba('plan: facturas buenas por cargar (cobradas, por cobrar, A1, deal indicado, históricas y la de un folio cancelado) y las que se saltan, con su motivo', () => {
  for (const ref of ['r1', 'r2', 'r4', 'r5', 'r8']) assert.equal(por(planErrores, ref).accion, 'cargar', ref);
  assert.equal(por(planErrores, 'r3').accion, 'error', 'r3 trae la razón social beta-1, que en este archivo quedó con problemas');
  assert.equal(por(planErrores, 'r6').accion, 'saltar');
  assert.equal(por(planErrores, 'r6').motivo, 'Espera la respuesta de Sergio');
  assert.equal(por(planErrores, 'r7').accion, 'saltar');
  assert.equal(por(planErrores, 's1').accion, 'saltar');
  assert.match(por(planErrores, 's1').motivo!, /ese folio y esa empresa operadora/);
  assert.equal(por(planErrores, 's2').accion, 'saltar');
  assert.match(por(planErrores, 's2').motivo!, /ese folio fiscal/);
  assert.equal(por(planErrores, 'r8').accion, 'cargar', 'el folio de una factura cancelada queda libre');
});
await prueba('plan: cada problema de una factura se dice en claro y se queda sin cargar', () => {
  const motivo = (ref: string) => { const f = por(planErrores, ref); assert.equal(f.accion, 'error', ref); return f.motivo!; };
  assert.match(motivo('e1'), /Falta el deal/);
  assert.match(motivo('e2'), /formato de UUID/);
  assert.match(motivo('e3'), /Moneda no válida: XXX/);
  assert.match(motivo('e4'), /necesita su fecha de cobro/);
  assert.match(motivo('e5'), /es de otro cliente \(Cliente Beta\), no de Cliente Alfa/);
  assert.match(motivo('e6'), /folio a-1 está repetido en el archivo/);
  assert.match(motivo('e7'), /No se encontró la empresa operadora «NOEXISTE»/);
  assert.match(motivo('e8'), /mayor a cero/);
  assert.match(motivo('e9'), /deal ya no existe/);
  assert.match(motivo('e10'), /«no-esta» no viene en el archivo/);
  assert.match(motivo('e11'), /fecha de la factura/);
  assert.match(motivo('e12'), /folio fiscal está repetido en el archivo/);
  assert.match(motivo('e13'), /por cobrar no puede traer fecha de cobro/);
  assert.match(motivo('e14'), /tiene un problema/);
  for (const e of errores) assert.equal(por(planErrores, e.ref).fila, undefined, `${e.ref} no trae fila para guardar`);
});
await prueba('plan: lo que se guardaría de cada factura (el cliente es el del deal; si el deal no trae cliente, el del archivo; montos redondeados; folio fiscal en mayúsculas)', () => {
  const f = por(planErrores, 'r1').fila!;
  assert.deepEqual(f, {
    deal_id: dealA, client: 'Cliente Alfa', client_id: clienteA, billing_entity_id: opUno, currency: 'MXN', quoted_amount: 100000, subtotal: 100000, collection_amount: 116000,
    client_po: 'OC-1', cfdi_uuid: UUID(1).toUpperCase(), phase: 'Pagada', status: 'Pagado', invoice_number: 'A-1', invoice_date: '2026-08-01', scheduled_payment_date: '2026-09-15',
    paid_at: '2026-09-10', credit_days: 45, notes: 'Cobrada por transferencia',
  });
  const porCobrar = por(planErrores, 'r2').fila!;
  assert.equal(porCobrar.phase, 'Factura enviada');
  assert.equal(porCobrar.status, 'Al día');
  assert.equal(porCobrar.paid_at, null);
  assert.equal(porCobrar.billing_entity_id, opDos);
  const sinCliente = por(planErrores, 'r4').fila!;
  assert.equal(sinCliente.client, 'Cliente Alfa', 'el nombre del archivo, ya sin espacios de más');
  assert.equal(sinCliente.client_id, null);
  assert.equal(sinCliente.billing_entity_id, null, 'una factura sin empresa operadora se carga sin ella');
  assert.equal(sinCliente.subtotal, null);
  assert.equal(sinCliente.invoice_number, null);
});
await prueba('plan: los procesos heredados vacíos se pueden borrar; con historial o con folio no; los que ya no existen se saltan', () => {
  const h = (id: string) => planErrores.heredados.find(x => x.id === id)!;
  assert.deepEqual([h(h1).accion, h(h2).accion, h(h3).accion], ['borrar', 'borrar', 'borrar']);
  assert.equal(h(h4).accion, 'error');
  assert.match(h(h4).motivo!, /historial o documentos/);
  assert.equal(h(h5).accion, 'error');
  assert.match(h(h5).motivo!, /Ya trae factura/);
  assert.equal(h(fantasma).accion, 'saltar');
  assert.equal(h(fantasma).motivo, 'Ya no existe.');
});
await prueba('plan: un archivo sin «operadoras» (o con un RFC que no está en el Hub) no encuentra la empresa y lo dice', async () => {
  const sin = await C.planearCarga({ ...archivoBueno, operadoras: undefined });
  assert.equal(por(sin, 'r1').accion, 'error');
  assert.match(por(sin, 'r1').motivo!, /«operadoras» en el archivo de carga/);
  assert.equal(por(sin, 'r4').accion, 'cargar', 'una factura sin operadora no la necesita');
  const otraEmpresa = await C.planearCarga({ ...archivoBueno, operadoras: { UNO: 'XXX999999XX9', DOS: 'OPD020202AB2' } });
  assert.equal(por(otraEmpresa, 'r1').accion, 'error');
});

// ── Escribir: razones sociales ──────────────────────────────────────────────
const planBueno = await C.planearCarga(archivoBueno);
await prueba('razones sociales: crea solo las que faltan, con sus datos limpios y sin exigir nada de más; y se puede volver a correr sin duplicar', async () => {
  const creadas = await C.aplicarRazonesSociales(planBueno, archivoBueno);
  assert.deepEqual(creadas.map(c => c.clave).sort(), ['alfa-2', 'beta-1']);
  const alfa2 = (await todas(`select * from client_entities where rfc = 'ASE020202AB2'`))[0];
  assert.equal(alfa2.legal_name, 'Alfa Servicios SA de CV');
  assert.equal(alfa2.client_id, clienteA);
  assert.equal(alfa2.payment_method, 'PPD');
  assert.equal(alfa2.credit_days, 30);
  assert.deepEqual([alfa2.requires_po, alfa2.requires_portal, alfa2.requires_gr, alfa2.requires_proforma], [false, false, false, false]);
  assert.equal(await cuenta('client_entities'), 3);
  const otraVez = await C.planearCarga(archivoBueno);
  assert.deepEqual(otraVez.razonesSociales.map(r => r.accion), ['existe', 'existe', 'existe']);
  assert.deepEqual(await C.aplicarRazonesSociales(otraVez, archivoBueno), []);
  assert.equal(await cuenta('client_entities'), 3);
});

// ── Escribir: facturas ──────────────────────────────────────────────────────
const GRUPOS = [...C.GRUPOS_CARGABLES];
await prueba('facturas: los grupos que se pueden cargar son estos; los demás (espera, sin deal, sin monto, fuera) no, ni pidiéndolo', async () => {
  assert.deepEqual(GRUPOS, ['cobradas', 'por-cobrar', 'A1', 'deal-indicado', 'historicas']);
  const plan = await C.planearCarga(archivoBueno);
  await rechaza(() => C.aplicarFacturas(plan, ['espera' as any]), 'no se puede cargar');
  await rechaza(() => C.aplicarFacturas(plan, ['sin-deal' as any]), 'no se puede cargar');
});
await prueba('facturas: si el grupo pedido trae facturas con problemas no se carga nada (aunque otras estén bien); los grupos sin problemas sí se pueden cargar solos', async () => {
  const plan = await C.planearCarga(archivoConErrores);
  const antes = await cuenta('collection_processes');
  await rechaza(() => C.aplicarFacturas(plan, ['cobradas']), 'Hay facturas con problemas en esos grupos');
  await rechaza(() => C.aplicarFacturas(plan, ['cobradas', 'historicas']), 'Hay facturas con problemas en esos grupos');
  assert.equal(await cuenta('collection_processes'), antes);
});
await prueba('facturas: todo en una sola transacción; si una falla a medias no queda ninguna de las anteriores', async () => {
  const plan = await C.planearCarga(archivoBueno);
  const antes = { procesos: await cuenta('collection_processes'), cargadas: await cargadasPorLaCarga() };
  fallarEnFolio = 'A-2';   // r1 ya se habría guardado cuando falla r2
  try {
    await rechaza(() => C.aplicarFacturas(plan, GRUPOS), 'falla simulada');
  } finally {
    fallarEnFolio = null;
  }
  assert.deepEqual({ procesos: await cuenta('collection_processes'), cargadas: await cargadasPorLaCarga() }, antes);
});
let creadas: Array<{ ref: string; id: string }> = [];
await prueba('facturas: carga lo planeado, con la marca de la carga en su bitácora, los pasos de su razón social y TODOS los datos como los decía el plan', async () => {
  const plan = await C.planearCarga(archivoBueno);
  creadas = await C.aplicarFacturas(plan, GRUPOS);
  assert.deepEqual(creadas.map(c => c.ref).sort(), ['r1', 'r2', 'r3', 'r4', 'r5', 'r8']);
  const fila = async (ref: string) => (await todas(
    `select p.*, (p.invoice_created_at at time zone 'UTC')::date::text as fecha, p.paid_at::text as cobro, p.scheduled_payment_date::text as prevista from collection_processes p where p.id = $1`,
    [creadas.find(c => c.ref === ref)!.id]))[0];
  const r1 = await fila('r1');
  assert.equal(r1.invoice_number, 'A-1');
  assert.equal(r1.cfdi_uuid, UUID(1).toUpperCase());
  assert.equal(r1.phase, 'Pagada');
  assert.equal(r1.status, 'Pagado');
  assert.equal(r1.fecha, '2026-08-01');
  assert.equal(r1.cobro, '2026-09-10');
  assert.equal(r1.prevista, '2026-09-15');
  assert.equal(r1.deal_id, dealA);
  assert.equal(r1.billing_entity_id, opUno);
  assert.equal(r1.credit_days, 45);
  assert.equal(r1.client_po, 'OC-1');
  assert.equal(r1.notes, 'Cobrada por transferencia');
  assert.equal(r1.cancelled_at, null);
  assert.ok(JSON.parse(r1.applicable_phases).includes('Subida al portal'), 'la razón social de Alfa pide portal: sus pasos incluyen «Subida al portal»');
  assert.ok(!JSON.parse((await fila('r2')).applicable_phases).includes('Subida al portal'), 'la otra razón social no lo pide');
  assert.equal((await fila('r4')).applicable_phases, null, 'sin razón social, todos los pasos');
  assert.equal((await fila('r3')).currency, 'USD');
  const r5 = await fila('r5');
  assert.equal(r5.phase, 'Pagada');
  assert.equal(r5.prevista, null);
  const marca = await todas(`select action, user_email, user_name, comments from collection_audit_log where collection_process_id = $1`, [r1.id]);
  assert.equal(marca.length, 1);
  assert.equal(marca[0].action, 'Creado');
  assert.equal(marca[0].user_name, C.QUIEN_CARGA);
  assert.equal(marca[0].user_email, null);
  assert.ok(marca[0].comments.startsWith('[r1] Factura A-1 cargada'), marca[0].comments);
  assert.equal(await cargadasPorLaCarga(), 6);
});
await prueba('facturas: se puede volver a correr: todo lo ya cargado se salta (por la marca de su bitácora) y no se duplica nada', async () => {
  const plan = await C.planearCarga(archivoBueno);
  for (const ref of ['r1', 'r2', 'r3', 'r4', 'r5', 'r8']) {
    assert.equal(por(plan, ref).accion, 'saltar', ref);
    assert.match(por(plan, ref).motivo!, /Ya está cargada/);
  }
  const antes = await cuenta('collection_processes');
  assert.deepEqual(await C.aplicarFacturas(plan, GRUPOS), []);
  assert.equal(await cuenta('collection_processes'), antes);
});
await prueba('facturas: sin la marca, lo ya cargado se reconoce por su folio fiscal o por su folio y empresa operadora (una factura capturada a mano no se duplica)', async () => {
  await pg.query(`delete from collection_audit_log where user_name = $1`, [C.QUIEN_CARGA]);   // como si la marca se hubiera perdido
  const plan = await C.planearCarga(archivoBueno);
  assert.match(por(plan, 'r1').motivo!, /folio fiscal/);
  assert.match(por(plan, 'r2').motivo!, /ese folio y esa empresa operadora/);
  assert.match(por(plan, 'r8').motivo!, /ese folio y esa empresa operadora/);
  assert.equal(por(plan, 'r4').accion, 'cargar', 'sin folio ni folio fiscal no hay con qué reconocerla: se vuelve a cargar (por eso la marca importa)');
  // Se vuelve a poner la marca de lo cargado para seguir.
  for (const c of creadas) await pg.query(`insert into collection_audit_log (collection_process_id, action, user_name, comments) values ($1, 'Creado', $2, $3)`, [c.id, C.QUIEN_CARGA, `[${c.ref}] Factura cargada.`]);
  assert.equal(await cargadasPorLaCarga(), 6);
});

// ── Verificar ───────────────────────────────────────────────────────────────
await prueba('verificar: lo cargado queda igual que el plan; si alguien cambia un monto o falta una factura, lo dice', async () => {
  const plan = await C.planearCarga(archivoBueno);
  // El plan de antes de cargar (para comparar campo por campo) es el de las filas de `planErrores` de las facturas buenas.
  const conFilas: Plan = { ...plan, facturas: plan.facturas.map(f => (planErrores.facturas.find(x => x.ref === f.ref && x.fila) ? { ...f, accion: 'cargar' as const, fila: planErrores.facturas.find(x => x.ref === f.ref)!.fila } : f)) };
  const sinR3: Plan = { ...conFilas, facturas: conFilas.facturas.filter(f => f.ref !== 'r3') };
  assert.deepEqual(await C.verificarCarga(sinR3, GRUPOS), [], 'con el plan de antes de cargar, todo quedó igual');
  await pg.query(`update collection_processes set collection_amount = 1 where invoice_number = 'A-1'`);
  const difs = await C.verificarCarga(sinR3, GRUPOS);
  assert.equal(difs.length, 1);
  assert.match(difs[0], /^r1: monto con IVA quedó en «1» y el plan decía «116000»/);
  await pg.query(`update collection_processes set collection_amount = 116000 where invoice_number = 'A-1'`);
  const conFantasma: Plan = { ...sinR3, facturas: [...sinR3.facturas, { ...por(conFilas, 'r1'), ref: 'fantasma' }] };
  assert.deepEqual(await C.verificarCarga(conFantasma, GRUPOS), ['fantasma: no quedó cargada.']);
  await pg.query(`update collection_processes set cancelled_at = now() where invoice_number = 'A-1'`);
  assert.deepEqual(await C.verificarCarga(sinR3, GRUPOS), ['r1: quedó cancelada.']);
  await pg.query(`update collection_processes set cancelled_at = null where invoice_number = 'A-1'`);
});

// ── Resumen del plan ────────────────────────────────────────────────────────
await prueba('resumen del plan: facturas y dinero por grupo y moneda, de lo que se cargaría (el archivo de antes de cargar)', () => {
  const r = C.resumirPlan(planErrores, 'cargar');
  const g = (grupo: string) => r.find(x => x.grupo === grupo)!;
  assert.equal(g('cobradas').facturas, 2);
  assert.deepEqual(g('cobradas').porMoneda, [{ moneda: 'MXN', subtotal: 103000, total: 119480 }]);
  assert.deepEqual(g('historicas').porMoneda, [{ moneda: 'MXN', subtotal: 20000, total: 23200 }]);
  assert.deepEqual(g('deal-indicado').porMoneda, [{ moneda: 'MXN', subtotal: 0, total: 5800 }], 'una factura sin monto sin IVA no suma a esa columna');
  assert.deepEqual(g('por-cobrar').porMoneda, [{ moneda: 'MXN', subtotal: 50000, total: 58000 }]);
  assert.equal(g('A1'), undefined, 'la única de A1 trae un problema, así que no entra a lo que se cargaría');
  assert.deepEqual(C.resumirPlan(planErrores, 'error').map(x => x.grupo).sort(), ['A1', 'cobradas', 'por-cobrar']);
});

// ── Heredados ───────────────────────────────────────────────────────────────
await prueba('heredados: con alguno que no está vacío no se borra ninguno', async () => {
  await rechaza(() => C.borrarHeredados(planErrores), 'Hay procesos heredados con problemas: no se borra nada');
  assert.equal(await cuenta(`collection_processes where id in ('${h1}', '${h2}', '${h3}', '${h4}', '${h5}')`), 5);
});
const soloVacios: Archivo = { ...archivoBueno, borrar: [{ id: h1 }, { id: h2 }, { id: h3 }, { id: fantasma }] };
await prueba('heredados: se respaldan completos antes de borrar', async () => {
  const plan = await C.planearCarga(soloVacios);
  const respaldo = (await C.respaldarHeredados(plan)) as Array<Record<string, any>>;
  assert.equal(respaldo.length, 3);
  assert.deepEqual(respaldo.map(f => f.id).sort(), [h1, h2, h3].sort());
  assert.equal(respaldo[0].phase, 'Por iniciar');
  assert.equal(respaldo[0].quoted_amount, 100000);
  assert.ok('created_at' in respaldo[0], 'trae la fila entera, no solo unas columnas');
});
await prueba('heredados: si alguien llena uno entre el plan y el borrado, no se borra ninguno', async () => {
  const plan = await C.planearCarga(soloVacios);
  await pg.query(`update collection_processes set invoice_number = 'A-ULTIMO' where id = $1`, [h2]);
  await rechaza(() => C.borrarHeredados(plan), 'Se esperaba borrar 3 procesos y solo 2 siguen vacíos: no se borró ninguno');
  assert.equal(await cuenta(`collection_processes where id in ('${h1}', '${h2}', '${h3}')`), 3);
  await pg.query(`update collection_processes set invoice_number = '' where id = $1`, [h2]);
});
await prueba('heredados: borra solo los vacíos, una vez; y al repetir ya no hay nada que borrar', async () => {
  const plan = await C.planearCarga(soloVacios);
  assert.equal(await C.borrarHeredados(plan), 3);
  assert.equal(await cuenta(`collection_processes where id in ('${h1}', '${h2}', '${h3}')`), 0);
  assert.equal(await cuenta(`collection_processes where id in ('${h4}', '${h5}')`), 2, 'los que tenían historial o folio no se tocaron');
  const otraVez = await C.planearCarga(soloVacios);
  assert.ok(otraVez.heredados.every(h => h.accion === 'saltar'));
  assert.equal(await C.borrarHeredados(otraVez), 0);
});

// ── Deshacer ────────────────────────────────────────────────────────────────
await prueba('deshacer: el SQL del encabezado de carga.ts borra SOLO lo que cargó la carga; lo capturado desde la pantalla no se toca', async () => {
  // Una factura capturada a mano desde la pantalla, con su «Creado» de una persona.
  const manual = await id(`insert into collection_processes (deal_id, invoice_number, phase, currency, collection_amount) values ($1, 'PANTALLA-1', 'Factura enviada', 'MXN', 500) returning id`, [dealA]);
  await pg.query(`insert into collection_audit_log (collection_process_id, action, user_email, user_name) values ($1, 'Creado', 'fina@ejemplo.test', 'Fina Nzas')`, [manual]);
  const fuente = fs.readFileSync(new URL('../../src/serverUtils/cobranza/carga.ts', import.meta.url), 'utf8');
  const sentencias = [...fuente.matchAll(/^\/\/   (delete from [^\n]+)$/gm)].map(m => m[1]);
  assert.equal(sentencias.length, 2, 'el encabezado trae las dos sentencias para deshacer');
  const antes = await cuenta('collection_processes');
  for (const s of sentencias) await pg.exec(s);
  assert.equal(await cuenta('collection_processes'), antes - 6, 'se fueron las 6 que cargó la carga');
  assert.equal(await cargadasPorLaCarga(), 0);
  assert.equal(await cuenta(`collection_processes where id = '${manual}'`), 1);
  assert.equal(await cuenta(`collection_audit_log where collection_process_id = '${manual}'`), 1);
  assert.equal(await cuenta(`collection_processes where invoice_number in ('M-1', 'Z-9', 'C-1')`), 3, 'las que ya estaban antes de la carga tampoco');
});

console.log(`\n${n - fallas}/${n} pruebas pasan`);
process.exit(fallas ? 1 : 0);
