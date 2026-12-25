import { z } from 'zod';
import { createEndpoint, PurchaseOrders, PoAuditLog, ZiteError } from '../../server/compat';
import { publishEvent } from '../lib/ably';
import { avisarAQuienLaCreo, cargarContexto, personaDesdeUsuario, revisarParaPersona } from '../serverUtils/compras/aprobacion';

export default createEndpoint({
  authenticated: true,
  description: 'Reject a purchase order and return it to Borrador',
  inputSchema: z.object({
    id: z.string(),
    comments: z.string().min(1, 'El motivo del rechazo es obligatorio'),
  }),
  outputSchema: z.object({ success: z.boolean() }),
  execute: async ({ input, context }) => {
    const po = await PurchaseOrders.findOne({ id: input.id, fields: ['status', 'category', 'totalAmount', 'currency', 'supplierName', 'poNumber', 'createdBy'] });
    if (!po) throw new ZiteError({ code: 'NOT_FOUND', message: 'Orden de compra no encontrada' });
    if (po.status !== 'Enviada a aprobación') throw new ZiteError({ code: 'BAD_REQUEST', message: 'Solo se pueden rechazar OCs en estatus Enviada a aprobación' });

    // La devuelve quien la puede aprobar (mismas reglas que approvePurchaseOrder.ts: tope por área y nivel, y nunca quien recibe el dinero).
    const ctx = await cargarContexto([po.currency]);
    const revision = revisarParaPersona(personaDesdeUsuario(context.user as Record<string, unknown>), po, ctx);
    if (!revision.puede) throw new ZiteError({ code: 'FORBIDDEN', message: (revision.motivo ?? 'No puedes devolver esta ODC.').replace('La aprueba', 'La revisa') });

    await PurchaseOrders.update({ id: input.id, record: { status: 'Borrador', rejectionReason: input.comments } });

    const userName = [context.user!.firstName, context.user!.lastName].filter(Boolean).join(' ') || context.user!.email;
    await PoAuditLog.create({
      record: {
        timestamp: new Date().toISOString(),
        purchaseOrder: input.id,
        action: 'Rechazada',
        userEmail: context.user!.email,
        userName,
        comments: input.comments,
        poNumber: String(po.poNumber ?? ''),
      },
    });

    // D4: aviso al celular a quien la creó, con lo que hay que corregir.
    avisarAQuienLaCreo({ id: input.id, poNumber: po.poNumber, createdBy: po.createdBy }, 'regresada', { email: context.user!.email, nombre: userName }, input.comments);

    try { await publishEvent('purchases:global', 'po.changed', { id: input.id, action: 'rejected', senderEmail: context.user!.email, timestamp: new Date().toISOString() }); } catch { /* silent */ }
    return { success: true };
  },
});
