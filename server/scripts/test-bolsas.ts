// Pruebas de Bolsas de dinero contra una base en memoria (PGlite) con el esquema real: crear una bolsa con sus compras, meter proyectos que se
// pagan con ella, los totales (entró, usado, queda, Perdido no cuenta), el aviso cuando se pasa, una sola moneda, un deal en una sola bolsa,
// nombres repetidos, renombrar y borrar (los deals no se tocan); lo que ven las otras pantallas (getDeals con la bolsa de cada deal, Cobranza
// sin «falta facturar» para lo que se paga con la bolsa, Pilares y la regla de venta: cuenta la compra); las carpetas de la tabla; el script que
// crea las tablas (dos veces seguidas); y que todo lo demás sigue funcionando si las tablas faltan. Todo con datos inventados.
// uso: node server/node_modules/.bin/tsx server/scripts/test-bolsas.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { DATE_OID, NUMERIC_OID, TIMESTAMPTZ_OID, parseDate, parseNumeric, parseTimestamptz } from '../compat/datetimeParsers';
import { crearTablasBolsas } from './add-bolsas-tables';
import { agruparEnCarpetas, avisoSiSePasa, cuentaComoVenta, resumirBolsa, formatoBolsa } from '../../src/lib/bolsas';
import { resumenDeDeal } from '../../src/lib/cobranza/porDeal';
import { listarParaClasificar } from '../../src/serverUtils/pilares/servicio';

process.env.STRICT_OUTPUT = 'true';

const ep = {
  bolsas: (await import('../../src/api/getBolsas')).default,
  guardar: (await import('../../src/api/saveBolsa')).default,
  poner: (await import('../../src/api/setDealBolsa')).default,
  borrar: (await import('../../src/api/deleteBolsa')).default,
  deals: (await import('../../src/api/getDeals')).default,
  cobranza: (await import('../../src/api/getCobranzaDeals')).default,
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
const rechaza = (fn: () => Promise<unknown>, texto: string) =>
  assert.rejects(fn, (e: Error) => { assert.ok(e.message.includes(texto), `esperaba «${texto}» y salió «${e.message}»`); return true; });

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
// Callar el aviso esperado cuando se prueban las tablas faltantes.
const errorOriginal = console.error;
console.error = (...a: unknown[]) => { if (!String(a[0]).includes('no se pudieron leer las bolsas')) errorOriginal(...a); };

const duena = { user: { id: '00000000-0000-4000-8000-000000000001', email: 'duena@ejemplo.test', role: 'Owner' } };

const crearDeal = async (nombre: string, precio: number | null, o: { fase?: string; moneda?: string; cliente?: string; aprobado?: string } = {}) =>
  (await pg.query<{ id: string }>(
    `insert into deals (deal_name, client, phase, client_price, currency, approval_date) values ($1, $2, $3, $4, $5, $6) returning id`,
    [nombre, o.cliente ?? 'Lácteos Inventados', o.fase ?? 'Ganado', precio, o.moneda ?? 'MXN 🇲🇽', o.aprobado ?? '2026-02-01'],
  )).rows[0].id;
const facturar = async (dealId: string, folio: string, total: number, pagada: boolean) =>
  pg.query(
    `insert into collection_processes (deal_id, invoice_number, collection_amount, subtotal, currency, phase, status, paid_at, invoice_created_at)
     values ($1, $2, $3, $4, 'MXN', $5, $6, $7, '2026-02-10')`,
    [dealId, folio, total * 1.16, total, pagada ? 'Pagada' : 'Factura enviada', pagada ? 'Pagado' : 'Al día', pagada ? '2026-06-18' : null],
  );

// ── Datos inventados ──
const compraA = await crearDeal('CREMOSA', 600_000);
const compraB = await crearDeal('FRESCA', 400_000);
const compraUsd = await crearDeal('EXPORTA', 50_000, { moneda: 'USD 🇺🇸' });
const proy1 = await crearDeal('PROYECTO UNO', 300_000);
const proy2 = await crearDeal('PROYECTO DOS', 250_000, { fase: 'Negociación', aprobado: undefined });
const proyPerdido = await crearDeal('PROYECTO CAÍDO', 90_000, { fase: 'Perdido' });
const proyGrande = await crearDeal('PROYECTO GRANDE', 500_000);
const suelto = await crearDeal('SUELTO', 120_000);
await facturar(compraA, 'FX101', 600_000, true);
await facturar(compraB, 'FX102', 400_000, false);

let bolsaId = '';

await prueba('crear una bolsa con sus compras: entró la suma de las compras', async () => {
  const r = (await ep.guardar.run({ nombre: '  Bolsa   Lácteos 2026 ', comprasQueLaLlenan: [compraA, compraB] }, duena)) as any;
  bolsaId = r.bolsa.id;
  assert.equal(r.bolsa.nombre, 'Bolsa Lácteos 2026');
  assert.equal(r.bolsa.entro, 1_000_000);
  assert.equal(r.bolsa.usado, 0);
  assert.equal(r.bolsa.queda, 1_000_000);
  assert.equal(r.bolsa.moneda, 'MXN');
  assert.equal(r.bolsa.cliente, 'Lácteos Inventados');
  const cremosa = r.bolsa.miembros.find((m: any) => m.dealId === compraA);
  assert.deepEqual(cremosa.facturas, [{ folio: 'FX101', cobrada: true }]);
  const fresca = r.bolsa.miembros.find((m: any) => m.dealId === compraB);
  assert.deepEqual(fresca.facturas, [{ folio: 'FX102', cobrada: false }]);
});

await prueba('proyectos que se pagan con la bolsa: usado y queda; un Perdido no cuenta', async () => {
  await ep.poner.run({ dealId: proy1, bolsaId, rol: 'usa' }, duena);
  await ep.poner.run({ dealId: proy2, bolsaId, rol: 'usa' }, duena);
  const r = (await ep.poner.run({ dealId: proyPerdido, bolsaId, rol: 'usa' }, duena)) as any;
  assert.equal(r.bolsa.usado, 550_000);
  assert.equal(r.bolsa.queda, 450_000);
  assert.equal(r.bolsa.porcentajeUsado, 55);
  assert.equal(r.aviso, null);
  assert.deepEqual(r.bolsa.miembros.map((m: any) => m.nombre), ['CREMOSA', 'FRESCA', 'PROYECTO UNO', 'PROYECTO DOS', 'PROYECTO CAÍDO']);
});

await prueba('pasarse de lo que entró deja meter el proyecto, pero avisa', async () => {
  const r = (await ep.poner.run({ dealId: proyGrande, bolsaId, rol: 'usa' }, duena)) as any;
  assert.equal(r.bolsa.queda, -50_000);
  assert.equal(r.bolsa.sobregirada, true);
  assert.ok(r.aviso.includes('$50,000'), r.aviso);
  await ep.poner.run({ dealId: proyGrande, bolsaId: null }, duena);
});

await prueba('una bolsa va en una sola moneda', async () => {
  await rechaza(() => ep.poner.run({ dealId: compraUsd, bolsaId, rol: 'llena' }, duena), 'una sola moneda');
  await rechaza(() => ep.guardar.run({ nombre: 'Mezclada', comprasQueLaLlenan: [suelto, compraUsd] }, duena), 'una sola moneda');
});

await prueba('un deal está a lo más en una bolsa; cambiarlo de papel no lo duplica', async () => {
  await rechaza(() => ep.guardar.run({ nombre: 'Otra bolsa', comprasQueLaLlenan: [compraA] }, duena), 'ya está en la bolsa');
  await ep.poner.run({ dealId: proy1, bolsaId, rol: 'llena' }, duena);
  await ep.poner.run({ dealId: proy1, bolsaId, rol: 'usa' }, duena);
  const n = (await pg.query<{ n: number }>(`select count(*)::int as n from bolsa_deals where deal_id = $1`, [proy1])).rows[0].n;
  assert.equal(n, 1);
});

await prueba('nombres: no se repiten (sin importar mayúsculas) y se pueden cambiar', async () => {
  await rechaza(() => ep.guardar.run({ nombre: 'bolsa lácteos 2026' }, duena), 'Ya hay una bolsa');
  await rechaza(() => ep.guardar.run({ nombre: 'x' }, duena), 'entre 2 y 80');
  const r = (await ep.guardar.run({ id: bolsaId, nombre: 'Bolsa Lácteos', notas: 'Saldo confirmado por correo' }, duena)) as any;
  assert.equal(r.bolsa.nombre, 'Bolsa Lácteos');
  assert.equal(r.bolsa.notas, 'Saldo confirmado por correo');
  const sinNotas = (await ep.guardar.run({ id: bolsaId, nombre: 'Bolsa Lácteos' }, duena)) as any;
  assert.equal(sinNotas.bolsa.notas, 'Saldo confirmado por correo', 'renombrar sin mandar notas las deja como estaban');
});

await prueba('getDeals manda la bolsa y el papel de cada deal', async () => {
  const r = (await ep.deals.run({}, duena)) as any;
  const por = new Map(r.deals.map((d: any) => [d.id, d]));
  assert.equal((por.get(compraA) as any).bolsaRol, 'llena');
  assert.equal((por.get(proy1) as any).bolsaRol, 'usa');
  assert.equal((por.get(proy1) as any).bolsaNombre, 'Bolsa Lácteos');
  assert.equal((por.get(suelto) as any).bolsaId, undefined);
});

await prueba('venta: cuenta la compra que llena la bolsa; el proyecto que se paga con ella no', async () => {
  const r = (await ep.deals.run({}, duena)) as any;
  const ventas = r.deals.filter(cuentaComoVenta).map((d: any) => d.dealName);
  assert.ok(ventas.includes('CREMOSA') && ventas.includes('FRESCA') && ventas.includes('SUELTO'));
  assert.ok(!ventas.includes('PROYECTO UNO') && !ventas.includes('PROYECTO DOS'));
});

await prueba('Cobranza: un proyecto pagado con la bolsa y sin facturas no sale en la lista; pedido solo, viene marcado', async () => {
  const lista = (await ep.cobranza.run({}, duena)) as any;
  const ids = lista.deals.map((d: any) => d.id);
  assert.ok(ids.includes(compraA) && ids.includes(suelto));
  assert.ok(!ids.includes(proy1), 'PROYECTO UNO se paga con la bolsa: no falta facturarlo');
  const solo = (await ep.cobranza.run({ dealId: proy1 }, duena)) as any;
  assert.equal(solo.deals[0].pagadoConBolsa, 'Bolsa Lácteos');
  const resumen = resumenDeDeal({ ...solo.deals[0] }, [], '2026-12-24');
  assert.equal(resumen.porFacturar, 0);
  const normal = resumenDeDeal({ id: 'x', price: 100, currency: 'MXN', projects: [] }, [], '2026-12-24');
  assert.equal(normal.porFacturar, 100);
});

await prueba('Pilares: se reparten las compras; los proyectos pagados con la bolsa no entran', async () => {
  const { deals } = await listarParaClasificar();
  const nombres = deals.map(d => d.nombre);
  assert.ok(nombres.includes('CREMOSA') && !nombres.includes('PROYECTO UNO'));
});

await prueba('reglas puras: totales, aviso y formato', () => {
  const r = resumirBolsa([{ rol: 'llena', precio: 100, fase: 'Ganado' }, { rol: 'usa', precio: 130, fase: 'Ganado' }, { rol: 'usa', precio: 50, fase: 'Perdido' }]);
  assert.deepEqual(r, { entro: 100, usado: 130, queda: -30, porcentajeUsado: 100, sobregirada: true });
  assert.ok(avisoSiSePasa(r, 'B', 'MXN')!.includes('$30'));
  assert.equal(formatoBolsa(553_465, 'MXN'), '$553,465');
  assert.equal(formatoBolsa(5_000, 'USD'), '$5,000 USD');
  assert.equal(resumirBolsa([]).porcentajeUsado, 0);
});

await prueba('carpetas de la tabla: cada bolsa una vez, en el lugar de su primer deal, nunca suelta ni repetida', () => {
  const lista = [
    { id: '1' }, { id: '2', bolsaId: 'A' }, { id: '3' }, { id: '4', bolsaId: 'A' }, { id: '5', bolsaId: 'Z' }, { id: '6', bolsaId: 'B' },
  ];
  const items = agruparEnCarpetas(lista, new Set(['A', 'B']));
  assert.deepEqual(items.map(i => (i.tipo === 'deal' ? i.deal.id : `bolsa ${i.bolsaId} [${i.coinciden.map(d => d.id).join(',')}]`)),
    ['1', 'bolsa A [2,4]', '3', '5', 'bolsa B [6]']);
});

await prueba('borrar la bolsa no toca los deals: solo dejan de estar agrupados', async () => {
  const r = (await ep.borrar.run({ id: bolsaId }, duena)) as any;
  assert.equal(r.deals, 5);
  const vivos = (await pg.query<{ n: number }>(`select count(*)::int as n from deals where id = any($1::uuid[])`, [[compraA, compraB, proy1, proy2, proyPerdido]])).rows[0].n;
  assert.equal(vivos, 5);
  const enBolsa = (await pg.query<{ n: number }>(`select count(*)::int as n from bolsa_deals`)).rows[0].n;
  assert.equal(enBolsa, 0);
  await rechaza(() => ep.borrar.run({ id: bolsaId }, duena), 'ya no existe');
});

await prueba('el script de las tablas se puede correr dos veces seguidas', async () => {
  await pg.exec(`drop table bolsa_deals; drop table bolsas;`);
  await crearTablasBolsas({ query: q });
  await crearTablasBolsas({ query: q });
  const r = (await ep.guardar.run({ nombre: 'Bolsa nueva', comprasQueLaLlenan: [compraA] }, duena)) as any;
  assert.equal(r.bolsa.entro, 600_000);
  await rechaza(() => ep.guardar.run({ nombre: 'BOLSA NUEVA' }, duena), 'Ya hay una bolsa');
});

await prueba('sin las tablas, deals, Cobranza y Pilares siguen igual y las bolsas avisan en claro', async () => {
  await pg.exec(`drop table bolsa_deals; drop table bolsas;`);
  const deals = (await ep.deals.run({}, duena)) as any;
  assert.ok(deals.deals.length >= 8);
  assert.ok(deals.deals.every((d: any) => d.bolsaId === undefined));
  const cobranza = (await ep.cobranza.run({}, duena)) as any;
  assert.ok(cobranza.deals.length > 0);
  assert.ok((await listarParaClasificar()).deals.length > 0);
  const b = (await ep.bolsas.run({}, duena)) as any;
  assert.equal(b.disponible, false);
  await rechaza(() => ep.guardar.run({ nombre: 'Otra' }, duena), 'todavía no están activadas');
});

console.error = errorOriginal;
console.log(`\n${n - fallas}/${n} pruebas pasaron`);
process.exit(fallas ? 1 : 0);
