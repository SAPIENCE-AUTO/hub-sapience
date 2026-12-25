import { z } from 'zod';
import { createEndpoint, PurchaseOrders, PoLineItems, PoAuditLog, ZiteError, SupplierInvoices, Payments } from '../../server/compat';
import { motivoNoSePuedeBorrar } from '../lib/compras/odcReglas';
import { publishEvent } from '../lib/ably';

export default createEndpoint({
  authenticated: true,
  description: 'Delete a purchase order and its line items (with permission checks)',
  inputSchema: z.object({ id: z.string() }),
  outputSchema: z.object({ success: z.boolean() }),
  execute: async ({ input, context }) => {
    const level = context.user!.purchaseLevel ?? 'Creador';

    const po = await PurchaseOrders.findOne({ id: input.id, fields: ['createdBy', 'status', 'poNumber', 'emailSentAt'] });
    if (!po) throw new ZiteError({ code: 'NOT_FOUND', message: 'Orden de compra no encontrada' });

    const isCreator = po.createdBy === context.user!.email;
    const canDelete =
      (isCreator && po.status === 'Borrador') ||
      (level === 'Finanzas' && po.status === 'Borrador') ||
      (level === 'Socios');

    if (!canDelete) {
      throw new ZiteError({
        code: 'FORBIDDEN',
        message: 'No tienes permiso para eliminar esta OC. Solo se pueden eliminar OCs en Borrador.',
      });
    }

    // E8 (mientras no haya papelera): borrar es para siempre, así que no se borra una ODC con factura,
    // con pago o ya mandada al proveedor. Antes Socios podía, y sus facturas y pagos quedaban apuntando a nada.
    const [{ records: facturas }, { records: pagos }] = await Promise.all([
      SupplierInvoices.findAll({ filters: { poId: input.id } as never, fields: ['status'], limit: 1 }),
      Payments.findAll({ filters: { poId: input.id } as never, fields: ['status'], limit: 1 }),
    ]);
    const motivo = motivoNoSePuedeBorrar({ emailSentAt: po.emailSentAt, tieneFacturas: facturas.length > 0, tienePagos: pagos.length > 0 });
    if (motivo) throw new ZiteError({ code: 'BAD_REQUEST', message: motivo });

    // Log before deleting (so the PO still exists for the linked record)
    const userName = [context.user!.firstName, context.user!.lastName].filter(Boolean).join(' ') || context.user!.email;
    await PoAuditLog.create({
      record: {
        timestamp: new Date().toISOString(),
        purchaseOrder: input.id,
        action: 'Eliminada',
        userEmail: context.user!.email,
        userName,
        poNumber: String(po.poNumber ?? ''),
      },
    });

    const { records } = await PoLineItems.findAll({ filters: { poId: input.id }, limit: 200 });
    for (const item of records) {
      await PoLineItems.delete({ id: item.id });
    }
    await PurchaseOrders.delete({ id: input.id });

    try { await publishEvent('purchases:global', 'po.changed', { id: input.id, action: 'deleted', senderEmail: context.user!.email, timestamp: new Date().toISOString() }); } catch { /* silent */ }
    return { success: true };
  },
});
