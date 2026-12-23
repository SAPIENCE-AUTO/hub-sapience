// Cobranza: el Excel de lo que se ve (mismo acabado que el de Pagos de management). Dos hojas por vista:
// - «Por factura»: «Facturas» (la lista tal como se ve, con folio fiscal, OC y empresa que factura) y «Por cliente» (lo que debe y lo que ya pagó cada
//   cliente en esas facturas).
// - «Por deal»: «Deals» (la lista tal como se ve, montos sin IVA) y «Facturas de estos deals» (cada factura con lo que suma a su deal).
// Cada hoja lleva su título, cuándo se exportó, los filtros que se usaron y, arriba de los encabezados, los totales por moneda con fórmulas (SUMIFS)
// alineados con las columnas que suman: son las cifras de la pantalla y se recalculan si se borra o cambia un renglón.
// Se arma en el navegador con exceljs, que se carga aparte solo al exportar; armarLibroCobranza no toca el DOM para poder probarlo en Node.
import {
  filasDeDeals, filasDeFacturas, filasDeFacturasDeDeals, filasPorCliente, nombreDeArchivo, ordenarMonedas,
  type EstadoFactura, type FacturaExportable, type FilaCliente, type FilaDeal, type FilaFactura, type FilaFacturaDeDeal, type VistaCobranza,
} from '../../lib/cobranza/exportar';
import type { ResumenDeal } from '../../lib/cobranza/porDeal';
import { ALERTA, EXITO, GOLD, GRIS, INFO, PELIGRO, TEAL } from '../../lib/toolColors';
import type { ProcesoFila } from './TablaProcesos';

export interface DatosExcelCobranza {
  vista: VistaCobranza;
  /** Vista factura: la lista que se ve. Vista deal: las facturas de los deals que se ven (las de otros deals se ignoran). */
  facturas: FacturaExportable[];
  /** Vista deal: los deals que se ven, en ese orden. */
  deals: ResumenDeal[];
  /** La línea de filtros, ya armada (`textoDeFiltros`). */
  textoFiltros: string;
  /** Cuántas facturas (o deals) hay sin los filtros de la lista, para decir «12 de 150». */
  total: number;
  /** AAAA-MM-DD local: el mismo «hoy» de la pantalla, para que los días de atraso y los estados sean los mismos. */
  hoy: string;
  /** Cuándo se exportó; por omisión, ahora. */
  ahora?: Date;
}

// ── Cómo se ve ───────────────────────────────────────────────────────────────
const LETRA = 'Arial';
const hexDe = (color: string): number[] => [0, 2, 4].map((i) => parseInt(color.replace('#', '').slice(i, i + 2), 16));
const argbDe = (rgb: number[]): string => `FF${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
/** Un color del Hub tal cual, como lo pide Excel. */
const argb = (color: string): string => argbDe(hexDe(color));
/** El color mezclado con blanco: fondos suaves (alfa = cuánto color queda). */
const suave = (color: string, alfa: number): string => argbDe(hexDe(color).map((v) => v * alfa + 255 * (1 - alfa)));
/** El color mezclado con negro: letra que se lee sobre su propio fondo suave. */
const oscuro = (color: string, cuanto: number): string => argbDe(hexDe(color).map((v) => v * (1 - cuanto)));

const C_TEAL = argb(TEAL);
const C_GOLD = argb(GOLD);
const C_TEXTO = 'FF1F2937';
const C_GRIS = 'FF5B687B';
const C_BLANCO = 'FFFFFFFF';
const C_CEBRA = suave(TEAL, 0.045);
const C_BANDA = suave(GOLD, 0.16);
const C_LINEA = 'FFE3E8EC';
const C_ROJO = oscuro(PELIGRO, 0.1);

const solido = (color: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: color } });

/** El color de cada estado de una factura: los mismos de la pastilla de la lista (TRAMO_UI en tramos.ts); cancelada, gris. */
export const COLOR_ESTADO: Record<EstadoFactura, string> = {
  atrasado: PELIGRO, semana: ALERTA, por_vencer: INFO, sin_fecha: GRIS, por_iniciar: GRIS, cobrado: EXITO, cancelada: GRIS,
};

/** Pesos con «$», las demás monedas con su clave; el cero se ve como raya, como en un estado de cuenta. */
export const formatoMoneda = (moneda: string): string => {
  const signo = moneda === 'MXN' ? '"$"' : `"${moneda} "`;
  return `${signo}#,##0.00;-${signo}#,##0.00;"–"`;
};
const FORMATO_PCT = '0%';
const FORMATO_FECHA = 'dd/mm/yyyy';
/** Cuántas facturas: sin decimales, con coma de miles y el cero como raya. */
const FORMATO_CONTEO = '#,##0;-#,##0;"–"';
/** Días: el cero se ve (una factura pagada el mismo día tardó 0 días). */
const FORMATO_DIAS = '0';
const NOMBRE_TOTAL: Record<string, string> = { MXN: 'Total en pesos', USD: 'Total en dólares', EUR: 'Total en euros' };
const nombreDelTotal = (moneda: string): string => NOMBRE_TOTAL[moneda] ?? `Total en ${moneda}`;

/** AAAA-MM-DD → una fecha de verdad para Excel (se puede ordenar y filtrar), a la medianoche exacta del día. */
const fechaExcel = (iso?: string): Date | undefined => {
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : undefined;
};

// ── Una hoja: título, totales arriba, encabezado y renglones ─────────────────
type Valor = string | number | Date | null | undefined;
type Tipo = 'texto' | 'fecha' | 'monto' | 'pct' | 'conteo' | 'dias' | 'estado';
type Alineacion = 'left' | 'right' | 'center';

interface Columna<F> {
  titulo: string;
  ancho: number;
  tipo: Tipo;
  valor: (f: F) => Valor;
  /** Montos: la moneda del renglón. */
  moneda?: (f: F) => string;
  /** El título de la columna cuya moneda manda en los totales de esta (por omisión, «Moneda»). */
  monedaEn?: string;
  /** Va en los totales de arriba: SUMIFS de los renglones de cada moneda. */
  total?: boolean;
  /** Porcentaje en los totales: (de − menos) / de, con los totales de esas dos columnas en el mismo renglón. */
  proporcion?: { de: string; menos: string };
  /** Como la pastilla de la pantalla: fondo suave de ese color y la letra del mismo color, más oscura. Sin color, la celda va normal. */
  color?: (f: F) => string | undefined;
  /** Letra roja (lo atrasado, como en la pantalla). */
  rojo?: (f: F) => boolean;
  /** Una nota en la celda (el triángulo rojo de Excel), para lo que hace falta explicar. */
  nota?: (f: F) => string | undefined;
  negrita?: boolean;
  /** Texto que puede ser largo: se parte en renglones. */
  ajustar?: boolean;
  alinear?: Alineacion;
}

interface Hoja<F> {
  nombre: string;
  titulo: string;
  lineas: string[];
  columnas: Columna<F>[];
  filas: F[];
  /** Un renglón de totales por cada una de estas monedas. */
  monedas: string[];
  /** Lo que se dice si no hay renglones. */
  vacio: string;
}

/** Los datos: el texto a la izquierda, montos y porcentajes a la derecha, fechas, estados y conteos al centro (`alinear` lo cambia). */
const alineacionDato = <F,>(c: Columna<F>): Alineacion =>
  c.alinear ?? (c.tipo === 'monto' || c.tipo === 'pct' ? 'right' : c.tipo === 'texto' ? 'left' : 'center');
/** Los encabezados: los de texto a la izquierda y los demás al centro. El botón del filtro queda a la derecha de la celda y tapaba los alineados a la derecha. */
const alineacionEncabezado = <F,>(c: Columna<F>): Alineacion => (alineacionDato(c) === 'left' ? 'left' : 'center');

/** Dónde queda cada cosa en una hoja: lo calculan la hoja y sus pruebas. */
export function posiciones(lineas: number, renglonesDeTotales: number, filas: number) {
  const raya = 2 + lineas;
  const primerTotal = raya + 1;
  const encabezado = primerTotal + renglonesDeTotales + 1;
  return { raya, primerTotal, encabezado, primerDato: encabezado + 1, ultimoDato: encabezado + filas };
}

const numero = (v: Valor): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const redondear = (n: number): number => Math.round(n * 100) / 100;

function escribirHoja<F>(wb: any, h: Hoja<F>): any {
  const ws = wb.addWorksheet(h.nombre, { properties: { tabColor: { argb: C_TEAL } } });
  const n = h.columnas.length;
  const hayTotales = h.filas.length > 0 && h.columnas.some((c) => c.total || c.proporcion);
  const pos = posiciones(h.lineas.length, hayTotales ? h.monedas.length : 0, h.filas.length);
  h.columnas.forEach((c, i) => { ws.getColumn(i + 1).width = c.ancho; });
  const letra = (i: number): string => ws.getColumn(i + 1).letter;
  const indice = (titulo: string): number => {
    const i = h.columnas.findIndex((c) => c.titulo === titulo);
    if (i < 0) throw new Error(`La hoja «${h.nombre}» no tiene la columna «${titulo}»`);
    return i;
  };

  const titulo = ws.getCell(1, 1);
  titulo.value = h.titulo;
  titulo.font = { name: LETRA, size: 16, bold: true, color: { argb: C_TEAL } };
  titulo.alignment = { vertical: 'middle' };
  ws.getRow(1).height = 26;
  h.lineas.forEach((linea, k) => {
    const celda = ws.getCell(2 + k, 1);
    celda.value = linea;
    celda.font = { name: LETRA, size: 10, color: { argb: C_GRIS } };
    ws.getRow(2 + k).height = 15;
  });
  for (let i = 1; i <= n; i++) ws.getCell(pos.raya, i).fill = solido(C_GOLD);
  ws.getRow(pos.raya).height = 3;

  // Los totales de arriba, un renglón por moneda y cada cifra debajo de la columna que suma: fórmula y su resultado ya puesto.
  if (hayTotales) {
    const rango = (i: number) => `${letra(i)}${pos.primerDato}:${letra(i)}${pos.ultimoDato}`;
    h.monedas.forEach((m, k) => {
      const fila = pos.primerTotal + k;
      for (let i = 1; i <= n; i++) {
        const celda = ws.getCell(fila, i);
        celda.fill = solido(C_BANDA);
        if (k === h.monedas.length - 1) celda.border = { bottom: { style: 'thin', color: { argb: C_GOLD } } };
      }
      const etiqueta = ws.getCell(fila, 1);
      etiqueta.value = nombreDelTotal(m);
      etiqueta.font = { name: LETRA, size: 10, bold: true, color: { argb: C_TEAL } };
      etiqueta.alignment = { vertical: 'middle' };
      const resultados = new Map<number, number>();
      const poner = (i: number, formula: string, result: number, numFmt: string) => {
        const celda = ws.getCell(fila, i + 1);
        celda.value = { formula, result };
        celda.numFmt = numFmt;
        celda.font = { name: LETRA, size: 11, bold: true, color: { argb: C_TEAL } };
        celda.alignment = { horizontal: alineacionDato(h.columnas[i]) === 'right' ? 'right' : 'center', vertical: 'middle' };
      };
      h.columnas.forEach((c, i) => {
        if (!c.total) return;
        const criterio = indice(c.monedaEn ?? 'Moneda');
        const entran = h.filas.filter((f) => String(h.columnas[criterio].valor(f) ?? '') === m);
        const result = entran.reduce((suma, f) => redondear(suma + numero(c.valor(f))), 0);
        resultados.set(i, result);
        poner(i, `SUMIFS(${rango(i)},${rango(criterio)},"${m}")`, result, c.tipo === 'monto' ? formatoMoneda(m) : FORMATO_CONTEO);
      });
      h.columnas.forEach((c, i) => {
        if (!c.proporcion) return;
        const de = indice(c.proporcion.de), menos = indice(c.proporcion.menos);
        const [a, b] = [`${letra(de)}${fila}`, `${letra(menos)}${fila}`];
        const base = resultados.get(de) ?? 0, resta = resultados.get(menos) ?? 0;
        poner(i, `IF(${a}>0,(${a}-${b})/${a},0)`, base > 0 ? (base - resta) / base : 0, FORMATO_PCT);
      });
      ws.getRow(fila).height = 18;
    });
  }

  const encabezado = ws.getRow(pos.encabezado);
  h.columnas.forEach((c, i) => {
    const celda = encabezado.getCell(i + 1);
    celda.value = c.titulo;
    celda.font = { name: LETRA, size: 10, bold: true, color: { argb: C_BLANCO } };
    celda.fill = solido(C_TEAL);
    celda.alignment = { vertical: 'middle', horizontal: alineacionEncabezado(c), wrapText: true };
  });
  encabezado.height = 30;

  h.filas.forEach((f, k) => {
    const fila = ws.getRow(pos.primerDato + k);
    h.columnas.forEach((c, i) => {
      const celda = fila.getCell(i + 1);
      const v = c.valor(f);
      celda.value = v === undefined || v === '' ? null : v;
      celda.font = { name: LETRA, size: 10, bold: !!c.negrita, color: { argb: c.rojo?.(f) ? C_ROJO : C_TEXTO } };
      celda.alignment = { vertical: 'top', horizontal: alineacionDato(c), wrapText: !!c.ajustar };
      celda.border = { bottom: { style: 'hair', color: { argb: C_LINEA } } };
      if (k % 2 === 1) celda.fill = solido(C_CEBRA);
      if (c.tipo === 'monto') {
        // Un monto que no es número («Sin precio») va en gris y sin formato de moneda.
        if (typeof v === 'number') celda.numFmt = formatoMoneda(c.moneda?.(f) ?? 'MXN');
        else if (v) celda.font = { name: LETRA, size: 10, italic: true, color: { argb: C_GRIS } };
      } else if (c.tipo === 'pct') celda.numFmt = FORMATO_PCT;
      else if (c.tipo === 'fecha') celda.numFmt = FORMATO_FECHA;
      else if (c.tipo === 'conteo') celda.numFmt = FORMATO_CONTEO;
      else if (c.tipo === 'dias') celda.numFmt = FORMATO_DIAS;
      else if (c.tipo === 'texto' && typeof v === 'number') celda.numFmt = '0';
      const color = c.color?.(f);
      if (color) {
        celda.fill = solido(suave(color, 0.18));
        celda.font = { name: LETRA, size: 10, bold: true, color: { argb: oscuro(color, 0.38) } };
      }
      const nota = c.nota?.(f);
      if (nota) celda.note = nota;
    });
  });

  if (h.filas.length === 0) {
    const celda = ws.getCell(pos.primerDato, 1);
    celda.value = h.vacio;
    celda.font = { name: LETRA, size: 10, italic: true, color: { argb: C_GRIS } };
  } else {
    ws.autoFilter = { from: { row: pos.encabezado, column: 1 }, to: { row: pos.ultimoDato, column: n } };
  }

  // Fijos solo los renglones de arriba (título, totales y encabezados), no la primera columna: con una columna fija, Excel corta en esa línea el texto
  // que se sale de la columna A (el título, «Total en dólares»).
  ws.views = [{ state: 'frozen', xSplit: 0, ySplit: pos.encabezado, showGridLines: false }];
  // Para imprimir: horizontal, a lo ancho de una hoja carta, con los encabezados en cada página y el número de página abajo.
  Object.assign(ws.pageSetup, {
    orientation: 'landscape', paperSize: 1, fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true,
    margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.3, footer: 0.3 },
    printTitlesRow: `${pos.encabezado}:${pos.encabezado}`,
  });
  ws.headerFooter.oddFooter = `&L&8${h.titulo}&R&8Página &P de &N`;
  return ws;
}

// ── Las hojas de cada vista ──────────────────────────────────────────────────
function cuandoSeExporto(ahora: Date): string {
  const fecha = ahora.toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Mexico_City' });
  const hora = ahora.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Mexico_City' });
  return `Exportado el ${fecha} a las ${hora}`;
}

/** «45 facturas» si se exportó todo; «8 de 45 facturas» si los filtros dejaron fuera algo. */
const cuantos = (quedan: number, total: number, uno: string, varios: string): string =>
  quedan >= total ? `${quedan} ${quedan === 1 ? uno : varios}` : `${quedan} de ${total} ${total === 1 ? uno : varios}`;

const lineaDeFiltros = (texto: string): string => texto.trim() || 'Sin filtros';

/** Folios y OC que son solo dígitos van como número (sin ceros a la izquierda que perder): así Excel no marca cada celda con «número guardado como texto». */
const folioDe = (s?: string): string | number | undefined => (s && /^[1-9]\d{0,14}$/.test(s) ? Number(s) : s);

/**
 * Lo que se dice de cada factura en las dos hojas de facturas: `inicio` son las columnas de la izquierda (quién es) y `trasMontos` lo que va después
 * de los montos (en «Facturas de estos deals», lo que suma a su deal). `conDeal` agrega la columna «Deal» después de la razón social.
 */
function columnasDeFacturas<F extends FilaFactura>(inicio: Columna<F>[], trasMontos: Columna<F>[], conDeal: boolean): Columna<F>[] {
  return [
    ...inicio,
    { titulo: 'Razón social', ancho: 24, tipo: 'texto', valor: (f) => f.razonSocial, ajustar: true },
    ...(conDeal ? [{ titulo: 'Deal', ancho: 24, tipo: 'texto', valor: (f: F) => f.deal ?? 'Sin deal', ajustar: true } as Columna<F>] : []),
    { titulo: 'Proyecto', ancho: 12, tipo: 'texto', valor: (f) => f.proyecto },
    { titulo: 'Folio', ancho: 10, tipo: 'texto', valor: (f) => folioDe(f.folio) },
    { titulo: 'Moneda', ancho: 10, tipo: 'texto', valor: (f) => f.moneda, alinear: 'center' },
    {
      titulo: 'Monto sin IVA', ancho: 16, tipo: 'monto', valor: (f) => f.sinIva, moneda: (f) => f.moneda, total: true,
      nota: (f) => (f.sinDesgloseIva ? 'Factura sin desglose de IVA: se usa el monto con IVA, como en la pantalla.' : undefined),
    },
    { titulo: 'Monto con IVA', ancho: 16, tipo: 'monto', valor: (f) => f.conIva, moneda: (f) => f.moneda, total: true },
    ...trasMontos,
    { titulo: 'Fecha de factura', ancho: 12, tipo: 'fecha', valor: (f) => fechaExcel(f.fechaFactura) },
    { titulo: 'Vence', ancho: 12, tipo: 'fecha', valor: (f) => fechaExcel(f.vence) },
    { titulo: 'Estado', ancho: 19, tipo: 'estado', valor: (f) => f.textoEstado, color: (f) => COLOR_ESTADO[f.estado] },
    { titulo: 'Días de atraso', ancho: 10, tipo: 'dias', valor: (f) => f.diasDeAtraso, rojo: (f) => (f.diasDeAtraso ?? 0) > 0 },
    { titulo: 'Cobrada el', ancho: 12, tipo: 'fecha', valor: (f) => fechaExcel(f.cobradaEl) },
    { titulo: 'Días que tardó en pagar', ancho: 12, tipo: 'dias', valor: (f) => f.diasEnPagar },
    { titulo: 'Fase', ancho: 17, tipo: 'texto', valor: (f) => f.fase, ajustar: true },
    // Lo largo y de consulta va al final, para que los montos y el estado se vean sin moverse a la derecha.
    { titulo: 'Folio fiscal (UUID)', ancho: 22, tipo: 'texto', valor: (f) => f.folioFiscal, ajustar: true },
    { titulo: 'OC del cliente', ancho: 14, tipo: 'texto', valor: (f) => folioDe(f.oc), ajustar: true },
    { titulo: 'Empresa que factura', ancho: 20, tipo: 'texto', valor: (f) => f.empresa, ajustar: true },
  ];
}

function hojaFacturas(wb: any, d: DatosExcelCobranza, cuando: string): void {
  const filas = filasDeFacturas(d.facturas, d.hoy);
  escribirHoja<FilaFactura>(wb, {
    nombre: 'Facturas', titulo: 'Cobranza: facturas',
    lineas: [`${cuando}, ${cuantos(filas.length, d.total, 'factura', 'facturas')}`, lineaDeFiltros(d.textoFiltros)],
    columnas: columnasDeFacturas<FilaFactura>(
      [{ titulo: 'Cliente', ancho: 22, tipo: 'texto', valor: (f) => f.cliente ?? 'Sin cliente', negrita: true, ajustar: true }], [], true,
    ),
    filas, monedas: ordenarMonedas(filas.map((f) => f.moneda)),
    vacio: 'No hay facturas con estos filtros.',
  });
}

function hojaPorCliente(wb: any, d: DatosExcelCobranza, cuando: string): void {
  const filas = filasPorCliente(d.facturas, d.hoy);
  const exportadas = d.facturas.filter((f) => !f.cancelledAt).length;
  // Lo que se debe solo si hay algo pendiente, y lo cobrado solo si hay algo cobrado: en «Pagadas» no salen columnas vacías de lo pendiente.
  const hayCobradas = filas.some((f) => f.facturasCobradas > 0);
  const hayPendientes = filas.some((f) => f.facturasPorCobrar > 0) || !hayCobradas;
  const columnas: Columna<FilaCliente>[] = [
    { titulo: 'Cliente', ancho: 28, tipo: 'texto', valor: (f) => f.cliente, negrita: true, ajustar: true },
    { titulo: 'Moneda', ancho: 10, tipo: 'texto', valor: (f) => f.moneda, alinear: 'center' },
    { titulo: 'Facturas', ancho: 10, tipo: 'conteo', valor: (f) => f.facturas, total: true },
    ...(hayPendientes ? [
      { titulo: 'Por cobrar con IVA', ancho: 17, tipo: 'monto', valor: (f) => f.porCobrar, moneda: (f) => f.moneda, total: true },
      { titulo: 'Por cobrar sin IVA', ancho: 17, tipo: 'monto', valor: (f) => f.porCobrarSinIva, moneda: (f) => f.moneda, total: true },
      { titulo: 'Atrasado con IVA', ancho: 17, tipo: 'monto', valor: (f) => f.atrasado, moneda: (f) => f.moneda, total: true, rojo: (f) => f.atrasado > 0 },
      { titulo: 'Facturas atrasadas', ancho: 11, tipo: 'conteo', valor: (f) => f.facturasAtrasadas, total: true },
      { titulo: 'La más vieja venció el', ancho: 13, tipo: 'fecha', valor: (f) => fechaExcel(f.masViejaVencida) },
      { titulo: 'Días de atraso (la más vieja)', ancho: 12, tipo: 'dias', valor: (f) => f.diasDeAtraso, rojo: (f) => (f.diasDeAtraso ?? 0) > 0 },
    ] as Columna<FilaCliente>[] : []),
    ...(hayCobradas ? [
      { titulo: 'Cobrado con IVA', ancho: 17, tipo: 'monto', valor: (f) => f.cobrado, moneda: (f) => f.moneda, total: true },
      { titulo: 'Días que tarda en pagar (mediana)', ancho: 14, tipo: 'dias', valor: (f) => f.medianaDiasEnPagar },
    ] as Columna<FilaCliente>[] : []),
  ];
  const cuales = exportadas === 1 ? 'la factura exportada' : `las ${exportadas} facturas exportadas`;
  escribirHoja(wb, {
    nombre: 'Por cliente', titulo: 'Cobranza: por cliente',
    lineas: [`${cuando}: lo que debe y lo que ya pagó cada cliente en ${cuales}`, lineaDeFiltros(d.textoFiltros)],
    columnas, filas, monedas: ordenarMonedas(filas.map((f) => f.moneda)), vacio: 'No hay facturas con estos filtros.',
  });
}

function hojaDeals(wb: any, d: DatosExcelCobranza, cuando: string): void {
  const filas = filasDeDeals(d.deals);
  const monto = (titulo: string, valor: (f: FilaDeal) => Valor, extra: Partial<Columna<FilaDeal>> = {}): Columna<FilaDeal> =>
    ({ titulo, ancho: 16, tipo: 'monto', valor, moneda: (f) => f.moneda, total: true, ...extra });
  const columnas: Columna<FilaDeal>[] = [
    { titulo: 'Cliente', ancho: 22, tipo: 'texto', valor: (f) => f.cliente, ajustar: true },
    { titulo: 'Deal', ancho: 30, tipo: 'texto', valor: (f) => f.deal, negrita: true, ajustar: true },
    { titulo: 'Proyectos', ancho: 18, tipo: 'texto', valor: (f) => f.proyectos, ajustar: true },
    { titulo: 'Fase del deal', ancho: 12, tipo: 'texto', valor: (f) => f.fase, alinear: 'center' },
    { titulo: 'Moneda', ancho: 10, tipo: 'texto', valor: (f) => f.moneda, alinear: 'center' },
    monto('Precio', (f) => f.precio ?? 'Sin precio'),
    monto('Facturado', (f) => f.facturado),
    monto('Cobrado', (f) => f.cobrado),
    monto('Por cobrar', (f) => f.porCobrar),
    monto('Atrasado', (f) => f.atrasado, { rojo: (f) => f.atrasado > 0 }),
    monto('Falta facturar', (f) => f.porFacturar),
    { titulo: '% facturado', ancho: 11, tipo: 'pct', valor: (f) => f.pctFacturado, proporcion: { de: 'Precio', menos: 'Falta facturar' } },
    { titulo: 'Facturas', ancho: 10, tipo: 'conteo', valor: (f) => f.facturas, total: true },
    { titulo: 'Avisos', ancho: 34, tipo: 'texto', valor: (f) => f.avisos, ajustar: true, color: (f) => (f.avisos ? ALERTA : undefined) },
  ];
  escribirHoja(wb, {
    nombre: 'Deals', titulo: 'Cobranza: deals',
    lineas: [`${cuando}, ${cuantos(filas.length, d.total, 'deal', 'deals')}; montos sin IVA, como el precio del deal`, lineaDeFiltros(d.textoFiltros)],
    columnas, filas, monedas: ordenarMonedas(filas.map((f) => f.moneda)), vacio: 'No hay deals con estos filtros.',
  });
}

function hojaFacturasDeDeals(wb: any, d: DatosExcelCobranza, cuando: string): void {
  const filas = filasDeFacturasDeDeals(d.deals, d.facturas, d.hoy);
  const deals = new Set(d.deals.map((r) => r.deal.id)).size;
  const deCuales = deals === 1 ? 'del deal exportado' : `de los ${deals} deals exportados`;
  escribirHoja<FilaFacturaDeDeal>(wb, {
    nombre: 'Facturas de estos deals', titulo: 'Cobranza: facturas de estos deals',
    lineas: [`${cuando}: las facturas ${deCuales}, con lo que cada una suma a su deal`, lineaDeFiltros(d.textoFiltros)],
    columnas: columnasDeFacturas<FilaFacturaDeDeal>(
      [
        { titulo: 'Deal', ancho: 26, tipo: 'texto', valor: (f) => f.deal, negrita: true, ajustar: true },
        { titulo: 'Cliente', ancho: 22, tipo: 'texto', valor: (f) => f.cliente, ajustar: true },
      ],
      [
        { titulo: 'Moneda del deal', ancho: 10, tipo: 'texto', valor: (f) => f.monedaDeal, alinear: 'center' },
        {
          titulo: 'Suma al deal, sin IVA', ancho: 16, tipo: 'monto', monedaEn: 'Moneda del deal', total: true,
          valor: (f) => f.sumaAlDeal, moneda: (f) => f.monedaDeal, nota: (f) => f.porQueNoSuma,
        },
      ],
      false,
    ),
    filas, monedas: ordenarMonedas(filas.flatMap((f) => [f.moneda, f.monedaDeal])),
    vacio: 'Estos deals todavía no tienen facturas.',
  });
}

/** El libro completo de la vista. ExcelJS se inyecta (en el navegador se importa aparte; en Node, la prueba lo pasa). */
export function armarLibroCobranza(ExcelJS: any, d: DatosExcelCobranza): any {
  const ahora = d.ahora ?? new Date();
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Hub Sapience';
  wb.created = ahora;
  const cuando = cuandoSeExporto(ahora);
  if (d.vista === 'deal') {
    hojaDeals(wb, d, cuando);
    hojaFacturasDeDeals(wb, d, cuando);
  } else {
    hojaFacturas(wb, d, cuando);
    hojaPorCliente(wb, d, cuando);
  }
  return wb;
}

/** Arma el Excel en el navegador, lo baja sin salir de la pantalla y devuelve el nombre del archivo. */
export async function descargarExcelCobranza(args: {
  vista: 'factura' | 'deal';
  facturas: ProcesoFila[];          // la lista que se ve (vista factura) o todas las facturas de los deals que se ven (vista deal)
  deals: ResumenDeal[];             // la lista de deals que se ve (vacía en vista factura)
  textoFiltros: string;             // ya armado por la pantalla, p. ej. «Pendientes; Café Ejemplar; Solo pesos»
  total: number;                    // cuántas hay en total sin filtros, para «N de M»
  hoy: string;                      // YYYY-MM-DD local
}): Promise<string> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = armarLibroCobranza(ExcelJS, args);
  const buf = await wb.xlsx.writeBuffer();
  const nombre = nombreDeArchivo(args.vista, args.hoy);
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return nombre;
}
