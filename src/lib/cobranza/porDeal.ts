// Facturación por deal: cuánto se ha facturado, cobrado y falta por facturar de cada deal, a partir de sus facturas (un proceso de cobranza = una factura).
// Pura (sin React ni servidor) para probarla con fechas fijas. Todo en montos SIN IVA (el precio del deal es sin IVA); «hoy» llega de fuera, como en resumen.ts.
import { montoEnElDeal, montoSinIva, normalizarMoneda, tramoDe, type Moneda, type ProcesoResumen } from './resumen';

// El monto sin IVA vive en resumen.ts (lo usa también la pantalla general); se sigue exportando de aquí para quien ya lo importa.
export { montoSinIva };

/** Cobranza arrancó con los deals aprobados desde 2026; los anteriores se facturaron antes de que el Hub llevara este seguimiento y no deben llenar «falta facturar». */
export const APROBADOS_DESDE = '2026-01-01';

/** Menos de esto de diferencia entre el precio y lo facturado es redondeo, no «falta facturar». */
const TOLERANCIA = 1;

export interface ProyectoDelDeal {
  projectCode: string;
  status?: string;
  endDate?: string;
}

export interface DealFacturable {
  id: string;
  name?: string;
  client?: string;
  clientId?: string;
  currency?: string;
  /** Precio al cliente, sin IVA. */
  price?: number;
  phase?: string;
  approvalDate?: string;
  projects: ProyectoDelDeal[];
  /** Proyecto que se paga con una bolsa de dinero (el nombre de la bolsa): no lleva factura propia, así que no le falta nada por facturar. */
  pagadoConBolsa?: string;
}

/** Lo que hace falta de una factura (proceso de cobranza) para sumarla. */
export interface FacturaSuma extends ProcesoResumen {
  dealId?: string;
  subtotal?: number;
  cancelledAt?: string;
}

const redondear = (n: number) => Math.round(n * 100) / 100;

/** Una factura que cuenta: no está cancelada y ya se emitió (un proceso en «Por iniciar» todavía no tiene factura). */
export function esFacturaVigente(f: FacturaSuma, hoy: string): boolean {
  return !f.cancelledAt && tramoDe(f, hoy).tramo !== 'por_iniciar';
}

export interface ResumenDeal {
  deal: DealFacturable;
  moneda: Moneda | 'OTRA';
  /** Facturas vigentes del deal (sin canceladas ni «Por iniciar»). */
  facturas: number;
  facturado: number;
  cobrado: number;
  /** Lo facturado que aún no se cobra. */
  porCobrar: number;
  /** De lo que está por cobrar, lo que ya venció. */
  atrasado: number;
  /** Precio menos facturado (nunca negativo; 0 si falta menos que el redondeo o el deal no trae precio). */
  porFacturar: number;
  sinPrecio: boolean;
  /** Ya se facturó más que el precio. */
  sobrefacturado: boolean;
  /** Tiene proyectos y todos ya terminaron. */
  terminado: boolean;
  /** Alguna factura vigente está en otra moneda que el deal y no tiene anotado su valor en la del deal: no suma y se avisa. */
  mezclaMonedas: boolean;
  /** Montos de la barra de avance, en el orden en que se pintan; `base` es el 100 % (el mayor entre el precio y lo facturado). */
  barra: { cobrado: number; atrasado: number; porVencer: number; porFacturar: number; base: number };
}

export function resumenDeDeal(deal: DealFacturable, facturas: FacturaSuma[], hoy: string): ResumenDeal {
  const moneda = normalizarMoneda(deal.currency);
  let cuenta = 0, facturado = 0, cobrado = 0, atrasado = 0;
  let mezclaMonedas = false;
  for (const f of facturas) {
    if (!esFacturaVigente(f, hoy)) continue;
    const monto = montoEnElDeal(f, deal.currency);
    if (monto === null) { mezclaMonedas = true; continue; }
    cuenta += 1;
    facturado += monto;
    const { tramo } = tramoDe(f, hoy);
    if (tramo === 'cobrado') cobrado += monto;
    else if (tramo === 'atrasado') atrasado += monto;
  }
  facturado = redondear(facturado); cobrado = redondear(cobrado); atrasado = redondear(atrasado);
  const porCobrar = redondear(facturado - cobrado);
  const precio = deal.price ?? 0;
  const sinPrecio = !(precio > 0);
  // Un proyecto pagado con una bolsa ya se cobró con las facturas de las compras que la llenan: no le falta nada.
  const falta = sinPrecio || deal.pagadoConBolsa ? 0 : redondear(precio - facturado);
  const porFacturar = falta >= TOLERANCIA ? falta : 0;
  return {
    deal,
    moneda,
    facturas: cuenta,
    facturado,
    cobrado,
    porCobrar,
    atrasado,
    porFacturar,
    sinPrecio,
    sobrefacturado: !sinPrecio && facturado - precio >= TOLERANCIA,
    terminado: deal.projects.length > 0 && deal.projects.every(p => p.status === 'Finalizado'),
    mezclaMonedas,
    barra: { cobrado, atrasado, porVencer: redondear(porCobrar - atrasado), porFacturar, base: Math.max(precio, facturado) },
  };
}

/** Un resumen por deal, con sus facturas agrupadas por `dealId`. Los deals sin facturas entran con todo su precio por facturar. */
export function agruparPorDeal(deals: DealFacturable[], facturas: FacturaSuma[], hoy: string): ResumenDeal[] {
  const porDeal = new Map<string, FacturaSuma[]>();
  for (const f of facturas) {
    if (!f.dealId) continue;
    const lista = porDeal.get(f.dealId);
    if (lista) lista.push(f); else porDeal.set(f.dealId, [f]);
  }
  return deals.map(d => resumenDeDeal(d, porDeal.get(d.id) ?? [], hoy));
}

export type FiltroDeals = 'todos' | 'falta_facturar' | 'terminados' | 'con_atraso' | 'completos';

/** Facturado y cobrado por completo: no falta facturar ni cobrar nada (y hay algo facturado). */
export const estaCompleto = (r: ResumenDeal): boolean => r.facturado > 0 && r.porFacturar === 0 && r.porCobrar === 0;

export function cumpleFiltroDeal(r: ResumenDeal, filtro: FiltroDeals): boolean {
  switch (filtro) {
    case 'todos': return true;
    case 'falta_facturar': return r.porFacturar > 0;
    // Lo que ya se terminó y no se ha facturado completo: lo primero que hay que facturar.
    case 'terminados': return r.terminado && r.porFacturar > 0;
    case 'con_atraso': return r.atrasado > 0;
    case 'completos': return estaCompleto(r);
  }
}

// Qué tan urgente es un deal: lo atrasado primero, luego lo terminado a lo que aún le falta facturar, luego lo que falta facturar, lo que falta cobrar y al final lo completo.
function rango(r: ResumenDeal): number {
  if (r.atrasado > 0) return 0;
  if (r.terminado && r.porFacturar > 0) return 1;
  if (r.porFacturar > 0) return 2;
  if (r.porCobrar > 0) return 3;
  return estaCompleto(r) ? 5 : 4;
}

/** Del más urgente al menos; dentro de cada grupo, el de más monto pendiente arriba. No modifica el arreglo que recibe. */
export function ordenarDeals(resumenes: ResumenDeal[]): ResumenDeal[] {
  const pendiente = (r: ResumenDeal) => (r.atrasado > 0 ? r.atrasado : r.porFacturar > 0 ? r.porFacturar : r.porCobrar);
  return [...resumenes].sort((a, b) => {
    const d = rango(a) - rango(b);
    if (d !== 0) return d;
    const m = pendiente(b) - pendiente(a);
    if (m !== 0) return m;
    return (a.deal.name ?? '').localeCompare(b.deal.name ?? '', 'es');
  });
}

export interface ResumenGlobalDeals {
  deals: number;
  /** Suma de los precios (sin IVA) de los deals que traen precio. */
  precio: number;
  facturado: number;
  cobrado: number;
  porCobrar: number;
  atrasado: number;
  porFacturar: number;
  /** Qué parte del precio ya está facturada (0 a 1). */
  pctFacturado: number;
  conFalta: number;
  /** Deals cuyos proyectos ya terminaron y a los que todavía les falta facturar. */
  terminadosConFalta: { cuenta: number; monto: number };
  sinPrecio: number;
}

export function resumenGlobalDeals(resumenes: ResumenDeal[], moneda: Moneda): ResumenGlobalDeals {
  const g: ResumenGlobalDeals = { deals: 0, precio: 0, facturado: 0, cobrado: 0, porCobrar: 0, atrasado: 0, porFacturar: 0, pctFacturado: 0, conFalta: 0, terminadosConFalta: { cuenta: 0, monto: 0 }, sinPrecio: 0 };
  for (const r of resumenes) {
    if (r.moneda !== moneda) continue;
    g.deals += 1;
    g.facturado += r.facturado;
    g.cobrado += r.cobrado;
    g.porCobrar += r.porCobrar;
    g.atrasado += r.atrasado;
    if (r.sinPrecio) { g.sinPrecio += 1; continue; }
    g.precio += r.deal.price ?? 0;
    g.porFacturar += r.porFacturar;
    if (r.porFacturar > 0) {
      g.conFalta += 1;
      if (r.terminado) { g.terminadosConFalta.cuenta += 1; g.terminadosConFalta.monto += r.porFacturar; }
    }
  }
  for (const k of ['precio', 'facturado', 'cobrado', 'porCobrar', 'atrasado', 'porFacturar'] as const) g[k] = redondear(g[k]);
  g.terminadosConFalta.monto = redondear(g.terminadosConFalta.monto);
  g.pctFacturado = g.precio > 0 ? Math.min(Math.max((g.precio - g.porFacturar) / g.precio, 0), 1) : 0;
  return g;
}
