// Pruebas de «Factura y pagos» dentro de cada ODC (D1, 24-dic-2026): lo que se debe (la factura neta de retenciones, o la
// ODC si no hay factura), lo pagado, lo que falta, «Pago parcial» en la lista y el endpoint de una ODC.
// Los casos salen de lo que se vio en producción ese día (honorarios al 95.3 % de la ODC, 82 % de una factura con IVA).
// Datos inventados; base en memoria (PGlite). uso: env -u DATABASE_URL node server/node_modules/.bin/tsx server/scripts/test-odc-saldo.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { DATE_OID, NUMERIC_OID, TIMESTAMPTZ_OID, parseDate, parseNumeric, parseTimestamptz } from '../compat/datetimeParsers';

process.env.STRICT_OUTPUT = 'true';
delete process.env.ZITE_ABLY_API_KEY;

const S = await import('../../src/lib/compras/saldoOdc');
const P = await import('../../src/lib/compras/pasos');
const ep = {
  factura: (await import('../../src/api/getOdcFacturaYPagos')).default,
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
const hecho = (amount: number) => ({ status: 'Realizado', amount });

// ── Reglas puras ───────────────────────────────────────────────────────────
await prueba('neto: factura guardada ya neta, con IVA antes de retenciones, o sin desglose', () => {
  // Honorarios de 1,000: IVA 160, ISR 100, IVA retenido 106.67 → neto 953.33.
  assert.deepEqual(S.netoDeFactura({ amount: 953.33, subtotal: 1000, ivaAmount: 160, retencionIsr: 100, retencionIva: 106.67 }).guardada, 'neta');
  const b = S.netoDeFactura({ amount: 1160, subtotal: 1000, ivaAmount: 160, retencionIsr: 100, retencionIva: 106.67 });
  assert.equal(b.guardada, 'antes_de_retenciones');
  assert.equal(Math.round(b.neto * 100) / 100, 953.33);
  assert.equal(S.netoDeFactura({ amount: 1160 }).guardada, 'sin_desglose');
});

await prueba('saldo: honorarios pagados contra la factura (95.3 % de la ODC) cuentan como pagada', () => {
  const s = S.saldoDeOdc({ totalOdc: 1000, facturas: [{ status: 'Validada', amount: 953.33, subtotal: 1000, ivaAmount: 160, retencionIsr: 100, retencionIva: 106.67 }], pagos: [hecho(953.33)] });
  assert.equal(s.estado, 'pagada');
  assert.equal(s.base, 'factura');
  assert.equal(s.falta, 0);
});

await prueba('saldo: factura con IVA y la retención sin anotar (82 %) cuenta como pagada, con su nota', () => {
  const s = S.saldoDeOdc({ totalOdc: 1000, facturas: [{ status: 'Validada', amount: 1160 }], pagos: [hecho(953.33)] });
  assert.equal(s.estado, 'pagada');
  assert.equal(s.retencionSinAnotar?.tipo, 'honorarios');
  assert.equal(s.retencionSinAnotar?.monto, 206.67);
});

await prueba('saldo: la mitad pagada es «parcial», con lo que falta; un pago programado lo acompaña', () => {
  const s = S.saldoDeOdc({ totalOdc: 20000, facturas: [{ status: 'Validada', amount: 21354.66 }], pagos: [hecho(10677.33)] });
  assert.equal(s.estado, 'parcial');
  assert.equal(s.falta, 10677.33);
  const c = S.saldoDeOdc({ totalOdc: 20000, facturas: [{ status: 'Validada', amount: 20000 }], pagos: [hecho(10000), { status: 'Programado', amount: 10000 }] });
  assert.equal(c.estado, 'parcial');
  assert.equal(c.programado, 10000);
});

await prueba('saldo: sin factura se compara con la ODC; la factura rechazada no cuenta; redondeos de hasta 5 %', () => {
  assert.equal(S.saldoDeOdc({ totalOdc: 5000, facturas: [], pagos: [hecho(2000)] }).base, 'odc');
  assert.equal(S.saldoDeOdc({ totalOdc: 5000, facturas: [], pagos: [hecho(2000)] }).estado, 'parcial');
  const r = S.saldoDeOdc({ totalOdc: 5000, facturas: [{ status: 'Rechazada', amount: 9000 }], pagos: [] });
  assert.equal(r.base, 'odc');
  assert.equal(r.estado, 'sin_pagos');
  assert.equal(S.saldoDeOdc({ totalOdc: 900, facturas: [{ status: 'Validada', amount: 897 }], pagos: [hecho(858)] }).estado, 'pagada');
  assert.equal(S.saldoDeOdc({ totalOdc: 900, facturas: [], pagos: [{ status: 'Realizado', amount: null }] }).estado, 'pagada', 'pago hecho sin monto: se respeta');
});

await prueba('pasos: «Pago parcial» va en Enviadas, por pagar, y dice cuánto falta', () => {
  const o = { status: 'Aprobada', enrichedStatus: 'Pago parcial', emailSentAt: '2026-11-01T10:00:00Z', invoiceStatus: 'Validada', paymentStatus: 'Realizado', faltaPorPagar: 10677.33, currency: 'MXN' };
  assert.equal(P.pasoDeOdc(o), 'enviadas');
  assert.equal(P.parteDeEnviada(o), 'por_pagar');
  assert.equal(P.queLeFalta(o, '2026-12-24').texto, 'Se pagó una parte; falta $10,677');
  assert.equal(P.queLeFalta({ ...o, pagoProgramadoPara: '2027-01-08' }, '2026-12-24').texto, 'Se pagó una parte; falta $10,677, programado para el 8 ene 2027');
  assert.equal(P.lineaDeOdc(o, '2026-12-24')?.actual, 3);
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
const odc = async (num: string, total: number) => (await pg.query<{ id: string }>(
  `insert into purchase_orders (po_number, supplier_name, status, category, currency, total_amount, created_by, email_sent_at)
   values ($1, 'Moderación Ejemplo SC', 'Aprobada', $2, 'MXN', $3, $4, now() - interval '20 days') returning id`,
  [num, RECL, total, gente.coord.email])).rows[0].id;

const parcial = await odc('MD-09001', 20000);
await pg.query(`insert into supplier_invoices (po_id, invoice_number, status, amount, currency) values ($1, 'A-101', 'Validada', 20000, 'MXN'), ($1, 'A-100', 'Rechazada', 25000, 'MXN')`, [parcial]);
await pg.query(`update supplier_invoices set review_notes = 'El monto no coincide con la ODC' where invoice_number = 'A-100'`);
await pg.query(`insert into payments (po_id, type, status, amount, currency, payment_date, destination_account) values ($1, 'Pago a proveedor', 'Realizado', 10000, 'MXN', '2026-12-01', '000000000000000000')`, [parcial]);
await pg.query(`insert into payments (po_id, type, status, amount, currency, due_date) values ($1, 'Pago a proveedor', 'Programado', 10000, 'MXN', '2027-01-08')`, [parcial]);
const completa = await odc('RI-09002', 1000);
await pg.query(`insert into supplier_invoices (po_id, invoice_number, status, amount, currency, subtotal, iva_amount, retencion_isr, retencion_iva) values ($1, 'B-7', 'Validada', 953.33, 'MXN', 1000, 160, 100, 106.67)`, [completa]);
await pg.query(`insert into payments (po_id, type, status, amount, currency, payment_date) values ($1, 'Pago a proveedor', 'Realizado', 953.33, 'MXN', '2026-12-10')`, [completa]);

await prueba('endpoint: trae la factura (también la rechazada, con su motivo), los pagos y el saldo, sin cuentas de banco', async () => {
  const r = await ep.factura.run({ poId: parcial }, ctxDe.coord) as any;
  assert.equal(r.facturas.length, 2);
  assert.equal(r.facturas.find((f: any) => f.numero === 'A-100').notaRevision, 'El monto no coincide con la ODC');
  assert.deepEqual(r.pagos.map((p: any) => p.estado), ['Realizado', 'Programado']);
  assert.equal(r.saldo.estado, 'parcial');
  assert.equal(r.saldo.seDebe, 20000);
  assert.equal(r.saldo.falta, 10000);
  assert.ok(!JSON.stringify(r).includes('000000000000000000'), 'no viaja la cuenta de banco');
  const c = await ep.factura.run({ poId: completa }, ctxDe.coord) as any;
  assert.equal(c.saldo.estado, 'pagada');
  assert.equal(c.facturas[0].neto, 953.33);
});

await prueba('endpoint: quien no ve la ODC no ve su factura ni sus pagos', async () => {
  await rechaza(() => ep.factura.run({ poId: parcial }, ctxDe.logistica), 'No tienes acceso');
  await ep.factura.run({ poId: parcial }, ctxDe.socia);
});

await prueba('lista: la ODC pagada a medias sale «Pago parcial» en Enviadas, por pagar; la de honorarios, «Pagada»', async () => {
  const r = await ep.pasos.run({ lista: { paso: 'enviadas' } }, ctxDe.coord) as any;
  const o = r.lista.pos.find((x: any) => x.poNumber === 'MD-09001');
  assert.equal(o.enrichedStatus, 'Pago parcial');
  assert.equal(o.faltaPorPagar, 10000);
  const p = await ep.pasos.run({ lista: { paso: 'pagada', periodo: 'todas' } }, ctxDe.coord) as any;
  assert.ok(p.lista.pos.some((x: any) => x.poNumber === 'RI-09002' && x.enrichedStatus === 'Pagada'));
});

console.log(`\n${n - fallas}/${n} pruebas pasan`);
process.exit(fallas ? 1 : 0);
