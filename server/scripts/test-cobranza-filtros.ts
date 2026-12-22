// Filtros de la pantalla de Cobranza (src/lib/cobranza/filtros.ts). Datos inventados.  uso: npx tsx scripts/test-cobranza-filtros.ts
import assert from 'node:assert/strict';
import { SIN_FILTROS, aplicarFiltros, claveCliente, esDelMes, hayFiltros, rangoDelPeriodo, type Filtros } from '../../src/lib/cobranza/filtros';

let n = 0, fallas = 0;
function prueba(nombre: string, fn: () => void) {
  n++;
  try { fn(); console.log(`ok   ${nombre}`); } catch (e) { fallas++; console.log(`FALLA ${nombre}: ${(e as Error).message}`); }
}
const HOY = '2026-12-22';
const f = (x: Partial<Filtros>): Filtros => ({ ...SIN_FILTROS, ...x });
const facturas = [
  { id: 'a', client: 'Álfa', currency: 'MXN', billingEntityId: 'e1', phase: 'Pagada', status: 'Pagado', paidAt: '2026-03-10', scheduledPaymentDate: '2026-02-01', invoiceCreatedAt: '2026-01-05' },
  { id: 'b', client: 'alfa', currency: 'USD', billingEntityId: 'e2', phase: 'Factura enviada', scheduledPaymentDate: '2027-01-15', invoiceCreatedAt: '2026-11-20' },
  { id: 'c', client: 'Beta', currency: 'MXN', billingEntityId: 'e1', phase: 'Factura enviada', scheduledPaymentDate: '2025-08-30', invoiceCreatedAt: '2025-07-01' },
  { id: 'd', client: 'Beta', currency: 'MXN', billingEntityId: 'e1', phase: 'Factura creada' },
];
const ids = (x: Filtros, m: 'MXN' | 'USD' | null = null) => aplicarFiltros(facturas, x, m, HOY).map(p => p.id).join('');

prueba('sin filtros entran todas', () => { assert.equal(ids(SIN_FILTROS), 'abcd'); assert.equal(hayFiltros(SIN_FILTROS, null), false); });
prueba('cliente sin importar acentos ni mayúsculas; empresa y moneda se suman', () => {
  assert.equal(ids(f({ clientes: [claveCliente('ALFA')] })), 'ab');
  assert.equal(ids(f({ clientes: ['alfa', 'beta'], empresa: 'e1' })), 'acd');
  assert.equal(ids(SIN_FILTROS, 'USD'), 'b');
});
prueba('periodo por fecha de pago (la real si ya se cobró) o de factura; sin esa fecha no entra', () => {
  assert.equal(ids(f({ periodo: 'este_anio' })), 'a');
  assert.equal(ids(f({ periodo: 'anio_pasado' })), 'c');
  assert.equal(ids(f({ periodo: 'proximos_3' })), 'b');
  assert.equal(ids(f({ periodo: 'este_anio', fecha: 'factura' })), 'ab');
  assert.equal(ids(f({ periodo: 'rango', desde: '2026-03-10', hasta: '2026-03-10' })), 'a');
  assert.equal(ids(f({ periodo: 'rango', hasta: '2025-12-31' })), 'c');
});
prueba('rangos: últimos 6 meses desde el día 1; próximos 3 cruza de año', () => {
  assert.deepEqual(rangoDelPeriodo(f({ periodo: 'ultimos_6' }), HOY), { desde: '2026-07-01', hasta: HOY });
  assert.deepEqual(rangoDelPeriodo(f({ periodo: 'proximos_3' }), HOY), { desde: HOY, hasta: '2027-03-22' });
});
prueba('mes de la gráfica: el de pago, en la moneda que se grafica', () => {
  assert.equal(facturas.filter(p => esDelMes(p, '2026-03', 'MXN', HOY)).map(p => p.id).join(''), 'a');
  assert.equal(facturas.filter(p => esDelMes(p, '2027-01', 'MXN', HOY)).length, 0);
  assert.equal(facturas.filter(p => esDelMes(p, '2027-01', 'USD', HOY)).map(p => p.id).join(''), 'b');
});

console.log(`\n${n - fallas}/${n} pruebas pasan`);
process.exit(fallas ? 1 : 0);
