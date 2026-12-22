// Filtros de la pantalla de Cobranza (periodo, cliente, empresa, moneda y el mes tocado en la gráfica). Lógica pura, con «hoy» de fuera para probarla.
import { normalizarMoneda, soloFecha, tramoDe, type Moneda, type ProcesoResumen } from './resumen';

export type Periodo = 'todo' | 'este_anio' | 'anio_pasado' | 'ultimos_6' | 'proximos_3' | 'rango';
/** Qué fecha mira el periodo: la de pago (la real si ya se cobró; si no, la prevista) o la de la factura. */
export type FechaBase = 'pago' | 'factura';

export interface Filtros {
  periodo: Periodo;
  /** Solo con periodo «rango» (YYYY-MM-DD); cualquiera de los dos puede faltar. */
  desde: string;
  hasta: string;
  fecha: FechaBase;
  /** Claves de `claveCliente`; vacío = todos. */
  clientes: string[];
  /** Id de la empresa operadora; vacío = todas. */
  empresa: string;
}

export const SIN_FILTROS: Filtros = { periodo: 'todo', desde: '', hasta: '', fecha: 'pago', clientes: [], empresa: '' };

export const TEXTO_PERIODO: Record<Periodo, string> = {
  todo: 'Todas las fechas', este_anio: 'Este año', anio_pasado: 'El año pasado', ultimos_6: 'Últimos 6 meses', proximos_3: 'Próximos 3 meses', rango: 'Elegir fechas',
};

export interface ProcesoFiltrable extends ProcesoResumen {
  client?: string;
  billingEntityId?: string;
  invoiceCreatedAt?: string;
}

/** El mismo cliente escrito con o sin acentos y mayúsculas es uno solo. */
export const claveCliente = (c?: string | null): string => (c ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/\s+/g, ' ').trim().toLowerCase();

const iso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));

/** Desde y hasta (incluidos) del periodo elegido; sin límite queda undefined. */
export function rangoDelPeriodo(f: Filtros, hoy: string): { desde?: string; hasta?: string } {
  const [y, m, d] = hoy.split('-').map(Number);
  switch (f.periodo) {
    case 'todo': return {};
    case 'este_anio': return { desde: `${y}-01-01`, hasta: `${y}-12-31` };
    case 'anio_pasado': return { desde: `${y - 1}-01-01`, hasta: `${y - 1}-12-31` };
    case 'ultimos_6': return { desde: iso(utc(y, m - 6, 1)), hasta: hoy };
    case 'proximos_3': return { desde: hoy, hasta: iso(utc(y, m - 1 + 3, d)) };
    case 'rango': return { desde: f.desde || undefined, hasta: f.hasta || undefined };
  }
}

export function fechaDeProceso(p: ProcesoFiltrable, base: FechaBase, hoy: string): string | undefined {
  if (base === 'factura') return soloFecha(p.invoiceCreatedAt);
  const pagada = tramoDe(p, hoy).tramo === 'cobrado' ? soloFecha(p.paidAt) : undefined;
  return pagada ?? soloFecha(p.scheduledPaymentDate);
}

/** Con un periodo puesto, una factura sin esa fecha no entra. */
export function aplicarFiltros<T extends ProcesoFiltrable>(procesos: T[], f: Filtros, moneda: Moneda | null, hoy: string): T[] {
  const { desde, hasta } = rangoDelPeriodo(f, hoy);
  const clientes = new Set(f.clientes);
  return procesos.filter((p) => {
    if (clientes.size && !clientes.has(claveCliente(p.client))) return false;
    if (f.empresa && p.billingEntityId !== f.empresa) return false;
    if (moneda && normalizarMoneda(p.currency) !== moneda) return false;
    if (!desde && !hasta) return true;
    const fecha = fechaDeProceso(p, f.fecha, hoy);
    return !!fecha && (!desde || fecha >= desde) && (!hasta || fecha <= hasta);
  });
}

/** Las facturas que forman la barra de un mes (YYYY-MM) de la gráfica. */
export function esDelMes(p: ProcesoFiltrable, mes: string, moneda: Moneda, hoy: string): boolean {
  const tramo = tramoDe(p, hoy).tramo;
  if (normalizarMoneda(p.currency) !== moneda || tramo === 'por_iniciar' || tramo === 'sin_fecha') return false;
  return fechaDeProceso(p, 'pago', hoy)?.slice(0, 7) === mes;
}

export function hayFiltros(f: Filtros, moneda: Moneda | null): boolean {
  return f.periodo !== 'todo' || f.clientes.length > 0 || !!f.empresa || !!moneda;
}
