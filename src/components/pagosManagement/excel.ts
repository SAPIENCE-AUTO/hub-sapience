// Pagos de management: el Excel de lo que se ve (Sergio, 2026-12-21: «poder exportar también en excel (lindo) los datos que están filtrados»).
// Dos hojas por vista: la lista tal como se ve (Proyectos, Deals o Personas) y su detalle (lo que le toca a cada persona, o los proyectos de cada
// deal). Cada hoja lleva su título, cuándo se exportó, los filtros que se usaron y, arriba de los encabezados, los totales por moneda con fórmulas
// (SUM y SUMIFS) alineados con las columnas que suman: son las mismas cifras de arriba de la pantalla y se recalculan si se borra o cambia un renglón.
// Se arma en el navegador con exceljs (el mismo de Prework y Filtros); armarLibroPagos no toca el DOM para poder probarlo en Node.
import {
  filasDeDeals, filasDeProyectos, filasDeProyectosPorDeal, filasDeReparto, monedasDe, monedasDePersonas, nombreDelExcel,
  type FilaDeal, type FilaProyecto, type FilaProyectoDeDeal, type FilaReparto, type VistaExcel,
} from '../../lib/pagosManagement/exportar';
import { redondear, type AcumuladoPersona, type Moneda, type ProyectoManagement, type ResumenDeal } from '../../lib/pagosManagement/reparto';
import { GOLD, TEAL } from '../../lib/toolColors';
import { COLOR_ESTADO_DEAL, COLOR_ESTADO_REPARTO, ETIQUETA_ESTADO, ETIQUETA_ESTADO_DEAL, fmtPct, fmtUnidades } from './formato';

export interface DatosExcelPagos {
  vista: VistaExcel;
  /** La línea de filtros, ya armada (`textoDeFiltros`). */
  filtros: string;
  /** Cuántos hay en la vista sin los filtros de la lista, para decir «8 de 45». */
  total: number;
  /** Vista Proyectos: los que se ven. Vista Personas: todos los del periodo, de donde sale lo que lleva cada persona que se ve. */
  proyectos?: ProyectoManagement[];
  deals?: ResumenDeal[];
  personas?: AcumuladoPersona[];
  /** La persona elegida en el filtro de la vista Proyectos: el detalle trae solo lo suyo. */
  persona?: { clave: string; nombre: string };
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

const solido = (color: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: color } });

/** Pesos con «$», dólares y euros con su clave; el cero se ve como raya, como en un estado de cuenta. */
const FORMATO_MONEDA: Record<Moneda, string> = {
  MXN: '"$"#,##0.00;-"$"#,##0.00;"–"',
  USD: '"USD "#,##0.00;-"USD "#,##0.00;"–"',
  EUR: '"EUR "#,##0.00;-"EUR "#,##0.00;"–"',
};
const FORMATO_PCT = '0.0%';
const FORMATO_FECHA = 'dd/mm/yyyy';
const NOMBRE_MONEDA: Record<Moneda, string> = { MXN: 'Total en pesos', USD: 'Total en dólares', EUR: 'Total en euros' };

/** AAAA-MM-DD → una fecha de verdad para Excel (se puede ordenar y filtrar), a la medianoche exacta del día. */
const fechaExcel = (iso?: string): Date | undefined => {
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : undefined;
};

// ── Una hoja: título, totales arriba, encabezado y renglones ─────────────────
type Valor = string | number | Date | null | undefined;
type Tipo = 'texto' | 'fecha' | 'monto' | 'pct' | 'numero' | 'estado';

interface Columna<F> {
  titulo: string;
  ancho: number;
  tipo: Tipo;
  valor: (f: F) => Valor;
  /** Montos: la moneda de cada renglón o, si toda la columna es de una, `monedaFija`. */
  moneda?: (f: F) => Moneda;
  monedaFija?: Moneda;
  /** Estados: el color con que se pintan (el mismo de la pantalla). */
  color?: (f: F) => string;
  /** Va en los totales de arriba. */
  total?: boolean;
  negrita?: boolean;
  /** Texto que puede ser largo: se parte en renglones. */
  ajustar?: boolean;
  /** Para cambiar la alineación que le toca por su tipo. */
  alinear?: Alineacion;
}

/** Un renglón de los totales de arriba: SUM de cada columna con total o, con `criterio`, SUMIFS de los renglones donde esa columna dice `igual`. */
interface RenglonTotal { etiqueta: string; criterio?: { columna: number; igual: string }; moneda?: Moneda }

interface Hoja<F> {
  nombre: string;
  titulo: string;
  lineas: string[];
  columnas: Columna<F>[];
  filas: F[];
  totales: RenglonTotal[];
  /** Lo que se dice si no hay renglones. */
  vacio: string;
}

type Alineacion = 'left' | 'right' | 'center';
/** Los datos: el texto a la izquierda, montos y porcentajes a la derecha, fechas, estados y conteos al centro (`alinear` lo cambia, como en «Moneda»). */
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

function escribirHoja<F>(wb: any, h: Hoja<F>): any {
  const ws = wb.addWorksheet(h.nombre, { properties: { tabColor: { argb: C_TEAL } } });
  const n = h.columnas.length;
  const hayTotales = h.filas.length > 0 && h.columnas.some((c) => c.total);
  const pos = posiciones(h.lineas.length, hayTotales ? h.totales.length : 0, h.filas.length);
  h.columnas.forEach((c, i) => { ws.getColumn(i + 1).width = c.ancho; });
  const letra = (i: number): string => ws.getColumn(i + 1).letter;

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

  // Los totales de arriba, cada uno debajo de la columna que suma: las mismas cifras de la pantalla, con fórmula y su resultado ya puesto.
  if (hayTotales) {
    const rango = (i: number) => `${letra(i)}${pos.primerDato}:${letra(i)}${pos.ultimoDato}`;
    h.totales.forEach((t, k) => {
      const fila = pos.primerTotal + k;
      for (let i = 1; i <= n; i++) {
        const celda = ws.getCell(fila, i);
        celda.fill = solido(C_BANDA);
        if (k === h.totales.length - 1) celda.border = { bottom: { style: 'thin', color: { argb: C_GOLD } } };
      }
      const etiqueta = ws.getCell(fila, 1);
      etiqueta.value = t.etiqueta;
      etiqueta.font = { name: LETRA, size: 10, bold: true, color: { argb: C_TEAL } };
      etiqueta.alignment = { vertical: 'middle' };
      const entran = t.criterio ? h.filas.filter((f) => String(h.columnas[t.criterio!.columna].valor(f) ?? '') === t.criterio!.igual) : h.filas;
      h.columnas.forEach((c, i) => {
        if (!c.total) return;
        const formula = t.criterio ? `SUMIFS(${rango(i)},${rango(t.criterio.columna)},"${t.criterio.igual}")` : `SUM(${rango(i)})`;
        const result = entran.reduce((suma, f) => redondear(suma + Number(c.valor(f) ?? 0)), 0);
        const celda = ws.getCell(fila, i + 1);
        celda.value = { formula, result };
        celda.numFmt = FORMATO_MONEDA[c.monedaFija ?? t.moneda ?? 'MXN'];
        celda.font = { name: LETRA, size: 11, bold: true, color: { argb: C_TEAL } };
        celda.alignment = { horizontal: 'right', vertical: 'middle' };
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
  encabezado.height = 28;

  h.filas.forEach((f, k) => {
    const fila = ws.getRow(pos.primerDato + k);
    h.columnas.forEach((c, i) => {
      const celda = fila.getCell(i + 1);
      const v = c.valor(f);
      celda.value = v === undefined || v === '' ? null : v;
      celda.font = { name: LETRA, size: 10, bold: !!c.negrita, color: { argb: C_TEXTO } };
      celda.alignment = { vertical: 'top', horizontal: alineacionDato(c), wrapText: !!c.ajustar };
      celda.border = { bottom: { style: 'hair', color: { argb: C_LINEA } } };
      if (k % 2 === 1) celda.fill = solido(C_CEBRA);
      if (c.tipo === 'monto') celda.numFmt = FORMATO_MONEDA[c.monedaFija ?? c.moneda?.(f) ?? 'MXN'];
      else if (c.tipo === 'pct') celda.numFmt = FORMATO_PCT;
      else if (c.tipo === 'fecha') celda.numFmt = FORMATO_FECHA;
      else if (c.tipo === 'numero') celda.numFmt = '0';
      else if (c.tipo === 'estado' && c.color) {
        // Como la píldora de la pantalla, pero en celda: fondo suave del color del estado y la letra del mismo color, más oscura para que se lea.
        const color = c.color(f);
        celda.fill = solido(suave(color, 0.18));
        celda.font = { name: LETRA, size: 10, bold: true, color: { argb: oscuro(color, 0.38) } };
      }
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
  // Para imprimir: horizontal, a lo ancho de una hoja carta y con los encabezados en cada página.
  Object.assign(ws.pageSetup, {
    orientation: 'landscape', paperSize: 1, fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true,
    margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
    printTitlesRow: `${pos.encabezado}:${pos.encabezado}`,
  });
  return ws;
}

// ── Las hojas de cada vista ──────────────────────────────────────────────────
function cuandoSeExporto(ahora: Date): string {
  const fecha = ahora.toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Mexico_City' });
  const hora = ahora.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Mexico_City' });
  return `Exportado el ${fecha} a las ${hora}`;
}

/** «45 proyectos» si se exportó todo; «8 de 45 proyectos» si los filtros dejaron fuera algo. */
const cuantos = (quedan: number, total: number, uno: string, varios: string): string =>
  quedan >= total ? `${quedan} ${quedan === 1 ? uno : varios}` : `${quedan} de ${total} ${total === 1 ? uno : varios}`;

/** Un renglón de totales por moneda (las que aparecen), sumando los renglones de esa moneda: la columna «Moneda» de la hoja dice cuál es cada uno. */
function porMoneda<F>(columnas: Columna<F>[], monedas: Moneda[]): RenglonTotal[] {
  const columna = columnas.findIndex((c) => c.titulo === 'Moneda');
  return monedas.map((m) => ({ etiqueta: NOMBRE_MONEDA[m], criterio: { columna, igual: m }, moneda: m }));
}

const tipoDePersona = (externo: boolean): string => (externo ? 'Externa' : 'Equipo');

function hojaProyectos(wb: any, d: DatosExcelPagos, ahora: Date): void {
  const filas = filasDeProyectos(d.proyectos ?? []);
  const columnas: Columna<FilaProyecto>[] = [
    { titulo: 'Código', ancho: 13, tipo: 'texto', valor: (f) => f.codigo, negrita: true },
    { titulo: 'Proyecto', ancho: 30, tipo: 'texto', valor: (f) => (f.eliminado ? `${f.nombre ?? ''} (proyecto eliminado)`.trim() : f.nombre), ajustar: true },
    { titulo: 'Cliente', ancho: 22, tipo: 'texto', valor: (f) => f.cliente, ajustar: true },
    { titulo: 'Deal', ancho: 28, tipo: 'texto', valor: (f) => f.deal ?? 'Sin deal', ajustar: true },
    { titulo: 'Inicio', ancho: 12, tipo: 'fecha', valor: (f) => fechaExcel(f.inicio) },
    { titulo: 'Rubros', ancho: 24, tipo: 'texto', valor: (f) => f.rubros, ajustar: true },
    { titulo: 'Moneda', ancho: 12, tipo: 'texto', valor: (f) => f.moneda, alinear: 'center' },
    { titulo: 'Presupuesto', ancho: 17, tipo: 'monto', valor: (f) => f.presupuesto, moneda: (f) => f.moneda, total: true },
    { titulo: 'Repartido', ancho: 17, tipo: 'monto', valor: (f) => f.repartido, moneda: (f) => f.moneda, total: true },
    { titulo: 'Por repartir', ancho: 17, tipo: 'monto', valor: (f) => f.porRepartir, moneda: (f) => f.moneda, total: true },
    { titulo: '% repartido', ancho: 15, tipo: 'pct', valor: (f) => f.porcentaje },
    { titulo: 'Reparto', ancho: 15, tipo: 'estado', valor: (f) => ETIQUETA_ESTADO[f.estado], color: (f) => COLOR_ESTADO_REPARTO[f.estado] },
    {
      titulo: 'Personas', ancho: 44, tipo: 'texto', ajustar: true,
      valor: (f) => f.personas.map((x) => `${x.nombre} ${fmtPct(x.porcentaje)}${x.externo ? ' (externa)' : ''}`).join(', '),
    },
  ];
  escribirHoja(wb, {
    nombre: 'Proyectos', titulo: 'Pagos de management · Proyectos',
    lineas: [`${cuandoSeExporto(ahora)} · ${cuantos(filas.length, d.total, 'proyecto', 'proyectos')}`, d.filtros],
    columnas, filas, totales: porMoneda(columnas, monedasDe(filas)), vacio: 'No hay proyectos con estos filtros.',
  });
}

function hojaReparto(wb: any, proyectos: ProyectoManagement[], soloClaves: ReadonlySet<string> | undefined, queEs: string, filtros: string): void {
  const filas = filasDeReparto(proyectos, soloClaves);
  const columnas: Columna<FilaReparto>[] = [
    { titulo: 'Persona', ancho: 24, tipo: 'texto', valor: (f) => f.persona, negrita: true },
    { titulo: 'Tipo', ancho: 10, tipo: 'texto', valor: (f) => tipoDePersona(f.externo) },
    { titulo: 'Código', ancho: 13, tipo: 'texto', valor: (f) => f.codigo },
    { titulo: 'Proyecto', ancho: 28, tipo: 'texto', valor: (f) => f.proyecto, ajustar: true },
    { titulo: 'Cliente', ancho: 22, tipo: 'texto', valor: (f) => f.cliente, ajustar: true },
    { titulo: 'Deal', ancho: 26, tipo: 'texto', valor: (f) => f.deal ?? 'Sin deal', ajustar: true },
    { titulo: 'Inicio', ancho: 12, tipo: 'fecha', valor: (f) => fechaExcel(f.inicio) },
    { titulo: 'Moneda', ancho: 12, tipo: 'texto', valor: (f) => f.moneda, alinear: 'center' },
    { titulo: '%', ancho: 9, tipo: 'pct', valor: (f) => f.porcentaje },
    { titulo: 'Le toca', ancho: 17, tipo: 'monto', valor: (f) => f.monto, moneda: (f) => f.moneda, total: true },
  ];
  escribirHoja(wb, {
    nombre: 'Reparto por persona', titulo: 'Pagos de management · Reparto por persona',
    lineas: [queEs, filtros], columnas, filas, totales: porMoneda(columnas, monedasDe(filas)), vacio: 'Nadie tiene reparto en estos proyectos.',
  });
}

function hojaDeals(wb: any, d: DatosExcelPagos, ahora: Date): void {
  const filas = filasDeDeals(d.deals ?? []);
  const columnas: Columna<FilaDeal>[] = [
    { titulo: 'Deal', ancho: 32, tipo: 'texto', valor: (f) => f.nombre, negrita: true, ajustar: true },
    { titulo: 'Cliente', ancho: 22, tipo: 'texto', valor: (f) => f.cliente, ajustar: true },
    { titulo: 'Aprobado', ancho: 13, tipo: 'fecha', valor: (f) => fechaExcel(f.aprobado) },
    { titulo: 'Moneda', ancho: 12, tipo: 'texto', valor: (f) => f.moneda, alinear: 'center' },
    { titulo: 'Cotizado', ancho: 17, tipo: 'monto', valor: (f) => f.cotizado, moneda: (f) => f.moneda, total: true },
    { titulo: 'Cómo se cotizó', ancho: 26, tipo: 'texto', valor: (f) => fmtUnidades(f.unidades, f.moneda), ajustar: true },
    { titulo: 'Repartido en proyectos', ancho: 17, tipo: 'monto', valor: (f) => f.repartido, moneda: (f) => f.moneda, total: true },
    { titulo: 'Por asignar', ancho: 17, tipo: 'monto', valor: (f) => f.porAsignar, moneda: (f) => f.moneda, total: true },
    { titulo: '% repartido', ancho: 15, tipo: 'pct', valor: (f) => f.porcentaje },
    { titulo: 'Estado', ancho: 14, tipo: 'estado', valor: (f) => ETIQUETA_ESTADO_DEAL[f.estado], color: (f) => COLOR_ESTADO_DEAL[f.estado] },
    { titulo: 'Proyectos', ancho: 28, tipo: 'texto', valor: (f) => f.proyectos.join(', '), ajustar: true },
  ];
  escribirHoja(wb, {
    nombre: 'Deals', titulo: 'Pagos de management · Deals',
    lineas: [`${cuandoSeExporto(ahora)} · ${cuantos(filas.length, d.total, 'deal', 'deals')}`, d.filtros],
    columnas, filas, totales: porMoneda(columnas, monedasDe(filas)), vacio: 'No hay deals con estos filtros.',
  });
}

function hojaProyectosPorDeal(wb: any, d: DatosExcelPagos, ahora: Date): void {
  const filas = filasDeProyectosPorDeal(d.deals ?? []);
  const deals = d.deals?.length ?? 0;
  const columnas: Columna<FilaProyectoDeDeal>[] = [
    { titulo: 'Deal', ancho: 32, tipo: 'texto', valor: (f) => f.deal, negrita: true, ajustar: true },
    { titulo: 'Cliente', ancho: 22, tipo: 'texto', valor: (f) => f.cliente, ajustar: true },
    { titulo: 'Código', ancho: 13, tipo: 'texto', valor: (f) => f.codigo },
    { titulo: 'Inicio', ancho: 12, tipo: 'fecha', valor: (f) => fechaExcel(f.inicio) },
    { titulo: 'Moneda', ancho: 12, tipo: 'texto', valor: (f) => f.moneda, alinear: 'center' },
    { titulo: 'Se lleva', ancho: 17, tipo: 'monto', valor: (f) => f.monto, moneda: (f) => f.moneda, total: true },
    { titulo: 'Reparto', ancho: 15, tipo: 'estado', valor: (f) => ETIQUETA_ESTADO[f.estado], color: (f) => COLOR_ESTADO_REPARTO[f.estado] },
  ];
  escribirHoja(wb, {
    nombre: 'Proyectos por deal', titulo: 'Pagos de management · Proyectos de cada deal',
    lineas: [`${cuandoSeExporto(ahora)} · Lo que se lleva cada proyecto ${deals === 1 ? 'del deal exportado' : `de los ${deals} deals exportados`}`, d.filtros],
    columnas, filas, totales: porMoneda(columnas, monedasDe(filas)), vacio: 'Estos deals todavía no tienen proyectos.',
  });
}

function hojaPersonas(wb: any, d: DatosExcelPagos, ahora: Date): void {
  const personas = d.personas ?? [];
  const monedas = monedasDePersonas(personas);
  const columnas: Columna<AcumuladoPersona>[] = [
    { titulo: 'Persona', ancho: 28, tipo: 'texto', valor: (a) => a.nombre, negrita: true },
    { titulo: 'Tipo', ancho: 10, tipo: 'texto', valor: (a) => tipoDePersona(a.externo) },
    { titulo: 'Proyectos', ancho: 13, tipo: 'numero', valor: (a) => a.proyectos },
    ...monedas.map((m): Columna<AcumuladoPersona> => ({
      titulo: monedas.length === 1 ? 'Acumulado' : `Acumulado ${m}`, ancho: 19, tipo: 'monto', valor: (a) => a.porMoneda[m], monedaFija: m, total: true,
    })),
  ];
  escribirHoja(wb, {
    nombre: 'Personas', titulo: 'Pagos de management · Personas',
    lineas: [`${cuandoSeExporto(ahora)} · ${cuantos(personas.length, d.total, 'persona', 'personas')}`, d.filtros],
    columnas, filas: personas,
    totales: [{ etiqueta: 'Total' }, { etiqueta: 'Equipo', criterio: { columna: 1, igual: 'Equipo' } }, { etiqueta: 'Externas', criterio: { columna: 1, igual: 'Externa' } }],
    vacio: 'Nadie coincide con estos filtros.',
  });
}

/** El libro completo de la vista. ExcelJS se inyecta (en el navegador se importa aparte; en Node, la prueba lo pasa). */
export function armarLibroPagos(ExcelJS: any, d: DatosExcelPagos): any {
  const ahora = d.ahora ?? new Date();
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Hub Sapience';
  wb.created = ahora;
  const cuando = cuandoSeExporto(ahora);
  if (d.vista === 'deals') {
    hojaDeals(wb, d, ahora);
    hojaProyectosPorDeal(wb, d, ahora);
  } else if (d.vista === 'personas') {
    const personas = d.personas ?? [];
    hojaPersonas(wb, d, ahora);
    const queEs = `${cuando} · De qué proyectos sale lo que lleva ${personas.length === 1 ? 'la persona exportada' : `cada una de las ${personas.length} personas exportadas`}`;
    hojaReparto(wb, d.proyectos ?? [], new Set(personas.map((a) => a.clave)), queEs, d.filtros);
  } else {
    const proyectos = d.proyectos ?? [];
    hojaProyectos(wb, d, ahora);
    const enCuales = proyectos.length === 1 ? 'en el proyecto exportado' : `en los ${proyectos.length} proyectos exportados`;
    const queEs = d.persona ? `${cuando} · Lo que le toca a ${d.persona.nombre} ${enCuales}` : `${cuando} · Lo que le toca a cada persona ${enCuales}`;
    hojaReparto(wb, proyectos, d.persona ? new Set([d.persona.clave]) : undefined, queEs, d.filtros);
  }
  return wb;
}

/** Arma el Excel en el navegador y lo baja sin salir de la pantalla. `hoy` (AAAA-MM-DD) va en el nombre del archivo. */
export async function descargarExcelPagos(d: DatosExcelPagos, hoy: string): Promise<void> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = armarLibroPagos(ExcelJS, d);
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombreDelExcel(d.vista, hoy);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
