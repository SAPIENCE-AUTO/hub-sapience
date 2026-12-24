// Pruebas de lo nuevo de Cobranza: la lógica de la pantalla general (en qué tramo cae cada proceso, cuánto hay por cobrar, orden por urgencia, serie por mes) y que «Pagada» y «Pagado»
// vayan juntos al guardar, contra una base en memoria (PGlite) con el esquema real. Datos inventados. Las facturas por deal tienen su propio archivo: test-facturas-por-deal.ts.
// uso: node server/node_modules/.bin/tsx server/scripts/test-cobranza.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { DATE_OID, NUMERIC_OID, TIMESTAMPTZ_OID, parseDate, parseNumeric, parseTimestamptz } from '../compat/datetimeParsers';
// La bitácora con la misma regla que la base real: un movimiento que la base no acepta debe fallar aquí también.
import { reglaDeAccionesSql } from '../../src/lib/cobranza/bitacora';

process.env.STRICT_OUTPUT = 'true';

const R = await import('../../src/lib/cobranza/resumen');
const { pasosDelProceso, siguientePaso } = await import('../../src/lib/clientes/fases');
const ep = {
  lista: (await import('../../src/api/getCollectionProcesses')).default,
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

// ── Lógica pura, con «hoy» fijo ──────────────────────────────────────────────
const HOY = '2026-11-01';
const p = (codigo: string, extra: Partial<import('../../src/lib/cobranza/resumen').ProcesoResumen> = {}) => ({ projectCode: codigo, phase: 'Factura enviada', currency: 'MXN', collectionAmount: 1000, ...extra });

await prueba('fechas: días entre fechas (con signo), fecha sin hora y fecha local', () => {
  assert.equal(R.diasEntre('2026-11-01', '2026-11-06'), 5);
  assert.equal(R.diasEntre('2026-11-01', '2026-10-12'), -20);
  assert.equal(R.diasEntre('2026-02-27', '2026-03-02'), 3, 'cruza fin de mes');
  assert.equal(R.diasEntre('2026-12-30', '2027-01-02'), 3, 'cruza fin de año');
  assert.equal(R.soloFecha('2026-11-01T18:30:00.000Z'), '2026-11-01');
  assert.equal(R.soloFecha(undefined), undefined);
  assert.equal(R.hoyLocal(new Date(2026, 10, 1, 23, 45)), '2026-11-01', 'la fecha es la local, no la UTC');
  assert.equal(R.hoyLocal(new Date(2026, 0, 5, 0, 5)), '2026-01-05');
});
await prueba('tramo: pagado, por iniciar, sin fecha, atrasado, esta semana y por vencer', () => {
  assert.deepEqual(R.tramoDe(p('A', { status: 'Pagado' }), HOY), { tramo: 'cobrado', dias: null });
  assert.equal(R.tramoDe(p('A', { effectiveStatus: 'Pagado' }), HOY).tramo, 'cobrado');
  assert.equal(R.tramoDe(p('A', { paidAt: '2026-10-05' }), HOY).tramo, 'cobrado');
  assert.equal(R.tramoDe(p('A', { phase: 'Por iniciar', scheduledPaymentDate: '2026-12-01' }), HOY).tramo, 'por_iniciar', 'sin iniciar no es «por cobrar» aunque traiga fecha');
  assert.equal(R.tramoDe(p('A', { phase: undefined }), HOY).tramo, 'por_iniciar');
  assert.deepEqual(R.tramoDe(p('A'), HOY), { tramo: 'sin_fecha', dias: null });
  assert.deepEqual(R.tramoDe(p('A', { scheduledPaymentDate: '2026-10-12' }), HOY), { tramo: 'atrasado', dias: -20 });
  assert.deepEqual(R.tramoDe(p('A', { scheduledPaymentDate: '2026-10-31' }), HOY), { tramo: 'atrasado', dias: -1 });
  assert.deepEqual(R.tramoDe(p('A', { scheduledPaymentDate: '2026-11-01' }), HOY), { tramo: 'semana', dias: 0 }, 'vence hoy: todavía no está atrasado');
  assert.deepEqual(R.tramoDe(p('A', { scheduledPaymentDate: '2026-11-08' }), HOY), { tramo: 'semana', dias: 7 });
  assert.deepEqual(R.tramoDe(p('A', { scheduledPaymentDate: '2026-11-09' }), HOY), { tramo: 'por_vencer', dias: 8 });
  assert.equal(R.tramoDe(p('A', { scheduledPaymentDate: '2026-10-12T00:00:00.000Z' }), HOY).tramo, 'atrasado', 'la fecha con hora también sirve');
});
const muestra = [
  p('AURORA', { collectionAmount: 450000, scheduledPaymentDate: '2026-10-12' }),
  p('BRUJULA', { collectionAmount: 380000, scheduledPaymentDate: '2026-10-28' }),
  p('CEDRO', { collectionAmount: 310000, scheduledPaymentDate: '2026-11-06' }),
  p('DUNA', { collectionAmount: 290000, scheduledPaymentDate: '2026-11-30' }),
  p('ESTRELLA', { collectionAmount: 260000, scheduledPaymentDate: '2026-12-10' }),
  p('INDIGO', { collectionAmount: 90000, currency: 'USD', scheduledPaymentDate: '2026-12-05' }),
  p('JADE', { collectionAmount: 60000, currency: 'USD' }),
  p('KIOSCO', { collectionAmount: 320000, status: 'Pagado', paidAt: '2026-10-05', scheduledPaymentDate: '2026-10-01' }),
  p('LAGUNA', { collectionAmount: 150000, status: 'Pagado', paidAt: '2026-09-22', scheduledPaymentDate: '2026-09-20' }),
  p('MESETA', { collectionAmount: 120000, phase: 'Por iniciar' }),
  p('NEBULA', { collectionAmount: 5000, currency: 'EUR', scheduledPaymentDate: '2026-11-03' }),
  p('OASIS', { collectionAmount: 70000 }),
];
await prueba('por cobrar: suma por tramo y moneda; lo sin iniciar y lo cobrado no cuentan, y otra moneda no se mezcla', () => {
  const mxn = R.resumenPorCobrar(muestra, HOY, 'MXN');
  assert.deepEqual(mxn.porTramo.atrasado, { monto: 830000, cuenta: 2 });
  assert.deepEqual(mxn.porTramo.semana, { monto: 310000, cuenta: 1 });
  assert.deepEqual(mxn.porTramo.por_vencer, { monto: 550000, cuenta: 2 });
  assert.deepEqual(mxn.porTramo.sin_fecha, { monto: 70000, cuenta: 1 });
  assert.deepEqual(mxn.porTramo.por_iniciar, { monto: 120000, cuenta: 1 });
  assert.deepEqual(mxn.porTramo.cobrado, { monto: 470000, cuenta: 2 });
  assert.equal(mxn.total, 830000 + 310000 + 550000 + 70000, 'solo atrasado, esta semana, por vencer y sin fecha');
  assert.equal(mxn.cuenta, 6);
  const usd = R.resumenPorCobrar(muestra, HOY, 'USD');
  assert.equal(usd.total, 150000);
  assert.deepEqual(usd.porTramo.por_vencer, { monto: 90000, cuenta: 1 });
  assert.deepEqual(usd.porTramo.sin_fecha, { monto: 60000, cuenta: 1 });
  assert.equal(R.normalizarMoneda('MXN 🇲🇽'), 'MXN');
  assert.equal(R.normalizarMoneda(undefined), 'MXN');
  assert.equal(R.normalizarMoneda('EUR'), 'OTRA');
});
await prueba('orden por urgencia: atrasados del más viejo, luego esta semana y por vencer por fecha, sin fecha y sin iniciar por monto, y al final los cobrados recientes', () => {
  const orden = R.ordenarPorUrgencia(muestra.filter(x => x.currency === 'MXN'), HOY).map(x => x.projectCode);
  assert.deepEqual(orden, ['AURORA', 'BRUJULA', 'CEDRO', 'DUNA', 'ESTRELLA', 'OASIS', 'MESETA', 'KIOSCO', 'LAGUNA']);
  const antes = muestra.map(x => x.projectCode);
  R.ordenarPorUrgencia(muestra, HOY);
  assert.deepEqual(muestra.map(x => x.projectCode), antes, 'no cambia el arreglo original');
});
await prueba('antigüedad del atraso: 1 a 30, 31 a 60, 61 a 90 y más de 90 días, y solo para lo atrasado', () => {
  assert.equal(R.antiguedadDe(1), 'a1_30');
  assert.equal(R.antiguedadDe(30), 'a1_30');
  assert.equal(R.antiguedadDe(31), 'a31_60');
  assert.equal(R.antiguedadDe(60), 'a31_60');
  assert.equal(R.antiguedadDe(61), 'a61_90');
  assert.equal(R.antiguedadDe(90), 'a61_90');
  assert.equal(R.antiguedadDe(91), 'a91_mas');
  assert.equal(R.antiguedadDe(447), 'a91_mas');
  assert.equal(R.antiguedadDeProceso(p('A', { scheduledPaymentDate: '2026-10-12' }), HOY), 'a1_30', '20 días de atraso');
  assert.equal(R.antiguedadDeProceso(p('A', { scheduledPaymentDate: '2026-08-20' }), HOY), 'a61_90', '73 días de atraso');
  assert.equal(R.antiguedadDeProceso(p('A', { scheduledPaymentDate: '2026-11-01' }), HOY), undefined, 'vence hoy: no está atrasada');
  assert.equal(R.antiguedadDeProceso(p('A'), HOY), undefined, 'sin fecha');
  assert.equal(R.antiguedadDeProceso(p('A', { status: 'Pagado', scheduledPaymentDate: '2026-01-01' }), HOY), undefined, 'cobrada');
  assert.deepEqual(R.ANTIGUEDADES.map(a => R.TEXTO_ANTIGUEDAD[a]), ['1 a 30 días', '31 a 60 días', '61 a 90 días', 'Más de 90 días']);
});
await prueba('por cobrar con y sin IVA, y lo atrasado partido por antigüedad (cada moneda aparte)', () => {
  const iva = [
    p('A1', { collectionAmount: 1160, subtotal: 1000, scheduledPaymentDate: '2026-10-12' }),
    p('A2', { collectionAmount: 2320, subtotal: 2000, scheduledPaymentDate: '2026-09-20' }),
    p('A3', { collectionAmount: 580, subtotal: 500, scheduledPaymentDate: '2026-08-20' }),
    p('A4', { collectionAmount: 1160, subtotal: 1000, scheduledPaymentDate: '2026-05-01' }),
    p('A5', { collectionAmount: 1160, subtotal: 1000, scheduledPaymentDate: '2026-12-01' }),
    p('A6', { collectionAmount: 700 }),
    p('A7', { collectionAmount: 5000, subtotal: 5000, currency: 'USD', scheduledPaymentDate: '2026-10-01' }),
    p('A8', { collectionAmount: 9999, subtotal: 8620, status: 'Pagado', paidAt: '2026-10-05' }),
    p('A9', { collectionAmount: 4000, subtotal: 3448, phase: 'Por iniciar' }),
  ];
  const mxn = R.resumenPorCobrar(iva, HOY, 'MXN');
  assert.equal(mxn.total, 1160 + 2320 + 580 + 1160 + 1160 + 700, 'con IVA: lo cobrado y lo sin iniciar no cuentan');
  assert.equal(mxn.totalSinIva, 1000 + 2000 + 500 + 1000 + 1000 + 700, 'sin IVA; la que no trae subtotal usa su monto');
  assert.deepEqual(mxn.atrasadas.a1_30, { monto: 1160, cuenta: 1 });
  assert.deepEqual(mxn.atrasadas.a31_60, { monto: 2320, cuenta: 1 });
  assert.deepEqual(mxn.atrasadas.a61_90, { monto: 580, cuenta: 1 });
  assert.deepEqual(mxn.atrasadas.a91_mas, { monto: 1160, cuenta: 1 });
  const suma = R.ANTIGUEDADES.reduce((s, a) => s + mxn.atrasadas[a].monto, 0);
  assert.equal(suma, mxn.porTramo.atrasado.monto, 'los cuatro grupos suman lo mismo que el tramo «Atrasado»');
  assert.equal(R.ANTIGUEDADES.reduce((s, a) => s + mxn.atrasadas[a].cuenta, 0), mxn.porTramo.atrasado.cuenta);
  const usd = R.resumenPorCobrar(iva, HOY, 'USD');
  assert.equal(usd.total, 5000);
  assert.equal(usd.totalSinIva, 5000, 'en dólares no hay IVA');
  assert.deepEqual(usd.atrasadas.a31_60, { monto: 5000, cuenta: 1 }, '31 días: ya es del segundo grupo');
  assert.deepEqual(usd.atrasadas.a1_30, { monto: 0, cuenta: 0 });
  assert.equal(R.montoSinIva(p('X', { collectionAmount: 580, subtotal: 500 })), 500);
  assert.equal(R.montoSinIva(p('X', { collectionAmount: 580 })), 580);
  assert.equal(R.montoSinIva({}), 0);
});
const cli = (cod: string, client: string, extra: Partial<import('../../src/lib/cobranza/resumen').ProcesoOrdenable> = {}) => ({ ...p(cod, extra), client });
const listaOrden = [
  cli('P1', 'Zeta', { collectionAmount: 100, scheduledPaymentDate: '2026-11-20' }),
  cli('P2', 'alfa', { collectionAmount: 300, scheduledPaymentDate: '2026-10-10' }),
  cli('P3', 'Beta', { collectionAmount: 200 }),
  cli('P4', 'Álamo', { collectionAmount: 50, currency: 'USD', scheduledPaymentDate: '2026-10-15' }),
  cli('P5', 'Beta', { collectionAmount: 400, status: 'Pagado', paidAt: '2026-10-05', scheduledPaymentDate: '2026-10-01' }),
];
const codigos = (orden: import('../../src/lib/cobranza/resumen').Orden | null) => R.ordenarFacturas(listaOrden, HOY, orden).map(x => x.projectCode);
await prueba('orden de la lista: sin elegir va por urgencia; por cliente, vencimiento y monto en las dos direcciones, sin mezclar monedas ni perder lo sin fecha', () => {
  assert.deepEqual(codigos(null), ['P2', 'P4', 'P1', 'P3', 'P5'], 'urgencia: atrasados, por vencer, sin fecha, cobrados');
  assert.deepEqual(codigos({ col: 'cliente', dir: 'asc' }), ['P4', 'P2', 'P5', 'P3', 'P1'], 'A a Z sin importar acentos ni mayúsculas; el empate («Beta») va por vencimiento');
  assert.deepEqual(codigos({ col: 'cliente', dir: 'desc' }), ['P1', 'P5', 'P3', 'P2', 'P4']);
  assert.deepEqual(codigos({ col: 'vencimiento', dir: 'asc' }), ['P5', 'P2', 'P4', 'P1', 'P3'], 'la cobrada cuenta con su fecha de cobro; la sin fecha, al final');
  assert.deepEqual(codigos({ col: 'vencimiento', dir: 'desc' }), ['P1', 'P4', 'P2', 'P5', 'P3'], 'la sin fecha sigue al final al invertir');
  assert.deepEqual(codigos({ col: 'monto', dir: 'desc' }), ['P5', 'P2', 'P3', 'P1', 'P4'], 'primero los pesos, de mayor a menor, y al final los dólares');
  assert.deepEqual(codigos({ col: 'monto', dir: 'asc' }), ['P1', 'P3', 'P2', 'P5', 'P4'], 'los pesos primero también de menor a mayor');
  const antes = listaOrden.map(x => x.projectCode);
  R.ordenarFacturas(listaOrden, HOY, { col: 'monto', dir: 'desc' });
  assert.deepEqual(listaOrden.map(x => x.projectCode), antes, 'no cambia el arreglo original');
});
await prueba('encabezados: el primer toque ordena (monto de mayor a menor), el segundo invierte y el tercero vuelve a urgencia; otra columna empieza de nuevo', () => {
  assert.deepEqual(R.siguienteOrden(null, 'cliente'), { col: 'cliente', dir: 'asc' });
  assert.deepEqual(R.siguienteOrden({ col: 'cliente', dir: 'asc' }, 'cliente'), { col: 'cliente', dir: 'desc' });
  assert.equal(R.siguienteOrden({ col: 'cliente', dir: 'desc' }, 'cliente'), null);
  assert.deepEqual(R.siguienteOrden(null, 'monto'), { col: 'monto', dir: 'desc' });
  assert.deepEqual(R.siguienteOrden({ col: 'monto', dir: 'desc' }, 'monto'), { col: 'monto', dir: 'asc' });
  assert.equal(R.siguienteOrden({ col: 'monto', dir: 'asc' }, 'monto'), null);
  assert.deepEqual(R.siguienteOrden({ col: 'monto', dir: 'asc' }, 'vencimiento'), { col: 'vencimiento', dir: 'asc' });
  assert.equal(R.descripcionOrden(null), 'por urgencia');
  assert.equal(R.descripcionOrden({ col: 'monto', dir: 'desc' }), 'por monto, de mayor a menor (pesos primero)');
  assert.equal(R.descripcionOrden({ col: 'cliente', dir: 'asc' }), 'por cliente, de la A a la Z');
  assert.equal(R.descripcionOrden({ col: 'vencimiento', dir: 'asc' }), 'por vencimiento, la más antigua primero');
});
await prueba('vencimiento en la lista: los días van en la pastilla («20 días de atraso», «Vence en 5 días», «Pagada») y la fecha debajo', () => {
  const v = (extra: Partial<import('../../src/lib/cobranza/resumen').ProcesoResumen>) => R.vencimientoParaLista(p('A', extra), HOY);
  assert.deepEqual(v({ scheduledPaymentDate: '2026-10-12' }), { tramo: 'atrasado', texto: '20 días de atraso', fecha: '2026-10-12', verbo: 'venció el' });
  assert.equal(v({ scheduledPaymentDate: '2026-10-31' }).texto, '1 día de atraso');
  assert.equal(v({ scheduledPaymentDate: '2026-11-01' }).texto, 'Vence hoy');
  assert.equal(v({ scheduledPaymentDate: '2026-11-02' }).texto, 'Vence mañana');
  assert.deepEqual(v({ scheduledPaymentDate: '2026-11-06' }), { tramo: 'semana', texto: 'Vence en 5 días', fecha: '2026-11-06', verbo: 'vence el' });
  assert.deepEqual(v({ scheduledPaymentDate: '2026-12-15' }), { tramo: 'por_vencer', texto: 'Vence en 44 días', fecha: '2026-12-15', verbo: 'vence el' });
  assert.deepEqual(v({}), { tramo: 'sin_fecha', texto: 'Sin fecha de pago' });
  assert.deepEqual(v({ phase: 'Por iniciar' }), { tramo: 'por_iniciar', texto: 'Por iniciar' });
  assert.deepEqual(v({ status: 'Pagado', paidAt: '2026-10-05', invoiceCreatedAt: '2026-06-15' }), { tramo: 'cobrado', texto: 'Pagada', fecha: '2026-10-05', verbo: 'cobrada el', tardo: 112 });
  assert.equal(v({ status: 'Pagado', paidAt: '2026-10-05' }).tardo, undefined, 'sin fecha de factura no se sabe cuánto tardó');
});
await prueba('lo que tardan en pagar: días de la factura al cobro y su mediana; un cobro anterior a la factura es error de captura y no cuenta', () => {
  const c = (factura?: string, cobro?: string) => ({ invoiceCreatedAt: factura, paidAt: cobro });
  assert.equal(R.diasDeCobro(c('2026-06-15', '2026-06-15')), 0, 'el mismo día');
  assert.equal(R.diasDeCobro(c('2026-06-15', '2026-10-05T18:00:00.000Z')), 112, 'la fecha con hora también sirve');
  assert.equal(R.diasDeCobro(c('2026-10-05', '2026-06-15')), null, 'cobro antes que la factura');
  assert.equal(R.diasDeCobro(c(undefined, '2026-06-15')), null);
  assert.equal(R.diasDeCobro(c('2026-06-15', undefined)), null);
  assert.deepEqual(R.medianaDiasDeCobro([c('2026-01-01', '2026-01-11'), c('2026-01-01', '2026-01-21'), c('2026-01-01', '2026-01-31')]), { mediana: 20, cuenta: 3 });
  assert.deepEqual(R.medianaDiasDeCobro([c('2026-01-01', '2026-01-11'), c('2026-01-01', '2026-01-21')]), { mediana: 15, cuenta: 2 }, 'con cantidad par, el punto medio');
  assert.deepEqual(R.medianaDiasDeCobro([c('2026-01-01', '2026-01-11'), c(undefined, '2026-01-21'), c('2026-02-01', '2026-01-01')]), { mediana: 10, cuenta: 1 }, 'solo cuentan las que traen las dos fechas y bien puestas');
  assert.equal(R.medianaDiasDeCobro([]), null);
  assert.equal(R.medianaDiasDeCobro([c(undefined, undefined)]), null);
});
await prueba('serie mensual: lo cobrado en su mes de pago, lo demás en el mes de su fecha, sin huecos y con el mes actual', () => {
  const s = R.serieMensual(muestra, HOY, 'MXN');
  assert.deepEqual(s.map(x => x.mes), ['2026-09', '2026-10', '2026-11', '2026-12']);
  assert.deepEqual(s[0], { mes: '2026-09', cobrado: 150000, atrasado: 0, semana: 0, porVencer: 0 });
  assert.deepEqual(s[1], { mes: '2026-10', cobrado: 320000, atrasado: 830000, semana: 0, porVencer: 0 });
  assert.deepEqual(s[2], { mes: '2026-11', cobrado: 0, atrasado: 0, semana: 310000, porVencer: 290000 });
  assert.deepEqual(s[3], { mes: '2026-12', cobrado: 0, atrasado: 0, semana: 0, porVencer: 260000 });
  const usd = R.serieMensual(muestra, HOY, 'USD');
  assert.deepEqual(usd.map(x => x.mes), ['2026-11', '2026-12'], 'incluye el mes actual aunque no tenga nada');
  assert.equal(usd[1].porVencer, 90000);
  assert.deepEqual(R.serieMensual([p('X'), p('Y', { phase: 'Por iniciar' })], HOY, 'MXN'), [], 'sin fechas no hay nada que graficar');
  const hueco = R.serieMensual([p('A', { scheduledPaymentDate: '2026-08-10' }), p('B', { scheduledPaymentDate: '2027-02-10' })], HOY, 'MXN');
  assert.deepEqual(hueco.map(x => x.mes), ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02'], 'cruza el año sin saltarse meses');
});
await prueba('montos compactos para los ejes: «$450», «$1.5 mil», «$600 mil», «$1.15 M», «$12 M»', () => {
  assert.equal(R.fmtCompacto(0), '$0');
  assert.equal(R.fmtCompacto(450), '$450');
  assert.equal(R.fmtCompacto(1500), '$1.5 mil');
  assert.equal(R.fmtCompacto(2000), '$2 mil');
  assert.equal(R.fmtCompacto(600000), '$600 mil');
  assert.equal(R.fmtCompacto(1150000), '$1.15 M');
  assert.equal(R.fmtCompacto(1200000), '$1.2 M');
  assert.equal(R.fmtCompacto(2000000), '$2 M');
  assert.equal(R.fmtCompacto(12000000), '$12 M');
  assert.equal(R.fmtCompacto(-2500000), '-$2.5 M');
});
await prueba('pasos del proceso: los que aplican (más el actual) y cuál sigue', () => {
  assert.equal(pasosDelProceso('Factura creada').length, 9, 'sin lista guardada, todos');
  const aplican = ['Por iniciar', 'Factura creada', 'Factura enviada', 'Cobranza programada', 'Pagada'];
  assert.deepEqual(pasosDelProceso('Factura creada', aplican), aplican);
  assert.deepEqual(pasosDelProceso('GR / Migo', aplican), ['Por iniciar', 'Factura creada', 'Factura enviada', 'GR / Migo', 'Cobranza programada', 'Pagada'], 'el paso en que ya va se queda a la vista');
  assert.equal(siguientePaso('Factura creada', aplican), 'Factura enviada');
  assert.equal(siguientePaso('Factura enviada', aplican), 'Cobranza programada');
  assert.equal(siguientePaso('Cobranza programada', aplican), 'Pagada');
  assert.equal(siguientePaso('Pagada', aplican), undefined);
  assert.equal(siguientePaso('Factura enviada'), 'Subida al portal', 'sin lista guardada sigue el flujo completo');
  assert.equal(siguientePaso('Atrasada'), undefined);
  assert.equal(siguientePaso(undefined), undefined);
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
const proceso = (codigo: string, extra: Record<string, unknown> = {}) => {
  const c = { project_code: codigo, client: 'Cliente Alfa', client_id: clienteA, phase: 'Factura enviada', status: 'Al día', currency: 'MXN', collection_amount: 50000, invoice_created_at: '2026-10-01', credit_days: 30, scheduled_payment_date: '2026-10-31', ...extra };
  const cols = Object.keys(c);
  return id(`insert into collection_processes (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning id`, Object.values(c));
};
const fila = (pid: string) => una(`select phase, status, paid_at::text as paid_at from collection_processes where id = $1`, [pid]);
const bitacora = async (pid: string) => (await pg.query<any>(`select action, comments from collection_audit_log where collection_process_id = $1 order by "timestamp"`, [pid])).rows;

await prueba('la lista de procesos trae los pasos que aplican guardados en cada uno (y nada si no hay)', async () => {
  const a = await proceso('LST-1', { applicable_phases: JSON.stringify(['Por iniciar', 'Factura creada', 'Pagada']) });
  const b = await proceso('LST-2');
  const lista = ((await ep.lista.run({}, dueno)) as any).processes;
  assert.deepEqual(lista.find((x: any) => x.id === a).applicablePhases, ['Por iniciar', 'Factura creada', 'Pagada']);
  assert.equal(lista.find((x: any) => x.id === b).applicablePhases, undefined);
});
await prueba('pasar a «Pagada» deja el estatus en «Pagado», sella la fecha de pago y queda en la bitácora como «Marcado como pagado»', async () => {
  const pid = await proceso('PAG-1');
  await ep.guardar.run({ id: pid, phase: 'Pagada' }, dueno);
  const f = await fila(pid);
  assert.equal(f.phase, 'Pagada');
  assert.equal(f.status, 'Pagado');
  assert.equal(f.paid_at, new Date().toISOString().split('T')[0]);
  const b = await bitacora(pid);
  assert.equal(b.length, 1);
  assert.equal(b[0].action, 'Marcado como pagado');
  assert.equal(b[0].comments, 'Factura enviada → Pagada');
  const lista = ((await ep.lista.run({ projectCode: 'PAG-1' }, dueno)) as any).processes;
  assert.equal(lista[0].effectiveStatus, 'Pagado', 'ya no sale «Atrasado» aunque su fecha de pago esté vencida');
});
await prueba('pasar a «Pagada» no pisa un estatus que viene en el mismo guardado ni cambia una fecha de pago que ya había', async () => {
  const pid = await proceso('PAG-2', { paid_at: '2026-09-15' });
  await ep.guardar.run({ id: pid, phase: 'Pagada', status: 'Al día' }, dueno);
  const f = await fila(pid);
  assert.equal(f.status, 'Al día', 'lo que manda la persona manda');
  assert.equal(f.paid_at, '2026-09-15');
});
await prueba('reabrir un proceso pagado lo devuelve a «Al día» y le quita la fecha de pago; las demás fases no tocan el estatus', async () => {
  const pid = await proceso('PAG-3');
  await ep.guardar.run({ id: pid, phase: 'Pagada' }, dueno);
  await ep.guardar.run({ id: pid, phase: 'Cobranza programada' }, dueno);
  const f = await fila(pid);
  assert.equal(f.status, 'Al día');
  assert.equal(f.paid_at, null);
  const otra = await proceso('PAG-4');
  await ep.guardar.run({ id: otra, phase: 'Cobranza programada' }, dueno);
  assert.equal((await fila(otra)).status, 'Al día');
  assert.equal((await bitacora(otra))[0].action, 'Fase actualizada');
  const pagadoAMano = await proceso('PAG-5', { phase: 'Cobranza programada', status: 'Pagado' });
  await ep.guardar.run({ id: pagadoAMano, phase: 'Factura enviada' }, dueno);
  assert.equal((await fila(pagadoAMano)).status, 'Pagado', 'solo se reabre al salir de «Pagada»');
});

// ── El detalle de una factura (src/lib/cobranza/detalle.ts): pasos que se muestran, fechas y datos editables ──
const DT = await import('../../src/lib/cobranza/detalle');

await prueba('detalle: sin razón social salen solo los pasos básicos, con la fecha de cada paso hecho y «sigue» en el que toca', () => {
  const pasos = DT.pasosVisibles({ phase: 'Factura enviada', invoiceCreatedAt: '2026-08-01', invoiceSentAt: '2026-08-03T17:00:00.000Z' });
  assert.deepEqual(pasos, [
    { paso: 'Factura creada', estado: 'hecho', fecha: '2026-08-01' },
    { paso: 'Factura enviada', estado: 'hecho', fecha: '2026-08-03' },
    { paso: 'Cobranza programada', estado: 'sigue' },
    { paso: 'Pagada', estado: 'pendiente' },
  ]);
  assert.equal(DT.pasoQueSigue(pasos), 'Cobranza programada');
});
await prueba('detalle: los pasos que aplican (guardados o de la razón social) y los que ya tienen fecha aunque no apliquen', () => {
  const guardados = DT.pasosVisibles({ phase: 'Factura enviada', applicablePhases: ['Por iniciar', 'Factura creada', 'Factura enviada', 'Subida al portal', 'Cobranza programada', 'Pagada'] });
  assert.deepEqual(guardados.map(x => x.paso), ['Factura creada', 'Factura enviada', 'Subida al portal', 'Cobranza programada', 'Pagada']);
  assert.equal(DT.pasoQueSigue(guardados), 'Subida al portal');
  const porBanderas = DT.pasosVisibles({ phase: 'Factura creada' }, { requiresProforma: true, requiresGr: true });
  assert.deepEqual(porBanderas.map(x => x.paso), ['Proforma creada', 'Proforma enviada', 'Factura creada', 'Factura enviada', 'GR / Migo', 'Cobranza programada', 'Pagada']);
  const conFecha = DT.pasosVisibles({ phase: 'Cobranza programada', portalUploadedAt: '2026-08-05T10:00:00.000Z' });
  assert.ok(conFecha.some(x => x.paso === 'Subida al portal' && x.estado === 'hecho' && x.fecha === '2026-08-05'), 'un paso que ya pasó se muestra aunque hoy no aplique');
  const enOtroPaso = DT.pasosVisibles({ phase: 'GR / Migo', applicablePhases: ['Factura creada', 'Pagada'] });
  assert.ok(enOtroPaso.some(x => x.paso === 'GR / Migo'), 'el paso en que va siempre sale');
});
await prueba('detalle: «Por iniciar» deja todo pendiente y sin «sigue»; «Pagada» deja todo hecho con la fecha de cobro; sin fase o «Atrasada», sin pasos', () => {
  const porIniciar = DT.pasosVisibles({ phase: 'Por iniciar', invoiceCreatedAt: '2026-08-01' });
  assert.ok(porIniciar.length > 0 && porIniciar.every(x => x.estado === 'pendiente' && !x.fecha));
  assert.ok(!porIniciar.some(x => x.paso === 'Por iniciar'), '«Por iniciar» no es un paso que se complete');
  assert.equal(DT.pasoQueSigue(porIniciar), undefined);
  const pagada = DT.pasosVisibles({ phase: 'Pagada', invoiceCreatedAt: '2026-08-01', paidAt: '2026-09-10' });
  assert.ok(pagada.every(x => x.estado === 'hecho'));
  assert.equal(pagada.at(-1)?.fecha, '2026-09-10');
  assert.equal(DT.pasoQueSigue(pagada), undefined);
  assert.deepEqual(DT.pasosVisibles({ phase: 'Atrasada' }), []);
  assert.deepEqual(DT.pasosVisibles({}), []);
});
await prueba('detalle: fechas para leer y qué impide usar una fecha de cobro', () => {
  assert.equal(DT.fechaConAnio('2026-08-26'), '26 ago 2026');
  assert.equal(DT.fechaConAnio('2026-01-05T18:00:00.000Z'), '5 ene 2026');
  assert.equal(DT.fechaConAnio(undefined), '');
  assert.equal(DT.fechaDePaso('2026-08-26', '2026-12-22'), '26 ago', 'de este año, sin año');
  assert.equal(DT.fechaDePaso('2025-08-26', '2026-12-22'), '26 ago 2025');
  assert.equal(DT.problemaFechaDeCobro('2026-12-22', '2026-12-22'), undefined, 'hoy se puede');
  assert.equal(DT.problemaFechaDeCobro('2026-12-01', '2026-12-22'), undefined);
  assert.match(DT.problemaFechaDeCobro('2026-12-23', '2026-12-22') ?? '', /después de hoy/);
  assert.match(DT.problemaFechaDeCobro('', '2026-12-22') ?? '', /fecha en que llegó el depósito/);
  assert.match(DT.problemaFechaDeCobro('2026-02-30', '2026-12-22') ?? '', /no es una fecha válida/);
});
const baseDetalle = DT.camposDeFactura({
  phase: 'Factura enviada', invoiceNumber: 'F-1', invoiceCreatedAt: '2026-08-01T00:00:00.000Z', subtotal: 1000, collectionAmount: 1160, clientPo: 'OC-1',
  creditDays: 30, scheduledPaymentDate: '2026-08-31', billingEntityId: 'e1', projectCode: ' P-1 ', notes: 'nota',
});
await prueba('detalle: los campos salen del servidor como texto y solo se manda lo que cambió', () => {
  assert.deepEqual([baseDetalle.invoiceCreatedAt, baseDetalle.subtotal, baseDetalle.total, baseDetalle.proyecto, baseDetalle.paidAt, baseDetalle.valorEnDeal], ['2026-08-01', '1000', '1160', 'P-1', '', '']);
  const sin = { otraMoneda: false, fechaProgramadaTocada: false };
  assert.deepEqual(DT.armarGuardado(baseDetalle, baseDetalle, sin), {}, 'sin cambios no se manda nada');
  const editado = { ...baseDetalle, invoiceNumber: 'F-2', creditDays: '45', notes: '', clientPo: '' };
  assert.deepEqual(DT.armarGuardado(editado, baseDetalle, sin), { invoiceNumber: 'F-2', creditDays: 45, notes: '', clientPo: '' }, 'vacío borra la nota y la OC');
  assert.deepEqual(DT.camposCambiados(editado, baseDetalle).map(k => DT.NOMBRE_DEL_CAMPO[k]), ['folio', 'OC del cliente', 'días de crédito', 'notas']);
  assert.deepEqual(DT.armarGuardado({ ...baseDetalle, valorEnDeal: '500' }, baseDetalle, sin), {}, 'el valor en la moneda del deal solo existe con otra moneda');
  assert.deepEqual(DT.armarGuardado({ ...baseDetalle, valorEnDeal: '' }, { ...baseDetalle, valorEnDeal: '500' }, { otraMoneda: true, fechaProgramadaTocada: false }), { dealSubtotal: 0 }, 'vacío lo borra');
});
await prueba('detalle: la fecha programada solo se manda si se tocó (vacía pide recalcularla) y la fecha de cobro va con «Pagada»', () => {
  assert.deepEqual(DT.armarGuardado({ ...baseDetalle, creditDays: '60' }, baseDetalle, { otraMoneda: false, fechaProgramadaTocada: false }), { creditDays: 60 }, 'sin tocar la fecha, el servidor la recalcula con los días nuevos');
  assert.deepEqual(DT.armarGuardado({ ...baseDetalle, scheduledPaymentDate: '' }, baseDetalle, { otraMoneda: false, fechaProgramadaTocada: true }), { scheduledPaymentDate: '' });
  assert.deepEqual(DT.armarGuardado(baseDetalle, baseDetalle, { otraMoneda: false, fechaProgramadaTocada: true }), { scheduledPaymentDate: '2026-08-31' }, 'tocada y regresada a lo mismo: se manda tal cual, como un ajuste a mano');
  assert.deepEqual(DT.armarGuardado({ ...baseDetalle, phase: 'Pagada', paidAt: '2026-09-02' }, baseDetalle, { otraMoneda: false, fechaProgramadaTocada: false }), { phase: 'Pagada', paidAt: '2026-09-02' });
  const pagada = { ...baseDetalle, phase: 'Pagada', paidAt: '2026-09-02' };
  assert.deepEqual(DT.armarGuardado({ ...pagada, paidAt: '2026-09-01' }, pagada, { otraMoneda: false, fechaProgramadaTocada: false }), { paidAt: '2026-09-01' }, 'corregir la fecha de una ya pagada');
  assert.deepEqual(DT.armarGuardado({ ...pagada, notes: 'otra' }, pagada, { otraMoneda: false, fechaProgramadaTocada: false }), { notes: 'otra' }, 'si no cambió, la fecha de cobro no viaja');
});
await prueba('detalle: lo que no se puede guardar se dice, y al volver a leer se queda lo que la persona no ha guardado', () => {
  const hoy = '2026-12-22';
  assert.equal(DT.problemaAlGuardar(baseDetalle, baseDetalle, hoy), undefined);
  assert.match(DT.problemaAlGuardar({ ...baseDetalle, invoiceNumber: ' ' }, baseDetalle, hoy) ?? '', /folio/);
  assert.match(DT.problemaAlGuardar({ ...baseDetalle, total: '' }, baseDetalle, hoy) ?? '', /con IVA/);
  assert.match(DT.problemaAlGuardar({ ...baseDetalle, phase: 'Pagada', paidAt: '2026-12-30' }, baseDetalle, hoy) ?? '', /después de hoy/);
  assert.match(DT.problemaAlGuardar({ ...baseDetalle, phase: 'Pagada', paidAt: '' }, baseDetalle, hoy) ?? '', /depósito/);
  const nueva = { ...baseDetalle, phase: 'Cobranza programada', creditDays: '45', scheduledPaymentDate: '2026-09-15' };
  const mezcla = DT.mezclarCampos({ ...baseDetalle, notes: 'a medio escribir', phase: 'Pagada' }, baseDetalle, nueva);
  assert.deepEqual([mezcla.notes, mezcla.creditDays, mezcla.scheduledPaymentDate, mezcla.phase], ['a medio escribir', '45', '2026-09-15', 'Pagada']);
  assert.equal(DT.mezclarCampos({ ...baseDetalle, phase: 'Pagada' }, baseDetalle, nueva, ['phase']).phase, 'Cobranza programada', 'forzar toma lo del servidor');
});

// ── Fecha de cobro al guardar (saveCollectionProcess con paidAt) ──
const hoyMexico = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
const enDias = (dias: number) => { const d = new Date(`${hoyMexico()}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + dias); return d.toISOString().slice(0, 10); };

await prueba('fecha de cobro: «Marcar como pagada» con la fecha del depósito la guarda tal cual y la bitácora la dice', async () => {
  const pid = await proceso('COB-1');
  await ep.guardar.run({ id: pid, phase: 'Pagada', paidAt: '2026-12-01' }, dueno);
  const f = await fila(pid);
  assert.deepEqual([f.phase, f.status, f.paid_at], ['Pagada', 'Pagado', '2026-12-01']);
  const b = await bitacora(pid);
  assert.equal(b.length, 1);
  assert.deepEqual([b[0].action, b[0].comments], ['Marcado como pagado', 'Factura enviada → Pagada, cobrada el 1 dic 2026']);
});
await prueba('fecha de cobro: sin fecha sigue como antes (la de hoy) y la de hoy en México se acepta aunque en UTC ya sea mañana', async () => {
  const sinFecha = await proceso('COB-2');
  await ep.guardar.run({ id: sinFecha, phase: 'Pagada' }, dueno);
  assert.equal((await fila(sinFecha)).paid_at, new Date().toISOString().split('T')[0]);
  const hoy = await proceso('COB-3');
  await ep.guardar.run({ id: hoy, phase: 'Pagada', paidAt: hoyMexico() }, dueno);
  assert.equal((await fila(hoy)).paid_at, hoyMexico());
});
await prueba('fecha de cobro: una fecha futura, vacía o mal escrita se rechaza con un mensaje claro y no se escribe nada', async () => {
  const pid = await proceso('COB-4');
  await rechaza(() => ep.guardar.run({ id: pid, phase: 'Pagada', paidAt: enDias(2) }, dueno), 'no puede ser después de hoy');
  await rechaza(() => ep.guardar.run({ id: pid, phase: 'Pagada', paidAt: '' }, dueno), 'Falta la fecha de cobro');
  await rechaza(() => ep.guardar.run({ id: pid, phase: 'Pagada', paidAt: '01/12/2026' }, dueno), 'no es una fecha válida');
  await rechaza(() => ep.guardar.run({ id: pid, phase: 'Pagada', paidAt: '2026-02-30' }, dueno), 'no es una fecha válida');
  const f = await fila(pid);
  assert.deepEqual([f.phase, f.status, f.paid_at], ['Factura enviada', 'Al día', null]);
  assert.equal((await bitacora(pid)).length, 0);
});
await prueba('fecha de cobro: en una factura ya pagada se corrige y queda en la bitácora con la de antes y la de ahora; la misma fecha no anota nada', async () => {
  const pid = await proceso('COB-5');
  await ep.guardar.run({ id: pid, phase: 'Pagada', paidAt: '2026-12-01' }, dueno);
  await ep.guardar.run({ id: pid, paidAt: '2026-11-28' }, dueno);
  const f = await fila(pid);
  assert.deepEqual([f.phase, f.status, f.paid_at], ['Pagada', 'Pagado', '2026-11-28']);
  const b = await bitacora(pid);
  assert.deepEqual([b.at(-1).action, b.at(-1).comments], ['Editado', 'Cambió: fecha de cobro (era 1 dic 2026, ahora 28 nov 2026)']);
  await ep.guardar.run({ id: pid, phase: 'Pagada', paidAt: '2026-11-28' }, dueno);
  assert.equal((await bitacora(pid)).length, b.length, 'mandar la misma fecha no deja otro renglón');
  await rechaza(() => ep.guardar.run({ id: pid, paidAt: enDias(1) }, dueno), 'no puede ser después de hoy');
  assert.equal((await fila(pid)).paid_at, '2026-11-28');
});
await prueba('fecha de cobro: solo va en una factura pagada o que pasa a «Pagada»', async () => {
  const pid = await proceso('COB-6');
  await rechaza(() => ep.guardar.run({ id: pid, paidAt: '2026-12-01' }, dueno), 'solo va en una factura pagada');
  await rechaza(() => ep.guardar.run({ id: pid, phase: 'Cobranza programada', paidAt: '2026-12-01' }, dueno), 'solo va en una factura pagada');
  const f = await fila(pid);
  assert.deepEqual([f.phase, f.paid_at], ['Factura enviada', null]);
  await rechaza(() => ep.guardar.run({ id: pid, phase: 'Pagada', paidAt: '2026-12-01' }, otro), 'permisos');
});
await prueba('bitácora: folio, días de crédito, fecha programada y notas también dicen qué cambió, aunque en el mismo guardado cambie el paso', async () => {
  const pid = await proceso('COB-7', { invoice_number: 'F-7', notes: 'vieja' });
  await ep.guardar.run({ id: pid, invoiceNumber: 'F-7B', creditDays: 45, notes: 'nueva', scheduledPaymentDate: '2026-12-15' }, dueno);
  const edit = (await bitacora(pid)).at(-1);
  assert.equal(edit.action, 'Editado');
  for (const campo of ['folio', 'días de crédito', 'fecha programada de pago', 'notas']) assert.ok(edit.comments.includes(campo), `la bitácora debía decir «${campo}»: ${edit.comments}`);
  await ep.guardar.run({ id: pid, phase: 'Cobranza programada', notes: 'otra más' }, dueno);
  const ultimos = (await bitacora(pid)).slice(-2).map((x: any) => [x.action, x.comments]);
  assert.deepEqual(ultimos, [['Fase actualizada', 'Factura enviada → Cobranza programada'], ['Editado', 'Cambió: notas']]);
  await ep.guardar.run({ id: pid, invoiceNumber: 'F-7B', creditDays: 45, notes: 'otra más' }, dueno);
  const igual = (await bitacora(pid)).at(-1);
  assert.ok(!igual.comments?.includes('Cambió'), 'mandar lo mismo no anota cambios');
});

await prueba('acceso: Owner, Finanzas o la lista de personas; nadie más, ni en el servidor ni en Clientes', async () => {
  const { puedeVerCobranza, COBRANZA_TAMBIEN_PARA } = await import('../../src/lib/cobranza/acceso');
  const { exigirAccesoCobranza } = await import('../../src/serverUtils/cobranza/facturas');
  const { exigirAccesoClientes } = await import('../../src/serverUtils/clientes/acceso');
  const deLaLista = COBRANZA_TAMBIEN_PARA[0];
  assert.ok(puedeVerCobranza({ role: 'Owner' }));
  assert.ok(puedeVerCobranza({ role: 'Analista', purchaseLevel: 'Finanzas' }));
  assert.ok(puedeVerCobranza({ role: 'Head', purchaseLevel: 'Aprobador', email: deLaLista.toUpperCase() }), 'el correo de la lista sin importar mayúsculas');
  assert.ok(!puedeVerCobranza({ role: 'Socio', purchaseLevel: 'Aprobador', email: 'otra@ejemplo.test' }));
  assert.ok(!puedeVerCobranza({ role: 'Head', purchaseLevel: 'Aprobador' }));
  assert.ok(!puedeVerCobranza(null));
  const ctx = (u: object) => ({ user: u }) as any;
  assert.doesNotThrow(() => exigirAccesoCobranza(ctx({ role: 'Head', purchaseLevel: 'Aprobador', email: deLaLista }), 'x'));
  assert.doesNotThrow(() => exigirAccesoClientes(ctx({ role: 'Head', purchaseLevel: 'Aprobador', email: deLaLista })));
  assert.throws(() => exigirAccesoCobranza(ctx({ role: 'Socio', purchaseLevel: 'Socios', email: 'otra@ejemplo.test' }), 'x'));
  assert.throws(() => exigirAccesoClientes(ctx({ role: 'Socio', purchaseLevel: 'Socios', email: 'otra@ejemplo.test' })));
});

await prueba('línea de pasos: a quién le toca y qué hacer en una o dos palabras; atrasada nos toca cobrar; pagada sin texto', async () => {
  const { lineaDePasos } = await import('../../src/lib/cobranza/lineaDePasos');
  const cinco = ['Por iniciar', 'Factura creada', 'Factura enviada', 'Cobranza programada', 'Pagada'];
  const t = (l: { turno: string | null; accion: string | null }) => [l.turno, l.accion];
  const a = lineaDePasos({ phase: 'Factura enviada', applicablePhases: cinco }, { pagada: false, atrasada: false });
  assert.deepEqual([a.pasos.length, a.actual, a.estado, a.paso, ...t(a)], [5, 2, 'en_curso', 'Factura enviada', 'cliente', 'Dar fecha']);
  // Sin lista guardada van los 9 pasos: de «Factura enviada» sigue subir al portal, y luego el cliente da entrada.
  const nueve = lineaDePasos({ phase: 'Factura enviada' }, { pagada: false, atrasada: false });
  assert.deepEqual([nueve.pasos.length, nueve.actual, ...t(nueve)], [9, 4, 'nosotros', 'Subir al portal']);
  assert.deepEqual(t(lineaDePasos({ phase: 'Subida al portal' }, { pagada: false, atrasada: false })), ['cliente', 'Dar entrada']);
  assert.deepEqual(t(lineaDePasos({ phase: 'Proforma creada' }, { pagada: false, atrasada: false })), ['nosotros', 'Mandar proforma']);
  assert.deepEqual(t(lineaDePasos({ phase: 'Proforma enviada' }, { pagada: false, atrasada: false })), ['nosotros', 'Facturar']);
  assert.deepEqual(t(lineaDePasos({ phase: 'Factura creada' }, { pagada: false, atrasada: false })), ['nosotros', 'Mandar factura']);
  const prog = lineaDePasos({ phase: 'Cobranza programada', applicablePhases: cinco }, { pagada: false, atrasada: false });
  assert.deepEqual(t(prog), ['cliente', 'Pagar'], 'la fecha ya la dice la columna «Cobro»');
  // Atrasada: si esperábamos al cliente, ya nos toca a nosotros; con fecha confirmada se cobra, sin ella se pide.
  const tarde = lineaDePasos({ phase: 'Cobranza programada', applicablePhases: cinco }, { pagada: false, atrasada: true, fechaConfirmada: true });
  assert.deepEqual([tarde.estado, tarde.paso, tarde.actual, ...t(tarde)], ['atrasada', 'Cobranza programada', 3, 'nosotros', 'Cobrar']);
  const tardeSinFecha = lineaDePasos({ phase: 'Factura enviada', applicablePhases: cinco }, { pagada: false, atrasada: true });
  assert.deepEqual(t(tardeSinFecha), ['nosotros', 'Pedir fecha']);
  // Atrasada pero lo que sigue es nuestro (no se ha mandado la factura): se dice eso, no «Cobrar».
  assert.deepEqual(t(lineaDePasos({ phase: 'Factura creada', applicablePhases: cinco }, { pagada: false, atrasada: true })), ['nosotros', 'Mandar factura']);
  const faseAtrasada = lineaDePasos({ phase: 'Atrasada', applicablePhases: cinco }, { pagada: false, atrasada: false, fechaConfirmada: true });
  assert.deepEqual([faseAtrasada.estado, faseAtrasada.actual, faseAtrasada.paso, ...t(faseAtrasada)], ['atrasada', 3, 'Cobranza programada', 'nosotros', 'Cobrar']);
  const pagada = lineaDePasos({ phase: 'Pagada', applicablePhases: cinco }, { pagada: true, atrasada: false });
  assert.deepEqual([pagada.estado, pagada.actual, ...t(pagada)], ['pagada', 4, null, null]);
  // Sin fase y sin lista: arranca en «Por iniciar» y lo que toca es facturar (la proforma es opcional).
  const sinFase = lineaDePasos({}, { pagada: false, atrasada: false });
  assert.deepEqual([sinFase.actual, sinFase.paso, ...t(sinFase)], [0, 'Por iniciar', 'nosotros', 'Facturar']);
  assert.deepEqual(t(lineaDePasos({ phase: 'Por iniciar', applicablePhases: cinco }, { pagada: false, atrasada: false })), ['nosotros', 'Facturar']);
});

await prueba('grupos de la lista: fecha confirmada solo si el cliente programó; sin programar no enseña fecha; pasada del crédito = atrasada', async () => {
  const G = await import('../../src/lib/cobranza/grupos');
  const hoy = '2026-12-23';
  const corta = (iso?: string) => (iso ? iso.slice(5, 10) : '');
  const f = (x: object) => ({ currency: 'MXN', collectionAmount: 116000, ...x }) as any;
  const programada = f({ projectCode: 'P1', phase: 'Cobranza programada', scheduledPaymentDate: '2027-01-15', invoiceCreatedAt: '2026-11-15' });
  const porProgramar = f({ projectCode: 'P2', phase: 'Factura enviada', scheduledPaymentDate: '2027-01-20', invoiceCreatedAt: '2026-12-11' });
  const pasadaSinProgramar = f({ projectCode: 'P3', phase: 'Factura enviada', scheduledPaymentDate: '2026-12-08', invoiceCreatedAt: '2026-10-09' });
  const vencidaProgramada = f({ projectCode: 'P4', phase: 'Cobranza programada', scheduledPaymentDate: '2026-11-30' });
  const porFacturar = f({ projectCode: 'P5', phase: 'Por iniciar' });
  const cobrada = f({ projectCode: 'P6', phase: 'Pagada', status: 'Pagado', invoiceCreatedAt: '2026-11-10', paidAt: '2026-12-02' });
  const sinFechaConfirmada = f({ projectCode: 'P7', phase: 'Cobranza programada', invoiceCreatedAt: '2026-12-01' });
  assert.equal(G.grupoDe(programada, hoy), 'programadas');
  assert.equal(G.grupoDe(porProgramar, hoy), 'por_programar');
  assert.equal(G.grupoDe(pasadaSinProgramar, hoy), 'atrasadas', 'opción A: se pasó del crédito sin programar = atrasada');
  assert.equal(G.grupoDe(vencidaProgramada, hoy), 'atrasadas');
  assert.equal(G.grupoDe(porFacturar, hoy), 'por_facturar');
  assert.equal(G.grupoDe(cobrada, hoy), 'cobradas');
  assert.equal(G.grupoDe(sinFechaConfirmada, hoy), 'por_programar', 'programada pero sin fecha: no hay fecha que enseñar');
  assert.deepEqual(G.fechaDeFila(programada, hoy, corta), { principal: 'Paga 01-15', detalle: 'en 23 días', tono: 'firme', confirmada: true });
  const pp = G.fechaDeFila(porProgramar, hoy, corta);
  assert.deepEqual([pp.principal, pp.detalle, pp.tono], ['Sin fecha', 'facturada hace 12 días', 'gris']);
  assert.ok(!JSON.stringify(pp).includes('01-20'), 'la fecha calculada por crédito no se enseña');
  assert.deepEqual(G.fechaDeFila(pasadaSinProgramar, hoy, corta), { principal: 'Sin fecha de pago', detalle: 'se pasó del crédito hace 15 días', tono: 'rojo' });
  assert.deepEqual(G.fechaDeFila(vencidaProgramada, hoy, corta), { principal: 'Venció 11-30', detalle: 'hace 23 días', tono: 'rojo', confirmada: true });
  assert.deepEqual(G.fechaDeFila(cobrada, hoy, corta), { principal: '12-02', detalle: 'tardó 22 días', tono: 'gris' });
  assert.deepEqual(G.fechaDeFila(porFacturar, hoy, corta), { principal: 'Sin factura', tono: 'gris' });
  const usd = f({ projectCode: 'P8', phase: 'Factura enviada', currency: 'USD', collectionAmount: 5000, scheduledPaymentDate: '2027-02-01', invoiceCreatedAt: '2026-12-01' });
  const grupos = G.agruparFacturas([cobrada, porFacturar, porProgramar, programada, pasadaSinProgramar, vencidaProgramada, usd], hoy, null);
  assert.deepEqual(grupos.map(g => g.grupo), ['atrasadas', 'programadas', 'por_programar', 'por_facturar', 'cobradas']);
  assert.deepEqual(grupos[0].procesos.map((p: any) => p.projectCode), ['P4', 'P3'], 'atrasadas: la más vieja primero');
  assert.deepEqual(grupos[2].procesos.map((p: any) => p.projectCode), ['P8', 'P2'], 'por programar: la que lleva más tiempo facturada primero');
  assert.deepEqual(grupos[2].totales, [{ currency: 'USD', monto: 5000 }, { currency: 'MXN', monto: 116000 }], 'cada moneda se suma aparte');
  const porMonto = G.agruparFacturas([porProgramar, usd, programada], hoy, { col: 'monto', dir: 'desc' });
  assert.deepEqual(porMonto.map(g => g.grupo), ['programadas', 'por_programar'], 'con orden elegido, los grupos se quedan');
});

console.log(`\n${n - fallas}/${n} pruebas pasan`);
process.exit(fallas ? 1 : 0);
