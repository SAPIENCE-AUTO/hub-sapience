import { z } from 'zod';
import { createEndpoint, PurchaseOrders, PoLineItems, PoAuditLog, ZiteError } from '../../server/compat';
import { publishEvent } from '../lib/ably';
import { avisarAQuienLaCreo, cargarContexto, personaDesdeUsuario, revisarParaPersona } from '../serverUtils/compras/aprobacion';

// Aprobar una ODC (dic 2026, ver src/lib/compras/topes.ts): el tope sale de la tabla área × nivel o de una excepción personal
// con motivo (A1, A2); las ODC en dólares se pasan a pesos (A8); quien recibe el dinero no la aprueba (P1); Sergio tiene
// libertad total (A5). Un borrador de quien lo creó se aprueba directo si cabe en su tope («Guardar y aprobar», A3).
export default createEndpoint({
  authenticated: true,
  description: 'Approve a purchase order with limit validation',
  inputSchema: z.object({ id: z.string() }),
  outputSchema: z.object({ success: z.boolean() }),
  execute: async ({ input, context }) => {
    const po = await PurchaseOrders.findOne({
      id: input.id,
      fields: ['status', 'category', 'totalAmount', 'currency', 'supplierName', 'createdBy', 'poNumber'],
    });
    if (!po) throw new ZiteError({ code: 'NOT_FOUND', message: 'Orden de compra no encontrada' });

    const email = context.user!.email;
    const esBorradorPropio = po.status === 'Borrador' && (po.createdBy ?? '').toLowerCase() === email.toLowerCase();
    if (po.status !== 'Enviada a aprobación' && !esBorradorPropio) {
      throw new ZiteError({ code: 'BAD_REQUEST', message: 'Solo se aprueban ODC enviadas a aprobación, o un borrador tuyo con «Guardar y aprobar».' });
    }
    if (esBorradorPropio) {
      // Lo mismo que pide mandarla a aprobación (submitPurchaseOrder.ts).
      if (!po.supplierName) throw new ZiteError({ code: 'BAD_REQUEST', message: 'La ODC debe tener un proveedor asignado' });
      if (!po.totalAmount || po.totalAmount <= 0) throw new ZiteError({ code: 'BAD_REQUEST', message: 'La ODC debe tener un monto mayor a cero' });
      const { records: lines } = await PoLineItems.findAll({ filters: { poId: input.id }, limit: 1 });
      if (lines.length === 0) throw new ZiteError({ code: 'BAD_REQUEST', message: 'La ODC debe tener al menos una línea de detalle' });
    }

    const ctx = await cargarContexto([po.currency]);
    const revision = revisarParaPersona(personaDesdeUsuario(context.user as Record<string, unknown>), po, ctx);
    if (!revision.puede) throw new ZiteError({ code: 'FORBIDDEN', message: revision.motivo ?? 'No puedes aprobar esta ODC.' });

    await PurchaseOrders.update({ id: input.id, record: { status: 'Aprobada', approvedBy: email, rejectionReason: '' } });

    const userName = [context.user!.firstName, context.user!.lastName].filter(Boolean).join(' ') || email;
    await PoAuditLog.create({
      record: {
        timestamp: new Date().toISOString(),
        purchaseOrder: input.id,
        action: 'Aprobada',
        userEmail: email,
        userName,
        poNumber: String(po.poNumber ?? ''),
        ...(esBorradorPropio ? { comments: 'La creó y la aprobó en un paso: cabía en su tope.' } : {}),
      },
    });

    // D4: aviso al celular a quien la creó (si no fue quien la aprobó).
    avisarAQuienLaCreo({ id: input.id, poNumber: po.poNumber, createdBy: po.createdBy }, 'aprobada', { email, nombre: userName });

    try { await publishEvent('purchases:global', 'po.changed', { id: input.id, action: 'approved', senderEmail: email, timestamp: new Date().toISOString() }); } catch { /* silent */ }
    return { success: true };
  },
});
