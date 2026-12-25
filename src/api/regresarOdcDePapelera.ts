// Regresa una orden de compra de la papelera, igual que estaba: mismo id, sus líneas, su bitácora y sus adjuntos (E8, 24-dic-2026).
// La regresa quien la borró, o Socios, Finanzas y quien tiene libertad total. Si otra ODC tomó su número, regresa con el
// siguiente libre y se dice. Lógica en src/serverUtils/compras/papelera.ts.
import { z } from 'zod';
import { createEndpoint, ZiteError, pool } from '../../server/compat';
import { publishEvent } from '../lib/ably';
import { enTransaccion, quienLaBorro, regresarDePapelera, veTodaLaPapelera } from '../serverUtils/compras/papelera';

export default createEndpoint({
  authenticated: true,
  description: 'Regresa una orden de compra de la papelera a la lista',
  inputSchema: z.object({ id: z.string() }),
  outputSchema: z.object({ poId: z.string(), poNumber: z.string(), numeroAnterior: z.string().nullable() }),
  execute: async ({ input, context }) => {
    const email = context.user!.email;
    const borro = await quienLaBorro(pool, input.id);
    if (borro === null) throw new ZiteError({ code: 'NOT_FOUND', message: 'Esa ODC ya no está en la papelera.' });
    if (borro.toLowerCase() !== email.toLowerCase() && !veTodaLaPapelera(context.user!.purchaseLevel, email)) {
      throw new ZiteError({ code: 'FORBIDDEN', message: 'Solo la puede regresar quien la borró, o alguien de Socios o Finanzas.' });
    }
    const nombre = [context.user!.firstName, context.user!.lastName].filter(Boolean).join(' ') || email;
    let r;
    try {
      r = await enTransaccion(pool, (db) => regresarDePapelera(db, input.id, { email, nombre }));
    } catch (e) {
      const m = (e as Error).message ?? '';
      if (m.startsWith('Esa ODC')) throw new ZiteError({ code: 'BAD_REQUEST', message: m });
      throw e;
    }
    try { await publishEvent('purchases:global', 'po.changed', { id: r.poId, action: 'created', senderEmail: email, timestamp: new Date().toISOString() }); } catch { /* silent */ }
    return r;
  },
});
