// Bolsas de dinero: un cliente aprueba y paga una cantidad (una o varias compras, cada una un deal con su ODC y su factura) y después se le cargan
// proyectos que no llevan factura propia. Reglas puras (sin React ni servidor), compartidas por la pantalla, el servidor y las pruebas.
//
// - Un deal está a lo más en una bolsa, con uno de dos papeles: 'llena' (una compra: lleva las facturas) o 'usa' (un proyecto que se paga con ella).
// - Entró = suma del precio de las compras; usado = suma del precio de los proyectos; queda = entró − usado. Un deal «Perdido» no cuenta.
// - Todos los deals de una bolsa van en la misma moneda (el servidor no deja mezclar).
// - Venta: cuenta la compra que llena la bolsa (lo que el cliente compró y pagó); un proyecto que se paga con ella NO cuenta. Así nada se suma
//   dos veces y el tablero comercial cuadra con lo facturado y con Cobranza (Sergio, 24-dic-2026: «debe reflejar las compras... es un tablero comercial»).
// - Cobranza: un proyecto que se paga con una bolsa no lleva factura propia, así que nunca «falta facturarlo».

export type RolEnBolsa = 'llena' | 'usa';

export const ROLES_BOLSA: Record<RolEnBolsa, { titulo: string; seccion: string; explicacion: string }> = {
  llena: { titulo: 'La llena', seccion: 'La llenan', explicacion: 'Una compra del cliente: lleva su ODC y su factura.' },
  usa: { titulo: 'Se paga con ella', seccion: 'Se pagan con ella', explicacion: 'Un proyecto que se paga con la bolsa: no lleva factura propia.' },
};

export const esRolBolsa = (v: unknown): v is RolEnBolsa => v === 'llena' || v === 'usa';

export interface FacturaDeCompra {
  folio: string | null;
  cobrada: boolean;
}

export interface MiembroBolsa {
  dealId: string;
  nombre: string | null;
  cliente: string | null;
  fase: string | null;
  precio: number | null;
  /** Moneda corta del deal (MXN, USD, EUR). */
  moneda: string;
  rol: RolEnBolsa;
  /** Solo las compras ('llena'): sus facturas vigentes. */
  facturas: FacturaDeCompra[];
}

export interface ResumenBolsa {
  entro: number;
  usado: number;
  queda: number;
  /** 0 a 100 (se topa en 100 aunque se haya usado de más). */
  porcentajeUsado: number;
  /** Se usó más de lo que entró. */
  sobregirada: boolean;
}

export interface Bolsa extends ResumenBolsa {
  id: string;
  nombre: string;
  notas: string | null;
  /** Moneda de sus deals (la de la primera compra, o del primer deal si aún no tiene compras); null si está vacía. */
  moneda: string | null;
  /** El cliente que más se repite entre sus deals. */
  cliente: string | null;
  miembros: MiembroBolsa[];
}

/** Lo que un deal sabe de su bolsa (viaja con cada deal en getDeals). */
export interface BolsaDelDeal {
  bolsaId?: string;
  bolsaNombre?: string;
  bolsaRol?: string;
}

export const monedaCorta = (c?: string | null): string => (c ?? '').trim().split(/\s+/)[0].toUpperCase() || 'MXN';

const redondear = (n: number) => Math.round(n * 100) / 100;

/** Un deal perdido ya no llena ni usa la bolsa. */
export const cuentaEnBolsa = (m: Pick<MiembroBolsa, 'fase'>): boolean => m.fase !== 'Perdido';

export function resumirBolsa(miembros: Pick<MiembroBolsa, 'rol' | 'precio' | 'fase'>[]): ResumenBolsa {
  let entro = 0;
  let usado = 0;
  for (const m of miembros) {
    if (!cuentaEnBolsa(m)) continue;
    const precio = Number(m.precio) || 0;
    if (m.rol === 'llena') entro += precio; else usado += precio;
  }
  entro = redondear(entro);
  usado = redondear(usado);
  const queda = redondear(entro - usado);
  const porcentajeUsado = entro > 0 ? Math.min(100, Math.round((usado / entro) * 100)) : usado > 0 ? 100 : 0;
  return { entro, usado, queda, porcentajeUsado, sobregirada: queda < 0 };
}

/** Compras primero (en el orden de su nombre) y luego los proyectos, del más caro al más barato. */
export function ordenarMiembros<T extends Pick<MiembroBolsa, 'rol' | 'precio' | 'nombre'>>(miembros: T[]): T[] {
  return [...miembros].sort((a, b) => {
    if (a.rol !== b.rol) return a.rol === 'llena' ? -1 : 1;
    if (a.rol === 'llena') return (a.nombre ?? '').localeCompare(b.nombre ?? '', 'es');
    return (Number(b.precio) || 0) - (Number(a.precio) || 0) || (a.nombre ?? '').localeCompare(b.nombre ?? '', 'es');
  });
}

/** El cliente que más se repite (Danone y Bonafont pueden venir mezclados; se queda el más común). */
export function clienteDeBolsa(miembros: Pick<MiembroBolsa, 'cliente'>[]): string | null {
  const cuenta = new Map<string, number>();
  for (const m of miembros) if (m.cliente?.trim()) cuenta.set(m.cliente.trim(), (cuenta.get(m.cliente.trim()) ?? 0) + 1);
  let mejor: string | null = null;
  let max = 0;
  for (const [c, n] of cuenta) if (n > max) { mejor = c; max = n; }
  return mejor;
}

/** La moneda de la bolsa: la de su primera compra; si aún no tiene, la de su primer deal. */
export function monedaDeBolsa(miembros: Pick<MiembroBolsa, 'rol' | 'moneda'>[]): string | null {
  return miembros.find(m => m.rol === 'llena')?.moneda ?? miembros[0]?.moneda ?? null;
}

/** «$553,465» (y la moneda al final si no es MXN: «$5,000 USD»). */
export function formatoBolsa(monto: number, moneda?: string | null): string {
  const m = monedaCorta(moneda);
  const signo = monto < 0 ? '−' : '';
  const texto = `${signo}$${Math.abs(Math.round(monto)).toLocaleString('en-US')}`;
  return m === 'MXN' ? texto : `${texto} ${m}`;
}

/**
 * Venta: cuenta la compra que llena una bolsa; un proyecto que se paga con ella no cuenta (ese dinero ya se vendió en la compra). Se usa en todo
 * lo que suma el precio de los deals (tablero comercial, dashboard anterior, Pilares, análisis con IA) para no contar el mismo dinero dos veces.
 */
export const cuentaComoVenta = (d: { bolsaRol?: string | null }): boolean => d.bolsaRol !== 'usa';

/** El aviso cuando un proyecto deja la bolsa en negativo; null si alcanza. */
export function avisoSiSePasa(resumen: ResumenBolsa, nombre: string, moneda?: string | null): string | null {
  if (!resumen.sobregirada) return null;
  return `La bolsa «${nombre}» quedó ${formatoBolsa(-resumen.queda, moneda)} abajo: se ha usado más de lo que entró.`;
}

// ── Carpetas en la tabla de deals ────────────────────────────────────────

export type ItemTabla<D> = { tipo: 'deal'; deal: D } | { tipo: 'bolsa'; bolsaId: string; coinciden: D[] };

/**
 * Junta en una carpeta los deals de cada bolsa, en el lugar de su primer deal dentro de la lista ya ordenada y filtrada. Un deal de una bolsa
 * nunca sale suelto ni repetido. `coinciden` son los deals de esa bolsa que pasaron los filtros (la carpeta aparece si hay al menos uno).
 * Si la bolsa de un deal no se conoce (no se pudieron leer las bolsas), el deal sale suelto como siempre.
 */
export function agruparEnCarpetas<D extends { id: string; bolsaId?: string | null }>(ordenados: D[], bolsasConocidas: Set<string>): ItemTabla<D>[] {
  const items: ItemTabla<D>[] = [];
  const carpetas = new Map<string, { tipo: 'bolsa'; bolsaId: string; coinciden: D[] }>();
  for (const d of ordenados) {
    const b = d.bolsaId;
    if (!b || !bolsasConocidas.has(b)) { items.push({ tipo: 'deal', deal: d }); continue; }
    const ya = carpetas.get(b);
    if (ya) { ya.coinciden.push(d); continue; }
    const nueva = { tipo: 'bolsa' as const, bolsaId: b, coinciden: [d] };
    carpetas.set(b, nueva);
    items.push(nueva);
  }
  return items;
}

/** Los deals que se pueden elegir para llenar una bolsa nueva: los que no están en ninguna. */
export const libreParaBolsa = (d: { bolsaId?: string | null }): boolean => !d.bolsaId;
