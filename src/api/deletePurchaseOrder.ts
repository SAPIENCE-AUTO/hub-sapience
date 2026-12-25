import { z } from 'zod';
import { createEndpoint, PurchaseOrders, ZiteError, SupplierInvoices, Payments, pool } from '../../server/compat';
import { motivoNoSePuedeBorrar } from '../lib/compras/odcReglas';
import { publishEvent } from '../lib/ably';
import { enTransaccion, mandarAPapelera } from '../serverUtils/compras/papelera';

// Borrar una ODC la manda a la papelera (E8, 24-dic-2026): se guarda completa y se puede regresar con
// regresarOdcDePapelera. Antes se borraba para siempre.

export default createEndpoint({
  authenticated: true,
  description: 'Manda una orden de compra a la papelera (con sus líneas, bitácora y adjuntos), con revisión de permisos',
  inputSchema: z.object({ id: z.string() }),
  outputSchema: z.object({ success: z.boolean(), papeleraId: z.string().optional() }),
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

    // E8: no se borra una ODC con factura, con pago o ya mandada al proveedor (eso se cancela). Antes Socios podía,
    // y sus facturas y pagos quedaban apuntando a nada.
    const [{ records: facturas }, { records: pagos }] = await Promise.all([
      SupplierInvoices.findAll({ filters: { poId: input.id } as never, fields: ['status'], limit: 1 }),
      Payments.findAll({ filters: { poId: input.id } as never, fields: ['status'], limit: 1 }),
    ]);
    const motivo = motivoNoSePuedeBorrar({ emailSentAt: po.emailSentAt, tieneFacturas: facturas.length > 0, tienePagos: pagos.length > 0 });
    if (motivo) throw new ZiteError({ code: 'BAD_REQUEST', message: motivo });

    const userName = [context.user!.firstName, context.user!.lastName].filter(Boolean).join(' ') || context.user!.email;
    const { papeleraId } = await enTransaccion(pool, (db) => mandarAPapelera(db, input.id, { email: context.user!.email, nombre: userName }));

    try { await publishEvent('purchases:global', 'po.changed', { id: input.id, action: 'deleted', senderEmail: context.user!.email, timestamp: new Date().toISOString() }); } catch { /* silent */ }
    return { success: true, papeleraId };
  },
});
