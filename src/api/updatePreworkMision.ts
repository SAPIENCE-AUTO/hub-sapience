import { z } from 'zod';
import { createEndpoint, ZiteError } from '../../server/compat';
import { publishEvent } from '../lib/ably';
import { EntradaMisionZ, actualizarMision, misionPorId, revisarEntrada } from '../serverUtils/prework/misiones';

// Guarda la misión completa (el panel manda todo, no parches): así los pasos y la programación quedan siempre consistentes.
export default createEndpoint({
  authenticated: true,
  description: 'Actualiza una misión de Prework (título, pasos, estímulo, programación, estado)',
  inputSchema: z.object({ id: z.string(), mision: EntradaMisionZ }),
  outputSchema: z.object({ success: z.boolean() }),
  execute: async ({ input }) => {
    const antes = await misionPorId(input.id);
    if (!antes) throw new ZiteError({ code: 'NOT_FOUND', message: 'Misión no encontrada' });
    const falla = revisarEntrada(input.mision);
    if (falla) throw new ZiteError({ code: 'BAD_REQUEST', message: falla });

    await actualizarMision(input.id, input.mision);
    if (input.mision.estado === 'publicada' && antes.estado !== 'publicada') {
      publishEvent(`prework:estudio:${antes.estudioId}`, 'mision.created', { misionId: input.id }).catch(() => {});
    }
    return { success: true };
  },
});
