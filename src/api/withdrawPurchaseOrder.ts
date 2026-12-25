// D7 (24-dic-2026): quien creó una ODC la puede retirar de aprobación para corregirla, mientras nadie la haya aprobado.
// Antes había que pedir que la rechazaran. Vuelve a Borrador sin motivo de rechazo y queda en la bitácora.
import { z } from 'zod';
import { createEndpoint, PurchaseOrders, PoAuditLog, ZiteError } from '../../server/compat';
import { publishEvent } from '../lib/ably';
import { motivoNoSePuedeRetirar } from '../lib/compras/odcReglas';

export default createEndpoint({
  authenticated: true,
  description: 'Retira de aprobación una orden de compra para corregirla (vuelve a Borrador)',
  inputSchema: z.object({ id: z.string() }),
  outputSchema: z.object({ success: z.boolean() }),
  execute: async ({ input, context }) => {
    const email = context.user!.email;
    const po = await PurchaseOrders.findOne({ id: input.id, fields: ['status', 'createdBy', 'poNumber'] });
    if (!po) throw new ZiteError({ code: 'NOT_FOUND', message: 'Orden de compra no encontrada' });
    const motivo = motivoNoSePuedeRetirar({ status: po.status, createdBy: po.createdBy, email, nivel: context.user!.purchaseLevel });
    if (motivo) throw new ZiteError({ code: motivo.includes('quien la creó') ? 'FORBIDDEN' : 'BAD_REQUEST', message: motivo });

    await PurchaseOrders.update({ id: input.id, record: { status: 'Borrador', rejectionReason: '' } });
    const userName = [context.user!.firstName, context.user!.lastName].filter(Boolean).join(' ') || email;
    await PoAuditLog.create({
      record: {
        timestamp: new Date().toISOString(),
        purchaseOrder: input.id,
        action: 'Editada',
        userEmail: email,
        userName,
        comments: 'La retiró de aprobación para corregirla.',
        poNumber: String(po.poNumber ?? ''),
      },
    });
    try { await publishEvent('purchases:global', 'po.changed', { id: input.id, action: 'updated', senderEmail: email, timestamp: new Date().toISOString() }); } catch { /* silent */ }
    return { success: true };
  },
});
