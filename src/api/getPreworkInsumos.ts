import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { insumosDelEstudio, insumosParaNavegador, reunionesDelEstudio } from '../serverUtils/prework/insumos';

/** Lo que lee «Armar con IA» de un estudio de Prework: sus insumos guardados y las reuniones de Notetaker que se pueden elegir. */
export default createEndpoint({
  authenticated: true,
  description: 'Insumos de «Armar con IA» de un estudio de Prework y las reuniones de Notetaker disponibles',
  inputSchema: z.object({ estudioId: z.string() }),
  outputSchema: z.object({
    insumos: z.any(),
    reuniones: z.array(z.object({ id: z.string(), titulo: z.string(), fecha: z.string().optional(), tipo: z.string().optional() })),
  }),
  execute: async ({ input }) => {
    const [insumos, reuniones] = await Promise.all([insumosDelEstudio(input.estudioId), reunionesDelEstudio(input.estudioId)]);
    return { insumos: insumosParaNavegador(insumos), reuniones };
  },
});
