import { z } from 'zod';
import { createEndpoint, Payments, PurchaseOrders, ZiteError } from '../../server/compat';
import { fechaHoyMx, motivoPagoInvalido } from '../serverUtils/paymentRules';
import { motivoNoSePuedePagar } from '../lib/compras/odcReglas';

export default createEndpoint({
  authenticated: true,
  description: 'Create or update a payment',
  inputSchema: z.object({
    id: z.string().optional(),
    poId: z.string().optional(),
    supplierName: z.string().optional(),
    projectCode: z.string().optional(),
    amount: z.number().optional(),
    currency: z.string().optional(),
    paymentDate: z.string().optional(),
    dueDate: z.string().optional(),
    method: z.string().optional(),
    reference: z.string().optional(),
    status: z.string().optional(),
    notes: z.string().optional(),
    supplierInvoiceNumber: z.string().optional(),
    destinationAccount: z.string().optional(),
    sourceCompany: z.string().optional(),
    sourceBank: z.string().optional(),
    sourceAccount: z.string().optional(),
    attachment: z.array(z.object({ url: z.string() })).optional(),
  }),
  outputSchema: z.object({ success: z.boolean(), id: z.string() }),
  execute: async ({ input }) => {
    const { id, poId, ...rest } = input;

    // Un pago nuevo a mano necesita al menos su ODC y un monto; sin eso quedaba un pago vacío que no cae en ningún grupo.
    if (!id) {
      const motivo = motivoPagoInvalido({ poId, amount: rest.amount });
      if (motivo) throw new ZiteError({ code: 'BAD_REQUEST', message: motivo });
    }

    // If poId provided, enrich from PO
    let supplierName = rest.supplierName;
    let projectCode = rest.projectCode;
    if (poId) {
      const po = await PurchaseOrders.findOne({ id: poId, fields: ['status', 'supplierName', 'projectCode', 'billingEntity'] });
      // ZiteError (y no Error) para que el motivo llegue a la pantalla en vez de «Error interno».
      if (!po) throw new ZiteError({ code: 'NOT_FOUND', message: 'ODC no encontrada.' });
      // E5: solo se le programa pago a una ODC aprobada. Antes se dejaba pagar una «Enviada a aprobación»
      // (sin aprobar) y, al revés, se rechazaba una aprobada con «Factura recibida» o «Pagada».
      const motivo = motivoNoSePuedePagar(po.status);
      if (motivo) throw new ZiteError({ code: 'BAD_REQUEST', message: motivo });
      supplierName = supplierName || po.supplierName;
      projectCode = projectCode || po.projectCode;
      // Auto-fill sourceCompany from PO's billingEntity if not explicitly provided
      if (!rest.sourceCompany && po.billingEntity) {
        rest.sourceCompany = po.billingEntity;
      }
    }

    // poId/supplierName/projectCode solo se escriben cuando esta llamada
    // realmente trae un valor — la mayoría de las llamadas a este endpoint
    // son actualizaciones parciales (solo status, o solo attachment). Antes
    // se escribían siempre, así que una actualización parcial sin poId
    // sobreescribía estos 3 campos a NULL en pagos que ya los tenían
    // (confirmado en vivo: los 22 pagos tocados el 17-ago quedaron con
    // po_id/supplier_name/project_code en NULL — "desaparecieron" de
    // cualquier vista filtrada por proyecto/proveedor y del monto pagado
    // de su ODC, aunque el pago en sí nunca se borró).
    const record: Record<string, unknown> = {
      ...rest,
      type: 'Pago a proveedor' as const,
    };
    if (poId !== undefined) record.poId = poId;
    if (supplierName !== undefined) record.supplierName = supplierName;
    if (projectCode !== undefined) record.projectCode = projectCode;
    if (input.attachment !== undefined) record.attachment = input.attachment;

    // Auto-fill payment date when marking as Realizado (el día de México, no el de UTC)
    if (input.status === 'Realizado' && !input.paymentDate) {
      record.paymentDate = fechaHoyMx();
    }

    if (id) {
      // Prevent changing status if payment is already Realizado or Cancelado
      if (input.status) {
        const existing = await Payments.findOne({ id });
        if (existing && (existing.status === 'Realizado' || existing.status === 'Cancelado')) {
          // Lo que la pantalla ve al intentar editar un pago realizado: el form reenvía su status y esto lo rechaza.
          throw new ZiteError({ code: 'BAD_REQUEST', message: `Un pago ${existing.status === 'Realizado' ? 'realizado' : 'cancelado'} ya no se puede modificar.` });
        }
      }
      await Payments.update({ id, record });
      return { success: true, id };
    }

    // paymentId es autonumber (bigint identity) — lo asigna Postgres, no la app.
    // El código original intentaba escribir un string "PAG-0001"; Zite lo
    // ignoraba en silencio porque el campo es autonumber (los payment_id reales
    // migrados son enteros planos: 310, 309, 308...). Aquí igual: no se escribe.

    // Force Programado status for all new payments. Un pago que apenas se programa no tiene fecha real de pago.
    const { paymentDate: _sinFechaReal, ...nuevo } = record;
    const created = await Payments.create({ record: { ...nuevo, status: 'Programado' } });
    return { success: true, id: created.id };
  },
});
