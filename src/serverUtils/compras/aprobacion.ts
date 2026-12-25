// Aprobación de órdenes de compra, del lado del servidor: lee la tabla de topes, las personas del Hub, qué proveedores son
// personas del equipo y el tipo de cambio del día, y aplica las reglas de src/lib/compras/topes.ts. Avisa al celular a quien
// le toca aprobar (A4).
import { pool, Users } from '../../../server/compat';
import { avisarA } from '../../../server/avisos/push';
import { fmtCurrency } from '../../lib/format';
import {
  AREAS_ODC, ROLES_ODC, TOPES_DE_ARRANQUE, areaDeOdc, enPesos, monedaDe, quienRecibe, quienesPueden, quienesSigue,
  revisarAprobacion, tieneLibertadTotal,
  type AreaOdc, type OdcParaAprobar, type PersonaDelEquipo, type PersonaTope, type Revision, type RolOdc, type TablaTopes,
} from '../../lib/compras/topes';

export interface PersonaHub extends PersonaTope { id: string; nombre: string }

export interface ContextoAprobacion {
  tabla: TablaTopes;
  personas: PersonaHub[];
  equipo: PersonaDelEquipo[];
  /** Pesos por unidad de cada moneda que no es MXN. */
  tipos: Record<string, number>;
}

export interface OdcBase {
  category?: string | null;
  totalAmount?: number | null;
  currency?: string | null;
  supplierName?: string | null;
}

/** La tabla de topes. Si no se puede leer (falta correr add-odc-aprobaciones.ts), los montos de arranque. */
export async function leerTablaTopes(): Promise<TablaTopes> {
  const tabla = JSON.parse(JSON.stringify(TOPES_DE_ARRANQUE)) as TablaTopes;
  try {
    const r = await pool.query(`select area, rol, monto from topes_aprobacion`);
    for (const f of r.rows as { area: string; rol: string; monto: unknown }[]) {
      if (!(AREAS_ODC as readonly string[]).includes(f.area) || !(ROLES_ODC as readonly string[]).includes(f.rol)) continue;
      tabla[f.rol as RolOdc][f.area as AreaOdc] = f.monto == null ? null : Number(f.monto);
    }
  } catch (err) {
    console.warn('[odc] no se pudo leer topes_aprobacion; se usan los montos de arranque:', (err as Error).message);
  }
  return tabla;
}

/** Las personas del Hub con lo que hace falta para su tope. */
export async function leerPersonas(): Promise<PersonaHub[]> {
  const { records } = await Users.findAll({
    fields: ['email', 'firstName', 'lastName', 'role', 'purchaseLevel', 'costCenters', 'maxApprovalAmount', 'topeMotivo'] as never,
    limit: 2000,
  });
  return (records as unknown as Record<string, unknown>[])
    .filter((u) => typeof u.email === 'string' && u.email)
    .map((u) => personaDesdeUsuario(u));
}

/** Convierte un usuario (de la base o de context.user) en PersonaHub. */
export function personaDesdeUsuario(u: Record<string, unknown>): PersonaHub {
  const email = String(u.email ?? '');
  const nombre = [u.firstName, u.lastName].filter((x) => typeof x === 'string' && x.trim()).join(' ').trim() || email;
  return {
    id: String(u.id ?? ''),
    email,
    nombre,
    role: (u.role as string | null) ?? null,
    purchaseLevel: u.purchaseLevel,
    costCenters: Array.isArray(u.costCenters) ? (u.costCenters as string[]) : [],
    maxApprovalAmount: u.maxApprovalAmount == null ? null : Number(u.maxApprovalAmount),
    topeMotivo: typeof u.topeMotivo === 'string' ? u.topeMotivo : null,
  };
}

/** Quiénes del equipo pueden recibir dinero: cada persona con los proveedores ligados a ella (suppliers.user_id). */
export async function leerEquipo(personas: PersonaHub[]): Promise<PersonaDelEquipo[]> {
  const ligas = new Map<string, string[]>();
  try {
    const r = await pool.query(`select user_id, supplier_name from suppliers where user_id is not null and supplier_name is not null`);
    for (const f of r.rows as { user_id: string; supplier_name: string }[]) {
      ligas.set(f.user_id, [...(ligas.get(f.user_id) ?? []), f.supplier_name]);
    }
  } catch (err) {
    console.warn('[odc] no se pudieron leer los proveedores del equipo:', (err as Error).message);
  }
  return personas.map((p) => ({ email: p.email, nombre: p.nombre, proveedores: ligas.get(p.id) ?? [] }));
}

// ── Tipo de cambio del día (A8) ──────────────────────────────────────────────────────────────────────────────────────
type Pedir = (moneda: string) => Promise<number | null>;
const guardados = new Map<string, { valor: number; hasta: number }>();

async function pedirTipoDeCambio(moneda: string): Promise<number | null> {
  const m = moneda.toLowerCase();
  const fuentes = [
    `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${m}.json`,
    `https://latest.currency-api.pages.dev/v1/currencies/${m}.json`,
  ];
  for (const url of fuentes) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!r.ok) continue;
      const j = (await r.json()) as Record<string, Record<string, unknown> | undefined>;
      const v = Number(j?.[m]?.mxn);
      if (v > 0) return v;
    } catch { /* la siguiente fuente */ }
  }
  return null;
}

let pedir: Pedir = pedirTipoDeCambio;
export function _cambiarTipoDeCambioParaPruebas(f: Pedir | null) { pedir = f ?? pedirTipoDeCambio; guardados.clear(); }

/** Pesos por unidad de cada moneda. Se guarda 6 horas; si la fuente falla, sirve el último que se tuvo. */
export async function tiposDeCambio(monedas: (string | null | undefined)[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const m of new Set(monedas.map(monedaDe).filter((x) => x !== 'MXN'))) {
    const g = guardados.get(m);
    if (g && g.hasta > Date.now()) { out[m] = g.valor; continue; }
    const v = await pedir(m);
    if (v) { guardados.set(m, { valor: v, hasta: Date.now() + 6 * 3600_000 }); out[m] = v; }
    else if (g) out[m] = g.valor;
  }
  return out;
}

// ── Reglas con datos reales ──────────────────────────────────────────────────────────────────────────────────────────

export async function cargarContexto(monedas: (string | null | undefined)[] = []): Promise<ContextoAprobacion> {
  const [tabla, personas, tipos] = await Promise.all([leerTablaTopes(), leerPersonas(), tiposDeCambio(['USD', ...monedas])]);
  const equipo = await leerEquipo(personas);
  return { tabla, personas, equipo, tipos };
}

export function odcParaAprobar(po: OdcBase, ctx: ContextoAprobacion): { odc: OdcParaAprobar; para: PersonaDelEquipo | null; sinTipoDeCambio: boolean } {
  const total = Number(po.totalAmount ?? 0);
  const pesos = enPesos(total, po.currency, ctx.tipos);
  const para = quienRecibe(po.supplierName, ctx.equipo);
  return {
    odc: {
      categoria: po.category,
      montoEnPesos: pesos ?? Infinity,
      paraCorreo: para?.email ?? null,
      totalTexto: fmtCurrency(total, monedaDe(po.currency)),
    },
    para,
    sinTipoDeCambio: pesos === null,
  };
}

/** P1: la persona del equipo que recibe el dinero de una ODC, si es para alguien del equipo. */
export const quienRecibeOdc = (proveedor: string | null | undefined, ctx: ContextoAprobacion) => quienRecibe(proveedor, ctx.equipo);

const AVISO_SIN_TIPO_DE_CAMBIO = 'No se pudo traer el tipo de cambio del día para pasar esta ODC a pesos. Intenta otra vez en un momento.';

/** ¿Esta persona puede aprobar esta ODC? */
export function revisarParaPersona(persona: PersonaTope, po: OdcBase, ctx: ContextoAprobacion): Revision {
  const { odc, sinTipoDeCambio } = odcParaAprobar(po, ctx);
  const r = revisarAprobacion(persona, odc, ctx.tabla);
  if (!r.puede && sinTipoDeCambio && revisarAprobacion(persona, { ...odc, montoEnPesos: 0.01 }, ctx.tabla).puede) {
    return { puede: false, motivo: AVISO_SIN_TIPO_DE_CAMBIO };
  }
  return r;
}

/** Para la pantalla (P4): si es para alguien del equipo y quién la puede aprobar. */
export function resumenAprobacion(persona: PersonaTope, po: OdcBase, ctx: ContextoAprobacion) {
  const { odc, para } = odcParaAprobar(po, ctx);
  const r = revisarParaPersona(persona, po, ctx);
  return {
    puedo: r.puede,
    motivo: r.puede ? undefined : r.motivo,
    paraEquipo: para?.nombre,
    aprueban: quienesPueden(ctx.personas, odc, ctx.tabla).map((p) => (p as PersonaHub).nombre ?? p.email),
  };
}

/** A4: avisa al celular a quien le toca aprobarla y devuelve sus nombres. Nunca truena. */
export async function avisarQuienSigue(
  po: OdcBase & { id: string; poNumber?: string | number | null },
  ctx: ContextoAprobacion,
  quienManda: string,
): Promise<string[]> {
  try {
    const { odc } = odcParaAprobar(po, ctx);
    const siguen = quienesSigue(ctx.personas, odc, ctx.tabla, [quienManda]) as PersonaHub[];
    if (siguen.length === 0) return [];
    const numero = String(po.poNumber ?? '').trim();
    void avisarA(siguen.map((p) => p.email), {
      titulo: `ODC ${numero} por aprobar`.replace(/\s+/g, ' '),
      cuerpo: `${po.supplierName || 'Sin proveedor'}, ${odc.totalTexto} (${areaDeOdc(po.category)})`,
      etiqueta: `odc-${po.id}`,
      ruta: `/admin/ordenes?abrir=${po.id}`,
      siempre: true,
    }).catch(() => { /* avisarA ya no truena; por si acaso */ });
    return siguen.map((p) => p.nombre);
  } catch (err) {
    console.warn('[odc] no se pudo avisar a quien aprueba:', (err as Error).message);
    return [];
  }
}

/**
 * D4 (24-dic-2026): aviso al celular a quien creó la ODC cuando se la aprueban o se la regresan para corregir. No se avisa a
 * uno mismo («Guardar y aprobar» de un borrador propio). Lleva la misma etiqueta que el aviso de «por aprobar», así que
 * reemplaza al anterior en vez de apilarse. Devuelve si se mandó.
 */
export function avisarAQuienLaCreo(
  po: { id: string; poNumber?: string | number | null; createdBy?: string | null },
  que: 'aprobada' | 'regresada',
  quien: { email: string; nombre: string },
  motivo?: string,
): boolean {
  const creador = String(po.createdBy ?? '').trim().toLowerCase();
  if (!creador || creador === quien.email.trim().toLowerCase()) return false;
  const numero = String(po.poNumber ?? '').trim();
  const corto = (t: string) => (t.length > 140 ? `${t.slice(0, 139).trimEnd()}…` : t);
  void avisarA([creador], {
    titulo: (que === 'aprobada' ? `ODC ${numero} aprobada` : `ODC ${numero}: te la regresaron para corregir`).replace(/\s+/g, ' '),
    cuerpo: que === 'aprobada'
      ? `${quien.nombre} la aprobó. Sigue mandarla al proveedor.`
      : corto(`${quien.nombre}: ${(motivo ?? '').trim() || 'revisa los comentarios en la ODC.'}`),
    etiqueta: `odc-${po.id}`,
    ruta: `/admin/ordenes?abrir=${po.id}`,
    siempre: true,
  }).catch((err) => console.warn('[odc] no se pudo avisar a quien la creó:', (err as Error).message));
  return true;
}

export { tieneLibertadTotal };
