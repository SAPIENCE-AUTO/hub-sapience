// Pruebas del Excel de Cobranza (src/lib/cobranza/exportar.ts y src/components/cobranza/excel.ts): los renglones de cada hoja salen con las mismas
// cuentas que la pantalla (resumenPorCobrar, agruparPorDeal, resumenGlobalDeals), y el Excel real (exceljs) trae sus hojas, encabezados, formatos y
// totales con fórmulas que suman justo los renglones de la tabla. Todos los datos son inventados.
// uso: node server/node_modules/.bin/tsx server/scripts/test-cobranza-excel.ts      (desde la raíz del repo)
//      GUARDAR_EN=<carpeta> … además deja los Excel de ejemplo en esa carpeta, para abrirlos y verlos.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { COLOR_ESTADO, armarLibroCobranza, descargarExcelCobranza, formatoMoneda, posiciones, type DatosExcelCobranza } from '../../src/components/cobranza/excel';
import {
  filasDeDeals, filasDeFacturas, filasDeFacturasDeDeals, filasPorCliente, nombreDeArchivo, ordenarMonedas, textoDeFiltros, type FacturaExportable,
} from '../../src/lib/cobranza/exportar';
import { SIN_FILTROS } from '../../src/lib/cobranza/filtros';
import { agruparPorDeal, ordenarDeals, resumenGlobalDeals, type DealFacturable } from '../../src/lib/cobranza/porDeal';
import { ordenarFacturas, resumenPorCobrar, tramoDe, type Moneda } from '../../src/lib/cobranza/resumen';
import { ALERTA, EXITO, GRIS, PELIGRO } from '../../src/lib/toolColors';

let n = 0;
let fallas = 0;
async function prueba(nombre: string, fn: () => void | Promise<void>) {
  n++;
  try {
    await fn();
    console.log(`ok   ${nombre}`);
  } catch (e) {
    fallas++;
    const { actual, expected } = e as { actual?: unknown; expected?: unknown };
    const detalle = actual !== undefined || expected !== undefined ? ` (salió ${JSON.stringify(actual)}, se esperaba ${JSON.stringify(expected)})` : '';
    console.log(`FALLA ${nombre}: ${process.env.VERBOSO ? (e as Error).stack : (e as Error).message.split('\n')[0]}${detalle}`);
  }
}

// ── Datos inventados ─────────────────────────────────────────────────────────
const HOY = '2026-12-22';
const AHORA = new Date('2026-12-22T20:05:00Z'); // 14:05 en la Ciudad de México
const UUID = (k: number) => `${String(k).repeat(8)}-1111-2222-3333-44444444444${k % 10}`;

const factura = (id: string, o: Partial<FacturaExportable>): FacturaExportable => ({ id, phase: 'Factura enviada', currency: 'MXN', ...o });
const MARCA = { client: 'Marca Ejemplo', legalName: 'Marca Ejemplo SA de CV' };
const CAFE = { client: 'Café Ejemplar', legalName: 'Café Ejemplar SA de CV' };
const BEBIDAS = { client: 'Bebidas Demo', legalName: 'Bebidas Demo SAPI de CV' };

const FACTURAS: FacturaExportable[] = [
  // 82 días de atraso; folio y OC solo con dígitos.
  factura('f1', {
    ...MARCA, dealId: 'd-1', dealName: 'Estudio Uno', projectCode: 'EJ-001 ', invoiceNumber: '1001', cfdiUuid: UUID(1), clientPo: '4500012345', billingEntityName: 'Operadora Ejemplo',
    subtotal: 100_000, collectionAmount: 116_000, invoiceCreatedAt: '2026-09-01', scheduledPaymentDate: '2026-10-01',
  }),
  // El mismo cliente escrito en mayúsculas; vence en 3 días.
  factura('f2', { client: 'MARCA EJEMPLO', dealId: 'd-1', dealName: 'Estudio Uno', invoiceNumber: 'A-1002', subtotal: 50_000, collectionAmount: 58_000, invoiceCreatedAt: '2026-11-25', scheduledPaymentDate: '2026-12-25' }),
  // En dólares, por vencer.
  factura('f3', { ...CAFE, dealId: 'd-2', dealName: 'Estudio Dos', currency: 'USD', invoiceNumber: '2001', subtotal: 2_000, collectionAmount: 2_320, invoiceCreatedAt: '2026-12-15', scheduledPaymentDate: '2027-02-13' }),
  // Heredada: sin desglose de IVA ni fecha de pago; el folio con cero a la izquierda se queda como texto.
  factura('f4', { ...CAFE, dealId: 'd-4', dealName: 'Estudio Cuatro', invoiceNumber: '0987', collectionAmount: 23_200, invoiceCreatedAt: '2026-06-10' }),
  // 22 días de atraso.
  factura('f5', { ...BEBIDAS, dealId: 'd-3', dealName: 'Estudio Tres', invoiceNumber: '3001', subtotal: 10_000, collectionAmount: 11_600, invoiceCreatedAt: '2026-10-31', scheduledPaymentDate: '2026-11-30' }),
  // Pagada: tardó 45 días.
  factura('f6', {
    ...MARCA, dealId: 'd-1', dealName: 'Estudio Uno', invoiceNumber: '1003', subtotal: 20_000, collectionAmount: 23_200, invoiceCreatedAt: '2026-10-01', scheduledPaymentDate: '2026-10-31',
    paidAt: '2026-11-15', phase: 'Pagada', status: 'Pagado',
  }),
  // Pagada en dólares a un deal en pesos, con su valor en el deal; tardó 20 días.
  factura('f7', {
    ...BEBIDAS, dealId: 'd-3', dealName: 'Estudio Tres', currency: 'USD', invoiceNumber: '3002', subtotal: 1_000, collectionAmount: 1_160, dealSubtotal: 17_500,
    invoiceCreatedAt: '2026-11-01', scheduledPaymentDate: '2026-11-30', paidAt: '2026-11-21', phase: 'Pagada', status: 'Pagado',
  }),
  // Proceso heredado «Por iniciar»: sin factura ni montos.
  factura('f8', { client: 'Marca Ejemplo', dealId: 'd-1', dealName: 'Estudio Uno', phase: 'Por iniciar' }),
  // Cancelada (solo la pide la pestaña Facturación; aquí entra en «Facturas de estos deals»).
  factura('f9', { ...MARCA, dealId: 'd-1', dealName: 'Estudio Uno', invoiceNumber: '1004', subtotal: 5_000, collectionAmount: 5_800, invoiceCreatedAt: '2026-11-20', scheduledPaymentDate: '2026-12-20', cancelledAt: '2026-12-01T10:00:00Z' }),
  // En dólares a un deal en pesos, sin su valor en el deal: no suma.
  factura('f10', { ...CAFE, dealId: 'd-4', dealName: 'Estudio Cuatro', currency: 'USD', invoiceNumber: '4002', subtotal: 2_000, collectionAmount: 2_320, invoiceCreatedAt: '2026-12-01', scheduledPaymentDate: '2026-12-31' }),
  // 120 días de atraso: la más vieja de Bebidas Demo.
  factura('f11', { ...BEBIDAS, dealId: 'd-3', dealName: 'Estudio Tres', invoiceNumber: '3003', subtotal: 30_000, collectionAmount: 34_800, invoiceCreatedAt: '2026-07-25', scheduledPaymentDate: '2026-08-24' }),
  // En euros.
  factura('f12', { ...MARCA, dealId: 'd-6', dealName: 'Estudio Seis', currency: 'EUR', invoiceNumber: '6001', subtotal: 1_000, collectionAmount: 1_160, invoiceCreatedAt: '2026-12-10', scheduledPaymentDate: '2027-01-09' }),
];
const porId = (id: string) => FACTURAS.find((f) => f.id === id)!;

const DEALS: DealFacturable[] = [
  { id: 'd-1', name: 'Estudio Uno', client: 'Marca Ejemplo', currency: 'MXN', price: 300_000, phase: 'Ganado', projects: [{ projectCode: 'EJ-001', status: 'Finalizado' }] },
  { id: 'd-2', name: 'Estudio Dos', client: 'Café Ejemplar', currency: 'USD', price: 2_000, phase: 'Ganado', projects: [{ projectCode: 'EJ-002', status: 'En curso' }] },
  { id: 'd-3', name: 'Estudio Tres', client: 'Bebidas Demo', currency: 'MXN', phase: 'Ganado', projects: [{ projectCode: 'EJ-003' }, { projectCode: 'EJ-013' }] },
  { id: 'd-4', name: 'Estudio Cuatro', client: 'Café Ejemplar', currency: 'MXN', price: 20_000, phase: 'Ganado', projects: [] },
  { id: 'd-5', name: 'Estudio Cinco', client: 'Café Ejemplar', currency: 'USD', price: 8_000, phase: 'Ganado', projects: [] },
  { id: 'd-6', name: 'Estudio Seis', client: 'Marca Ejemplo', currency: 'EUR', price: 1_000, phase: 'Ganado', projects: [] },
];

// Lo que ve la pantalla: la API no trae canceladas; «Pendientes» = todo menos lo cobrado, por urgencia; «Pagadas» = lo cobrado.
const VIGENTES = FACTURAS.filter((f) => !f.cancelledAt);
const PENDIENTES = ordenarFacturas(VIGENTES.filter((f) => tramoDe(f, HOY).tramo !== 'cobrado'), HOY, null);
const PAGADAS = ordenarFacturas(VIGENTES.filter((f) => tramoDe(f, HOY).tramo === 'cobrado'), HOY, null);
const RESUMENES = ordenarDeals(agruparPorDeal(DEALS, VIGENTES, HOY));
const MONEDAS: Moneda[] = ['MXN', 'USD'];

const sumaPor = <F,>(filas: F[], moneda: (f: F) => string, valor: (f: F) => number | undefined, m: string) =>
  Math.round(filas.filter((f) => moneda(f) === m).reduce((s, f) => s + (valor(f) ?? 0), 0) * 100) / 100;

// ── Renglones ────────────────────────────────────────────────────────────────
await prueba('cada factura sale con su estado y sus días como la pastilla de la lista, sus montos, fechas y datos de consulta', () => {
  const filas = new Map(filasDeFacturas(FACTURAS, HOY).map((f) => [f.id, f]));
  const uno = filas.get('f1')!;
  assert.deepEqual(
    [uno.cliente, uno.razonSocial, uno.deal, uno.proyecto, uno.folio, uno.folioFiscal, uno.oc, uno.empresa, uno.moneda, uno.sinIva, uno.conIva, uno.fechaFactura, uno.vence],
    ['Marca Ejemplo', 'Marca Ejemplo SA de CV', 'Estudio Uno', 'EJ-001', '1001', UUID(1), '4500012345', 'Operadora Ejemplo', 'MXN', 100_000, 116_000, '2026-09-01', '2026-10-01'],
  );
  assert.deepEqual([uno.estado, uno.textoEstado, uno.diasDeAtraso, uno.cobradaEl, uno.diasEnPagar, uno.fase], ['atrasado', '82 días de atraso', 82, undefined, undefined, 'Factura enviada']);
  assert.deepEqual([filas.get('f2')!.estado, filas.get('f2')!.textoEstado, filas.get('f2')!.diasDeAtraso], ['semana', 'Vence en 3 días', undefined]);
  assert.deepEqual([filas.get('f3')!.estado, filas.get('f3')!.textoEstado, filas.get('f3')!.moneda], ['por_vencer', 'Vence en 53 días', 'USD']);
  const cuatro = filas.get('f4')!;
  assert.deepEqual([cuatro.sinIva, cuatro.conIva, cuatro.sinDesgloseIva, cuatro.textoEstado, cuatro.vence], [23_200, 23_200, true, 'Sin fecha de pago', undefined]);
  const seis = filas.get('f6')!;
  assert.deepEqual([seis.estado, seis.textoEstado, seis.cobradaEl, seis.diasEnPagar, seis.sinDesgloseIva], ['cobrado', 'Pagada', '2026-11-15', 45, false]);
  const ocho = filas.get('f8')!;
  assert.deepEqual([ocho.estado, ocho.textoEstado, ocho.conIva, ocho.sinIva, ocho.fase, ocho.sinDesgloseIva], ['por_iniciar', 'Por iniciar', 0, 0, 'Por iniciar', false]);
  const nueve = filas.get('f9')!;
  assert.deepEqual([nueve.estado, nueve.textoEstado, nueve.diasDeAtraso], ['cancelada', 'Cancelada', undefined], 'cancelada no cuenta atraso');
  assert.equal(filas.get('f12')!.moneda, 'EUR');
  assert.deepEqual(filasDeFacturas(PENDIENTES, HOY).map((f) => f.id), PENDIENTES.map((f) => f.id), 'en el orden de la lista');
});

await prueba('los renglones de «Pendientes» suman lo mismo que la tarjeta «Por cobrar», con y sin IVA, por moneda', () => {
  const filas = filasDeFacturas(PENDIENTES, HOY);
  for (const m of MONEDAS) {
    const r = resumenPorCobrar(PENDIENTES, HOY, m);
    assert.equal(sumaPor(filas, (f) => f.moneda, (f) => f.conIva, m), r.total, `con IVA ${m}`);
    assert.equal(sumaPor(filas, (f) => f.moneda, (f) => f.sinIva, m), r.totalSinIva, `sin IVA ${m}`);
  }
  assert.deepEqual(ordenarMonedas(filas.map((f) => f.moneda)), ['MXN', 'USD', 'EUR']);
  assert.deepEqual(ordenarMonedas([]), ['MXN']);
});

await prueba('por cliente: el mismo cliente con o sin mayúsculas es uno; por cobrar, atrasado y la más vieja dan las cifras de la tarjeta', () => {
  const filas = filasPorCliente(VIGENTES, HOY);
  assert.deepEqual(filas.map((f) => `${f.moneda} ${f.cliente}`), [
    'MXN Marca Ejemplo', 'MXN Bebidas Demo', 'MXN Café Ejemplar', 'USD Café Ejemplar', 'USD Bebidas Demo', 'EUR Marca Ejemplo',
  ]);
  const marca = filas[0];
  assert.deepEqual(
    [marca.facturas, marca.facturasPorCobrar, marca.porCobrar, marca.porCobrarSinIva, marca.atrasado, marca.facturasAtrasadas, marca.masViejaVencida, marca.diasDeAtraso, marca.cobrado, marca.medianaDiasEnPagar],
    [4, 2, 174_000, 150_000, 116_000, 1, '2026-10-01', 82, 23_200, 45],
    'f1, f2 (MARCA EJEMPLO), f6 pagada y f8 por iniciar',
  );
  const bebidas = filas[1];
  assert.deepEqual([bebidas.atrasado, bebidas.facturasAtrasadas, bebidas.masViejaVencida, bebidas.diasDeAtraso], [46_400, 2, '2026-08-24', 120]);
  for (const m of MONEDAS) {
    const r = resumenPorCobrar(VIGENTES, HOY, m);
    assert.equal(sumaPor(filas, (f) => f.moneda, (f) => f.porCobrar, m), r.total, `por cobrar ${m}`);
    assert.equal(sumaPor(filas, (f) => f.moneda, (f) => f.porCobrarSinIva, m), r.totalSinIva, `sin IVA ${m}`);
    assert.equal(sumaPor(filas, (f) => f.moneda, (f) => f.atrasado, m), r.porTramo.atrasado.monto, `atrasado ${m}`);
    assert.equal(sumaPor(filas, (f) => f.moneda, (f) => f.facturasAtrasadas, m), r.porTramo.atrasado.cuenta, `atrasadas ${m}`);
    assert.equal(sumaPor(filas, (f) => f.moneda, (f) => f.facturasPorCobrar, m), r.cuenta, `cuántas por cobrar ${m}`);
    assert.equal(sumaPor(filas, (f) => f.moneda, (f) => f.cobrado, m), r.porTramo.cobrado.monto, `cobrado ${m}`);
  }
  assert.equal(filasPorCliente(FACTURAS, HOY).reduce((s, f) => s + f.facturas, 0), VIGENTES.length, 'las canceladas no cuentan');
});

await prueba('los deals salen con las cuentas de la pantalla y, sumados por moneda, dan la franja de «Por deal»', () => {
  const filas = filasDeDeals(RESUMENES);
  assert.deepEqual(filas.map((f) => f.deal), RESUMENES.map((r) => r.deal.name), 'en el orden de la lista');
  const uno = filas.find((f) => f.id === 'd-1')!;
  assert.deepEqual(
    [uno.cliente, uno.proyectos, uno.fase, uno.moneda, uno.precio, uno.facturado, uno.cobrado, uno.porCobrar, uno.atrasado, uno.porFacturar, uno.facturas, uno.terminadoConFalta],
    ['Marca Ejemplo', 'EJ-001', 'Ganado', 'MXN', 300_000, 170_000, 20_000, 150_000, 100_000, 130_000, 3, true],
  );
  assert.ok(Math.abs(uno.pctFacturado! - 170_000 / 300_000) < 1e-9);
  assert.equal(uno.avisos, 'Sus proyectos ya terminaron y falta facturar');
  const tres = filas.find((f) => f.id === 'd-3')!;
  assert.deepEqual([tres.precio, tres.pctFacturado, tres.facturado, tres.cobrado, tres.atrasado, tres.proyectos], [undefined, undefined, 57_500, 17_500, 40_000, 'EJ-003, EJ-013'], 'sin precio; la de dólares suma su valor en pesos');
  const cuatro = filas.find((f) => f.id === 'd-4')!;
  assert.deepEqual([cuatro.facturado, cuatro.pctFacturado, cuatro.porFacturar], [23_200, 1, 0], 'pasa el precio: el % se topa en 100, como la pantalla');
  assert.equal(cuatro.avisos, 'Lo facturado pasa el precio; Tiene facturas en otra moneda sin su valor en el deal: no suman');
  assert.equal(filas.find((f) => f.id === 'd-6')!.moneda, 'EUR');
  assert.match(filas.find((f) => f.id === 'd-6')!.avisos, /la pantalla no lo suma/);
  for (const m of MONEDAS) {
    const g = resumenGlobalDeals(RESUMENES, m);
    assert.equal(sumaPor(filas, (f) => f.moneda, (f) => f.precio, m), g.precio, `precio ${m}`);
    assert.equal(sumaPor(filas, (f) => f.moneda, (f) => f.facturado, m), g.facturado, `facturado ${m}`);
    assert.equal(sumaPor(filas, (f) => f.moneda, (f) => f.cobrado, m), g.cobrado, `cobrado ${m}`);
    assert.equal(sumaPor(filas, (f) => f.moneda, (f) => f.porCobrar, m), g.porCobrar, `por cobrar ${m}`);
    assert.equal(sumaPor(filas, (f) => f.moneda, (f) => f.atrasado, m), g.atrasado, `atrasado ${m}`);
    assert.equal(sumaPor(filas, (f) => f.moneda, (f) => f.porFacturar, m), g.porFacturar, `falta facturar ${m}`);
  }
});

await prueba('las facturas de estos deals: deal por deal, de la más vieja a la más reciente, y lo que suman a cada deal da su «Facturado»', () => {
  const filas = filasDeFacturasDeDeals(RESUMENES, FACTURAS, HOY);
  const orden = RESUMENES.map((r) => r.deal.id);
  const posDeal = (id: string) => orden.indexOf(porId(id).dealId!);
  assert.deepEqual(filas.map((f) => posDeal(f.id)), [...filas.map((f) => posDeal(f.id))].sort((a, b) => a - b), 'agrupadas en el orden de los deals');
  assert.deepEqual(filas.filter((f) => porId(f.id).dealId === 'd-1').map((f) => f.id), ['f1', 'f6', 'f9', 'f2', 'f8'], 'por fecha de factura; sin fecha al final');
  for (const r of RESUMENES) {
    const suyas = filas.filter((f) => porId(f.id).dealId === r.deal.id);
    assert.equal(Math.round(suyas.reduce((s, f) => s + (f.sumaAlDeal ?? 0), 0) * 100) / 100, r.facturado, `facturado de ${r.deal.name}`);
  }
  const siete = filas.find((f) => f.id === 'f7')!;
  assert.deepEqual([siete.moneda, siete.sinIva, siete.monedaDeal, siete.sumaAlDeal, siete.porQueNoSuma], ['USD', 1_000, 'MXN', 17_500, undefined]);
  assert.match(filas.find((f) => f.id === 'f8')!.porQueNoSuma!, /^Por iniciar/);
  assert.match(filas.find((f) => f.id === 'f9')!.porQueNoSuma!, /^Cancelada/);
  assert.match(filas.find((f) => f.id === 'f10')!.porQueNoSuma!, /otra moneda/);
  assert.equal(filas.find((f) => f.id === 'f10')!.sumaAlDeal, undefined);
  // Solo los deals que se pasen: sin d-1, sus facturas no salen.
  const sinUno = filasDeFacturasDeDeals(RESUMENES.filter((r) => r.deal.id !== 'd-1'), FACTURAS, HOY);
  assert.ok(sinUno.every((f) => porId(f.id).dealId !== 'd-1'));
});

await prueba('la línea de filtros dice la lista, el mes, el periodo con sus fechas, clientes, empresa, moneda y búsqueda; el archivo, la vista y la fecha', () => {
  const clientes = [{ clave: 'marca ejemplo', nombre: 'Marca Ejemplo' }, { clave: 'cafe ejemplar', nombre: 'Café Ejemplar' }, { clave: 'bebidas demo', nombre: 'Bebidas Demo' }];
  const empresas = [{ id: 'e-1', name: 'Operadora Ejemplo' }];
  assert.equal(textoDeFiltros({ vista: 'factura' }), 'Pendientes');
  assert.equal(textoDeFiltros({ vista: 'factura', ficha: 'cobrado', moneda: 'USD' }), 'Pagadas; Solo en dólares');
  assert.equal(
    textoDeFiltros({
      vista: 'factura', ficha: 'atrasado', antiguedad: 'a91_mas', filtros: { ...SIN_FILTROS, periodo: 'este_anio', clientes: ['marca ejemplo'], empresa: 'e-1' },
      moneda: 'MXN', busqueda: '  estudio   uno ', clientes, empresas, hoy: HOY,
    }),
    'Atrasadas de más de 90 días; Por fecha de pago: este año, del 01/01/2026 al 31/12/2026; Cliente: Marca Ejemplo; Empresa que factura: Operadora Ejemplo; Solo en pesos; Búsqueda: «estudio uno»',
  );
  assert.equal(textoDeFiltros({ vista: 'factura', ficha: 'todos', mes: '2026-11' }), 'Pendientes y pagadas; Pago en noviembre de 2026');
  assert.equal(textoDeFiltros({ vista: 'factura', ficha: 'semana', filtros: { ...SIN_FILTROS, periodo: 'rango', desde: '2026-12-01', fecha: 'factura' } }), 'Vencen esta semana; Por fecha de factura: desde el 01/12/2026');
  assert.equal(textoDeFiltros({ vista: 'factura', filtros: { ...SIN_FILTROS, periodo: 'ultimos_6' } }), 'Pendientes; Por fecha de pago: últimos 6 meses', 'sin «hoy» no dice fechas');
  assert.equal(textoDeFiltros({ vista: 'factura', filtros: { ...SIN_FILTROS, periodo: 'rango' } }), 'Pendientes', 'un rango vacío no filtra');
  // En «Por deal» solo cuentan cliente y moneda (el periodo y la empresa no aplican).
  assert.equal(
    textoDeFiltros({ vista: 'deal', fichaDeal: 'con_atraso', filtros: { ...SIN_FILTROS, periodo: 'este_anio', clientes: ['marca ejemplo', 'cafe ejemplar', 'bebidas demo'], empresa: 'e-1' }, clientes, empresas, hoy: HOY }),
    'Deals con atraso; Clientes: Marca Ejemplo, Café Ejemplar y Bebidas Demo',
  );
  assert.equal(textoDeFiltros({ vista: 'deal', fichaDeal: 'terminados', moneda: 'USD' }), 'Deals terminados por facturar; Solo en dólares');
  assert.equal(textoDeFiltros({ vista: 'deal', filtros: { ...SIN_FILTROS, clientes: ['cliente sin nombre'] } }), 'Todos los deals; Cliente: cliente sin nombre');
  assert.equal(nombreDeArchivo('factura', HOY), 'Cobranza - Por factura - 2026-12-22.xlsx');
  assert.equal(nombreDeArchivo('deal', HOY), 'Cobranza - Por deal - 2026-12-22.xlsx');
  assert.ok(!/·/.test(textoDeFiltros({ vista: 'factura', ficha: 'atrasado', moneda: 'MXN', busqueda: 'x' })), 'sin punto medio');
});

await prueba('los colores del estado son los de la pastilla de la lista (TRAMO_UI)', async () => {
  const { TRAMO_UI } = await import('../../src/components/cobranza/tramos');
  for (const [tramo, ui] of Object.entries(TRAMO_UI)) assert.equal(COLOR_ESTADO[tramo as keyof typeof COLOR_ESTADO], ui.color, tramo);
});

// ── El Excel de verdad ───────────────────────────────────────────────────────
const ExcelJS = (await import('exceljs')).default;

async function leer(buf: any): Promise<any> {
  const leido = new ExcelJS.Workbook();
  await leido.xlsx.load(buf);
  return leido;
}

/** Escribe el libro y lo vuelve a leer, como lo abriría Excel. */
async function idaYVuelta(d: DatosExcelCobranza, nombre: string): Promise<any> {
  const wb = armarLibroCobranza(ExcelJS, d);
  const buf = await wb.xlsx.writeBuffer();
  if (process.env.GUARDAR_EN) await wb.xlsx.writeFile(join(process.env.GUARDAR_EN, nombre));
  return leer(buf);
}

/** Hace la cuenta de una fórmula con las celdas de la hoja, sin creerle al resultado guardado: SUMIFS por moneda, o el % de un renglón de totales. */
function evaluar(ws: any, formula: string, resultadoDe: (celda: string) => number): { valor: number; desde?: number; hasta?: number } {
  const sumaSi = formula.match(/^SUMIFS\(([A-Z]+)(\d+):\1(\d+),([A-Z]+)(\d+):\4(\d+),"([^"]*)"\)$/);
  if (sumaSi) {
    const [col, desde, hasta, colCriterio] = [sumaSi[1], Number(sumaSi[2]), Number(sumaSi[3]), sumaSi[4]];
    assert.deepEqual([Number(sumaSi[5]), Number(sumaSi[6])], [desde, hasta], 'el criterio cubre los mismos renglones que lo que suma');
    let valor = 0;
    for (let r = desde; r <= hasta; r++) {
      if (String(ws.getCell(`${colCriterio}${r}`).value ?? '') !== sumaSi[7]) continue;
      const v = ws.getCell(`${col}${r}`).value;
      if (typeof v === 'number') valor += v; // SUMIFS no suma texto («Sin precio»)
    }
    return { valor: Math.round(valor * 100) / 100, desde, hasta };
  }
  const pct = formula.match(/^IF\(([A-Z]+\d+)>0,\(\1-([A-Z]+\d+)\)\/\1,0\)$/);
  assert.ok(pct, `fórmula que no se esperaba: ${formula}`);
  const base = resultadoDe(pct![1]), resta = resultadoDe(pct![2]);
  return { valor: base > 0 ? (base - resta) / base : 0 };
}

/** Revisa los totales de arriba de una hoja: cada fórmula suma justo los renglones de la tabla y su resultado guardado es el correcto. */
function revisarTotales(ws: any, pos: ReturnType<typeof posiciones>, columnas: number): Map<string, number> {
  const vistos = new Map<string, number>();
  // Se lee el modelo de la celda y no `.value`: al leer, exceljs tira de `.value` un resultado guardado que vale cero (su copia omite lo «falso»),
  // aunque el archivo sí lo trae (<v>0</v>) y Excel lo muestra.
  const modelo = (celda: any) => celda.model as { formula?: string; result?: number };
  for (let fila = pos.primerTotal; fila < pos.encabezado - 1; fila++) {
    const etiqueta = String(ws.getCell(fila, 1).value);
    for (let c = 2; c <= columnas; c++) {
      const v = modelo(ws.getCell(fila, c));
      if (!v?.formula) continue;
      const { valor, desde, hasta } = evaluar(ws, v.formula, (dir) => Number(modelo(ws.getCell(dir)).result ?? 0));
      if (desde !== undefined) assert.deepEqual([desde, hasta], [pos.primerDato, pos.ultimoDato], `${etiqueta}: la fórmula cubre la tabla entera`);
      assert.ok(Math.abs(Number(v.result ?? 0) - valor) < 1e-9, `${etiqueta} ${ws.getCell(pos.encabezado, c).value}: resultado guardado ${v.result} = cuenta de la hoja ${valor}`);
      vistos.set(`${etiqueta} | ${ws.getCell(pos.encabezado, c).value}`, valor);
    }
  }
  return vistos;
}

/** El fondo suave de una pastilla en la hoja: el color del Hub al 18 % sobre blanco. */
const fondoSuave = (color: string): string =>
  `FF${[0, 2, 4].map((i) => Math.round(parseInt(color.slice(1 + i, 3 + i), 16) * 0.18 + 255 * 0.82).toString(16).padStart(2, '0')).join('').toUpperCase()}`;

const encabezados = (ws: any, fila: number): string[] => ws.getRow(fila).values.slice(1);
const textoDeNota = (celda: any): string => String(celda.note?.texts?.map((t: any) => t.text).join('') ?? celda.note ?? '');

await prueba('Excel «Por factura», hoja Facturas: título, fecha y filtros, totales por moneda iguales a la tarjeta, encabezados, formatos, notas, filtro, paneles fijos e impresión', async () => {
  const filtros = textoDeFiltros({ vista: 'factura', ficha: 'todos' });
  const wb = await idaYVuelta({ vista: 'factura', facturas: PENDIENTES, deals: [], textoFiltros: filtros, total: 14, hoy: HOY, ahora: AHORA }, 'Cobranza - Por factura.xlsx');
  assert.deepEqual(wb.worksheets.map((w: any) => w.name), ['Facturas', 'Por cliente']);
  const ws = wb.getWorksheet('Facturas');
  assert.equal(ws.getCell('A1').value, 'Cobranza: facturas');
  assert.equal(ws.getCell('A2').value, `Exportado el 22 de diciembre de 2026 a las 14:05, ${PENDIENTES.length} de 14 facturas`);
  assert.equal(ws.getCell('A3').value, 'Pendientes');
  const pos = posiciones(2, 3, PENDIENTES.length);
  assert.deepEqual(encabezados(ws, pos.encabezado), [
    'Cliente', 'Razón social', 'Deal', 'Proyecto', 'Folio', 'Moneda', 'Monto sin IVA', 'Monto con IVA', 'Fecha de factura', 'Vence', 'Estado', 'Días de atraso',
    'Cobrada el', 'Días que tardó en pagar', 'Fase', 'Folio fiscal (UUID)', 'OC del cliente', 'Empresa que factura',
  ]);
  assert.deepEqual([0, 1, 2].map((k) => ws.getCell(pos.primerTotal + k, 1).value), ['Total en pesos', 'Total en dólares', 'Total en euros']);

  const totales = revisarTotales(ws, pos, 18);
  for (const [k, m] of MONEDAS.entries()) {
    const r = resumenPorCobrar(PENDIENTES, HOY, m);
    const etiqueta = k === 0 ? 'Total en pesos' : 'Total en dólares';
    assert.equal(totales.get(`${etiqueta} | Monto con IVA`), r.total, `con IVA ${m}`);
    assert.equal(totales.get(`${etiqueta} | Monto sin IVA`), r.totalSinIva, `sin IVA ${m}`);
  }
  assert.equal(totales.get('Total en euros | Monto con IVA'), 1_160);
  assert.equal(ws.getCell(pos.primerTotal, 8).numFmt, '"$"#,##0.00;-"$"#,##0.00;"–"');
  assert.equal(ws.getCell(pos.primerTotal + 1, 8).numFmt, '"USD "#,##0.00;-"USD "#,##0.00;"–"');
  assert.equal(ws.getCell(pos.primerTotal + 2, 8).numFmt, '"EUR "#,##0.00;-"EUR "#,##0.00;"–"');

  // Cada renglón en el orden de la lista.
  const renglon = (id: string) => pos.primerDato + PENDIENTES.findIndex((f) => f.id === id);
  const r1 = renglon('f1');
  assert.equal(r1, pos.primerDato + 1, 'f11 (120 días) va antes que f1 (82 días)');
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((c) => ws.getCell(r1, c).value), ['Marca Ejemplo', 'Marca Ejemplo SA de CV', 'Estudio Uno', 'EJ-001', 1001, 'MXN']);
  assert.equal(ws.getCell(r1, 5).numFmt, '0', 'el folio de puros dígitos es número, sin «número guardado como texto»');
  assert.equal(ws.getCell(r1, 17).value, 4_500_012_345);
  assert.equal(ws.getCell(r1, 17).numFmt, '0', 'la OC larga no sale en notación científica');
  assert.equal(ws.getCell(r1, 16).value, UUID(1));
  assert.deepEqual([ws.getCell(r1, 7).value, ws.getCell(r1, 8).value], [100_000, 116_000]);
  assert.equal(ws.getCell(r1, 7).numFmt, '"$"#,##0.00;-"$"#,##0.00;"–"');
  const vence = ws.getCell(r1, 10).value as Date;
  assert.ok(vence instanceof Date, 'la fecha es fecha, no texto');
  assert.equal(vence.toISOString().slice(0, 10), '2026-10-01');
  assert.equal(ws.getCell(r1, 10).numFmt, 'dd/mm/yyyy');
  assert.equal(ws.getCell(r1, 11).value, '82 días de atraso');
  assert.equal(ws.getCell(r1, 12).value, 82);
  assert.equal(ws.getCell(r1, 12).font.color.argb, 'FFBE1F1F', 'los días de atraso en rojo');
  assert.equal(ws.getCell(r1, 15).value, 'Factura enviada');
  // El estado se pinta como la pastilla: fondo suave y letra oscura del color del tramo.
  assert.equal(ws.getCell(r1, 11).fill.fgColor.argb, fondoSuave(PELIGRO), 'fondo rojo suave');
  assert.equal(ws.getCell(r1, 11).font.bold, true);
  assert.equal(ws.getCell(renglon('f2'), 11).value, 'Vence en 3 días');
  assert.equal(ws.getCell(renglon('f2'), 11).fill.fgColor.argb, fondoSuave(ALERTA), 'naranja suave');
  assert.equal(ws.getCell(renglon('f2'), 5).value, 'A-1002');
  // La heredada: sin desglose de IVA lleva su nota, y el folio con cero a la izquierda se queda como texto.
  const r4 = renglon('f4');
  assert.equal(ws.getCell(r4, 5).value, '0987');
  assert.match(textoDeNota(ws.getCell(r4, 7)), /sin desglose de IVA/);
  assert.equal(ws.getCell(r1, 7).note, undefined);
  assert.equal(ws.getCell(r4, 10).value, null, 'sin fecha de pago: celda vacía');
  // Dólares y euros con su formato en el renglón.
  assert.equal(ws.getCell(renglon('f3'), 8).numFmt, '"USD "#,##0.00;-"USD "#,##0.00;"–"');
  assert.equal(ws.getCell(renglon('f12'), 8).numFmt, '"EUR "#,##0.00;-"EUR "#,##0.00;"–"');
  // El proceso «Por iniciar»: su monto en cero se ve como raya (por el formato) y no rompe los totales.
  assert.equal(ws.getCell(renglon('f8'), 8).value, 0);

  assert.equal(ws.autoFilter, `A${pos.encabezado}:R${pos.ultimoDato}`);
  // Fijos el título, los totales y los encabezados; ninguna columna (Excel cortaría el título en la línea fija).
  assert.deepEqual([ws.views[0].state, ws.views[0].xSplit || 0, ws.views[0].ySplit, ws.views[0].showGridLines], ['frozen', 0, pos.encabezado, false]);
  assert.equal(ws.getCell(pos.encabezado, 1).alignment.horizontal, 'left');
  assert.equal(ws.getCell(pos.encabezado, 7).alignment.horizontal, 'center', 'los encabezados de montos al centro (el botón del filtro está a la derecha)');
  assert.equal(ws.getCell(pos.primerDato, 7).alignment.horizontal, 'right');
  assert.equal(ws.getCell(pos.primerDato, 6).alignment.horizontal, 'center', 'la moneda, al centro');
  assert.equal(ws.getCell(pos.encabezado, 1).fill.fgColor.argb, 'FF0F3D4D', 'encabezado teal');
  assert.equal(ws.getCell(pos.raya, 1).fill.fgColor.argb, 'FFF4C025', 'raya dorada');
  assert.ok(ws.getCell(pos.primerDato + 1, 1).fill?.fgColor?.argb, 'renglones alternados');
  assert.ok(!ws.getCell(pos.primerDato, 1).fill?.fgColor?.argb, 'el primero sin fondo');
  for (const celda of [ws.getCell(1, 1), ws.getCell(pos.encabezado, 1), ws.getCell(pos.primerDato, 1), ws.getCell(pos.primerTotal, 7)]) assert.equal(celda.font.name, 'Arial');
  const ps = ws.pageSetup;
  assert.deepEqual([ps.orientation, ps.paperSize, ps.fitToPage, ps.fitToWidth, ps.fitToHeight, ps.printTitlesRow], ['landscape', 1, true, 1, 0, `${pos.encabezado}:${pos.encabezado}`]);
  assert.equal(ws.headerFooter.oddFooter, '&L&8Cobranza: facturas&R&8Página &P de &N');
  assert.ok(!JSON.stringify([1, 2, 3].map((r) => ws.getCell(r, 1).value)).includes('·'), 'sin punto medio');
});

await prueba('Excel «Por factura», hoja Por cliente: lo pendiente con la más vieja vencida; sus totales son los de la tarjeta', async () => {
  const wb = await idaYVuelta({ vista: 'factura', facturas: PENDIENTES, deals: [], textoFiltros: 'Pendientes', total: 14, hoy: HOY, ahora: AHORA }, 'x.xlsx');
  const ws = wb.getWorksheet('Por cliente');
  assert.equal(ws.getCell('A1').value, 'Cobranza: por cliente');
  assert.equal(ws.getCell('A2').value, `Exportado el 22 de diciembre de 2026 a las 14:05: lo que debe y lo que ya pagó cada cliente en las ${PENDIENTES.length} facturas exportadas`);
  const filas = filasPorCliente(PENDIENTES, HOY);
  const pos = posiciones(2, 3, filas.length);
  assert.deepEqual(encabezados(ws, pos.encabezado), [
    'Cliente', 'Moneda', 'Facturas', 'Por cobrar con IVA', 'Por cobrar sin IVA', 'Atrasado con IVA', 'Facturas atrasadas', 'La más vieja venció el', 'Días de atraso (la más vieja)',
  ], 'sin pagadas no salen columnas de lo cobrado');
  const totales = revisarTotales(ws, pos, 9);
  for (const [k, m] of MONEDAS.entries()) {
    const r = resumenPorCobrar(PENDIENTES, HOY, m);
    const etiqueta = k === 0 ? 'Total en pesos' : 'Total en dólares';
    assert.equal(totales.get(`${etiqueta} | Por cobrar con IVA`), r.total);
    assert.equal(totales.get(`${etiqueta} | Por cobrar sin IVA`), r.totalSinIva);
    assert.equal(totales.get(`${etiqueta} | Atrasado con IVA`), r.porTramo.atrasado.monto);
    assert.equal(totales.get(`${etiqueta} | Facturas atrasadas`), r.porTramo.atrasado.cuenta);
  }
  assert.equal(totales.get('Total en pesos | Facturas'), PENDIENTES.filter((f) => f.currency === 'MXN').length);
  assert.equal(ws.getCell(pos.primerTotal, 3).numFmt, '#,##0;-#,##0;"–"', 'los conteos sin decimales ni signo de pesos');
  const bebidas = pos.primerDato + filas.findIndex((f) => f.cliente === 'Bebidas Demo' && f.moneda === 'MXN');
  assert.equal((ws.getCell(bebidas, 8).value as Date).toISOString().slice(0, 10), '2026-08-24');
  assert.equal(ws.getCell(bebidas, 9).value, 120);
});

await prueba('Excel «Por factura» de «Pagadas»: por cliente trae lo cobrado y lo que tardan en pagar, sin columnas vacías de lo pendiente', async () => {
  const wb = await idaYVuelta({ vista: 'factura', facturas: PAGADAS, deals: [], textoFiltros: textoDeFiltros({ vista: 'factura', ficha: 'cobrado' }), total: 14, hoy: HOY, ahora: AHORA }, 'Cobranza - Pagadas.xlsx');
  const facturas = wb.getWorksheet('Facturas');
  const posF = posiciones(2, 2, PAGADAS.length);
  assert.equal(facturas.getCell('A3').value, 'Pagadas');
  const r6 = posF.primerDato + PAGADAS.findIndex((f) => f.id === 'f6');
  assert.equal(facturas.getCell(r6, 11).value, 'Pagada');
  assert.equal((facturas.getCell(r6, 13).value as Date).toISOString().slice(0, 10), '2026-11-15');
  assert.equal(facturas.getCell(r6, 14).value, 45);
  assert.equal(facturas.getCell(r6, 11).fill.fgColor.argb, fondoSuave(EXITO), 'verde suave');
  revisarTotales(facturas, posF, 18);
  const ws = wb.getWorksheet('Por cliente');
  const filas = filasPorCliente(PAGADAS, HOY);
  const pos = posiciones(2, 2, filas.length);
  assert.deepEqual(encabezados(ws, pos.encabezado), ['Cliente', 'Moneda', 'Facturas', 'Cobrado con IVA', 'Días que tarda en pagar (mediana)']);
  const totales = revisarTotales(ws, pos, 5);
  assert.equal(totales.get('Total en pesos | Cobrado con IVA'), resumenPorCobrar(PAGADAS, HOY, 'MXN').porTramo.cobrado.monto);
  assert.equal(totales.get('Total en dólares | Cobrado con IVA'), resumenPorCobrar(PAGADAS, HOY, 'USD').porTramo.cobrado.monto);
  assert.equal(ws.getCell(pos.primerDato, 5).value, 45);
});

await prueba('Excel «Por deal»: los totales por moneda (y el % del precio facturado) dan la franja de la pantalla; la segunda hoja cuadra con lo facturado', async () => {
  const filtros = textoDeFiltros({ vista: 'deal' });
  const facturasDeDeals = FACTURAS; // con la cancelada: debe salir y no sumar
  const wb = await idaYVuelta({ vista: 'deal', facturas: facturasDeDeals, deals: RESUMENES, textoFiltros: filtros, total: 9, hoy: HOY, ahora: AHORA }, 'Cobranza - Por deal.xlsx');
  assert.deepEqual(wb.worksheets.map((w: any) => w.name), ['Deals', 'Facturas de estos deals']);
  const ws = wb.getWorksheet('Deals');
  assert.equal(ws.getCell('A1').value, 'Cobranza: deals');
  assert.equal(ws.getCell('A2').value, 'Exportado el 22 de diciembre de 2026 a las 14:05, 6 de 9 deals; montos sin IVA, como el precio del deal');
  assert.equal(ws.getCell('A3').value, 'Todos los deals');
  const pos = posiciones(2, 3, RESUMENES.length);
  assert.deepEqual(encabezados(ws, pos.encabezado), [
    'Cliente', 'Deal', 'Proyectos', 'Fase del deal', 'Moneda', 'Precio', 'Facturado', 'Cobrado', 'Por cobrar', 'Atrasado', 'Falta facturar', '% facturado', 'Facturas', 'Avisos',
  ]);
  const totales = revisarTotales(ws, pos, 14);
  for (const [k, m] of MONEDAS.entries()) {
    const g = resumenGlobalDeals(RESUMENES, m);
    const e = k === 0 ? 'Total en pesos' : 'Total en dólares';
    assert.equal(totales.get(`${e} | Precio`), g.precio, `precio ${m}`);
    assert.equal(totales.get(`${e} | Facturado`), g.facturado, `facturado ${m}`);
    assert.equal(totales.get(`${e} | Cobrado`), g.cobrado, `cobrado ${m}`);
    assert.equal(totales.get(`${e} | Por cobrar`), g.porCobrar, `por cobrar ${m}`);
    assert.equal(totales.get(`${e} | Atrasado`), g.atrasado, `atrasado ${m}`);
    assert.equal(totales.get(`${e} | Falta facturar`), g.porFacturar, `falta facturar ${m}`);
    assert.ok(Math.abs(totales.get(`${e} | % facturado`)! - g.pctFacturado) < 1e-9, `% del precio ${m}`);
  }
  assert.equal(ws.getCell(pos.primerTotal, 12).numFmt, '0%');
  const fila = (id: string) => pos.primerDato + RESUMENES.findIndex((r) => r.deal.id === id);
  assert.equal(ws.getCell(fila('d-3'), 6).value, 'Sin precio', 'como la pantalla');
  assert.equal(ws.getCell(fila('d-3'), 6).font.italic, true);
  assert.equal(ws.getCell(fila('d-3'), 12).value, null);
  assert.equal(ws.getCell(fila('d-1'), 12).value, 170_000 / 300_000);
  assert.equal(ws.getCell(fila('d-1'), 14).value, 'Sus proyectos ya terminaron y falta facturar');
  assert.equal(ws.getCell(fila('d-1'), 14).fill.fgColor.argb, fondoSuave(ALERTA), 'el aviso en naranja, como la pastilla «Terminado»');
  assert.equal(ws.getCell(fila('d-2'), 14).value, null, 'sin avisos, celda vacía');
  assert.equal(ws.getCell(fila('d-2'), 6).numFmt, '"USD "#,##0.00;-"USD "#,##0.00;"–"');
  assert.equal(ws.getCell(fila('d-2'), 11).value, 0, 'nada por facturar: se ve la raya');
  assert.equal(ws.getCell(fila('d-3'), 10).font.color.argb, 'FFBE1F1F', 'lo atrasado en rojo');

  const hoja = wb.getWorksheet('Facturas de estos deals');
  assert.equal(hoja.getCell('A2').value, 'Exportado el 22 de diciembre de 2026 a las 14:05: las facturas de los 6 deals exportados, con lo que cada una suma a su deal');
  const filas = filasDeFacturasDeDeals(RESUMENES, facturasDeDeals, HOY);
  const posF = posiciones(2, 3, filas.length);
  assert.deepEqual(encabezados(hoja, posF.encabezado), [
    'Deal', 'Cliente', 'Razón social', 'Proyecto', 'Folio', 'Moneda', 'Monto sin IVA', 'Monto con IVA', 'Moneda del deal', 'Suma al deal, sin IVA', 'Fecha de factura', 'Vence',
    'Estado', 'Días de atraso', 'Cobrada el', 'Días que tardó en pagar', 'Fase', 'Folio fiscal (UUID)', 'OC del cliente', 'Empresa que factura',
  ]);
  const totalesF = revisarTotales(hoja, posF, 20);
  for (const [k, m] of MONEDAS.entries()) {
    const e = k === 0 ? 'Total en pesos' : 'Total en dólares';
    assert.equal(totalesF.get(`${e} | Suma al deal, sin IVA`), resumenGlobalDeals(RESUMENES, m).facturado, `lo que suman las facturas = facturado de los deals en ${m}`);
  }
  const r10 = posF.primerDato + filas.findIndex((f) => f.id === 'f10');
  assert.equal(hoja.getCell(r10, 10).value, null);
  assert.match(textoDeNota(hoja.getCell(r10, 10)), /otra moneda/);
  const r9 = posF.primerDato + filas.findIndex((f) => f.id === 'f9');
  assert.equal(hoja.getCell(r9, 13).value, 'Cancelada');
  assert.equal(hoja.getCell(r9, 13).fill.fgColor.argb, fondoSuave(GRIS), 'cancelada en gris');
  assert.match(textoDeNota(hoja.getCell(r9, 10)), /^Cancelada/);
  const r7 = posF.primerDato + filas.findIndex((f) => f.id === 'f7');
  assert.deepEqual([hoja.getCell(r7, 6).value, hoja.getCell(r7, 9).value, hoja.getCell(r7, 10).value], ['USD', 'MXN', 17_500]);
  assert.equal(hoja.getCell(r7, 8).numFmt, '"USD "#,##0.00;-"USD "#,##0.00;"–"');
  assert.equal(hoja.getCell(r7, 10).numFmt, '"$"#,##0.00;-"$"#,##0.00;"–"', 'lo que suma al deal, en la moneda del deal');
});

await prueba('Excel sin nada que mostrar: lo dice y no lleva totales ni filtro', async () => {
  const wb = await idaYVuelta({ vista: 'factura', facturas: [], deals: [], textoFiltros: '  ', total: 14, hoy: HOY, ahora: AHORA }, 'vacio.xlsx');
  assert.equal(wb.getWorksheet('Facturas').getCell('A2').value, 'Exportado el 22 de diciembre de 2026 a las 14:05, 0 de 14 facturas');
  for (const nombre of ['Facturas', 'Por cliente']) {
    const ws = wb.getWorksheet(nombre);
    const pos = posiciones(2, 0, 0);
    assert.equal(ws.getCell('A3').value, 'Sin filtros', nombre);
    assert.equal(ws.getCell(pos.primerDato, 1).value, 'No hay facturas con estos filtros.', nombre);
    assert.equal(ws.getCell(pos.primerTotal, 2).value, null, nombre);
    assert.ok(!ws.autoFilter, `${nombre}: sin renglones no hay filtro`);
  }
  const deals = await idaYVuelta({ vista: 'deal', facturas: [], deals: RESUMENES.filter((r) => r.deal.id === 'd-5'), textoFiltros: 'Todos los deals', total: 6, hoy: HOY, ahora: AHORA }, 'vacio-deal.xlsx');
  const hoja = deals.getWorksheet('Facturas de estos deals');
  assert.equal(hoja.getCell(posiciones(2, 0, 0).primerDato, 1).value, 'Estos deals todavía no tienen facturas.');
  assert.equal(hoja.getCell('A2').value, 'Exportado el 22 de diciembre de 2026 a las 14:05: las facturas del deal exportado, con lo que cada una suma a su deal');
});

await prueba('descargarExcelCobranza baja el archivo con su nombre y lo devuelve (con un navegador de mentira)', async () => {
  const clics: { href: string; download: string }[] = [];
  let blob: Blob | null = null;
  const g = globalThis as any;
  const antes = { document: g.document, crear: URL.createObjectURL, soltar: URL.revokeObjectURL };
  g.document = {
    createElement: () => { const a: any = { click: () => clics.push({ href: a.href, download: a.download }), remove: () => {} }; return a; },
    body: { appendChild: () => {} },
  };
  URL.createObjectURL = (b: Blob) => { blob = b; return 'blob:cobranza'; };
  URL.revokeObjectURL = () => {};
  try {
    const nombre = await descargarExcelCobranza({ vista: 'factura', facturas: PENDIENTES, deals: [], textoFiltros: 'Pendientes', total: 14, hoy: HOY });
    assert.equal(nombre, 'Cobranza - Por factura - 2026-12-22.xlsx');
    assert.deepEqual(clics, [{ href: 'blob:cobranza', download: nombre }]);
    const wb = await leer(Buffer.from(await blob!.arrayBuffer()));
    assert.deepEqual(wb.worksheets.map((w: any) => w.name), ['Facturas', 'Por cliente']);
    const nombreDeal = await descargarExcelCobranza({ vista: 'deal', facturas: VIGENTES, deals: RESUMENES, textoFiltros: 'Todos los deals', total: 6, hoy: HOY });
    assert.equal(nombreDeal, 'Cobranza - Por deal - 2026-12-22.xlsx');
  } finally {
    g.document = antes.document;
    URL.createObjectURL = antes.crear;
    URL.revokeObjectURL = antes.soltar;
  }
});

await prueba('formato de moneda: pesos con «$», las demás con su clave, el cero como raya', () => {
  assert.equal(formatoMoneda('MXN'), '"$"#,##0.00;-"$"#,##0.00;"–"');
  assert.equal(formatoMoneda('USD'), '"USD "#,##0.00;-"USD "#,##0.00;"–"');
});

console.log(fallas ? `\n${fallas} de ${n} pruebas fallaron` : `\nlas ${n} pruebas pasaron`);
process.exit(fallas ? 1 : 0);
