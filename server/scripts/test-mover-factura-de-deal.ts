// Pruebas de «Mover a otro deal» de Cobranza: pasar una factura de un deal a otro sin tocar sus montos, folio, fechas ni avance de cobro; el cliente, la razón social y la etiqueta de proyecto
// siguen al deal y se avisa de cada cosa que cambia. Cubre la lógica pura (qué cambia y qué se avisa, la lista de destinos) y el endpoint contra una base en memoria (PGlite) con el esquema
// real: que solo cambie lo que debe, la bitácora, que todo pase en una sola transacción, que dos personas no se pisen y quién puede. Todo con datos inventados.
// uso: node server/node_modules/.bin/tsx server/scripts/test-mover-factura-de-deal.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { DATE_OID, NUMERIC_OID, TIMESTAMPTZ_OID, parseDate, parseNumeric, parseTimestamptz } from '../compat/datetimeParsers';
// La bitácora con la misma regla que la base real: un movimiento que la base no acepta debe fallar aquí también.
import { reglaDeAccionesSql } from '../../src/lib/cobranza/bitacora';

process.env.STRICT_OUTPUT = 'true';

const M = await import('../../src/lib/cobranza/moverDeDeal');
const D = await import('../../src/lib/cobranza/porDeal');
const ep = {
  mover: (await import('../../src/api/moveCollectionProcessToDeal')).default,
  deals: (await import('../../src/api/getCobranzaDeals')).default,
  lista: (await import('../../src/api/getCollectionProcesses')).default,
  detalle: (await import('../../src/api/getCollectionProcessDetail')).default,
  registrar: (await import('../../src/api/startCollectionProcess')).default,
  guardar: (await import('../../src/api/saveCollectionProcess')).default,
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

// ── Lógica pura ─────────────────────────────────────────────────────────────
type Factura = import('../../src/lib/cobranza/moverDeDeal').FacturaPorMover;
type Destino = import('../../src/lib/cobranza/moverDeDeal').DealDestino;
const factura = (extra: Partial<Factura> = {}): Factura => ({ invoiceNumber: 'F-1', currency: 'MXN', dealId: 'origen', dealName: 'Deal de paso', clientId: 'cA', client: 'Cliente Alfa', ...extra });
const destino = (extra: Partial<Destino> = {}): Destino => ({ id: 'destino', name: 'Deal real', client: 'Cliente Alfa', clientId: 'cA', currency: 'MXN', projects: [], ...extra });

await prueba('plan: mismo cliente, misma moneda y sin proyecto: solo cambia el deal, sin avisos', () => {
  const p = M.planearMovimiento(factura(), destino());
  assert.deepEqual(p, { mismoDeal: false, projectCode: null, quitaProyecto: false, cambiaCliente: false, quitaRazonSocial: false, monedaDistinta: false, avisos: [] });
});
await prueba('plan: el mismo deal se reconoce (no hay nada que mover)', () => {
  assert.equal(M.planearMovimiento(factura(), destino({ id: 'origen' })).mismoDeal, true);
  assert.equal(M.planearMovimiento(factura({ dealId: undefined }), destino({ id: 'origen' })).mismoDeal, false, 'una factura sin deal siempre se puede pasar a uno');
});
await prueba('plan: la etiqueta de proyecto se queda si el proyecto también es del deal de destino (aunque venga con espacios) y se quita si no', () => {
  const queda = M.planearMovimiento(factura({ projectCode: ' P-1 ' }), destino({ projects: [{ projectCode: 'P-1' }, { projectCode: 'P-2' }] }));
  assert.equal(queda.projectCode, 'P-1');
  assert.equal(queda.quitaProyecto, false);
  assert.deepEqual(queda.avisos, []);
  const sale = M.planearMovimiento(factura({ projectCode: 'P-9' }), destino({ projects: [{ projectCode: 'P-1' }] }));
  assert.equal(sale.projectCode, null);
  assert.equal(sale.quitaProyecto, true);
  assert.deepEqual(sale.avisos, ['Traía la etiqueta del proyecto P-9, que no es de este deal: se le quita.']);
  assert.equal(M.planearMovimiento(factura({ projectCode: '  ' }), destino()).quitaProyecto, false, 'una etiqueta vacía no cuenta');
});
await prueba('plan: otro cliente (por id): la factura pasa a ser de él, se avisa y la razón social del cliente anterior se quita', () => {
  const p = M.planearMovimiento(
    factura({ razonSocial: { id: 'eA', name: 'Alfa Facturación SA de CV', clientId: 'cA' } }),
    destino({ client: 'Cliente Beta', clientId: 'cB' }),
  );
  assert.equal(p.cambiaCliente, true);
  assert.equal(p.quitaRazonSocial, true);
  assert.deepEqual(p.avisos, [
    'El deal es de otro cliente (Cliente Alfa → Cliente Beta): la factura pasa a ser de ese cliente.',
    'Se le quita la razón social (Alfa Facturación SA de CV), porque es de otro cliente.',
  ]);
});
await prueba('plan: sin ids, el cliente se compara por nombre sin importar mayúsculas, acentos ni espacios de más', () => {
  const igual = M.planearMovimiento(factura({ clientId: undefined, client: 'Casa Estudios Norte' }), destino({ clientId: undefined, client: '  CASA   estúdios  norte ' }));
  assert.equal(igual.cambiaCliente, false);
  const otro = M.planearMovimiento(factura({ clientId: undefined, client: 'Casa Estudios Norte' }), destino({ clientId: undefined, client: 'Casa Estudios Sur' }));
  assert.equal(otro.cambiaCliente, true);
});
await prueba('plan: si a la factura o al deal les falta el cliente no se inventa un cambio de cliente (y la razón social se queda)', () => {
  const rs = { id: 'eA', name: 'Alfa SA', clientId: 'cA' };
  const sinClienteElDeal = M.planearMovimiento(factura({ razonSocial: rs }), destino({ client: undefined, clientId: undefined }));
  assert.equal(sinClienteElDeal.cambiaCliente, false);
  assert.equal(sinClienteElDeal.quitaRazonSocial, false);
  const sinClienteLaFactura = M.planearMovimiento(factura({ clientId: undefined, client: undefined }), destino());
  assert.equal(sinClienteLaFactura.cambiaCliente, false);
  assert.deepEqual(sinClienteLaFactura.avisos, []);
});
await prueba('plan: la razón social se quita solo si es de otro cliente que el del deal (con los dos ids conocidos manda la comparación exacta)', () => {
  const delMismo = M.planearMovimiento(factura({ razonSocial: { id: 'eA', clientId: 'cA' } }), destino());
  assert.equal(delMismo.quitaRazonSocial, false);
  // La factura estaba ligada a un cliente, pero su razón social era de otro: al pasar a un deal del primero, la razón social no encaja y se quita.
  const ajena = M.planearMovimiento(factura({ razonSocial: { id: 'eB', name: 'Beta SA', clientId: 'cB' } }), destino());
  assert.equal(ajena.cambiaCliente, false);
  assert.equal(ajena.quitaRazonSocial, true);
  assert.deepEqual(ajena.avisos, ['Se le quita la razón social (Beta SA), porque es de otro cliente.']);
});
await prueba('plan: moneda distinta (la del deal puede traer bandera): se avisa que no suma y la factura no cambia de moneda', () => {
  const p = M.planearMovimiento(factura({ currency: 'MXN' }), destino({ currency: 'USD 🇺🇸' }));
  assert.equal(p.monedaDistinta, true);
  assert.deepEqual(p.avisos, ['La factura está en MXN y el deal en USD: no suma en lo facturado de ese deal hasta que le anotes su valor en la moneda del deal.']);
  assert.equal(M.planearMovimiento(factura({ currency: 'MXN' }), destino({ currency: 'MXN 🇲🇽' })).monedaDistinta, false);
  assert.equal(M.planearMovimiento(factura({ currency: undefined }), destino({ currency: undefined })).monedaDistinta, false, 'sin moneda se toma pesos, como en todo Cobranza');
  assert.match(M.planearMovimiento(factura({ currency: 'MXN' }), destino({ currency: 'EUR 🇪🇺' })).avisos[0], /otra moneda/);
});
await prueba('destinos: sin el deal de la factura, los ganados primero y luego por nombre; no cambia la lista original', () => {
  const lista = [
    { id: '1', name: 'Zeta', client: 'Cliente Z', phase: 'Ganado', projects: [] },
    { id: '2', name: 'Álamo', client: 'Cliente A', phase: 'Prospecto', projects: [] },
    { id: '3', name: 'Beta', client: 'Cliente B', phase: 'Ganado', projects: [{ projectCode: 'PR-77' }] },
    { id: '4', name: 'Actual', client: 'Cliente C', phase: 'Ganado', projects: [] },
    { id: '5', name: undefined, client: undefined, phase: undefined, projects: [] },
  ];
  const copia = JSON.stringify(lista);
  assert.deepEqual(M.destinosPosibles(lista, '4', '').map(d => d.id), ['3', '1', '5', '2']);
  assert.equal(JSON.stringify(lista), copia, 'no se reordena el arreglo de entrada');
  assert.deepEqual(M.destinosPosibles(lista, undefined, '').length, 5, 'sin deal actual salen todos');
});
await prueba('destinos: la búsqueda mira el deal, el cliente y los proyectos, sin acentos ni mayúsculas', () => {
  const lista = [
    { id: '1', name: 'Campaña Verano', client: 'Cliente Z', phase: 'Ganado', projects: [] },
    { id: '2', name: 'Otro', client: 'Café Norte', phase: 'Ganado', projects: [] },
    { id: '3', name: 'Tercero', client: 'Cliente B', phase: 'Ganado', projects: [{ projectCode: 'PR-77' }] },
  ];
  assert.deepEqual(M.destinosPosibles(lista, undefined, 'campana').map(d => d.id), ['1']);
  assert.deepEqual(M.destinosPosibles(lista, undefined, 'CAFE').map(d => d.id), ['2']);
  assert.deepEqual(M.destinosPosibles(lista, undefined, 'pr-77').map(d => d.id), ['3']);
  assert.deepEqual(M.destinosPosibles(lista, undefined, 'nada de nada'), []);
});

// ── Con base de datos ───────────────────────────────────────────────────────
const pg = await PGlite.create({ parsers: { [DATE_OID]: parseDate, [TIMESTAMPTZ_OID]: parseTimestamptz, [NUMERIC_OID]: parseNumeric } });
// Para probar la transacción y el choque entre dos personas: se puede hacer fallar la bitácora o colar otro movimiento justo antes de que se escriba el nuestro.
let fallarBitacora = false;
let intromision: (() => Promise<unknown>) | null = null;
const q = async (sql: string, params?: unknown[]) => {
  if (fallarBitacora && /insert into collection_audit_log/.test(sql)) throw new Error('falla simulada de la bitácora');
  if (intromision && /^\s*update collection_processes set deal_id/.test(sql)) { const f = intromision; intromision = null; await f(); }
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
const finanzas = { user: { id: 'u-fin', email: 'finanzas@ejemplo.test', role: 'Líder', purchaseLevel: 'Finanzas', firstName: 'Fina', lastName: 'Nzas' } } as any;
const otro = { user: { id: 'u-otro', email: 'otro@ejemplo.test', role: 'Líder', purchaseLevel: 'Creador' } } as any;
const id = async (sql: string, params: unknown[] = []) => (await pg.query<{ id: string }>(sql, params as any)).rows[0].id;
const una = async (sql: string, params: unknown[] = []) => (await pg.query<any>(sql, params as any)).rows[0];

const clienteA = await id(`insert into clients (name) values ('Cliente Alfa') returning id`);
const clienteB = await id(`insert into clients (name) values ('Cliente Beta') returning id`);
const entA = await id(`insert into client_entities (client_id, legal_name, rfc, credit_days, requires_portal) values ($1, 'Alfa Facturación SA de CV', 'AFA010101AB1', 45, true) returning id`, [clienteA]);
const emp1 = await id(`insert into billing_entities (company_name) values ('Empresa Uno SA de CV') returning id`);

const dealBD = (nombre: string, fase: string, fecha: string | null, precio: number | null, moneda: string, cliente: string | null = clienteA) =>
  id(`insert into deals (deal_name, phase, approval_date, client_price, currency, client, client_id) values ($1, $2, $3, $4, $5, $6, $7) returning id`,
    [nombre, fase, fecha, precio, moneda, cliente === clienteA ? 'Cliente Alfa' : cliente === clienteB ? 'Cliente Beta' : null, cliente]);
const proyectoBD = (codigo: string, vinculado: string | null, asignado: string | null = null) =>
  id(`insert into projects (project_code, status, deal_vinculado_id, deal_asignado_id, client, client_id) values ($1, 'En curso', $2, $3, 'Cliente Alfa', $4) returning id`, [codigo, vinculado, asignado, clienteA]);

const dPaso = await dealBD('Deal de paso', 'Ganado', null, null, 'MXN 🇲🇽');
const dReal = await dealBD('Deal Alfa Real', 'Ganado', '2026-04-10', 200000, 'MXN 🇲🇽');
const dBeta = await dealBD('Deal Beta', 'Ganado', '2026-05-02', 90000, 'MXN 🇲🇽', clienteB);
const dUsd = await dealBD('Deal Alfa en dólares', 'Ganado', '2026-06-01', 5000, 'USD 🇺🇸');
const dSinCliente = await dealBD('Deal sin cliente', 'Prospecto', null, null, 'MXN 🇲🇽', null);
const dPerdido = await dealBD('Deal Perdido', 'Perdido', '2025-02-01', 70000, 'MXN 🇲🇽');
await proyectoBD('P-PASO', dPaso);
await proyectoBD('P-COMPARTIDO', dPaso, dReal);     // cuelga de los dos deals: vinculado al de paso y asignado al real
await proyectoBD('P-REAL', dReal);

const base = { invoiceDate: '2026-10-01', creditDays: 30, subtotal: 100000, total: 116000 };
const UUID1 = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';
const registrar = async (extra: Record<string, unknown>): Promise<string> => ((await ep.registrar.run({ ...base, dealId: dPaso, ...extra }, dueno)) as any).collectionProcessId;
const mover = (pid: string, dealId: string, ctx = dueno) => ep.mover.run({ id: pid, dealId }, ctx) as Promise<any>;
const fila = (pid: string) => una(`select deal_id, project_code, client, client_id, client_entity_id, applicable_phases, quoted_amount, currency, cancelled_at from collection_processes where id = $1`, [pid]);
// La fila completa sin la fecha de actualización: para comprobar que TODO lo demás queda igual.
const completa = async (pid: string) => (await una(`select to_jsonb(c) - 'updated_at' as j from collection_processes c where id = $1`, [pid])).j as Record<string, unknown>;
const sinCambios = (antes: Record<string, unknown>, despues: Record<string, unknown>, cambian: string[]) => {
  const a = { ...antes }, d = { ...despues };
  for (const k of cambian) { delete a[k]; delete d[k]; }
  assert.deepEqual(d, a);
};
const bitacora = async (pid: string) => (await pg.query<any>(`select action, comments, user_email, user_name, project_code from collection_audit_log where collection_process_id = $1 order by "timestamp", action`, [pid])).rows;

const f1 = await registrar({ projectCode: 'P-PASO', invoiceNumber: 'F-1', clientPo: 'OC-1', cfdiUuid: UUID1, billingEntityId: emp1, clientEntityId: entA });
await ep.guardar.run({ id: f1, phase: 'Pagada' }, dueno);   // ya cobrada: su avance de cobro no debe cambiar al moverla
const f2 = await registrar({ projectCode: 'P-COMPARTIDO', invoiceNumber: 'F-2', clientEntityId: entA });
const f3 = await registrar({ invoiceNumber: 'F-3', clientEntityId: entA });
const f4 = await registrar({ invoiceNumber: 'F-4' });
const f5 = await registrar({ invoiceNumber: 'F-5' });
const f6 = await registrar({ invoiceNumber: 'F-6' });
await ep.guardar.run({ id: f6, cancelled: true }, dueno);

await prueba('mover al deal real (mismo cliente): solo cambian el deal, la etiqueta del proyecto que no es de ese deal y el precio de referencia; TODO lo demás queda igual', async () => {
  const antes = await completa(f1);
  const r = await mover(f1, dReal);
  assert.equal(r.success, true);
  assert.equal(r.dealId, dReal);
  assert.equal(r.dealName, 'Deal Alfa Real');
  assert.deepEqual(r.avisos, ['Traía la etiqueta del proyecto P-PASO, que no es de este deal: se le quita.']);
  const despues = await completa(f1);
  assert.equal(despues.deal_id, dReal);
  assert.equal(despues.project_code, null);
  assert.equal(despues.quoted_amount, 200000, 'el precio de referencia pasa a ser el del deal nuevo');
  sinCambios(antes, despues, ['deal_id', 'project_code', 'quoted_amount']);
  // En particular: montos, folio, folio fiscal, fechas, fase y estatus (ya pagada), empresa operadora, razón social, cliente y moneda.
  assert.equal(despues.subtotal, 100000);
  assert.equal(despues.collection_amount, 116000);
  assert.equal(despues.invoice_number, 'F-1');
  assert.equal(despues.cfdi_uuid, UUID1.toUpperCase());
  assert.equal(despues.phase, 'Pagada');
  assert.equal(despues.status, 'Pagado');
  assert.equal(despues.client_entity_id, entA);
  assert.equal(despues.billing_entity_id, emp1);
  assert.equal(despues.client_id, clienteA);
  assert.equal(despues.currency, 'MXN');
});
await prueba('mover: queda en la bitácora de la factura, con quién, de qué deal a cuál y lo que cambió', async () => {
  const b = await bitacora(f1);
  const mov = b.filter((x: any) => x.action === 'Movida de deal');
  assert.equal(mov.length, 1);
  assert.equal(mov[0].user_email, 'dueno@ejemplo.test');
  assert.equal(mov[0].user_name, 'Dueño Prueba');
  assert.ok(mov[0].comments.startsWith('De «Deal de paso» a «Deal Alfa Real»'), mov[0].comments);
  assert.ok(mov[0].comments.includes('Traía la etiqueta del proyecto P-PASO'));
  assert.equal(mov[0].project_code, 'P-PASO', 'la bitácora recuerda la etiqueta que traía al moverse');
  const d = (await ep.detalle.run({ id: f1 }, dueno)) as any;
  assert.equal(d.dealId, dReal);
  assert.equal(d.dealName, 'Deal Alfa Real');
  assert.ok(d.auditLog.some((x: any) => x.action === 'Movida de deal'));
});
await prueba('mover: la factura sale de la lista y de los totales del deal de paso y entra a las del deal nuevo', async () => {
  const lista = async (dealId: string) => ((await ep.lista.run({ dealId, includeCancelled: true }, dueno)) as any).processes.map((x: any) => x.invoiceNumber).sort();
  const hoy = '2026-11-01';
  const total = async (dealId: string, price?: number) => D.resumenDeDeal({ id: dealId, price, currency: 'MXN', projects: [] }, ((await ep.lista.run({ dealId }, dueno)) as any).processes, hoy).facturado;
  assert.ok(!(await lista(dPaso)).includes('F-1'));
  assert.ok((await lista(dReal)).includes('F-1'));
  assert.equal(await total(dReal, 200000), 100000, 'ahora el deal real tiene facturados 100,000 sin IVA');
});
await prueba('mover: la etiqueta de proyecto se queda si el proyecto también es del deal nuevo (vinculado o asignado)', async () => {
  const r = await mover(f2, dReal);
  assert.deepEqual(r.avisos, []);
  assert.equal((await fila(f2)).project_code, 'P-COMPARTIDO');
  assert.equal((await fila(f2)).deal_id, dReal);
  assert.equal((await bitacora(f2)).find((x: any) => x.action === 'Movida de deal').comments, 'De «Deal de paso» a «Deal Alfa Real»');
});
await prueba('mover a un deal de otro cliente: la factura pasa a ser de ese cliente, pierde la razón social del anterior (y los pasos que le tocaban) y se avisa; días de crédito y fechas siguen igual', async () => {
  const antes = await completa(f3);
  assert.ok(JSON.parse(antes.applicable_phases as string).includes('Subida al portal'));
  const r = await mover(f3, dBeta);
  assert.equal(r.avisos.length, 2);
  assert.ok(r.avisos[0].includes('El deal es de otro cliente (Cliente Alfa → Cliente Beta)'));
  assert.ok(r.avisos[1].includes('Se le quita la razón social (Alfa Facturación SA de CV)'));
  const despues = await completa(f3);
  assert.equal(despues.client, 'Cliente Beta');
  assert.equal(despues.client_id, clienteB);
  assert.equal(despues.client_entity_id, null);
  assert.equal(despues.applicable_phases, null);
  assert.equal(despues.quoted_amount, 90000);
  sinCambios(antes, despues, ['deal_id', 'client', 'client_id', 'client_entity_id', 'applicable_phases', 'quoted_amount']);
  assert.equal(despues.credit_days, 30);
  assert.equal(despues.scheduled_payment_date, antes.scheduled_payment_date);
  const comentario = (await bitacora(f3)).find((x: any) => x.action === 'Movida de deal').comments as string;
  assert.ok(comentario.includes('De «Deal de paso» a «Deal Beta»') && comentario.includes('otro cliente') && comentario.includes('razón social'));
});
await prueba('mover a un deal en otra moneda: la factura conserva su moneda, se avisa que no suma y no se copia un precio de otra moneda', async () => {
  const r = await mover(f4, dUsd);
  assert.deepEqual(r.avisos, ['La factura está en MXN y el deal en USD: no suma en lo facturado de ese deal hasta que le anotes su valor en la moneda del deal.']);
  const f = await fila(f4);
  assert.equal(f.deal_id, dUsd);
  assert.equal(f.currency, 'MXN');
  assert.equal(f.quoted_amount, null);
  const lista = ((await ep.lista.run({ dealId: dUsd }, dueno)) as any).processes;
  const resumen = D.resumenDeDeal({ id: dUsd, price: 5000, currency: 'USD', projects: [] }, lista, '2026-11-01');
  assert.equal(resumen.mezclaMonedas, true);
  assert.equal(resumen.facturado, 0, 'la factura en pesos no suma al deal en dólares');
});
await prueba('mover a un deal sin cliente: la factura conserva el suyo (nada se borra) y no hay avisos de cliente', async () => {
  const antes = await completa(f5);
  const r = await mover(f5, dSinCliente);
  assert.deepEqual(r.avisos, []);
  const despues = await completa(f5);
  assert.equal(despues.deal_id, dSinCliente);
  assert.equal(despues.quoted_amount, null);
  sinCambios(antes, despues, ['deal_id', 'quoted_amount']);
  assert.equal(despues.client, 'Cliente Alfa');
  assert.equal(despues.client_id, clienteA);
});
await prueba('mover una factura cancelada: se puede y sigue cancelada', async () => {
  const antes = await completa(f6);
  assert.notEqual(antes.cancelled_at, null);
  await mover(f6, dReal);
  const despues = await completa(f6);
  assert.equal(despues.deal_id, dReal);
  assert.equal(despues.cancelled_at, antes.cancelled_at);
});
await prueba('mover una factura que no tenía deal (o cuyo cliente no estaba en el catálogo): se completa con lo del deal sin romper nada', async () => {
  const sueltaId = await registrar({ invoiceNumber: 'F-S1' });
  await pg.query(`update collection_processes set deal_id = null, client = null, client_id = null where id = $1`, [sueltaId]);
  const r = await mover(sueltaId, dReal);
  assert.deepEqual(r.avisos, []);
  const f = await fila(sueltaId);
  assert.equal(f.deal_id, dReal);
  assert.equal(f.client, 'Cliente Alfa');
  assert.equal(f.client_id, clienteA);
  assert.match((await bitacora(sueltaId)).find((x: any) => x.action === 'Movida de deal').comments, /^De «sin deal» a «Deal Alfa Real»/);
});
await prueba('mover: la factura se puede volver a pasar de un deal a otro (y de regreso)', async () => {
  const pid = await registrar({ invoiceNumber: 'F-V1' });
  await mover(pid, dReal);
  await mover(pid, dPaso);
  assert.equal((await fila(pid)).deal_id, dPaso);
  assert.equal((await bitacora(pid)).filter((x: any) => x.action === 'Movida de deal').length, 2);
});
await prueba('mover: no se puede al mismo deal, ni una factura o un deal que no existen', async () => {
  const pid = await registrar({ invoiceNumber: 'F-R1' });
  await rechaza(() => mover(pid, dPaso), 'ya está en ese deal');
  await rechaza(() => mover('00000000-0000-0000-0000-000000000000', dReal), 'Factura no encontrada');
  await rechaza(() => mover(pid, '00000000-0000-0000-0000-000000000000'), 'Deal no encontrado');
  assert.equal((await fila(pid)).deal_id, dPaso, 'nada cambió');
  assert.equal((await bitacora(pid)).filter((x: any) => x.action === 'Movida de deal').length, 0);
});
await prueba('mover: solo Owner o nivel de compra Finanzas', async () => {
  const pid = await registrar({ invoiceNumber: 'F-P1' });
  await rechaza(() => mover(pid, dReal, otro), 'No tienes permisos');
  assert.equal((await fila(pid)).deal_id, dPaso);
  const r = await mover(pid, dReal, finanzas);
  assert.equal(r.success, true);
  assert.equal((await bitacora(pid)).find((x: any) => x.action === 'Movida de deal').user_email, 'finanzas@ejemplo.test');
});
await prueba('mover: todo en una sola transacción; si la bitácora falla, la factura se queda en su deal', async () => {
  const pid = await registrar({ invoiceNumber: 'F-T1', projectCode: 'P-PASO' });
  fallarBitacora = true;
  try {
    await rechaza(() => mover(pid, dReal), 'falla simulada');
  } finally {
    fallarBitacora = false;
  }
  const f = await fila(pid);
  assert.equal(f.deal_id, dPaso, 'el deal no se movió');
  assert.equal(f.project_code, 'P-PASO', 'la etiqueta tampoco se quitó');
  assert.equal((await bitacora(pid)).filter((x: any) => x.action === 'Movida de deal').length, 0);
  assert.equal((await mover(pid, dReal)).success, true, 'y después sí se puede mover (la conexión no quedó a medias)');
});
await prueba('mover: si otra persona la pasó a otro deal un instante antes, no se pisa su cambio y se pide revisar', async () => {
  const pid = await registrar({ invoiceNumber: 'F-C1' });
  intromision = () => pg.query(`update collection_processes set deal_id = $1 where id = $2`, [dBeta, pid]);
  await rechaza(() => mover(pid, dReal), 'cambió de deal mientras se movía');
  intromision = null;
  assert.equal((await fila(pid)).deal_id, dPaso, 'la factura quedó como estaba antes de todo (el movimiento ajeno se deshizo con la transacción)');
  assert.equal((await bitacora(pid)).filter((x: any) => x.action === 'Movida de deal').length, 0);
});
await prueba('lista de deals con «todos»: cualquier fase y fecha (para elegir a dónde pasar); sin esa opción la lista de siempre no cambia; dealId manda sobre «todos»', async () => {
  const todos = (await ep.deals.run({ todos: true }, dueno)) as any;
  assert.deepEqual(todos.deals.map((x: any) => x.name).sort((a: string, b: string) => a.localeCompare(b, 'es')),
    ['Deal Alfa en dólares', 'Deal Alfa Real', 'Deal Beta', 'Deal de paso', 'Deal Perdido', 'Deal sin cliente'].sort((a, b) => a.localeCompare(b, 'es')));
  const real = todos.deals.find((x: any) => x.name === 'Deal Alfa Real');
  assert.deepEqual(real.projects.map((p: any) => p.projectCode), ['P-COMPARTIDO', 'P-REAL']);
  assert.equal(real.currency, 'MXN');
  assert.equal(real.clientId, clienteA);
  const normal = (await ep.deals.run({}, dueno)) as any;
  const nombres = normal.deals.map((x: any) => x.name);
  assert.ok(!nombres.includes('Deal Perdido'), 'la lista de siempre sigue sin los que no cuentan (un deal perdido, de 2025 y sin facturas)');
  assert.ok(nombres.includes('Deal sin cliente'), 'y con los que ya tienen una factura vigente, aunque no estén ganados (ahora tiene la F-5)');
  const uno = (await ep.deals.run({ dealId: dPerdido, todos: true }, dueno)) as any;
  assert.deepEqual(uno.deals.map((x: any) => x.name), ['Deal Perdido']);
  await rechaza(() => ep.deals.run({ todos: true }, otro) as Promise<unknown>, 'No tienes permisos');
});

console.log(`\n${n - fallas}/${n} pruebas pasan`);
process.exit(fallas ? 1 : 0);
