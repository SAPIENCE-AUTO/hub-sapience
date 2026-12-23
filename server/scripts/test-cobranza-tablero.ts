// Banner fijo, plazos y gráficas de Cobranza (src/lib/cobranza/tablero.ts). Datos inventados.  uso: npx tsx scripts/test-cobranza-tablero.ts
import assert from 'node:assert/strict';
import { resumenPorCobrar } from '../../src/lib/cobranza/resumen';
import {
  cifraCorta, cumpleSeleccion, mesCorto, nombreMes, plazoDe, plazoDeProceso, porPlazo, resumenBanner, serieAntiguedad, serieDiasDePago,
  serieLoQueViene, seriePorCliente, sumarMeses, tituloSeleccion, ventanaDeMeses, type Seleccion,
} from '../../src/lib/cobranza/tablero';

let n = 0, fallas = 0;
function prueba(nombre: string, fn: () => void) {
  n++;
  try { fn(); console.log(`ok   ${nombre}`); } catch (e) { fallas++; console.log(`FALLA ${nombre}: ${(e as Error).message}`); }
}

const HOY = '2026-12-22';
const enviada = 'Factura enviada';
// a, b: vencidas en pesos (la más vieja 52 días); c: vence en 9 días; d: enero; e: marzo; f: julio (después de los 6 meses); g: sin fecha;
// h: dólares vencida; i: dólares en enero; j, k: cobradas (35 y 95 días); l: por iniciar (no cuenta); m: cobrada en dólares (10 días).
const facturas = [
  { id: 'a', client: 'Álfa', currency: 'MXN', phase: enviada, collectionAmount: 100_000, subtotal: 86_207, scheduledPaymentDate: '2026-10-31', invoiceCreatedAt: '2026-08-01' },
  { id: 'b', client: 'Beta', currency: 'MXN', phase: enviada, collectionAmount: 50_000, scheduledPaymentDate: '2026-12-18' },
  { id: 'c', client: 'alfa', currency: 'MXN', phase: enviada, collectionAmount: 200_000, scheduledPaymentDate: '2026-12-31' },
  { id: 'd', client: 'Gama', currency: 'MXN', phase: enviada, collectionAmount: 300_000, scheduledPaymentDate: '2027-01-20' },
  { id: 'e', client: 'Gama', currency: 'MXN', phase: enviada, collectionAmount: 40_000, scheduledPaymentDate: '2027-03-05' },
  { id: 'f', client: 'Delta', currency: 'MXN', phase: enviada, collectionAmount: 10_000, scheduledPaymentDate: '2027-07-01' },
  { id: 'g', client: 'Delta', currency: 'MXN', phase: enviada, collectionAmount: 7_000 },
  { id: 'h', client: 'Beta', currency: 'USD', phase: enviada, collectionAmount: 5_000, scheduledPaymentDate: '2026-08-26' },
  { id: 'i', client: 'Beta', currency: 'USD', phase: enviada, collectionAmount: 2_000, scheduledPaymentDate: '2027-01-10' },
  { id: 'j', client: 'ALFA', currency: 'MXN', phase: 'Pagada', status: 'Pagado', collectionAmount: 80_000, invoiceCreatedAt: '2026-01-01', paidAt: '2026-02-05', scheduledPaymentDate: '2026-01-31' },
  { id: 'k', client: 'Beta', currency: 'MXN', phase: 'Pagada', status: 'Pagado', collectionAmount: 60_000, invoiceCreatedAt: '2026-03-01', paidAt: '2026-06-04', scheduledPaymentDate: '2026-04-01' },
  { id: 'l', client: 'Beta', currency: 'MXN', phase: 'Por iniciar', collectionAmount: 999_000 },
  { id: 'm', client: 'Beta', currency: 'USD', phase: 'Pagada', status: 'Pagado', collectionAmount: 1_000, invoiceCreatedAt: '2026-05-01', paidAt: '2026-05-11' },
];
const ids = (s: Seleccion) => facturas.filter(p => cumpleSeleccion(p, s, HOY)).map(p => p.id).join('');

prueba('meses: sumar cruza de año, nombres y ejes en español', () => {
  assert.equal(sumarMeses('2026-12', 1), '2027-01');
  assert.equal(sumarMeses('2026-01', -12), '2025-01');
  assert.equal(sumarMeses('2026-03', -3), '2025-12');
  assert.equal(nombreMes('2027-01'), 'enero');
  assert.equal(nombreMes('2027-01', true), 'enero de 2027');
  assert.equal(mesCorto('2026-09'), 'sep 26');
});

prueba('cifras cortas: millones con un decimal, miles redondeados, dólares con su clave', () => {
  assert.equal(cifraCorta(12_345_678, 'MXN'), '$12.3 M');
  assert.equal(cifraCorta(2_000_000, 'MXN'), '$2 M');
  assert.equal(cifraCorta(654_321, 'MXN'), '$654 mil');
  assert.equal(cifraCorta(31_250, 'USD'), 'USD 31 mil');
  assert.equal(cifraCorta(0, 'MXN'), '$0');
});

prueba('plazo: de lo que todavía no vence, por cuánto falta (hoy cuenta como 0)', () => {
  assert.equal(plazoDe(0), 'p0_30');
  assert.equal(plazoDe(30), 'p0_30');
  assert.equal(plazoDe(31), 'p31_60');
  assert.equal(plazoDe(91), 'p91_mas');
  assert.equal(plazoDeProceso(facturas[2], HOY), 'p0_30');
  assert.equal(plazoDeProceso(facturas[3], HOY), 'p0_30'); // 29 días
  assert.equal(plazoDeProceso(facturas[4], HOY), 'p61_90'); // 73 días
  assert.equal(plazoDeProceso(facturas[0], HOY), undefined); // vencida
  assert.equal(plazoDeProceso(facturas[6], HOY), undefined); // sin fecha
  const r = porPlazo(facturas, HOY, 'MXN');
  assert.deepEqual(r.p0_30, { monto: 500_000, cuenta: 2 });
  assert.deepEqual(r.p61_90, { monto: 40_000, cuenta: 1 });
  assert.deepEqual(r.p91_mas, { monto: 10_000, cuenta: 1 });
});

prueba('banner: lo que se debe, lo vencido y lo que vence este mes y el que entra, por moneda', () => {
  const b = resumenBanner(facturas, HOY);
  assert.equal(b.mesActual, '2026-12');
  assert.equal(b.mesSiguiente, '2027-01');
  assert.equal(b.MXN.porCobrar, 707_000);
  assert.equal(b.MXN.porCobrarFacturas, 7);
  assert.equal(b.MXN.vencido, 150_000);
  assert.equal(b.MXN.vencidas, 2);
  assert.equal(b.MXN.masVieja, 52);
  assert.deepEqual(b.MXN.restoDelMes, { monto: 200_000, cuenta: 1 }); // b (18 dic) ya está vencida: no cuenta aquí
  assert.deepEqual(b.MXN.mesSiguiente, { monto: 300_000, cuenta: 1 });
  assert.equal(b.USD.vencido, 5_000);
  assert.equal(b.USD.masVieja, 118);
  assert.deepEqual(b.USD.mesSiguiente, { monto: 2_000, cuenta: 1 });
  // Lo mismo que la tarjeta de siempre.
  assert.equal(b.MXN.porCobrar, resumenPorCobrar(facturas, HOY, 'MXN').total);
});

prueba('lo que viene: todo lo vencido junto, seis meses desde este, «Después» y lo sin fecha aparte', () => {
  const { barras, sinFecha } = serieLoQueViene(facturas, HOY, 'MXN');
  assert.deepEqual(barras.map(x => x.clave), ['vencido', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05', 'despues']);
  assert.equal(barras[0].vencido, 150_000);
  assert.equal(barras[1].porVencer, 200_000);
  assert.equal(barras[2].porVencer, 300_000);
  assert.equal(barras[4].porVencer, 40_000);
  assert.equal(barras[7].porVencer, 10_000);
  assert.deepEqual(sinFecha, { monto: 7_000, cuenta: 1 });
  const total = barras.reduce((s, x) => s + x.vencido + x.porVencer, 0) + sinFecha.monto;
  assert.equal(total, resumenBanner(facturas, HOY).MXN.porCobrar);
  // Sin nada después del sexto mes, no sale «Después».
  assert.ok(!serieLoQueViene(facturas.filter(p => p.id !== 'f'), HOY, 'MXN').barras.some(x => x.clave === 'despues'));
});

prueba('por cliente: el mismo cliente con o sin acentos es uno; de más a menos; el resto en «Otros»', () => {
  const r = seriePorCliente(facturas, HOY, 'MXN');
  assert.deepEqual(r.map(x => x.clave), ['gama', 'alfa', 'beta', 'delta']);
  const alfa = r.find(x => x.clave === 'alfa')!;
  assert.equal(alfa.vencido, 100_000);
  assert.equal(alfa.porVencer, 200_000);
  assert.equal(alfa.cuenta, 2);
  const corta = seriePorCliente(facturas, HOY, 'MXN', 2);
  assert.equal(corta.length, 3);
  assert.equal(corta[2].clave, 'otros');
  assert.equal(corta[2].cliente, 'Otros 2 clientes');
  assert.deepEqual(corta[2].claves, ['beta', 'delta']);
  assert.equal(corta.reduce((s, x) => s + x.total, 0), 707_000);
  // Con uno solo de sobra no se junta: se enseña.
  assert.equal(seriePorCliente(facturas, HOY, 'MXN', 3).length, 4);
});

prueba('antigüedad: de lo más viejo vencido a lo más lejano por vencer; suma lo que tiene fecha', () => {
  const r = serieAntiguedad(facturas, HOY, 'MXN');
  assert.deepEqual(r.map(x => x.etiqueta), ['Hace +90', 'Hace 61-90', 'Hace 31-60', 'Hace 1-30', 'En 0-30', 'En 31-60', 'En 61-90', 'En +90']);
  assert.equal(r[2].vencido, 100_000); // 52 días
  assert.equal(r[3].vencido, 50_000);
  assert.equal(r[4].porVencer, 500_000);
  assert.equal(r.reduce((s, x) => s + x.vencido + x.porVencer, 0), 700_000);
});

prueba('días en pagar: la mediana por cliente, del que más tarda al que menos, sin importar la moneda', () => {
  const { barras, general } = serieDiasDePago(facturas, HOY);
  assert.deepEqual(barras.map(x => [x.clave, x.mediana, x.cuenta]), [['beta', 53, 2], ['alfa', 35, 1]]);
  assert.equal(barras[0].minimo, 10);
  assert.equal(barras[0].maximo, 95);
  assert.deepEqual(general, { mediana: 35, cuenta: 3 });
  assert.deepEqual(serieDiasDePago([], HOY), { barras: [], general: null });
});

prueba('ventana de meses: 12 atrás y 6 adelante, y dice si quedó algo fuera', () => {
  const serie = ['2025-11', '2025-12', '2026-06', '2027-06', '2027-07'].map(mes => ({ mes }));
  const { serie: dentro, recortada } = ventanaDeMeses(serie, HOY);
  assert.deepEqual(dentro.map(x => x.mes), ['2025-12', '2026-06', '2027-06']);
  assert.equal(recortada, true);
  assert.equal(ventanaDeMeses(dentro, HOY).recortada, false);
});

prueba('lo tocado: qué facturas forma cada barra o cifra (sin moneda, las dos)', () => {
  assert.equal(ids({ tipo: 'viene', clave: 'vencido' }), 'abh');
  assert.equal(ids({ tipo: 'viene', clave: 'vencido', moneda: 'MXN' }), 'ab');
  assert.equal(ids({ tipo: 'viene', clave: '2027-01' }), 'di');
  assert.equal(ids({ tipo: 'viene', clave: '2026-12', moneda: 'MXN' }), 'c');
  assert.equal(ids({ tipo: 'viene', clave: 'despues', moneda: 'MXN' }), 'f');
  assert.equal(ids({ tipo: 'cliente', claves: ['alfa'], nombre: 'Álfa', moneda: 'MXN' }), 'ac');
  assert.equal(ids({ tipo: 'antiguedad', grupo: 'a31_60', moneda: 'MXN' }), 'a');
  assert.equal(ids({ tipo: 'antiguedad', grupo: 'a91_mas' }), 'h');
  assert.equal(ids({ tipo: 'pago', clave: 'beta', nombre: 'Beta' }), 'km');
  assert.equal(ids({ tipo: 'mes', mes: '2026-02', moneda: 'MXN' }), 'j');
  // La ventana suma lo mismo que la barra.
  const barra = serieLoQueViene(facturas, HOY, 'MXN').barras[2];
  const suma = facturas.filter(p => cumpleSeleccion(p, { tipo: 'viene', clave: '2027-01', moneda: 'MXN' }, HOY)).reduce((s, p) => s + p.collectionAmount, 0);
  assert.equal(suma, barra.porVencer);
});

prueba('títulos de lo tocado, en llano', () => {
  assert.equal(tituloSeleccion({ tipo: 'viene', clave: 'vencido' }, HOY), 'Todo lo vencido');
  assert.equal(tituloSeleccion({ tipo: 'viene', clave: '2026-12' }, HOY), 'Vence en lo que queda de diciembre');
  assert.equal(tituloSeleccion({ tipo: 'viene', clave: '2027-01', moneda: 'USD' }, HOY), 'Vence en enero de 2027, en dólares');
  assert.equal(tituloSeleccion({ tipo: 'viene', clave: 'despues', moneda: 'MXN' }, HOY), 'Vence después de mayo de 2027, en pesos');
  assert.equal(tituloSeleccion({ tipo: 'mes', mes: '2026-06', moneda: 'MXN' }, HOY), 'Pagado o vencido en junio de 2026, en pesos');
  assert.equal(tituloSeleccion({ tipo: 'mes', mes: '2027-02', moneda: 'MXN' }, HOY), 'Pago en febrero de 2027, en pesos');
  assert.equal(tituloSeleccion({ tipo: 'cliente', claves: ['alfa'], nombre: 'Álfa', moneda: 'MXN' }, HOY), 'Lo que debe Álfa, en pesos');
  assert.equal(tituloSeleccion({ tipo: 'antiguedad', grupo: 'p0_30' }, HOY), 'Vencen en 30 días o menos');
  assert.equal(tituloSeleccion({ tipo: 'pago', clave: 'beta', nombre: 'Beta' }, HOY), 'Lo que tardó Beta en pagar');
});

console.log(`\n${n - fallas}/${n} pruebas pasan`);
process.exit(fallas ? 1 : 0);
