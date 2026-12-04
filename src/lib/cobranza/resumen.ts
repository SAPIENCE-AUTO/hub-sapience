// Lógica de la pantalla general de Cobranza: en qué tramo de cobro cae cada proceso, cuánto hay por cobrar, el orden por urgencia y la serie por mes de la gráfica.
// Pura (sin React ni servidor) para probarla con fechas fijas. Las fechas son 'YYYY-MM-DD'; «hoy» llega de fuera: el navegador manda la fecha local de México.

export type Tramo = 'atrasado' | 'semana' | 'por_vencer' | 'sin_fecha' | 'por_iniciar' | 'cobrado';

/** Lo que cuenta como «por cobrar»: lo ya facturado que aún no se paga. Un proceso en «Por iniciar» todavía no se factura, y uno cobrado ya no se debe. */
export const TRAMOS_POR_COBRAR: Tramo[] = ['atrasado', 'semana', 'por_vencer', 'sin_fecha'];

/** Orden en que se muestran: lo más urgente primero. */
const ORDEN: Tramo[] = ['atrasado', 'semana', 'por_vencer', 'sin_fecha', 'por_iniciar', 'cobrado'];

export type Moneda = 'MXN' | 'USD';

export interface ProcesoResumen {
  id?: string;
  projectCode?: string;
  phase?: string;
  currency?: string;
  collectionAmount?: number;
  scheduledPaymentDate?: string;
  paidAt?: string;
  status?: string;
  effectiveStatus?: string;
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

/** «hace 20 días», «hoy», «mañana», «en 5 días»: lo que dice la lista bajo la pastilla. */
export function textoVencimiento(t: TramoInfo): string {
  switch (t.tramo) {
    case 'atrasado': return t.dias === -1 ? 'ayer' : `hace ${-(t.dias ?? 0)} días`;
    case 'semana':
    case 'por_vencer': return t.dias === 0 ? 'hoy' : t.dias === 1 ? 'mañana' : `en ${t.dias} días`;
    case 'sin_fecha': return 'falta la fecha';
    case 'por_iniciar': return 'sin iniciar';
    case 'cobrado': return 'cobrado';
  }
}

export interface MontoYCuenta { monto: number; cuenta: number }

export interface ResumenPorCobrar {
  /** Lo que falta cobrar (atrasado + esta semana + por vencer + sin fecha) en esa moneda. */
  total: number;
  cuenta: number;
  porTramo: Record<Tramo, MontoYCuenta>;
}

export function resumenPorCobrar(procesos: ProcesoResumen[], hoy: string, moneda: Moneda): ResumenPorCobrar {
  const porTramo = Object.fromEntries(ORDEN.map(t => [t, { monto: 0, cuenta: 0 }])) as Record<Tramo, MontoYCuenta>;
  for (const p of procesos) {
    if (normalizarMoneda(p.currency) !== moneda) continue;
    const { tramo } = tramoDe(p, hoy);
    porTramo[tramo].monto += p.collectionAmount ?? 0;
    porTramo[tramo].cuenta += 1;
  }
  return {
    total: TRAMOS_POR_COBRAR.reduce((s, t) => s + porTramo[t].monto, 0),
    cuenta: TRAMOS_POR_COBRAR.reduce((s, t) => s + porTramo[t].cuenta, 0),
    porTramo,
  };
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
