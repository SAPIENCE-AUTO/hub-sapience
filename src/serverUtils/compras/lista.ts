// La lista de órdenes de compra, del lado del servidor: qué ODC ve cada quien, cómo va cada una (factura y pago) y en qué
// paso está (src/lib/compras/pasos.ts). La usan getOdcPasos (la pantalla de órdenes por pasos, dic 2026) y getPurchaseOrders.
//
// Quién ve qué (lo mismo de siempre):
// - Socios y Finanzas: todas.
// - Aprobador: las de sus áreas, o todas si no tiene áreas.
// - Creador: las suyas, y las de sus áreas solo para consultar.
// - Visor: las de sus áreas, solo para consultar.
//
// Se lee con cuatro consultas en paralelo (órdenes, facturas, pagos y la bitácora), sin tope de renglones: antes las facturas y
// los pagos se leían con un tope de 2,000 y, con 944 pagos, faltaba poco para que se perdieran algunos sin aviso.
import { saldoDeOdc, type FacturaParaSaldo, type SaldoOdc } from '../../lib/compras/saldoOdc';
import { z } from 'zod';
import { pool } from '../../../server/compat';
import { cargarContexto, personaDesdeUsuario, quienRecibeOdc, resumenAprobacion, type ContextoAprobacion, type PersonaHub } from './aprobacion';
import { pasoDeOdc, type ClavePaso } from '../../lib/compras/pasos';

export const odcSchema = z.object({
  id: z.string(),
  poNumber: z.string(),
  projectCode: z.string().optional(),
  supplierName: z.string().optional(),
  issueDate: z.string().optional(),
  totalAmount: z.number().optional(),
  status: z.string().optional(),
  enrichedStatus: z.string().optional(),
  invoiceStatus: z.string().optional(),
  paymentStatus: z.string().optional(),
  notes: z.string().optional(),
  category: z.string().optional(),
  paymentTerms: z.string().optional(),
  currency: z.string().optional(),
  createdBy: z.string().optional(),
  /** Nombre de quien la creó, si está en la tabla de usuarios. */
  createdByName: z.string().optional(),
  approvedBy: z.string().optional(),
  serviceDescription: z.string().optional(),
  billingEntity: z.string().optional(),
  pdfUrl: z.string().optional(),
  hasPdf: z.boolean().optional(),
  supplierInDb: z.boolean().optional(),
  emailSentAt: z.string().optional(),
  emailSentTo: z.string().optional(),
  orderType: z.string().optional(),
  readOnly: z.boolean().optional(),
  rejectionReason: z.string().optional(),
  origen: z.string().optional(),
  /** P4: el nombre de la persona del equipo que recibe el dinero, si es para alguien del equipo. */
  paraEquipo: z.string().optional(),
  /** Solo en las que esperan aprobación: si tú la puedes aprobar, por qué no, y quién sí. */
  aprobacion: z.object({
    puedo: z.boolean(),
    motivo: z.string().optional(),
    aprueban: z.array(z.string()),
  }).optional(),
  // Pasos (dic 2026): en cuál va y las fechas con que se dice desde cuándo.
  paso: z.string(),
  createdAt: z.string().optional(),
  enviadaAprobacionAt: z.string().optional(),
  aprobadaAt: z.string().optional(),
  facturaAt: z.string().optional(),
  pagoProgramadoPara: z.string().optional(),
  pagadaAt: z.string().optional(),
  /** D1: lo que falta pagar cuando ya se pagó una parte («Pago parcial»). */
  faltaPorPagar: z.number().optional(),
});
export type OdcDeLista = z.infer<typeof odcSchema> & { paso: ClavePaso };

// ── Estado de la factura y del pago ─────────────────────────────────────────
export function computeEnrichedStatus(
  baseStatus: string | undefined,
  poInvoices: { status?: string }[],
  poPayments: { status?: string }[],
  /** D1: con el saldo, un pago que no cubre lo que se debe deja la ODC en «Pago parcial» (src/lib/compras/saldoOdc.ts). */
  saldo?: SaldoOdc,
): string {
  const status = baseStatus ?? 'Borrador';
  if (status === 'Borrador' || status === 'Cancelada') return status;
  if (poPayments.some(p => p.status === 'Realizado')) return saldo?.estado === 'parcial' ? 'Pago parcial' : 'Pagada';
  if (poPayments.some(p => p.status === 'Programado')) return 'Pago programado';
  if (poInvoices.some(i => i.status === 'Validada')) return 'Factura validada';
  if (poInvoices.some(i => i.status === 'Pendiente' || i.status === 'En revisión')) return 'Factura recibida';
  return status;
}

export function getBestInvoiceStatus(poInvoices: { status?: string }[]): string | undefined {
  if (poInvoices.some(i => i.status === 'Validada')) return 'Validada';
  if (poInvoices.some(i => i.status === 'En revisión')) return 'En revisión';
  if (poInvoices.some(i => i.status === 'Pendiente')) return 'Pendiente';
  if (poInvoices.some(i => i.status === 'Rechazada')) return 'Rechazada';
  return undefined;
}

export function getBestPaymentStatus(poPayments: { status?: string }[]): string | undefined {
  if (poPayments.some(p => p.status === 'Realizado')) return 'Realizado';
  if (poPayments.some(p => p.status === 'Programado')) return 'Programado';
  if (poPayments.some(p => p.status === 'Cancelado')) return 'Cancelado';
  return undefined;
}

// ── Lectura ──────────────────────────────────────────────────────────────────
/** Texto sin vacíos: null y '' salen como undefined (así lo devolvía la capa de Zite). */
const texto = (v: unknown): string | undefined => (v == null || v === '' ? undefined : String(v));
/** Fecha y hora en ISO; una fecha sola, AAAA-MM-DD. */
function fecha(v: unknown): string | undefined {
  if (v == null || v === '') return undefined;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? undefined : v.toISOString();
  return String(v);
}
const mayor = (a?: string, b?: string) => (!a ? b : !b ? a : a > b ? a : b);
const menor = (a?: string, b?: string) => (!a ? b : !b ? a : a < b ? a : b);

interface FilaOdc {
  id: string; po_number: unknown; project_code: unknown; supplier_name: unknown; issue_date: unknown; total_amount: unknown;
  status: unknown; notes: unknown; category: unknown; payment_terms: unknown; currency: unknown; created_by: unknown;
  approved_by: unknown; service_description: unknown; billing_entity: unknown; pdf_url: unknown; email_sent_at: unknown;
  email_sent_to: unknown; tipo_de_oc: unknown; rejection_reason: unknown; origen: unknown; created_at: unknown; has_pdf: boolean;
}

export interface OdcVisibles {
  odcs: OdcDeLista[];
  ctx: ContextoAprobacion | null;
  nivel: string;
  areas: string[];
  yo: PersonaHub;
}

/** Si una persona ve una ODC: 'no', 'consulta' (solo para ver) o 'si'. La misma regla para la lista y para cada ODC. */
export function comoVeLaOdc(
  p: { nivel: string; areas: string[]; correo: string },
  o: { createdBy?: unknown; category?: unknown },
): 'no' | 'consulta' | 'si' {
  const area = String(o.category ?? '');
  const deEl = String(o.createdBy ?? '').trim().toLowerCase() === p.correo;
  if (p.nivel === 'Visor') return p.areas.length && p.areas.includes(area) ? 'consulta' : 'no';
  if (p.nivel === 'Creador') {
    if (deEl) return 'si';
    return p.areas.length > 0 && p.areas.includes(area) ? 'consulta' : 'no';
  }
  if (p.nivel === 'Aprobador' && p.areas.length > 0) return !o.category || p.areas.includes(area) ? 'si' : 'no';
  return 'si';
}

/** Todas las ODC que la persona puede ver, con su estado de factura y pago, su paso y sus fechas. */
export async function cargarOdcVisibles(usuario: Record<string, unknown>): Promise<OdcVisibles> {
  const nivel = String(usuario.purchaseLevel ?? 'Creador');
  const areas = Array.isArray(usuario.costCenters) ? (usuario.costCenters as string[]) : [];
  const correo = String(usuario.email ?? '').trim().toLowerCase();

  const [ordenes, facturas, pagos, bitacora, proveedores, personas] = await Promise.all([
    pool.query(
      `select id::text as id, po_number, project_code, supplier_name, issue_date::text as issue_date, total_amount, status, notes,
              category, payment_terms, currency, created_by, approved_by, service_description, billing_entity, pdf_url,
              email_sent_at, email_sent_to, tipo_de_oc, rejection_reason, origen, created_at,
              ((pdf_url is not null and pdf_url <> '')
                or pdf_base64 is not null
                or (pdf_file is not null and jsonb_typeof(pdf_file) = 'array' and jsonb_array_length(pdf_file) > 0)) as has_pdf
         from purchase_orders`,
    ).then((r) => r.rows as FilaOdc[]),
    pool.query(
      `select po_id, status, coalesce(upload_date, created_at) as fecha, amount, subtotal, iva_amount, retencion_isr, retencion_iva
         from supplier_invoices where po_id is not null and po_id <> ''`,
    ).then((r) => r.rows as { po_id: string; status: string | null; fecha: unknown; amount: unknown; subtotal: unknown; iva_amount: unknown; retencion_isr: unknown; retencion_iva: unknown }[]),
    pool.query(
      `select po_id, status, amount, payment_date::text as payment_date, due_date::text as due_date, updated_at
         from payments where type = 'Pago a proveedor' and po_id is not null and po_id <> ''`,
    ).then((r) => r.rows as { po_id: string; status: string | null; amount: unknown; payment_date: string | null; due_date: string | null; updated_at: unknown }[]),
    pool.query(
      `select purchase_order_id::text as id,
              max("timestamp") filter (where action in ('Enviada a aprobación', 'Enviada')) as enviada,
              max("timestamp") filter (where action = 'Aprobada') as aprobada
         from po_audit_logs
        where purchase_order_id is not null and action in ('Enviada a aprobación', 'Enviada', 'Aprobada')
        group by 1`,
    ).then((r) => r.rows as { id: string; enviada: unknown; aprobada: unknown }[])
      .catch((err): { id: string; enviada: unknown; aprobada: unknown }[] => { console.warn('[odc] la lista sale sin fechas de la bitácora:', (err as Error).message); return []; }),
    pool.query(`select supplier_name from suppliers where supplier_name is not null`)
      .then((r) => new Set((r.rows as { supplier_name: string }[]).map((s) => s.supplier_name.trim()).filter(Boolean))),
    pool.query(`select lower(email) as email, trim(concat_ws(' ', first_name, last_name)) as nombre from users where email is not null`)
      .then((r) => new Map((r.rows as { email: string; nombre: string }[]).filter((u) => u.nombre).map((u) => [u.email.trim(), u.nombre]))),
  ]);

  // Quién ve qué.
  const soloConsulta = new Set<string>();
  const visibles: FilaOdc[] = [];
  for (const f of ordenes) {
    const v = comoVeLaOdc({ nivel, areas, correo }, { createdBy: f.created_by, category: f.category });
    if (v === 'no') continue;
    visibles.push(f);
    if (v === 'consulta') soloConsulta.add(f.id);
  }

  // Facturas y pagos de cada ODC.
  const num = (v: unknown) => (v == null ? null : Number(v));
  const facturasDe = new Map<string, ({ status?: string; fecha?: string } & FacturaParaSaldo)[]>();
  for (const f of facturas) {
    const lista = facturasDe.get(f.po_id) ?? [];
    lista.push({ status: texto(f.status), fecha: fecha(f.fecha), amount: num(f.amount), subtotal: num(f.subtotal), ivaAmount: num(f.iva_amount), retencionIsr: num(f.retencion_isr), retencionIva: num(f.retencion_iva) });
    facturasDe.set(f.po_id, lista);
  }
  const pagosDe = new Map<string, { status?: string; dia?: string; para?: string; amount: number | null }[]>();
  for (const p of pagos) {
    const lista = pagosDe.get(p.po_id) ?? [];
    const cambio = fecha(p.updated_at);
    lista.push({ status: texto(p.status), dia: texto(p.payment_date) ?? cambio, para: texto(p.payment_date) ?? texto(p.due_date), amount: num(p.amount) });
    pagosDe.set(p.po_id, lista);
  }
  const fechasDe = new Map(bitacora.map((b) => [b.id, { enviada: fecha(b.enviada), aprobada: fecha(b.aprobada) }]));

  // Aprobaciones y personas del equipo: si falla (por ejemplo, falta la tabla de topes), la lista sale igual, sin estos datos.
  let ctx: ContextoAprobacion | null = null;
  try { ctx = await cargarContexto(visibles.map((f) => texto(f.currency))); } catch (err) {
    console.warn('[odc] la lista sale sin datos de aprobación:', (err as Error).message);
  }
  const yo = personaDesdeUsuario(usuario);
  const paraEquipoDe = new Map<string, string | undefined>();
  const paraEquipo = (proveedor?: string): string | undefined => {
    if (!ctx || !proveedor) return undefined;
    if (!paraEquipoDe.has(proveedor)) paraEquipoDe.set(proveedor, quienRecibeOdc(proveedor, ctx)?.nombre);
    return paraEquipoDe.get(proveedor);
  };

  const odcs: OdcDeLista[] = visibles.map((f) => {
    const susFacturas = facturasDe.get(f.id) ?? [];
    const susPagos = pagosDe.get(f.id) ?? [];
    const status = texto(f.status);
    const proveedor = texto(f.supplier_name);
    const saldo = susPagos.some((p) => p.status === 'Realizado')
      ? saldoDeOdc({ totalOdc: f.total_amount == null ? null : Number(f.total_amount), facturas: susFacturas, pagos: susPagos })
      : undefined;
    const base = {
      id: f.id,
      poNumber: String(f.po_number ?? ''),
      projectCode: texto(f.project_code),
      supplierName: proveedor,
      issueDate: texto(f.issue_date),
      totalAmount: f.total_amount == null ? undefined : Number(f.total_amount),
      status,
      enrichedStatus: computeEnrichedStatus(status, susFacturas, susPagos, saldo),
      invoiceStatus: getBestInvoiceStatus(susFacturas),
      paymentStatus: getBestPaymentStatus(susPagos),
      notes: texto(f.notes),
      category: texto(f.category),
      paymentTerms: texto(f.payment_terms),
      currency: texto(f.currency),
      createdBy: texto(f.created_by),
      createdByName: personas.get(String(f.created_by ?? '').trim().toLowerCase()),
      approvedBy: texto(f.approved_by),
      serviceDescription: texto(f.service_description),
      billingEntity: texto(f.billing_entity),
      pdfUrl: texto(f.pdf_url),
      hasPdf: !!f.has_pdf,
      supplierInDb: proveedor ? proveedores.has(proveedor.trim()) : false,
      emailSentAt: fecha(f.email_sent_at),
      emailSentTo: texto(f.email_sent_to),
      orderType: texto(f.tipo_de_oc),
      readOnly: soloConsulta.has(f.id),
      rejectionReason: texto(f.rejection_reason),
      origen: texto(f.origen),
      paraEquipo: paraEquipo(proveedor),
      aprobacion: ctx && status === 'Enviada a aprobación'
        ? resumenAprobacion(yo, { category: texto(f.category), totalAmount: f.total_amount == null ? null : Number(f.total_amount), currency: texto(f.currency), supplierName: proveedor }, ctx)
        : undefined,
      createdAt: fecha(f.created_at),
      enviadaAprobacionAt: fechasDe.get(f.id)?.enviada,
      aprobadaAt: fechasDe.get(f.id)?.aprobada,
      facturaAt: susFacturas.filter((x) => x.status === 'Pendiente' || x.status === 'En revisión').reduce<string | undefined>((m, x) => mayor(m, x.fecha), undefined),
      pagoProgramadoPara: susPagos.filter((x) => x.status === 'Programado').reduce<string | undefined>((m, x) => menor(m, x.para), undefined),
      pagadaAt: susPagos.filter((x) => x.status === 'Realizado').reduce<string | undefined>((m, x) => mayor(m, x.dia), undefined),
      faltaPorPagar: saldo?.estado === 'parcial' ? saldo.falta : undefined,
    };
    return { ...base, paso: pasoDeOdc(base) };
  });

  return { odcs, ctx, nivel, areas, yo };
}
