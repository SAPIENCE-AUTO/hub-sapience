// Aprobación de órdenes de compra (dic 2026): quién aprueba qué. Reglas puras, sin base de datos: las usa el servidor (que
// decide de verdad) y la pantalla (para enseñar el botón correcto y a quién le toca). Decisiones de Sergio, 24-dic-2026:
//   A1  el tope de cada quien sale de la tabla área × nivel (topes_aprobacion), según su nivel en cada una de sus áreas.
//   A2  una excepción personal (users.max_approval_amount con su motivo en users.tope_motivo) reemplaza a la tabla.
//   A3  dentro de tu tope apruebas, también lo que tú creaste («Guardar y aprobar»).
//   A4  lo que pasa de tu tope sube solo: le llega a quien sigue con tope suficiente.
//   A5  libertad total solo para Sergio: sin tope y aprueba cualquier ODC, también las que son para él.
//   A6  coordinadores y analistas crean pero no aprueban ($0 en la tabla).
//   A7  MAIN ADMIN es cuenta de prueba: excepción personal de $0.
//   A8  las ODC en dólares se pasan a pesos con el tipo de cambio del día.
//   P1  quien recibe el dinero nunca aprueba esa ODC (salvo Sergio).
import { fmtCurrency } from '../format';

export const AREAS_ODC = ['Reclutamiento e Incentivos', 'Logística', 'Moderaciones', 'Management', 'Otros'] as const;
export const ROLES_ODC = ['Owner', 'Socio', 'Head', 'Líder', 'Coordinador', 'Analista'] as const;
export type AreaOdc = (typeof AREAS_ODC)[number];
export type RolOdc = (typeof ROLES_ODC)[number];
/** Monto por nivel y área, en pesos. null = sin límite; 0 = no aprueba (crea y manda a aprobación). */
export type TablaTopes = Record<RolOdc, Record<AreaOdc, number | null>>;

const fila = (monto: number | null): Record<AreaOdc, number | null> =>
  Object.fromEntries(AREAS_ODC.map((a) => [a, monto])) as Record<AreaOdc, number | null>;

/** Los montos que Sergio aprobó (A1). Los de Head son los que cada Head ya tenía. También sirven si la tabla no se puede leer. */
export const TOPES_DE_ARRANQUE: TablaTopes = {
  Owner: fila(null),
  Socio: fila(1_000_000),
  Head: { 'Reclutamiento e Incentivos': 30_000, 'Logística': 40_000, Moderaciones: 40_000, Management: 50_000, Otros: 40_000 },
  Líder: fila(0),
  Coordinador: fila(0),
  Analista: fila(0),
};

/** A5: solo Sergio. */
export const LIBERTAD_TOTAL_PARA = ['sergio@sapience.com.mx'];

const correo = (c?: string | null) => (c ?? '').trim().toLowerCase();
export const tieneLibertadTotal = (email?: string | null) => LIBERTAD_TOTAL_PARA.includes(correo(email));

/** Nombre comparable: sin acentos, sin mayúsculas y con un solo espacio. */
export function nombreComparable(s?: string | null): string {
  return (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** El área de una ODC. Las viejas sin área (o con un nombre que ya no existe) cuentan como «Otros». */
export function areaDeOdc(categoria?: string | null): AreaOdc {
  return (AREAS_ODC as readonly string[]).includes(categoria ?? '') ? (categoria as AreaOdc) : 'Otros';
}

/** La moneda de tres letras (algunas vienen con bandera, «USD 🇺🇸»). Sin moneda, pesos. */
export function monedaDe(moneda?: string | null): string {
  return (moneda ?? '').toUpperCase().match(/[A-Z]{3}/)?.[0] ?? 'MXN';
}

export interface PersonaTope {
  email: string;
  nombre?: string;
  role?: string | null;
  purchaseLevel?: unknown;
  costCenters?: string[] | null;
  maxApprovalAmount?: number | null;
  topeMotivo?: string | null;
}

export interface Tope {
  /** En pesos. null = sin límite. */
  monto: number | null;
  fuente: 'libertad' | 'excepcion' | 'tabla' | 'fuera-de-area' | 'solo-consulta';
  motivo?: string;
}

/** El tope de una persona en un área. Para aprobar, el área tiene que ser suya (salvo la libertad total). */
export function topeEnArea(p: PersonaTope, area: AreaOdc, tabla: TablaTopes): Tope {
  if (tieneLibertadTotal(p.email)) return { monto: null, fuente: 'libertad' };
  if (p.purchaseLevel === 'Visor') return { monto: 0, fuente: 'solo-consulta' };
  if (!(p.costCenters ?? []).includes(area)) return { monto: 0, fuente: 'fuera-de-area' };
  const motivo = (p.topeMotivo ?? '').trim();
  if (p.maxApprovalAmount != null && motivo) return { monto: Number(p.maxApprovalAmount), fuente: 'excepcion', motivo };
  const rol = (ROLES_ODC as readonly string[]).includes(p.role ?? '') ? (p.role as RolOdc) : null;
  if (!rol) return { monto: 0, fuente: 'tabla' };
  const monto = tabla[rol]?.[area];
  return { monto: monto === undefined ? 0 : monto, fuente: 'tabla' };
}

/** Los topes de una persona en todas las áreas (para la pantalla). */
export function topesDe(p: PersonaTope, tabla: TablaTopes): Record<AreaOdc, Tope> {
  return Object.fromEntries(AREAS_ODC.map((a) => [a, topeEnArea(p, a, tabla)])) as Record<AreaOdc, Tope>;
}

export const alcanza = (tope: Tope, montoEnPesos: number) => tope.monto === null || (tope.monto > 0 && montoEnPesos <= tope.monto);

/** ¿Esta persona aprueba al menos algo? (para enseñar la pestaña «Por aprobar»). */
export const apruebaAlgo = (p: PersonaTope, tabla: TablaTopes) =>
  AREAS_ODC.some((a) => { const t = topeEnArea(p, a, tabla); return t.monto === null || t.monto > 0; });

export interface OdcParaAprobar {
  categoria?: string | null;
  /** El total ya en pesos (A8). */
  montoEnPesos: number;
  /** Correo de quien recibe el dinero, si es alguien del equipo (P1). */
  paraCorreo?: string | null;
  /** Para los mensajes: el total en su moneda original. */
  totalTexto?: string;
}

export interface Revision { puede: boolean; motivo?: string }

export function revisarAprobacion(p: PersonaTope, odc: OdcParaAprobar, tabla: TablaTopes): Revision {
  if (tieneLibertadTotal(p.email)) return { puede: true };
  if (odc.paraCorreo && correo(odc.paraCorreo) === correo(p.email)) {
    return { puede: false, motivo: 'Esta ODC es para ti: la tiene que aprobar otra persona con tope suficiente.' };
  }
  const area = areaDeOdc(odc.categoria);
  const tope = topeEnArea(p, area, tabla);
  if (tope.fuente === 'solo-consulta') return { puede: false, motivo: 'Tu nivel de compras es de consulta: no apruebas ODC.' };
  if (tope.fuente === 'fuera-de-area') return { puede: false, motivo: `Solo apruebas ODC de tus áreas, y ${area} no es una de ellas.` };
  if (tope.monto === 0) return { puede: false, motivo: `Tu nivel no aprueba ODC de ${area}: se mandan a aprobación.` };
  if (!alcanza(tope, odc.montoEnPesos)) {
    const total = odc.totalTexto ?? fmtCurrency(odc.montoEnPesos);
    return { puede: false, motivo: `Esta ODC (${total}) pasa tu tope de ${fmtCurrency(tope.monto ?? 0)} en ${area}. La aprueba alguien con tope mayor.` };
  }
  return { puede: true };
}

/**
 * A4: a quién le llega una ODC que se manda a aprobación. Es el siguiente escalón, no todos: entre quienes la pueden aprobar
 * (sin contar la libertad total), los de menor tope que alcanza. Si nadie más alcanza, le llega a quien tiene libertad total.
 */
export function quienesSigue(personas: PersonaTope[], odc: OdcParaAprobar, tabla: TablaTopes, excepto: string[] = []): PersonaTope[] {
  const fuera = new Set(excepto.map(correo));
  const pueden = personas.filter((p) => !fuera.has(correo(p.email)) && revisarAprobacion(p, odc, tabla).puede);
  const normales = pueden.filter((p) => !tieneLibertadTotal(p.email));
  if (normales.length === 0) return pueden;
  const area = areaDeOdc(odc.categoria);
  const montoDe = (p: PersonaTope) => topeEnArea(p, area, tabla).monto ?? Infinity;
  const menor = Math.min(...normales.map(montoDe));
  return normales.filter((p) => montoDe(p) === menor);
}

/** Todos los que la pueden aprobar (para enseñar «La aprueba: …»), del tope más chico al más grande. */
export function quienesPueden(personas: PersonaTope[], odc: OdcParaAprobar, tabla: TablaTopes): PersonaTope[] {
  const area = areaDeOdc(odc.categoria);
  const montoDe = (p: PersonaTope) => (tieneLibertadTotal(p.email) ? Infinity : topeEnArea(p, area, tabla).monto ?? Infinity);
  return personas.filter((p) => revisarAprobacion(p, odc, tabla).puede).sort((a, b) => montoDe(a) - montoDe(b));
}

export interface PersonaDelEquipo {
  email: string;
  nombre: string;
  /** Nombres de proveedor del catálogo ligados a esta persona (suppliers.user_id). */
  proveedores: string[];
}

/**
 * P1: si el proveedor de una ODC es alguien del equipo, su correo. Cuenta el proveedor del catálogo ligado a la persona y,
 * mientras se liga el catálogo, el nombre completo idéntico al de alguien del Hub (sin acentos ni mayúsculas).
 */
export function quienRecibe(proveedor: string | null | undefined, equipo: PersonaDelEquipo[]): PersonaDelEquipo | null {
  const n = nombreComparable(proveedor);
  if (!n) return null;
  return equipo.find((e) => e.proveedores.some((x) => nombreComparable(x) === n))
    ?? equipo.find((e) => nombreComparable(e.nombre) === n)
    ?? null;
}

/** Lo que la pantalla recibe de getPurchaseOrders para decidir sus botones: tus topes, el tipo de cambio y el equipo. */
export interface MiAprobacionOdc {
  libertadTotal: boolean;
  topes: Record<string, { monto: number | null; fuente: string; motivo?: string }>;
  tiposDeCambio: Record<string, number>;
  equipo: PersonaDelEquipo[];
}

/** El total en pesos. Sin tipo de cambio para esa moneda, null (el servidor no aprueba a ciegas). */
export function enPesos(total: number, moneda: string | null | undefined, tipos: Record<string, number>): number | null {
  const m = monedaDe(moneda);
  if (m === 'MXN') return total;
  const tc = tipos[m];
  return tc && tc > 0 ? total * tc : null;
}
