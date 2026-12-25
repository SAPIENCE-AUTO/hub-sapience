// Pruebas de la etapa 1 de órdenes de compra (candados y errores, 24-dic-2026): las reglas de src/lib/compras/odcReglas.ts
// y los endpoints que las usan, contra una base en memoria (PGlite) con el esquema real. Datos inventados.
// uso: node server/node_modules/.bin/tsx server/scripts/test-odc-candados.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { DATE_OID, NUMERIC_OID, TIMESTAMPTZ_OID, parseDate, parseNumeric, parseTimestamptz } from '../compat/datetimeParsers';

process.env.STRICT_OUTPUT = 'true';
delete process.env.ZITE_ABLY_API_KEY;

const R = await import('../../src/lib/compras/odcReglas');
const ep = {
  cancelar: (await import('../../src/api/cancelPurchaseOrder')).default,
  borrar: (await import('../../src/api/deletePurchaseOrder')).default,
  pagar: (await import('../../src/api/savePayment')).default,
  liga: (await import('../../src/api/generateSupplierToken')).default,
  preparar: (await import('../../src/api/preparePoEmail')).default,
  mandar: (await import('../../src/api/sendPoEmail')).default,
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

// ── Reglas puras ─────────────────────────────────────────────────────────────

await prueba('E5: solo se le programa pago a una ODC aprobada (también con factura o ya pagada)', () => {
  for (const s of ['Aprobada', 'Factura recibida', 'Factura validada', 'Pago programado', 'Pagada']) assert.equal(R.motivoNoSePuedePagar(s), null, s);
  assert.match(R.motivoNoSePuedePagar('Enviada a aprobación')!, /todavía no está aprobada/);
  assert.match(R.motivoNoSePuedePagar('Borrador')!, /Borrador/);
  assert.match(R.motivoNoSePuedePagar(undefined)!, /Borrador/);
  assert.match(R.motivoNoSePuedePagar('Cancelada')!, /cancelada/);
});

await prueba('E2: con un pago hecho no se cancela; con programados sí, y se avisa que se cancelan con ella', () => {
  assert.equal(R.motivoNoSePuedeCancelar('Aprobada', []), null);
  assert.equal(R.motivoNoSePuedeCancelar('Aprobada', [{ status: 'Programado', amount: 5000 }, { status: 'Cancelado', amount: 1 }]), null);
  assert.match(R.motivoNoSePuedeCancelar('Aprobada', [{ status: 'Realizado', amount: 12000, currency: 'MXN' }])!, /un pago hecho por \$12,000/);
  assert.match(R.motivoNoSePuedeCancelar('Aprobada', [{ status: 'Realizado', amount: 100, currency: 'USD' }, { status: 'Realizado', amount: 200, currency: 'MXN' }])!, /2 pagos hechos por USD\s100 y \$200/);
  assert.match(R.motivoNoSePuedeCancelar('Cancelada', [])!, /ya está cancelada/);
  assert.equal(R.avisoPagosProgramados([{ status: 'Realizado', amount: 1 }]), null);
  assert.match(R.avisoPagosProgramados([{ status: 'Programado', amount: 3000 }])!, /un pago programado por \$3,000.*ese pago también se cancela/);
  assert.match(R.avisoPagosProgramados([{ status: 'Programado', amount: 1000 }, { status: 'Programado', amount: 2000 }])!, /2 pagos programados por \$3,000.*esos pagos también se cancelan/);
});

await prueba('E3: quién puede actuar sobre una ODC (nunca quien solo consulta)', () => {
  const base = { esCreador: false, categoria: 'Logística', areasDelUsuario: [] as string[] };
  assert.equal(R.puedeActuarSobreOdc({ ...base, nivel: 'Creador', esCreador: true }), true, 'quien la creó');
  assert.equal(R.puedeActuarSobreOdc({ ...base, nivel: 'Creador', areasDelUsuario: ['Logística'] }), true, 'alguien de su área');
  assert.equal(R.puedeActuarSobreOdc({ ...base, nivel: 'Creador', areasDelUsuario: ['Moderaciones'] }), false, 'un creador de otra área no');
  assert.equal(R.puedeActuarSobreOdc({ ...base, nivel: undefined }), false, 'sin nivel = creador');
  for (const nivel of ['Aprobador', 'Finanzas', 'Socios']) assert.equal(R.puedeActuarSobreOdc({ ...base, nivel }), true, nivel);
  assert.equal(R.puedeActuarSobreOdc({ ...base, nivel: 'Visor', esCreador: true, areasDelUsuario: ['Logística'] }), false, 'Visor nunca');
  assert.equal(R.puedeActuarSobreOdc({ ...base, nivel: 'Socios', soloLectura: true }), false, 'si la ODC llega como solo lectura, nunca');
});

await prueba('E3: al cancelar se le escribe al mismo correo al que se le mandó la ODC; si nunca se mandó, a nadie', () => {
  assert.equal(R.correoDeCancelacion({ emailSentAt: null, emailSentTo: 'a@ejemplo.test' }), null);
  assert.equal(R.correoDeCancelacion({ emailSentAt: '2026-12-01', emailSentTo: 'a@ejemplo.test', correoDelCatalogo: 'b@ejemplo.test' }), 'a@ejemplo.test');
  assert.equal(R.correoDeCancelacion({ emailSentAt: '2026-12-01', emailSentTo: '', correoDelCatalogo: 'b@ejemplo.test' }), 'b@ejemplo.test');
  assert.equal(R.correoDeCancelacion({ emailSentAt: '2026-12-01' }), null);
});

await prueba('E8: no se borra una ODC con factura, con pago o ya mandada', () => {
  assert.equal(R.motivoNoSePuedeBorrar({ tieneFacturas: false, tienePagos: false }), null);
  assert.match(R.motivoNoSePuedeBorrar({ tieneFacturas: true, tienePagos: false })!, /una factura.*cancélala/);
  assert.match(R.motivoNoSePuedeBorrar({ tieneFacturas: false, tienePagos: true })!, /pagos/);
  assert.match(R.motivoNoSePuedeBorrar({ tieneFacturas: true, tienePagos: true })!, /facturas y pagos/);
  assert.match(R.motivoNoSePuedeBorrar({ emailSentAt: '2026-12-01', tieneFacturas: false, tienePagos: false })!, /ya se le mandó al proveedor/);
});

await prueba('E4: el proveedor exacto; un solo parecido se acepta; con varios no se adivina', () => {
  const cat = [
    { supplierName: 'Viajes Polar' },
    { supplierName: 'Ana Ruiz Becerra' },
    { supplierName: 'Mariana López' },
    { supplierName: 'mariana lópez ' },
    { supplierName: 'Transportes Sur' },
    { supplierName: 'Transportes Sur Norte' },
  ];
  assert.deepEqual(R.elegirProveedor('viajes  polar', cat), { proveedor: cat[0], como: 'exacto' }, 'sin importar mayúsculas ni espacios');
  assert.deepEqual(R.elegirProveedor('Ana Ruiz', cat), { proveedor: cat[1], como: 'parecido' });
  assert.deepEqual(R.elegirProveedor('Transportes Sur', cat), { proveedor: cat[4], como: 'exacto' }, 'el exacto gana aunque otro lo contenga');
  assert.deepEqual(R.elegirProveedor('Transportes', cat), { proveedor: null, como: 'ninguno' }, 'dos lo contienen: no se adivina');
  assert.deepEqual(R.elegirProveedor('Mariana López', cat), { proveedor: null, como: 'ninguno' }, 'dos exactos repetidos: no se adivina');
  assert.deepEqual(R.elegirProveedor('Nadie', cat), { proveedor: null, como: 'ninguno' });
  assert.deepEqual(R.elegirProveedor('', cat), { proveedor: null, como: 'ninguno' });
});

await prueba('E7: lo que falta antes de guardar, en palabras de quien llena la ODC', () => {
  const ok = { supplierName: 'Viajes Polar', category: 'Logística' };
  assert.deepEqual(R.faltantesOdc(ok, [{ description: 'Boletos', quantity: 1, unitPrice: 800 }]), []);
  assert.deepEqual(R.faltantesOdc({}, [{ description: '', quantity: 1, unitPrice: 0 }]), [
    'Elige el proveedor.', 'Elige el rubro o centro de costos.', 'Agrega al menos una línea con descripción y precio.',
  ]);
  assert.deepEqual(R.faltantesOdc(ok, [{ description: 'Boletos', quantity: 0, unitPrice: 800 }]), ['A la línea 1 le falta la cantidad.', 'El total tiene que ser mayor a cero.']);
  assert.deepEqual(R.faltantesOdc(ok, [{ description: '', quantity: 1, unitPrice: 800 }]), ['A la línea 1 le falta la descripción.']);
  assert.deepEqual(R.faltantesOdc(ok, [{ description: 'Boletos', quantity: 1, unitPrice: 800 }, { description: '', quantity: 1, unitPrice: 0 }]), [], 'una línea vacía de más no estorba');
  assert.deepEqual(R.faltantesOdc(ok, [{ description: 'Cierre', quantity: 1, unitPrice: 5000 }, { description: 'Menos anticipo', quantity: 1, unitPrice: -2000 }]), [], 'el cierre con anticipo en negativo pasa');
  assert.deepEqual(R.faltantesOdc(ok, [{ description: 'Menos anticipo', quantity: 1, unitPrice: -2000 }]), ['El total tiene que ser mayor a cero.']);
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
const u = (email: string, purchaseLevel: string, costCenters: string[] = []) => ({ user: { id: `u-${email}`, email, firstName: 'Prueba', purchaseLevel, costCenters } }) as any;
const socio = u('socio@ejemplo.test', 'Socios');
const creador = u('creador@ejemplo.test', 'Creador', ['Logística']);
const otraArea = u('otra@ejemplo.test', 'Creador', ['Moderaciones']);
const visor = u('visor@ejemplo.test', 'Visor', ['Logística']);
const aprobador = u('aprobador@ejemplo.test', 'Aprobador', ['Logística']);
const id = async (sql: string, params: unknown[] = []) => (await pg.query<{ id: string }>(sql, params as any)).rows[0].id;
const una = async (sql: string, params: unknown[] = []) => (await pg.query<any>(sql, params as any)).rows[0];
let num = 100;
const odc = (extra: Record<string, unknown> = {}) => {
  const c = { po_number: `LG-${++num}`, supplier_name: 'Viajes Polar', status: 'Aprobada', category: 'Logística', currency: 'MXN', total_amount: 8000, created_by: 'creador@ejemplo.test', ...extra };
  const cols = Object.keys(c);
  return id(`insert into purchase_orders (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning id`, Object.values(c));
};
const pago = (poId: string, status: string, amount = 1000) => id(`insert into payments (po_id, type, status, amount, currency) values ($1, 'Pago a proveedor', $2, $3, 'MXN') returning id`, [poId, status, amount]);
await pg.query(`insert into suppliers (supplier_name, email, access_token, portal_password) values ('Viajes Polar', 'ventas@polar.ejemplo.test', 'liga-vieja', 'abc'), ('Ana Ruiz Becerra', 'ana@ejemplo.test', null, null)`);

await prueba('cancelar: una ODC con un pago hecho no se cancela', async () => {
  const p = await odc();
  await pago(p, 'Realizado', 4000);
  await rechaza(() => ep.cancelar.run({ id: p, comments: 'ya no va' }, socio), 'un pago hecho por $4,000');
  assert.equal((await una(`select status from purchase_orders where id = $1`, [p])).status, 'Aprobada');
});
await prueba('cancelar: los pagos programados se cancelan con la ODC y queda en su historial', async () => {
  const p = await odc();
  const pp = await pago(p, 'Programado', 2500);
  const r = await ep.cancelar.run({ id: p, comments: 'el proveedor no pudo' }, creador) as any;
  assert.equal(r.emailSent, false, 'nunca se le mandó: no se le escribe');
  assert.equal((await una(`select status from purchase_orders where id = $1`, [p])).status, 'Cancelada');
  assert.equal((await una(`select status from payments where id = $1`, [pp])).status, 'Cancelado');
  const log = (await pg.query<any>(`select comments from po_audit_logs where purchase_order_id = $1`, [p])).rows.map((x: any) => x.comments);
  assert.ok(log.includes('el proveedor no pudo'));
  assert.ok(log.includes('Su pago programado se canceló con la ODC.'));
});
await prueba('cancelar: quien solo consulta o es de otra área no puede; alguien del área o quien aprueba sí', async () => {
  await rechaza(async () => ep.cancelar.run({ id: await odc(), comments: 'x' }, visor), 'No tienes permiso');
  await rechaza(async () => ep.cancelar.run({ id: await odc(), comments: 'x' }, otraArea), 'No tienes permiso');
  await ep.cancelar.run({ id: await odc({ created_by: 'alguien@ejemplo.test' }), comments: 'x' }, creador);
  await ep.cancelar.run({ id: await odc({ category: 'Moderaciones' }), comments: 'x' }, aprobador);
});

await prueba('borrar: no se borra con factura, con pago o ya mandada; sin nada de eso, Socios sí', async () => {
  const conFactura = await odc();
  await pg.query(`insert into supplier_invoices (po_id, status) values ($1, 'Pendiente')`, [conFactura]);
  await rechaza(() => ep.borrar.run({ id: conFactura }, socio), 'una factura');
  const conPago = await odc();
  await pago(conPago, 'Cancelado');
  await rechaza(() => ep.borrar.run({ id: conPago }, socio), 'pagos');
  const mandada = await odc({ email_sent_at: '2026-12-01T10:00:00Z' });
  await rechaza(() => ep.borrar.run({ id: mandada }, socio), 'ya se le mandó al proveedor');
  const limpia = await odc();
  await ep.borrar.run({ id: limpia }, socio);
  assert.equal(await una(`select id from purchase_orders where id = $1`, [limpia]), undefined);
});

await prueba('pagos: no se programa pago a una ODC sin aprobar o cancelada; a una con factura recibida sí', async () => {
  await rechaza(async () => ep.pagar.run({ poId: await odc({ status: 'Enviada a aprobación' }), amount: 100 }, socio), 'todavía no está aprobada');
  await rechaza(async () => ep.pagar.run({ poId: await odc({ status: 'Borrador' }), amount: 100 }, socio), 'todavía no está aprobada');
  await rechaza(async () => ep.pagar.run({ poId: await odc({ status: 'Cancelada' }), amount: 100 }, socio), 'cancelada');
  const r = await ep.pagar.run({ poId: await odc({ status: 'Factura recibida' }), amount: 100 }, socio) as any;
  assert.equal((await una(`select status from payments where id = $1`, [r.id])).status, 'Programado');
});

await prueba('liga del portal: la primera la da quien sea; cambiar una que ya existe, solo quien aprueba', async () => {
  const sinLiga = (await una(`select id from suppliers where supplier_name = 'Ana Ruiz Becerra'`)).id;
  const conLiga = (await una(`select id from suppliers where supplier_name = 'Viajes Polar'`)).id;
  await ep.liga.run({ supplierId: sinLiga }, creador);
  assert.ok((await una(`select access_token from suppliers where id = $1`, [sinLiga])).access_token);
  await rechaza(() => ep.liga.run({ supplierId: conLiga }, creador), 'la liga vieja deja de servir');
  assert.equal((await una(`select access_token from suppliers where id = $1`, [conLiga])).access_token, 'liga-vieja');
  await ep.liga.run({ supplierId: conLiga }, aprobador);
  assert.notEqual((await una(`select access_token from suppliers where id = $1`, [conLiga])).access_token, 'liga-vieja');
});

await prueba('correo: se prepara con el proveedor exacto y dice cómo se encontró', async () => {
  const exacta = await ep.preparar.run({ poId: await odc({ supplier_name: 'viajes polar' }) }, creador) as any;
  assert.equal(exacta.supplierMatch, 'exacto');
  assert.equal(exacta.supplierEmail, 'ventas@polar.ejemplo.test');
  const parecida = await ep.preparar.run({ poId: await odc({ supplier_name: 'Ana Ruiz' }) }, creador) as any;
  assert.equal(parecida.supplierMatch, 'parecido');
  assert.equal(parecida.supplierCatalogName, 'Ana Ruiz Becerra');
  const ninguna = await ep.preparar.run({ poId: await odc({ supplier_name: 'Proveedor Inventado' }) }, creador) as any;
  assert.equal(ninguna.supplierMatch, 'ninguno');
  assert.equal(ninguna.supplierEmail, '');
  assert.equal(ninguna.portalUrl, '');
});
await prueba('correo: no se prepara ni se manda una ODC sin aprobar, ni por quien no puede, ni a varios correos', async () => {
  await rechaza(async () => ep.preparar.run({ poId: await odc({ status: 'Enviada a aprobación' }) }, creador), 'aprobada');
  await rechaza(async () => ep.preparar.run({ poId: await odc() }, visor), 'No tienes permiso');
  await rechaza(async () => ep.mandar.run({ poId: await odc(), recipientEmail: 'a@ejemplo.test', subject: 's', body: 'b' }, otraArea), 'No tienes permiso');
  await rechaza(async () => ep.mandar.run({ poId: await odc({ status: 'Borrador' }), recipientEmail: 'a@ejemplo.test', subject: 's', body: 'b' }, socio), 'aprobada');
  await rechaza(async () => ep.mandar.run({ poId: await odc(), recipientEmail: 'a@ejemplo.test, b@ejemplo.test', subject: 's', body: 'b' }, socio), 'un solo correo válido');
});

console.log(`\n${n - fallas}/${n} pruebas pasan`);
process.exit(fallas ? 1 : 0);
