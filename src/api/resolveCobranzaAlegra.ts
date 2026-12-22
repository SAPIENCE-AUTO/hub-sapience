import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { exigirAccesoCobranza } from '../serverUtils/cobranza/facturas';
import { resolverRevisionAlegra } from '../serverUtils/cobranza/alegra/sincronizar';

// Resolver una factura de Alegra que quedó «Para revisar»: ponerla en un deal (la crea en Cobranza), marcar que no va en Cobranza (ya no vuelve a salir),
// cancelar aquí la que Alegra anuló, o dejarla como está. Ver docs/cobranza.md, «Alegra».
export default createEndpoint({
  authenticated: true,
  description: 'Cobranza: resuelve una factura de Alegra por revisar (asignarla a un deal, no va en Cobranza, cancelarla aquí o dejarla como está)',
  inputSchema: z.object({
    alegraId: z.string().min(1),
    accion: z.enum(['asignar', 'ignorar', 'cancelar', 'dejar']),
    /** Con «asignar»: el deal donde va. */
    dealId: z.string().optional(),
    /** Con «asignar» a un deal en otra moneda que la factura: su valor sin IVA en la del deal. */
    valorEnDeal: z.number().optional(),
  }),
  outputSchema: z.object({
    /** Lo que pasó, en una frase. */
    texto: z.string(),
    /** Con «asignar»: la factura creada en Cobranza. */
    collectionProcessId: z.string().optional(),
  }),
  execute: async ({ input, context }) => {
    exigirAccesoCobranza(context, 'No tienes permisos para registrar facturas de Cobranza');
    const nombre = [context.user!.firstName, context.user!.lastName].filter(Boolean).join(' ') || context.user!.email;
    return resolverRevisionAlegra(input, { email: context.user!.email, nombre });
  },
});
