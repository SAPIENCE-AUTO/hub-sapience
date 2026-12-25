// La factura y los pagos de UNA orden de compra, con el saldo (D1, 24-dic-2026; Sergio aprobó en el documento «La factura y
// los pagos dentro de la ODC, con el saldo por pagar. Una factura rechazada se ve»).
//
// Antes la ventana de la ODC bajaba TODOS los pagos del Hub (con cuentas de banco) y se quedaba con los de esa ODC. Ahora
// pide solo los suyos, a quien puede ver esa ODC (misma regla que la lista: comoVeLaOdc), y sin cuentas de banco.
import { z } from 'zod';
import { createEndpoint, ZiteError, pool } from '../../server/compat';
import { comoVeLaOdc } from '../serverUtils/compras/lista';
import { netoDeFactura, saldoDeOdc } from '../lib/compras/saldoOdc';
import { ligadasDeOdc } from '../serverUtils/compras/anticipos';

const facturaSchema = z.object({
  id: z.string(),
  numero: z.string().optional(),
  estado: z.string().optional(),
  monto: z.number().optional(),
  moneda: z.string().optional(),
  subtotal: z.number().optional(),
  iva: z.number().optional(),
  retencionIsr: z.number().optional(),
  retencionIva: z.number().optional(),
  /** Lo que se le paga por esta factura, ya sin retenciones. */
  neto: z.number(),
  llego: z.string().optional(),
  /** Por qué se rechazó o qué se anotó al revisarla. */
  notaRevision: z.string().optional(),
  comentarioProveedor: z.string().optional(),
});
const saldoSchema = z.object({
  seDebe: z.number(),
  base: z.enum(['factura', 'odc']),
  pagado: z.number(),
  programado: z.number(),
  falta: z.number(),
  estado: z.enum(['sin_pagos', 'parcial', 'pagada']),
  retencionSinAnotar: z.object({ monto: z.number(), tipo: z.string() }).optional(),
});
const ligadaSchema = z.object({
  id: z.string(),
  poNumber: z.string(),
  tipo: z.string().optional(),
  status: z.string().optional(),
  total: z.number(),
  moneda: z.string(),
  saldo: saldoSchema,
  concepto: z.string().optional(),
  fecha: z.string().optional(),
});
const pagoSchema = z.object({
  id: z.string(),
  estado: z.string().optional(),
  monto: z.number().optional(),
  moneda: z.string().optional(),
  fecha: z.string().optional(),
  para: z.string().optional(),
  metodo: z.string().optional(),
});

export default createEndpoint({
  authenticated: true,
  description: 'Factura(s) del proveedor y pagos de una orden de compra, con lo que se debe, lo pagado y lo que falta',
  inputSchema: z.object({ poId: z.string() }),
  outputSchema: z.object({
    facturas: z.array(facturaSchema),
    pagos: z.array(pagoSchema),
    saldo: saldoSchema,
    /** D6: los anticipos que descuenta esta orden; o, si es un anticipo, la orden donde se descuenta. Con su saldo. */
    anticipos: z.array(ligadaSchema).optional(),
    descuentaEn: ligadaSchema.optional(),
  }),
  execute: async ({ input, context }) => {
    const u = context.user as unknown as Record<string, unknown>;
    const { rows: [o] } = await pool.query(
      `select id::text as id, created_by, category, total_amount from purchase_orders where id::text = $1`, [input.poId]);
    if (!o) throw new ZiteError({ code: 'NOT_FOUND', message: 'Orden de compra no encontrada' });
    const ve = comoVeLaOdc(
      { nivel: String(u.purchaseLevel ?? 'Creador'), areas: Array.isArray(u.costCenters) ? (u.costCenters as string[]) : [], correo: String(u.email ?? '').trim().toLowerCase() },
      { createdBy: o.created_by, category: o.category });
    if (ve === 'no') throw new ZiteError({ code: 'FORBIDDEN', message: 'No tienes acceso a esta ODC.' });

    const [{ rows: fac }, { rows: pag }] = await Promise.all([
      pool.query(
        `select id::text as id, invoice_number, status, amount, currency, subtotal, iva_amount, retencion_isr, retencion_iva,
                coalesce(upload_date, created_at) as llego, review_notes, supplier_comment
           from supplier_invoices where po_id = $1 order by coalesce(upload_date, created_at)`, [input.poId]),
      pool.query(
        `select id::text as id, status, amount, currency, payment_date::text as payment_date, due_date::text as due_date, method
           from payments where po_id = $1 and type = 'Pago a proveedor' order by coalesce(payment_date, due_date), created_at`, [input.poId]),
    ]);
    const num = (v: unknown) => (v == null ? undefined : Number(v));
    const txt = (v: unknown) => (v == null || v === '' ? undefined : String(v));
    const iso = (v: unknown) => (v == null ? undefined : v instanceof Date ? v.toISOString() : String(v));
    const facturas = fac.map((f) => {
      const para = { status: txt(f.status), amount: num(f.amount), subtotal: num(f.subtotal), ivaAmount: num(f.iva_amount), retencionIsr: num(f.retencion_isr), retencionIva: num(f.retencion_iva) };
      return {
        id: f.id,
        numero: txt(f.invoice_number),
        estado: para.status,
        monto: para.amount,
        moneda: txt(f.currency),
        subtotal: para.subtotal,
        iva: para.ivaAmount,
        retencionIsr: para.retencionIsr || undefined,
        retencionIva: para.retencionIva || undefined,
        neto: Math.round(netoDeFactura(para).neto * 100) / 100,
        llego: iso(f.llego),
        notaRevision: txt(f.review_notes),
        comentarioProveedor: txt(f.supplier_comment),
        _saldo: para,
      };
    });
    const pagos = pag.map((p) => ({
      id: p.id,
      estado: txt(p.status),
      monto: num(p.amount),
      moneda: txt(p.currency),
      fecha: txt(p.payment_date),
      para: txt(p.due_date),
      metodo: txt(p.method),
    }));
    const saldo = saldoDeOdc({
      totalOdc: num(o.total_amount) ?? null,
      facturas: facturas.map((f) => f._saldo),
      pagos: pagos.map((p) => ({ status: p.estado, amount: p.monto })),
    });
    // Los anticipos ligados son un extra: si falla (por ejemplo, falta la columna descuenta_en), la factura y los pagos
    // salen igual.
    const ligadas = await ligadasDeOdc(pool, input.poId).catch((err) => { console.warn('[odc] sin anticipos ligados:', (err as Error).message); return {}; });
    return { facturas: facturas.map(({ _saldo, ...f }) => f), pagos, saldo, ...ligadas };
  },
});
