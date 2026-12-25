import { z } from 'zod';
import { createEndpoint, ZiteError, PurchaseOrders, PoAuditLog } from '../../server/compat';
import { publishEvent } from '../lib/ably';
import { graphFetch, graphMailboxBase } from '../../server/microsoft/graph';
import { estaAprobada, puedeActuarSobreOdc } from '../lib/compras/odcReglas';

export default createEndpoint({
  authenticated: true,
  description: 'Send a purchase order to a supplier via Outlook (Microsoft Graph API)',
  inputSchema: z.object({
    poId: z.string(),
    recipientEmail: z.string(),
    subject: z.string(),
    body: z.string(),
  }),
  outputSchema: z.object({ success: z.boolean(), message: z.string() }),
  execute: async ({ input, context }) => {
    const po = await PurchaseOrders.findOne({ id: input.poId, fields: ['poNumber', 'pdfBase64', 'status', 'createdBy', 'category'] });
    if (!po) throw new ZiteError({ code: 'NOT_FOUND', message: 'OC no encontrada' });

    // E5: el correo sale del buzón de compras de Sapience; antes cualquiera con sesión podía mandarlo,
    // de cualquier ODC y a cualquier dirección. Ahora: solo una ODC aprobada, y solo quien puede actuar sobre ella.
    const user = context.user!;
    const areas = Array.isArray(user.costCenters) ? (user.costCenters as string[]) : [];
    if (!puedeActuarSobreOdc({ nivel: user.purchaseLevel ?? 'Creador', esCreador: po.createdBy === user.email, categoria: po.category, areasDelUsuario: areas })) {
      throw new ZiteError({ code: 'FORBIDDEN', message: 'No tienes permiso para mandar esta ODC al proveedor.' });
    }
    if (!estaAprobada(po.status)) {
      throw new ZiteError({ code: 'BAD_REQUEST', message: 'Solo se le manda al proveedor una ODC aprobada.' });
    }
    const destinatario = input.recipientEmail.trim();
    if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(destinatario)) {
      throw new ZiteError({ code: 'BAD_REQUEST', message: 'Escribe un solo correo válido del proveedor.' });
    }

    // Build email attachments from stored pdfBase64 field
    const attachments: unknown[] = [];

    if (po.pdfBase64) {
      console.log('pdfBase64 found on PO, length:', po.pdfBase64.length);
      attachments.push({
        '@odata.type': '#microsoft.graph.fileAttachment',
        name: `OC-${po.poNumber}.pdf`,
        contentType: 'application/pdf',
        contentBytes: po.pdfBase64,
      });
    } else {
      console.log('No pdfBase64 stored on this PO — sending without attachment');
    }

    const sendAsEmail = process.env.ZITE_OUTLOOK_SEND_AS_EMAIL?.trim() || undefined;

    const mailPayload = {
      message: {
        subject: input.subject,
        body: {
          // input.body ya viene armado como HTML completo por
          // preparePoEmail.ts (server/templates/correo-orden-compra.html) —
          // antes se re-escapaba aquí como si fuera texto plano, lo que
          // convertía las etiquetas HTML en texto visible en vez de
          // renderizarlas.
          contentType: 'HTML',
          content: input.body,
        },
        toRecipients: [{ emailAddress: { address: destinatario } }],
        ...(sendAsEmail ? { from: { emailAddress: { address: sendAsEmail } } } : {}),
        ...(attachments.length > 0 ? { attachments } : {}),
      },
      saveToSentItems: true,
    };

    const graphResp = await graphFetch(`${graphMailboxBase()}/sendMail`, {
      method: 'POST',
      body: JSON.stringify(mailPayload),
    });

    if (!graphResp.ok) {
      const errText = await graphResp.text().catch(() => '');
      throw new ZiteError({
        code: 'INTERNAL_ERROR',
        message: `Error al enviar por Outlook (${graphResp.status}): ${errText.slice(0, 300)}`,
      });
    }

    // Update PO record
    await PurchaseOrders.update({
      id: input.poId,
      record: {
        emailSentAt: new Date().toISOString(),
        emailSentTo: destinatario,
      },
    });

    // Audit log entry
    const userName = [context.user!.firstName, context.user!.lastName].filter(Boolean).join(' ') || context.user!.email;
    await PoAuditLog.create({
      record: {
        timestamp: new Date().toISOString(),
        purchaseOrder: input.poId,
        action: 'Email enviado',
        userEmail: context.user!.email,
        userName,
        poNumber: String(po.poNumber ?? ''),
        comments: `Email enviado a ${destinatario}`,
      },
    });

    const pdfAttached = attachments.length > 0;
    try { await publishEvent('purchases:global', 'po.changed', { id: input.poId, action: 'email_sent', senderEmail: context.user!.email, timestamp: new Date().toISOString() }); } catch { /* silent */ }
    return {
      success: true,
      message: `OC enviada correctamente a ${destinatario}${pdfAttached ? ' con PDF adjunto' : ' (sin PDF adjunto — regenera el PDF primero)'}`,
    };
  },
});
