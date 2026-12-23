// El detalle de UNA factura de Cobranza (components/cobranza/FacturaDetalle.tsx): qué pasos se le muestran y con qué fecha, cuál sigue,
// y sus datos editables (qué cambió, qué se manda a guardar y qué no se puede guardar). Pura, sin React ni servidor, para probarla con datos fijos.
import { FASES_DE_FLUJO, fasesQueAplican, type BanderasDeProceso } from '../clientes/fases';
import { soloFecha } from './resumen';

// ── Pasos ────────────────────────────────────────────────────────────────────

/** La fecha que se sella al completar cada paso. «Cobranza programada» no tiene fecha propia y «Por iniciar» no es un paso que se complete. */
export const FECHA_DEL_PASO = {
  'Proforma creada': 'proformaCreatedAt',
  'Proforma enviada': 'proformaSentAt',
  'Factura creada': 'invoiceCreatedAt',
  'Factura enviada': 'invoiceSentAt',
  'Subida al portal': 'portalUploadedAt',
  'GR / Migo': 'grMigoAt',
  Pagada: 'paidAt',
} as const;

type CampoDeFecha = (typeof FECHA_DEL_PASO)[keyof typeof FECHA_DEL_PASO];

export interface ProcesoParaPasos extends Partial<Record<CampoDeFecha, string>> {
  phase?: string;
  /** Los pasos que aplican, guardados al asignar la razón social; vacío = no se guardaron. */
  applicablePhases?: string[];
}

/** hecho = ya pasó (la fase dice el último paso completado); sigue = el que toca; pendiente = después. */
export type EstadoPaso = 'hecho' | 'sigue' | 'pendiente';

export interface PasoVisible {
  paso: string;
  estado: EstadoPaso;
  /** Solo en los pasos hechos que sellan fecha ('YYYY-MM-DD'). */
  fecha?: string;
}

export function fechaDelPaso(p: ProcesoParaPasos, paso: string): string | undefined {
  const campo = FECHA_DEL_PASO[paso as keyof typeof FECHA_DEL_PASO];
  return campo ? soloFecha(p[campo]) : undefined;
}

/**
 * Los pasos que se le muestran a una factura, en orden:
 * - los que aplican a su razón social (los guardados en el proceso; si no hay, los de las banderas de la razón social asignada; si tampoco,
 *   los básicos: factura creada, enviada, cobranza programada y pagada);
 * - más los que ya tienen fecha (sí pasaron, aunque hoy no apliquen) y el paso en que va;
 * - «Por iniciar» no se muestra como paso: mientras la factura siga ahí, todos quedan pendientes y no hay «siguiente» (primero se capturan sus datos).
 * Una fase que no es paso (la vieja «Atrasada») o una factura sin fase no muestran pasos.
 */
export function pasosVisibles(p: ProcesoParaPasos, banderas?: BanderasDeProceso): PasoVisible[] {
  const fase = p.phase;
  if (!fase || !(FASES_DE_FLUJO as readonly string[]).includes(fase)) return [];
  const aplican = p.applicablePhases?.length ? p.applicablePhases : fasesQueAplican(banderas ?? {});
  const lista: string[] = FASES_DE_FLUJO.filter(f => f === fase || aplican.includes(f) || !!fechaDelPaso(p, f));
  const actual = lista.indexOf(fase);
  return lista
    .map((paso, i): PasoVisible => {
      const estado: EstadoPaso = fase === 'Por iniciar' ? 'pendiente' : i <= actual ? 'hecho' : i === actual + 1 ? 'sigue' : 'pendiente';
      const fecha = estado === 'hecho' ? fechaDelPaso(p, paso) : undefined;
      return fecha ? { paso, estado, fecha } : { paso, estado };
    })
    .filter(x => x.paso !== 'Por iniciar');
}

/** El paso que toca, el mismo que se ve marcado con «Sigue»; undefined si ya se pagó, si sigue en «Por iniciar» o si no hay pasos. */
export function pasoQueSigue(pasos: PasoVisible[]): string | undefined {
  return pasos.find(x => x.estado === 'sigue')?.paso;
}

// ── Fechas para leer ─────────────────────────────────────────────────────────

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** «26 ago 2026». */
export function fechaConAnio(iso?: string): string {
  const d = soloFecha(iso);
  if (!d) return '';
  return `${Number(d.slice(8, 10))} ${MESES[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
}

/** Debajo de cada paso: «26 ago» si es de este año, «26 ago 2025» si no. */
export function fechaDePaso(iso: string | undefined, hoy: string): string {
  const d = soloFecha(iso);
  if (!d) return '';
  return d.slice(0, 4) === hoy.slice(0, 4) ? `${Number(d.slice(8, 10))} ${MESES[Number(d.slice(5, 7)) - 1]}` : fechaConAnio(d);
}

function esDiaValido(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Lo que impide usar una fecha de cobro, en palabras; undefined si está bien. `hoy` es la fecha local ('YYYY-MM-DD'). */
export function problemaFechaDeCobro(fecha: string | undefined, hoy: string): string | undefined {
  const v = (fecha ?? '').trim();
  if (!v) return 'Pon la fecha en que llegó el depósito.';
  if (!esDiaValido(v)) return 'La fecha de cobro no es una fecha válida.';
  if (v > hoy) return 'La fecha de cobro no puede ser después de hoy: pon el día en que llegó el depósito.';
  return undefined;
}

// ── Datos editables ──────────────────────────────────────────────────────────

/** Los datos editables de la factura, como texto (lo que tienen los campos de la pantalla). La razón social no va aquí: se guarda al elegirla. */
export interface CamposFactura {
  phase: string;
  invoiceNumber: string;
  invoiceCreatedAt: string;
  subtotal: string;
  total: string;
  valorEnDeal: string;
  clientPo: string;
  cfdiUuid: string;
  creditDays: string;
  scheduledPaymentDate: string;
  paidAt: string;
  empresaId: string;
  proyecto: string;
  notes: string;
}

export type CampoFactura = keyof CamposFactura;

/** Cómo se llama cada dato en la pantalla (para decir qué falta guardar). */
export const NOMBRE_DEL_CAMPO: Record<CampoFactura, string> = {
  phase: 'paso actual',
  invoiceNumber: 'folio',
  invoiceCreatedAt: 'fecha de factura',
  subtotal: 'monto sin IVA',
  total: 'monto con IVA',
  valorEnDeal: 'valor en la moneda del deal',
  clientPo: 'OC del cliente',
  cfdiUuid: 'folio fiscal',
  creditDays: 'días de crédito',
  scheduledPaymentDate: 'fecha programada de pago',
  paidAt: 'fecha de cobro',
  empresaId: 'empresa operadora',
  proyecto: 'proyecto',
  notes: 'notas',
};

export interface DetalleParaCampos {
  phase?: string;
  invoiceNumber?: string;
  invoiceCreatedAt?: string;
  subtotal?: number;
  collectionAmount?: number;
  dealSubtotal?: number;
  clientPo?: string;
  cfdiUuid?: string;
  creditDays?: number;
  scheduledPaymentDate?: string;
  paidAt?: string;
  billingEntityId?: string;
  projectCode?: string;
  notes?: string;
}

export function camposDeFactura(d: DetalleParaCampos): CamposFactura {
  const num = (v?: number) => (v != null ? String(v) : '');
  return {
    phase: d.phase ?? 'Por iniciar',
    invoiceNumber: d.invoiceNumber ?? '',
    invoiceCreatedAt: soloFecha(d.invoiceCreatedAt) ?? '',
    subtotal: num(d.subtotal),
    total: num(d.collectionAmount),
    valorEnDeal: num(d.dealSubtotal),
    clientPo: d.clientPo ?? '',
    cfdiUuid: d.cfdiUuid ?? '',
    creditDays: num(d.creditDays),
    scheduledPaymentDate: soloFecha(d.scheduledPaymentDate) ?? '',
    paidAt: soloFecha(d.paidAt) ?? '',
    empresaId: d.billingEntityId ?? '',
    proyecto: d.projectCode?.trim() ?? '',
    notes: d.notes ?? '',
  };
}

/** Los datos que la persona cambió y todavía no guarda. */
export function camposCambiados(actual: CamposFactura, base: CamposFactura): CampoFactura[] {
  return (Object.keys(base) as CampoFactura[]).filter(k => actual[k] !== base[k]);
}

/**
 * Después de algo que se guarda al momento (avanzar de paso, cancelar, mover de deal, elegir la razón social) se vuelve a leer la factura:
 * lo que la persona estaba editando y no ha guardado se queda; lo demás toma lo que dice el servidor. `forzar` toma siempre lo del servidor
 * (al avanzar de paso, el paso y la fecha de cobro los acaba de poner el botón).
 */
export function mezclarCampos(actual: CamposFactura, baseVieja: CamposFactura, baseNueva: CamposFactura, forzar: CampoFactura[] = []): CamposFactura {
  const out = { ...baseNueva };
  for (const k of Object.keys(baseNueva) as CampoFactura[]) {
    if (!forzar.includes(k) && actual[k] !== baseVieja[k]) out[k] = actual[k];
  }
  return out;
}

/** Lo que se manda a saveCollectionProcess (sin el id). */
export interface GuardadoFactura {
  phase?: string;
  scheduledPaymentDate?: string;
  invoiceNumber?: string;
  invoiceCreatedAt?: string;
  creditDays?: number;
  subtotal?: number;
  collectionAmount?: number;
  dealSubtotal?: number;
  clientPo?: string;
  cfdiUuid?: string;
  billingEntityId?: string;
  projectCode?: string;
  notes?: string;
  paidAt?: string;
}

/**
 * Solo se manda lo que cambió. Dos reglas delicadas que vienen de antes:
 * - La fecha programada se manda solo si la persona tocó el campo (`fechaProgramadaTocada`): mandarla siempre haría que el servidor la tome
 *   como un ajuste a mano y ya no la vuelva a calcular con la fecha de factura y los días de crédito. Vacía («») pide que se calcule sola.
 * - El valor en la moneda del deal solo existe si la factura está en otra moneda; vacío lo borra (0).
 * La fecha de cobro va cuando la factura queda «Pagada» y cambió la fecha o el paso.
 */
export function armarGuardado(actual: CamposFactura, base: CamposFactura, op: { otraMoneda: boolean; fechaProgramadaTocada: boolean }): GuardadoFactura {
  const c = new Set(camposCambiados(actual, base));
  const out: GuardadoFactura = {};
  if (c.has('phase')) out.phase = actual.phase;
  if (op.fechaProgramadaTocada) out.scheduledPaymentDate = actual.scheduledPaymentDate;
  if (c.has('invoiceNumber') && actual.invoiceNumber.trim()) out.invoiceNumber = actual.invoiceNumber;
  if (c.has('invoiceCreatedAt') && actual.invoiceCreatedAt) out.invoiceCreatedAt = actual.invoiceCreatedAt;
  if (c.has('creditDays') && actual.creditDays !== '') out.creditDays = Number(actual.creditDays);
  if (c.has('subtotal') && actual.subtotal !== '') out.subtotal = Number(actual.subtotal);
  if (c.has('total') && actual.total !== '') out.collectionAmount = Number(actual.total);
  if (op.otraMoneda && c.has('valorEnDeal')) out.dealSubtotal = Number(actual.valorEnDeal || 0);
  if (c.has('clientPo')) out.clientPo = actual.clientPo;
  if (c.has('cfdiUuid')) out.cfdiUuid = actual.cfdiUuid;
  if (c.has('empresaId')) out.billingEntityId = actual.empresaId;
  if (c.has('proyecto')) out.projectCode = actual.proyecto;
  if (c.has('notes')) out.notes = actual.notes;
  if (actual.phase === 'Pagada' && actual.paidAt && (c.has('paidAt') || c.has('phase'))) out.paidAt = actual.paidAt;
  return out;
}

/** Lo que impide guardar, en palabras (el primer problema); undefined si se puede. Antes, dejar vacío uno de estos no hacía nada y no avisaba. */
export function problemaAlGuardar(actual: CamposFactura, base: CamposFactura, hoy: string): string | undefined {
  const vaciado = (k: CampoFactura) => base[k].trim() !== '' && actual[k].trim() === '';
  if (vaciado('invoiceNumber')) return 'El folio no se puede quedar vacío.';
  if (vaciado('invoiceCreatedAt')) return 'La fecha de factura no se puede quedar vacía.';
  if (vaciado('subtotal')) return 'El monto sin IVA no se puede quedar vacío.';
  if (vaciado('total')) return 'El monto con IVA no se puede quedar vacío.';
  if (vaciado('creditDays')) return 'Los días de crédito no se pueden quedar vacíos.';
  if (actual.phase === 'Pagada' && (actual.paidAt !== base.paidAt || actual.phase !== base.phase)) return problemaFechaDeCobro(actual.paidAt, hoy);
  return undefined;
}
