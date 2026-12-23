// Lo que pinta la parte de arriba de Cobranza (docs/cobranza.md, «Banner y gráfica»): las cifras del banner fijo, lo que viene por cuándo vence,
// las series de cada tipo de gráfica y qué facturas forman cada barra (lo que abre la ventana al tocarla). Pura, con «hoy» de fuera para probarla.
import {
  TRAMOS_POR_COBRAR, antiguedadDe, diasDeCobro, normalizarMoneda, soloFecha, tramoDe,
  type Antiguedad, type Moneda, type ProcesoResumen,
} from './resumen';
import { claveCliente, esDelMes } from './filtros';

export interface ProcesoTablero extends ProcesoResumen {
  client?: string;
  legalName?: string;
  dealName?: string;
}

const nombreCliente = (p: ProcesoTablero) => (p.client ?? p.legalName ?? '').trim() || 'Sin cliente';

// ———————————————————————————— Meses ————————————————————————————

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** 'YYYY-MM' + n meses. */
export function sumarMeses(mes: string, n: number): string {
  const total = +mes.slice(0, 4) * 12 + (+mes.slice(5, 7) - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

/** «enero»; con `conAnio`, «enero de 2027». */
export function nombreMes(mes: string, conAnio = false): string {
  const n = MESES[+mes.slice(5, 7) - 1] ?? mes;
  return conAnio ? `${n} de ${mes.slice(0, 4)}` : n;
}

/** «ene 27», para los ejes. */
export function mesCorto(mes: string): string {
  return `${(MESES[+mes.slice(5, 7) - 1] ?? '').slice(0, 3)} ${mes.slice(2, 4)}`;
}

/** «$12.3 M», «$654 mil», «USD 31 mil»: cifras cortas para el banner y las barras; la exacta va en el título (al pasar el ratón). */
export function cifraCorta(v: number, moneda: Moneda): string {
  const a = Math.abs(v);
  const signo = v < 0 ? '-' : '';
  let s: string;
  if (a >= 1_000_000) s = `${(a / 1_000_000).toFixed(a >= 100_000_000 ? 0 : 1).replace(/\.0$/, '')} M`;
  else if (a >= 1_000) s = `${Math.round(a / 1_000)} mil`;
  else s = String(Math.round(a));
  return moneda === 'USD' ? `${signo}USD ${s}` : `${signo}$${s}`;
}

// ———————————————————————————— Lo que viene ————————————————————————————

/** Lo que todavía no vence, por cuánto falta: la contraparte de la antigüedad de lo vencido. */
export type Plazo = 'p0_30' | 'p31_60' | 'p61_90' | 'p91_mas';
export const PLAZOS: Plazo[] = ['p0_30', 'p31_60', 'p61_90', 'p91_mas'];
export const TEXTO_PLAZO: Record<Plazo, string> = {
  p0_30: 'En 30 días o menos',
  p31_60: 'En 31 a 60 días',
  p61_90: 'En 61 a 90 días',
  p91_mas: 'En más de 90 días',
};

export function plazoDe(diasQueFaltan: number): Plazo {
  if (diasQueFaltan <= 30) return 'p0_30';
  if (diasQueFaltan <= 60) return 'p31_60';
  if (diasQueFaltan <= 90) return 'p61_90';
  return 'p91_mas';
}

/** El plazo de una factura que todavía no vence (vence hoy o después); undefined si está vencida, cobrada, sin fecha o sin iniciar. */
export function plazoDeProceso(p: ProcesoResumen, hoy: string): Plazo | undefined {
  const t = tramoDe(p, hoy);
  return (t.tramo === 'semana' || t.tramo === 'por_vencer') && t.dias != null ? plazoDe(t.dias) : undefined;
}

export interface MontoCuenta { monto: number; cuenta: number }

/** Lo que todavía no vence, partido por plazo (con IVA, una moneda). */
export function porPlazo(procesos: ProcesoResumen[], hoy: string, moneda: Moneda): Record<Plazo, MontoCuenta> {
  const r = Object.fromEntries(PLAZOS.map(p => [p, { monto: 0, cuenta: 0 }])) as Record<Plazo, MontoCuenta>;
  for (const p of procesos) {
    if (normalizarMoneda(p.currency) !== moneda) continue;
    const plazo = plazoDeProceso(p, hoy);
    if (!plazo) continue;
    r[plazo].monto += p.collectionAmount ?? 0;
    r[plazo].cuenta += 1;
  }
  return r;
}

// ———————————————————————————— Banner ————————————————————————————

export interface CifrasBanner {
  /** Todo lo facturado que falta cobrar, con IVA. */
  porCobrar: number;
  porCobrarFacturas: number;
  vencido: number;
  vencidas: number;
  /** Días que lleva vencida la más vieja; null si nada está vencido. */
  masVieja: number | null;
  /** Lo que vence de hoy al fin de este mes (sin lo ya vencido). */
  restoDelMes: MontoCuenta;
  /** Lo que vence el mes que entra. */
  mesSiguiente: MontoCuenta;
}

export interface Banner {
  MXN: CifrasBanner;
  USD: CifrasBanner;
  /** 'YYYY-MM' de este mes y del siguiente. */
  mesActual: string;
  mesSiguiente: string;
}

const cifrasVacias = (): CifrasBanner => ({
  porCobrar: 0, porCobrarFacturas: 0, vencido: 0, vencidas: 0, masVieja: null, restoDelMes: { monto: 0, cuenta: 0 }, mesSiguiente: { monto: 0, cuenta: 0 },
});

/** Las cifras del banner fijo, por moneda. Solo cuenta lo facturado sin cobrar (lo que está «Por iniciar» todavía no se factura). */
export function resumenBanner(procesos: ProcesoResumen[], hoy: string): Banner {
  const mesActual = hoy.slice(0, 7);
  const siguiente = sumarMeses(mesActual, 1);
  const out: Banner = { MXN: cifrasVacias(), USD: cifrasVacias(), mesActual, mesSiguiente: siguiente };
  for (const p of procesos) {
    const m = normalizarMoneda(p.currency);
    if (m === 'OTRA') continue;
    const c = out[m];
    const { tramo, dias } = tramoDe(p, hoy);
    if (!TRAMOS_POR_COBRAR.includes(tramo)) continue;
    const monto = p.collectionAmount ?? 0;
    c.porCobrar += monto;
    c.porCobrarFacturas += 1;
    if (tramo === 'atrasado' && dias != null) {
      c.vencido += monto;
      c.vencidas += 1;
      c.masVieja = Math.max(c.masVieja ?? 0, -dias);
      continue;
    }
    const mes = soloFecha(p.scheduledPaymentDate)?.slice(0, 7);
    if (mes === mesActual) { c.restoDelMes.monto += monto; c.restoDelMes.cuenta += 1; }
    else if (mes === siguiente) { c.mesSiguiente.monto += monto; c.mesSiguiente.cuenta += 1; }
  }
  return out;
}

// ———————————————————————————— Gráfica: tipos y series ————————————————————————————

export type TipoGrafica = 'mes' | 'viene' | 'cliente' | 'antiguedad' | 'pago';

export const TIPOS_GRAFICA: { id: TipoGrafica; texto: string; ayuda: string }[] = [
  { id: 'mes', texto: 'Por mes', ayuda: 'lo cobrado y lo que falta, según la fecha de pago' },
  { id: 'viene', texto: 'Lo que viene', ayuda: 'lo que falta cobrar, por el mes en que vence' },
  { id: 'cliente', texto: 'Por cliente', ayuda: 'cuánto debe cada cliente' },
  { id: 'antiguedad', texto: 'Antigüedad', ayuda: 'lo vencido por cuánto lleva y lo que viene por cuánto falta' },
  { id: 'pago', texto: 'Días en pagar', ayuda: 'cuánto tarda cada cliente, de la factura al cobro' },
];

/** Meses de la gráfica «Por mes» cuando no se pide todo: 12 atrás y 6 adelante. */
export const MESES_ATRAS = 12;
export const MESES_ADELANTE = 6;

/** Recorta una serie mensual a la ventana de meses alrededor de hoy; dice si quedó algo fuera. */
export function ventanaDeMeses<T extends { mes: string }>(serie: T[], hoy: string, atras = MESES_ATRAS, adelante = MESES_ADELANTE): { serie: T[]; recortada: boolean } {
  const desde = sumarMeses(hoy.slice(0, 7), -atras);
  const hasta = sumarMeses(hoy.slice(0, 7), adelante);
  const dentro = serie.filter(p => p.mes >= desde && p.mes <= hasta);
  return { serie: dentro, recortada: dentro.length < serie.length };
}

export interface BarraViene { clave: string; etiqueta: string; vencido: number; porVencer: number; cuenta: number }

/**
 * Lo que falta cobrar, en orden de llegada: primero todo lo vencido junto, luego este mes y los cinco siguientes por el mes en que vence, y al final
 * «Después». Lo que no tiene fecha de pago no entra (se cuenta aparte en `sinFecha`).
 */
export function serieLoQueViene(procesos: ProcesoResumen[], hoy: string, moneda: Moneda, meses = 6): { barras: BarraViene[]; sinFecha: MontoCuenta } {
  const mesActual = hoy.slice(0, 7);
  const ultimo = sumarMeses(mesActual, meses - 1);
  const barras: BarraViene[] = [{ clave: 'vencido', etiqueta: 'Vencido', vencido: 0, porVencer: 0, cuenta: 0 }];
  for (let i = 0; i < meses; i++) {
    const mes = sumarMeses(mesActual, i);
    barras.push({ clave: mes, etiqueta: mesCorto(mes), vencido: 0, porVencer: 0, cuenta: 0 });
  }
  const despues: BarraViene = { clave: 'despues', etiqueta: 'Después', vencido: 0, porVencer: 0, cuenta: 0 };
  const sinFecha: MontoCuenta = { monto: 0, cuenta: 0 };
  for (const p of procesos) {
    if (normalizarMoneda(p.currency) !== moneda) continue;
    const { tramo } = tramoDe(p, hoy);
    const monto = p.collectionAmount ?? 0;
    if (tramo === 'sin_fecha') { sinFecha.monto += monto; sinFecha.cuenta += 1; continue; }
    if (tramo === 'atrasado') { barras[0].vencido += monto; barras[0].cuenta += 1; continue; }
    if (tramo !== 'semana' && tramo !== 'por_vencer') continue;
    const mes = soloFecha(p.scheduledPaymentDate)!.slice(0, 7);
    const b = mes > ultimo ? despues : barras.find(x => x.clave === mes);
    if (!b) continue;
    b.porVencer += monto;
    b.cuenta += 1;
  }
  if (despues.cuenta > 0) barras.push(despues);
  return { barras, sinFecha };
}

export interface BarraCliente { clave: string; cliente: string; vencido: number; porVencer: number; total: number; cuenta: number; claves: string[] }

/** Lo que debe cada cliente (con IVA, una moneda), de más a menos; después de `max` clientes, el resto se junta en «Otros clientes». */
export function seriePorCliente(procesos: ProcesoTablero[], hoy: string, moneda: Moneda, max = 10): BarraCliente[] {
  const m = new Map<string, BarraCliente>();
  for (const p of procesos) {
    if (normalizarMoneda(p.currency) !== moneda) continue;
    const { tramo } = tramoDe(p, hoy);
    if (!TRAMOS_POR_COBRAR.includes(tramo)) continue;
    const clave = claveCliente(nombreCliente(p));
    let b = m.get(clave);
    if (!b) { b = { clave, cliente: nombreCliente(p), vencido: 0, porVencer: 0, total: 0, cuenta: 0, claves: [clave] }; m.set(clave, b); }
    const monto = p.collectionAmount ?? 0;
    if (tramo === 'atrasado') b.vencido += monto; else b.porVencer += monto;
    b.total += monto;
    b.cuenta += 1;
  }
  const todos = [...m.values()].sort((a, b) => b.total - a.total || a.cliente.localeCompare(b.cliente, 'es'));
  if (todos.length <= max + 1) return todos;
  const resto = todos.slice(max);
  const otros: BarraCliente = {
    clave: 'otros', cliente: `Otros ${resto.length} clientes`, claves: resto.map(r => r.clave),
    vencido: resto.reduce((s, r) => s + r.vencido, 0), porVencer: resto.reduce((s, r) => s + r.porVencer, 0),
    total: resto.reduce((s, r) => s + r.total, 0), cuenta: resto.reduce((s, r) => s + r.cuenta, 0),
  };
  return [...todos.slice(0, max), otros];
}

export type GrupoAntiguedad = Antiguedad | Plazo;
/** De lo más viejo vencido a lo más lejano por vencer. */
export const GRUPOS_ANTIGUEDAD: GrupoAntiguedad[] = ['a91_mas', 'a61_90', 'a31_60', 'a1_30', 'p0_30', 'p31_60', 'p61_90', 'p91_mas'];
export const EJE_ANTIGUEDAD: Record<GrupoAntiguedad, string> = {
  a91_mas: 'Hace +90', a61_90: 'Hace 61-90', a31_60: 'Hace 31-60', a1_30: 'Hace 1-30',
  p0_30: 'En 0-30', p31_60: 'En 31-60', p61_90: 'En 61-90', p91_mas: 'En +90',
};
export const TEXTO_GRUPO: Record<GrupoAntiguedad, string> = {
  a91_mas: 'Vencidas hace más de 90 días', a61_90: 'Vencidas hace 61 a 90 días', a31_60: 'Vencidas hace 31 a 60 días', a1_30: 'Vencidas hace 1 a 30 días',
  p0_30: 'Vencen en 30 días o menos', p31_60: 'Vencen en 31 a 60 días', p61_90: 'Vencen en 61 a 90 días', p91_mas: 'Vencen en más de 90 días',
};
export const esVencido = (g: GrupoAntiguedad): g is Antiguedad => g.startsWith('a');

export interface BarraAntiguedad { grupo: GrupoAntiguedad; etiqueta: string; vencido: number; porVencer: number; cuenta: number }

export function grupoAntiguedadDe(p: ProcesoResumen, hoy: string): GrupoAntiguedad | undefined {
  const t = tramoDe(p, hoy);
  if (t.tramo === 'atrasado' && t.dias != null) return antiguedadDe(-t.dias);
  return plazoDeProceso(p, hoy);
}

export function serieAntiguedad(procesos: ProcesoResumen[], hoy: string, moneda: Moneda): BarraAntiguedad[] {
  const barras = GRUPOS_ANTIGUEDAD.map(g => ({ grupo: g, etiqueta: EJE_ANTIGUEDAD[g], vencido: 0, porVencer: 0, cuenta: 0 }));
  for (const p of procesos) {
    if (normalizarMoneda(p.currency) !== moneda) continue;
    const g = grupoAntiguedadDe(p, hoy);
    if (!g) continue;
    const b = barras[GRUPOS_ANTIGUEDAD.indexOf(g)];
    if (esVencido(g)) b.vencido += p.collectionAmount ?? 0; else b.porVencer += p.collectionAmount ?? 0;
    b.cuenta += 1;
  }
  return barras;
}

export interface BarraPago { clave: string; cliente: string; mediana: number; cuenta: number; minimo: number; maximo: number }

const mediana = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

/**
 * Lo que tarda cada cliente en pagar (de la fecha de la factura al cobro), con las facturas cobradas que traen las dos fechas, sin importar la moneda.
 * La mediana dice lo típico: la mitad de sus facturas se pagó en ese número de días o menos. Del que más tarda al que menos.
 */
export function serieDiasDePago(procesos: ProcesoTablero[], hoy: string): { barras: BarraPago[]; general: { mediana: number; cuenta: number } | null } {
  const m = new Map<string, { cliente: string; dias: number[] }>();
  const todos: number[] = [];
  for (const p of procesos) {
    if (tramoDe(p, hoy).tramo !== 'cobrado') continue;
    const d = diasDeCobro(p);
    if (d == null) continue;
    const clave = claveCliente(nombreCliente(p));
    const g = m.get(clave) ?? { cliente: nombreCliente(p), dias: [] };
    g.dias.push(d);
    m.set(clave, g);
    todos.push(d);
  }
  const barras = [...m].map(([clave, g]) => ({
    clave, cliente: g.cliente, mediana: mediana(g.dias), cuenta: g.dias.length, minimo: Math.min(...g.dias), maximo: Math.max(...g.dias),
  })).sort((a, b) => b.mediana - a.mediana || a.cliente.localeCompare(b.cliente, 'es'));
  return { barras, general: todos.length ? { mediana: mediana(todos), cuenta: todos.length } : null };
}

// ———————————————————————————— Lo que se tocó: barra de la gráfica o cifra del banner ————————————————————————————

/**
 * Una barra tocada (o una cifra del banner): qué facturas la forman. La ventana las enseña y «Ver en la lista» aparta la lista con ellas.
 * Sin moneda (las cifras del banner, que suman pesos y dólares), entran las dos.
 */
export type Seleccion =
  | { tipo: 'mes'; mes: string; moneda: Moneda }
  | { tipo: 'viene'; clave: string; moneda?: Moneda }
  | { tipo: 'cliente'; claves: string[]; nombre: string; moneda: Moneda }
  | { tipo: 'antiguedad'; grupo: GrupoAntiguedad; moneda?: Moneda }
  | { tipo: 'pago'; clave: string; nombre: string };

export function cumpleSeleccion(p: ProcesoTablero, s: Seleccion, hoy: string): boolean {
  if (s.tipo === 'mes') return esDelMes(p, s.mes, s.moneda, hoy);
  if (s.tipo === 'pago') return tramoDe(p, hoy).tramo === 'cobrado' && diasDeCobro(p) != null && claveCliente(nombreCliente(p)) === s.clave;
  if (s.moneda && normalizarMoneda(p.currency) !== s.moneda) return false;
  const { tramo } = tramoDe(p, hoy);
  if (s.tipo === 'cliente') return TRAMOS_POR_COBRAR.includes(tramo) && s.claves.includes(claveCliente(nombreCliente(p)));
  if (s.tipo === 'antiguedad') return grupoAntiguedadDe(p, hoy) === s.grupo;
  // «viene»
  if (s.clave === 'vencido') return tramo === 'atrasado';
  if (tramo !== 'semana' && tramo !== 'por_vencer') return false;
  const mes = soloFecha(p.scheduledPaymentDate)!.slice(0, 7);
  if (s.clave === 'despues') return mes > sumarMeses(hoy.slice(0, 7), 5);
  return mes === s.clave;
}

const enMoneda = (m?: Moneda) => (m === 'USD' ? ', en dólares' : m === 'MXN' ? ', en pesos' : '');

/** Cómo se llama lo tocado, en la ventana y en la ficha de la lista. */
export function tituloSeleccion(s: Seleccion, hoy: string): string {
  switch (s.tipo) {
    case 'mes': {
      const pasado = s.mes < hoy.slice(0, 7);
      return `${pasado ? 'Pagado o vencido en' : 'Pago en'} ${nombreMes(s.mes, true)}${enMoneda(s.moneda)}`;
    }
    case 'viene':
      if (s.clave === 'vencido') return `Todo lo vencido${enMoneda(s.moneda)}`;
      if (s.clave === 'despues') return `Vence después de ${nombreMes(sumarMeses(hoy.slice(0, 7), 5), true)}${enMoneda(s.moneda)}`;
      return `${s.clave === hoy.slice(0, 7) ? `Vence en lo que queda de ${nombreMes(s.clave)}` : `Vence en ${nombreMes(s.clave, true)}`}${enMoneda(s.moneda)}`;
    case 'cliente': return `Lo que debe ${s.nombre}${enMoneda(s.moneda)}`;
    case 'antiguedad': return `${TEXTO_GRUPO[s.grupo]}${enMoneda(s.moneda)}`;
    case 'pago': return `Lo que tardó ${s.nombre} en pagar`;
  }
}

