// Lógica de la pantalla general de Cobranza: en qué tramo de cobro cae cada proceso, cuánto hay por cobrar, el orden por urgencia y la serie por mes de la gráfica.
// Pura (sin React ni servidor) para probarla con fechas fijas. Las fechas son 'YYYY-MM-DD'; «hoy» llega de fuera: el navegador manda la fecha local de México.

export type Tramo = 'atrasado' | 'semana' | 'por_vencer' | 'sin_fecha' | 'por_iniciar' | 'cobrado';

/** Lo que cuenta como «por cobrar»: lo ya facturado que aún no se paga. Un proceso en «Por iniciar» todavía no se factura, y uno cobrado ya no se debe. */
export const TRAMOS_POR_COBRAR: Tramo[] = ['atrasado', 'semana', 'por_vencer', 'sin_fecha'];

/** Orden en que se muestran: lo más urgente primero. */
const ORDEN: Tramo[] = ['atrasado', 'semana', 'por_vencer', 'sin_fecha', 'por_iniciar', 'cobrado'];

export type Moneda = 'MXN' | 'USD';

export interface ProcesoResumen {
  /** Solo si la factura está en otra moneda que su deal: su valor sin IVA en la moneda del deal. */
  dealSubtotal?: number;
  id?: string;
  projectCode?: string;
  phase?: string;
  currency?: string;
  /** Monto a cobrar, CON IVA. */
  collectionAmount?: number;
  /** Monto SIN IVA (el precio del deal es sin IVA). */
  subtotal?: number;
  scheduledPaymentDate?: string;
  invoiceCreatedAt?: string;
  paidAt?: string;
  status?: string;
  effectiveStatus?: string;
}

/** Monto sin IVA de una factura; las heredadas, que solo traen el monto a cobrar, usan ese. */
export const montoSinIva = (p: ProcesoResumen): number => p.subtotal ?? p.collectionAmount ?? 0;

/**
 * Lo que una factura cuenta en su deal, sin IVA y en la moneda del deal. En la misma moneda es su monto; en otra, el valor que se le anotó
 * (`dealSubtotal`); sin ese valor no se puede sumar y devuelve null.
 */
export function montoEnElDeal(f: ProcesoResumen, monedaDelDeal?: string | null): number | null {
  if (normalizarMoneda(f.currency) === normalizarMoneda(monedaDelDeal)) return montoSinIva(f);
  return f.dealSubtotal != null && f.dealSubtotal > 0 ? f.dealSubtotal : null;
}

const DIA = 86_400_000;

/** Quita la hora si viene una fecha con hora (los `date` de Postgres llegan como 'YYYY-MM-DD'; algunas columnas, como ISO completo). */
export function soloFecha(v?: string | null): string | undefined {
  return v ? v.split('T')[0] : undefined;
}

/** Fecha local (no UTC) en 'YYYY-MM-DD': a las 6 de la tarde en México ya es «mañana» en UTC y no debe contar como mañana. */
export function hoyLocal(d: Date = new Date()): string {
  const dos = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
}

/** Días de `desde` a `hasta` (negativo si `hasta` ya pasó). */
export function diasEntre(desde: string, hasta: string): number {
  const a = Date.UTC(+desde.slice(0, 4), +desde.slice(5, 7) - 1, +desde.slice(8, 10));
  const b = Date.UTC(+hasta.slice(0, 4), +hasta.slice(5, 7) - 1, +hasta.slice(8, 10));
  return Math.round((b - a) / DIA);
}

export function normalizarMoneda(c?: string | null): Moneda | 'OTRA' {
  const s = (c ?? 'MXN').trim().toUpperCase();
  if (s.startsWith('USD')) return 'USD';
  if (s.startsWith('MXN') || s === '') return 'MXN';
  return 'OTRA';
}

export interface TramoInfo {
  tramo: Tramo;
  /** Días que faltan para la fecha de pago (negativo = ya pasó); null si no aplica. */
  dias: number | null;
}

export function tramoDe(p: ProcesoResumen, hoy: string): TramoInfo {
  if (p.effectiveStatus === 'Pagado' || p.status === 'Pagado' || p.paidAt) return { tramo: 'cobrado', dias: null };
  if (!p.phase || p.phase === 'Por iniciar') return { tramo: 'por_iniciar', dias: null };
  const fecha = soloFecha(p.scheduledPaymentDate);
  if (!fecha) return { tramo: 'sin_fecha', dias: null };
  const dias = diasEntre(hoy, fecha);
  if (dias < 0) return { tramo: 'atrasado', dias };
  if (dias <= 7) return { tramo: 'semana', dias };
  return { tramo: 'por_vencer', dias };
}

/** Cuánto lleva vencida una factura atrasada: la lista de abajo y la tarjeta de arriba la usan para partir «Atrasado» en cuatro. */
export type Antiguedad = 'a1_30' | 'a31_60' | 'a61_90' | 'a91_mas';

/** De la más reciente a la más vieja. */
export const ANTIGUEDADES: Antiguedad[] = ['a1_30', 'a31_60', 'a61_90', 'a91_mas'];

export const TEXTO_ANTIGUEDAD: Record<Antiguedad, string> = {
  a1_30: '1 a 30 días',
  a31_60: '31 a 60 días',
  a61_90: '61 a 90 días',
  a91_mas: 'Más de 90 días',
};

/** En qué grupo cae una factura que lleva `diasDeAtraso` (1 o más) días vencida. */
export function antiguedadDe(diasDeAtraso: number): Antiguedad {
  if (diasDeAtraso <= 30) return 'a1_30';
  if (diasDeAtraso <= 60) return 'a31_60';
  if (diasDeAtraso <= 90) return 'a61_90';
  return 'a91_mas';
}

/** El grupo de antigüedad de una factura; undefined si no está atrasada. */
export function antiguedadDeProceso(p: ProcesoResumen, hoy: string): Antiguedad | undefined {
  const t = tramoDe(p, hoy);
  return t.tramo === 'atrasado' && t.dias != null ? antiguedadDe(-t.dias) : undefined;
}

export interface MontoYCuenta { monto: number; cuenta: number }

export interface ResumenPorCobrar {
  /** Lo que falta cobrar (atrasado + esta semana + por vencer + sin fecha) en esa moneda, CON IVA. */
  total: number;
  /** Lo mismo, pero SIN IVA (para compararlo con el precio del deal). */
  totalSinIva: number;
  cuenta: number;
  porTramo: Record<Tramo, MontoYCuenta>;
  /** Lo atrasado, partido por cuánto lleva vencido (con IVA); suma lo mismo que `porTramo.atrasado`. */
  atrasadas: Record<Antiguedad, MontoYCuenta>;
}

export function resumenPorCobrar(procesos: ProcesoResumen[], hoy: string, moneda: Moneda): ResumenPorCobrar {
  const porTramo = Object.fromEntries(ORDEN.map(t => [t, { monto: 0, cuenta: 0 }])) as Record<Tramo, MontoYCuenta>;
  const atrasadas = Object.fromEntries(ANTIGUEDADES.map(a => [a, { monto: 0, cuenta: 0 }])) as Record<Antiguedad, MontoYCuenta>;
  let totalSinIva = 0;
  for (const p of procesos) {
    if (normalizarMoneda(p.currency) !== moneda) continue;
    const { tramo, dias } = tramoDe(p, hoy);
    porTramo[tramo].monto += p.collectionAmount ?? 0;
    porTramo[tramo].cuenta += 1;
    if (TRAMOS_POR_COBRAR.includes(tramo)) totalSinIva += montoSinIva(p);
    if (tramo === 'atrasado' && dias != null) {
      const a = atrasadas[antiguedadDe(-dias)];
      a.monto += p.collectionAmount ?? 0;
      a.cuenta += 1;
    }
  }
  return {
    total: TRAMOS_POR_COBRAR.reduce((s, t) => s + porTramo[t].monto, 0),
    totalSinIva,
    cuenta: TRAMOS_POR_COBRAR.reduce((s, t) => s + porTramo[t].cuenta, 0),
    porTramo,
    atrasadas,
  };
}

/** Días de la fecha de la factura al cobro; null si falta alguna de las dos o si el cobro quedó antes que la factura (error de captura: no se cuenta). */
export function diasDeCobro(p: ProcesoResumen): number | null {
  const factura = soloFecha(p.invoiceCreatedAt);
  const cobro = soloFecha(p.paidAt);
  if (!factura || !cobro) return null;
  const d = diasEntre(factura, cobro);
  return d >= 0 ? d : null;
}

/** La mediana de lo que tardan en pagar (de la factura al cobro) entre las facturas que traen las dos fechas; null si ninguna. */
export function medianaDiasDeCobro(procesos: ProcesoResumen[]): { mediana: number; cuenta: number } | null {
  const dias = procesos.map(diasDeCobro).filter((d): d is number => d != null).sort((a, b) => a - b);
  if (dias.length === 0) return null;
  const m = Math.floor(dias.length / 2);
  return { mediana: dias.length % 2 ? dias[m] : Math.round((dias[m - 1] + dias[m]) / 2), cuenta: dias.length };
}

export interface VencimientoLista {
  tramo: Tramo;
  /** Lo que dice la pastilla, con los días: «20 días de atraso», «Vence en 5 días», «Pagada». */
  texto: string;
  /** La fecha que va debajo ('YYYY-MM-DD') y con qué palabras. */
  fecha?: string;
  verbo?: 'venció el' | 'vence el' | 'cobrada el';
  /** Solo en lo cobrado: días de la factura al cobro. */
  tardo?: number;
}

/** Lo que la lista de facturas dice del vencimiento de cada una: los días van dentro de la pastilla, no en letra chica debajo. */
export function vencimientoParaLista(p: ProcesoResumen, hoy: string): VencimientoLista {
  const t = tramoDe(p, hoy);
  const dias = t.dias ?? 0;
  switch (t.tramo) {
    case 'atrasado':
      return { tramo: t.tramo, texto: dias === -1 ? '1 día de atraso' : `${-dias} días de atraso`, fecha: soloFecha(p.scheduledPaymentDate), verbo: 'venció el' };
    case 'semana':
    case 'por_vencer':
      return { tramo: t.tramo, texto: dias === 0 ? 'Vence hoy' : dias === 1 ? 'Vence mañana' : `Vence en ${dias} días`, fecha: soloFecha(p.scheduledPaymentDate), verbo: 'vence el' };
    case 'sin_fecha':
      return { tramo: t.tramo, texto: 'Sin fecha de pago' };
    case 'por_iniciar':
      return { tramo: t.tramo, texto: 'Por iniciar' };
    case 'cobrado': {
      const tardo = diasDeCobro(p);
      return { tramo: t.tramo, texto: 'Pagada', fecha: soloFecha(p.paidAt), verbo: 'cobrada el', ...(tardo != null ? { tardo } : {}) };
    }
  }
}

/**
 * Lo más urgente primero: atrasados del más viejo al más reciente, luego los que vencen esta semana y los demás por fecha, después los sin fecha y los
 * que no se han iniciado (los de más monto arriba) y al final los cobrados (los más recientes arriba). No modifica el arreglo que recibe.
 */
export function ordenarPorUrgencia<T extends ProcesoResumen>(procesos: T[], hoy: string): T[] {
  const info = new Map<T, TramoInfo>(procesos.map(p => [p, tramoDe(p, hoy)]));
  return [...procesos].sort((a, b) => {
    const ta = info.get(a)!, tb = info.get(b)!;
    const r = ORDEN.indexOf(ta.tramo) - ORDEN.indexOf(tb.tramo);
    if (r !== 0) return r;
    if (ta.tramo === 'cobrado') {
      const c = (soloFecha(b.paidAt) ?? '').localeCompare(soloFecha(a.paidAt) ?? '');
      if (c !== 0) return c;
    } else if (ta.dias != null && tb.dias != null && ta.dias !== tb.dias) {
      return ta.dias - tb.dias;
    } else if (ta.dias == null) {
      const m = (b.collectionAmount ?? 0) - (a.collectionAmount ?? 0);
      if (m !== 0) return m;
    }
    return (a.projectCode ?? '').localeCompare(b.projectCode ?? '');
  });
}

/** Las columnas de la lista por las que se puede reordenar; sin ninguna, va por urgencia. */
export type ColumnaOrden = 'cliente' | 'vencimiento' | 'monto';
export interface Orden { col: ColumnaOrden; dir: 'asc' | 'desc' }

export interface ProcesoOrdenable extends ProcesoResumen { client?: string; legalName?: string; dealName?: string }

const nombreDe = (p: ProcesoOrdenable) => p.client ?? p.legalName ?? p.dealName ?? '';
const comparaTexto = (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'base', numeric: true });
const rangoMoneda = (c?: string): number => { const m = normalizarMoneda(c); return m === 'MXN' ? 0 : m === 'USD' ? 1 : 2; };

/**
 * Orden elegido con los encabezados de la lista (null = por urgencia). Por monto van primero los pesos y luego los dólares, para no mezclar cifras de monedas distintas;
 * por vencimiento, lo cobrado usa su fecha de cobro y lo que no trae fecha queda al final en cualquier dirección. No modifica el arreglo que recibe.
 */
export function ordenarFacturas<T extends ProcesoOrdenable>(procesos: T[], hoy: string, orden: Orden | null): T[] {
  if (!orden) return ordenarPorUrgencia(procesos, hoy);
  const signo = orden.dir === 'asc' ? 1 : -1;
  const fechaDe = (p: T) => (tramoDe(p, hoy).tramo === 'cobrado' ? soloFecha(p.paidAt) : soloFecha(p.scheduledPaymentDate));
  return [...procesos].sort((a, b) => {
    let r = 0;
    if (orden.col === 'cliente') {
      r = signo * comparaTexto(nombreDe(a), nombreDe(b));
    } else if (orden.col === 'monto') {
      r = rangoMoneda(a.currency) - rangoMoneda(b.currency) || signo * ((a.collectionAmount ?? 0) - (b.collectionAmount ?? 0));
    } else {
      const fa = fechaDe(a), fb = fechaDe(b);
      if (!fa && fb) return 1;
      if (fa && !fb) return -1;
      if (fa && fb) r = signo * fa.localeCompare(fb);
    }
    if (r !== 0) return r;
    // Desempate fijo (vencimiento, nombre, proyecto) para que el orden no baile entre una carga y otra.
    return (soloFecha(a.scheduledPaymentDate) ?? '9999').localeCompare(soloFecha(b.scheduledPaymentDate) ?? '9999')
      || comparaTexto(nombreDe(a), nombreDe(b))
      || (a.projectCode ?? '').localeCompare(b.projectCode ?? '');
  });
}

/** Qué pasa al tocar un encabezado: primero ordena (monto de mayor a menor, lo demás de menor a mayor), otro toque lo invierte y el tercero vuelve al orden por urgencia. */
export function siguienteOrden(actual: Orden | null, col: ColumnaOrden): Orden | null {
  const primero: Orden['dir'] = col === 'monto' ? 'desc' : 'asc';
  if (!actual || actual.col !== col) return { col, dir: primero };
  if (actual.dir === primero) return { col, dir: primero === 'asc' ? 'desc' : 'asc' };
  return null;
}

/** Cómo dice la pantalla el orden en que va la lista. */
export function descripcionOrden(orden: Orden | null): string {
  if (!orden) return 'por urgencia';
  const asc = orden.dir === 'asc';
  switch (orden.col) {
    case 'cliente': return asc ? 'por cliente, de la A a la Z' : 'por cliente, de la Z a la A';
    case 'vencimiento': return asc ? 'por vencimiento, la más antigua primero' : 'por vencimiento, la más lejana primero';
    case 'monto': return asc ? 'por monto, de menor a mayor (pesos primero)' : 'por monto, de mayor a menor (pesos primero)';
  }
}

export interface PuntoMensual {
  /** 'YYYY-MM' */
  mes: string;
  cobrado: number;
  atrasado: number;
  semana: number;
  porVencer: number;
}

const mesDe = (fecha: string) => fecha.slice(0, 7);

function siguienteMes(mes: string): string {
  const y = +mes.slice(0, 4), m = +mes.slice(5, 7);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

/**
 * Pesos (o dólares) por mes y por estado: lo cobrado en el mes en que se cobró, y lo demás en el mes de su fecha programada. Sin fecha o sin iniciar no entra.
 * Los meses van seguidos (sin huecos) y siempre incluyen el actual; si no hay nada que graficar devuelve [].
 */
export function serieMensual(procesos: ProcesoResumen[], hoy: string, moneda: Moneda): PuntoMensual[] {
  const meses = new Map<string, PuntoMensual>();
  const punto = (mes: string) => {
    let p = meses.get(mes);
    if (!p) { p = { mes, cobrado: 0, atrasado: 0, semana: 0, porVencer: 0 }; meses.set(mes, p); }
    return p;
  };
  for (const p of procesos) {
    if (normalizarMoneda(p.currency) !== moneda) continue;
    const monto = p.collectionAmount ?? 0;
    const { tramo } = tramoDe(p, hoy);
    const programada = soloFecha(p.scheduledPaymentDate);
    if (tramo === 'cobrado') {
      const cuando = soloFecha(p.paidAt) ?? programada;
      if (cuando) punto(mesDe(cuando)).cobrado += monto;
    } else if (programada && (tramo === 'atrasado' || tramo === 'semana' || tramo === 'por_vencer')) {
      const campo = tramo === 'por_vencer' ? 'porVencer' : tramo;
      punto(mesDe(programada))[campo] += monto;
    }
  }
  if (meses.size === 0) return [];
  const claves = [...meses.keys(), mesDe(hoy)].sort();
  const out: PuntoMensual[] = [];
  for (let m = claves[0]; m <= claves[claves.length - 1]; m = siguienteMes(m)) out.push(meses.get(m) ?? { mes: m, cobrado: 0, atrasado: 0, semana: 0, porVencer: 0 });
  return out;
}

/** «$1.15 M», «$600 mil», «$450»: para los ejes de la gráfica. */
export function fmtCompacto(v: number): string {
  const a = Math.abs(v);
  const signo = v < 0 ? '-' : '';
  if (a >= 1_000_000) {
    const s = (a / 1_000_000).toFixed(a >= 10_000_000 ? 0 : 2);
    const limpio = s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
    return `${signo}$${limpio} M`;
  }
  if (a >= 1_000) {
    // De 1,000 a 9,999 con un decimal («$1.5 mil»); de ahí en adelante redondeado («$450 mil»).
    const s = a < 10_000 ? (a / 1_000).toFixed(1).replace(/\.0$/, '') : String(Math.round(a / 1_000));
    return `${signo}$${s} mil`;
  }
  return `${signo}$${Math.round(a)}`;
}
