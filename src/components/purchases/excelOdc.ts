// Órdenes de compra: el Excel de lo que se ve (L8). Una hoja con el paso (o la búsqueda), cuándo se bajó, los filtros, los
// totales por moneda con fórmulas (SUMIFS, se recalculan si se borra un renglón) y cada ODC con qué le falta y su liga directa.
// Se arma en el navegador con exceljs, que se carga aparte solo al bajar; armarLibroOdc no toca el DOM para poder probarlo en Node.
import { nombreDelPaso, queLeFalta, type ClavePaso } from '../../lib/compras/pasos';
import type { OdcFila } from './odcTipos';

export interface DatosExcelOdc {
  pos: OdcFila[];
  /** El paso que se ve, o «todas» si es una búsqueda. */
  paso: ClavePaso | 'todas';
  buscar?: string;
  /** La línea de filtros, ya armada (textoDeFiltros). */
  filtros: string;
  /** AAAA-MM-DD en México. */
  hoy: string;
  /** Para la liga directa de cada ODC, p. ej. https://hub.sapience.com.mx */
  origen: string;
  ahora?: Date;
}

const LETRA = 'Arial';
const C_TEAL = 'FF0F3D4D';
const C_BLANCO = 'FFFFFFFF';
const C_TEXTO = 'FF1F2937';
const C_GRIS = 'FF5B687B';
const C_CEBRA = 'FFF4F7F8';
const C_BANDA = 'FFFDF3D3';
const C_LINEA = 'FFE3E8EC';
const C_ROJO = 'FFB4231F';
const solido = (argb: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb } });
const FORMATO = { MXN: '"$"#,##0.00;-"$"#,##0.00;"-"', USD: '"USD "#,##0.00;-"USD "#,##0.00;"-"' } as Record<string, string>;
const NOMBRE_MONEDA: Record<string, string> = { MXN: 'Total en pesos', USD: 'Total en dólares' };

const COLUMNAS = [
  { titulo: 'ODC', ancho: 12 },
  { titulo: 'Paso', ancho: 22 },
  { titulo: 'Qué le falta', ancho: 42 },
  { titulo: 'Proveedor', ancho: 34 },
  { titulo: 'Concepto', ancho: 40 },
  { titulo: 'Proyecto', ancho: 14 },
  { titulo: 'Rubro', ancho: 24 },
  { titulo: 'Monto', ancho: 16 },
  { titulo: 'Moneda', ancho: 9 },
  { titulo: 'Fecha de la ODC', ancho: 15 },
  { titulo: 'Creada por', ancho: 26 },
  { titulo: 'Empresa que factura', ancho: 30 },
  { titulo: 'Liga', ancho: 12 },
];
const COL_MONTO = 8; // H
const COL_MONEDA = 9; // I

const fechaExcel = (dia?: string): Date | undefined => {
  if (!dia) return undefined;
  const [y, m, d] = dia.slice(0, 10).split('-').map(Number);
  return y ? new Date(Date.UTC(y, m - 1, d, 12)) : undefined;
};

function cuandoSeBajo(ahora: Date): string {
  const f = new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(ahora);
  return `Se bajó el ${f.replace('.', '')}`;
}

export function nombreDelExcel(d: Pick<DatosExcelOdc, 'paso' | 'buscar' | 'hoy'>): string {
  const que = d.paso === 'todas' ? (d.buscar ? `busqueda ${d.buscar}` : 'todas') : nombreDelPaso(d.paso);
  const limpio = que.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 ]/g, '').trim().replace(/\s+/g, ' ');
  return `ODC ${limpio} ${d.hoy}.xlsx`;
}

/** El libro listo; `ExcelJS` es el módulo de exceljs (se pasa para poder probarlo en Node). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function armarLibroOdc(ExcelJS: any, d: DatosExcelOdc): any {
  const ahora = d.ahora ?? new Date();
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Hub Sapience';
  wb.created = ahora;
  const ws = wb.addWorksheet('Órdenes de compra');
  ws.columns = COLUMNAS.map((c) => ({ width: c.ancho }));

  const titulo = d.paso === 'todas' ? (d.buscar ? `Órdenes de compra: búsqueda «${d.buscar}»` : 'Órdenes de compra: todas') : `Órdenes de compra: ${nombreDelPaso(d.paso)}`;
  const r1 = ws.addRow([titulo]);
  r1.font = { name: LETRA, size: 14, bold: true, color: { argb: C_TEAL } };
  r1.height = 22;
  const r2 = ws.addRow([`${cuandoSeBajo(ahora)}. ${d.pos.length.toLocaleString('es-MX')} ODC.`]);
  r2.font = { name: LETRA, size: 10, color: { argb: C_GRIS } };
  const r3 = ws.addRow([d.filtros ? `Filtros: ${d.filtros}` : 'Sin filtros']);
  r3.font = { name: LETRA, size: 10, color: { argb: C_GRIS } };
  ws.addRow([]);

  // Totales por moneda, arriba de la columna de monto, con fórmulas sobre los renglones de abajo.
  const monedas = [...new Set(d.pos.map((o) => o.currency || 'MXN'))].sort((a, b) => (a === 'MXN' ? -1 : b === 'MXN' ? 1 : a.localeCompare(b)));
  const primeraFilaTotales = ws.rowCount + 1;
  const filaEncabezado = primeraFilaTotales + Math.max(monedas.length, 1) + 1;
  const primeraDato = filaEncabezado + 1;
  const ultimaDato = primeraDato + Math.max(d.pos.length, 1) - 1;
  const letra = (n: number) => String.fromCharCode(64 + n);
  (monedas.length ? monedas : ['MXN']).forEach((moneda) => {
    const fila = ws.addRow([]);
    const etiqueta = fila.getCell(COL_MONTO - 1);
    etiqueta.value = NOMBRE_MONEDA[moneda] ?? `Total en ${moneda}`;
    etiqueta.font = { name: LETRA, size: 10, bold: true, color: { argb: C_TEXTO } };
    etiqueta.alignment = { horizontal: 'right' };
    const total = fila.getCell(COL_MONTO);
    const rango = (col: number) => `$${letra(col)}$${primeraDato}:$${letra(col)}$${ultimaDato}`;
    const suma = d.pos.filter((o) => (o.currency || 'MXN') === moneda).reduce((s, o) => s + (o.totalAmount ?? 0), 0);
    total.value = { formula: `SUMIFS(${rango(COL_MONTO)},${rango(COL_MONEDA)},"${moneda}")`, result: suma };
    total.numFmt = FORMATO[moneda] ?? '#,##0.00';
    total.font = { name: LETRA, size: 11, bold: true, color: { argb: C_TEAL } };
    total.fill = solido(C_BANDA);
  });
  ws.addRow([]);

  const enc = ws.addRow(COLUMNAS.map((c) => c.titulo));
  enc.height = 20;
  enc.eachCell((c: { font: unknown; fill: unknown; alignment: unknown; border: unknown }) => {
    c.font = { name: LETRA, size: 10, bold: true, color: { argb: C_BLANCO } };
    c.fill = solido(C_TEAL);
    c.alignment = { vertical: 'middle', horizontal: 'left' };
    c.border = { bottom: { style: 'thin', color: { argb: C_TEAL } } };
  });
  enc.getCell(COL_MONTO).alignment = { vertical: 'middle', horizontal: 'right' };

  d.pos.forEach((o, i) => {
    const falta = queLeFalta(o, d.hoy, o.paso);
    const fila = ws.addRow([
      o.poNumber,
      nombreDelPaso(o.paso),
      falta.texto,
      o.supplierName ?? '',
      o.serviceDescription ?? '',
      o.projectCode ?? '',
      o.category ?? '',
      o.totalAmount ?? 0,
      o.currency || 'MXN',
      fechaExcel(o.issueDate),
      o.createdByName ?? o.createdBy ?? '',
      o.billingEntity ?? '',
      { text: 'Abrir', hyperlink: `${d.origen}/admin/ordenes?abrir=${encodeURIComponent(o.id)}` },
    ]);
    fila.eachCell({ includeEmpty: true }, (c: { font: unknown; fill: unknown; border: unknown; alignment: unknown }) => {
      c.font = { name: LETRA, size: 10, color: { argb: C_TEXTO } };
      if (i % 2 === 1) c.fill = solido(C_CEBRA);
      c.border = { bottom: { style: 'hair', color: { argb: C_LINEA } } };
      c.alignment = { vertical: 'top', wrapText: false };
    });
    if (falta.tono === 'alerta') fila.getCell(3).font = { name: LETRA, size: 10, bold: true, color: { argb: C_ROJO } };
    const monto = fila.getCell(COL_MONTO);
    monto.numFmt = FORMATO[o.currency || 'MXN'] ?? '#,##0.00';
    monto.alignment = { horizontal: 'right' };
    fila.getCell(10).numFmt = 'dd/mm/yyyy';
    fila.getCell(13).font = { name: LETRA, size: 10, color: { argb: 'FF1795D3' }, underline: true };
  });

  ws.views = [{ state: 'frozen', ySplit: filaEncabezado, xSplit: 1 }];
  if (d.pos.length) ws.autoFilter = { from: { row: filaEncabezado, column: 1 }, to: { row: filaEncabezado + d.pos.length, column: COLUMNAS.length } };
  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  return wb;
}

/** Arma el Excel en el navegador y lo baja sin salir de la pantalla. */
export async function descargarExcelOdc(d: DatosExcelOdc): Promise<void> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = armarLibroOdc(ExcelJS, d);
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombreDelExcel(d);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
