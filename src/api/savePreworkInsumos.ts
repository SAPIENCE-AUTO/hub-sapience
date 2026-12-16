import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { cambiarInsumosPrework, insumosParaNavegador } from '../serverUtils/prework/insumos';

/**
 * Los insumos de «Armar con IA» de un estudio de Prework: el texto del equipo (el brief), las reuniones de Notetaker y los
 * archivos (uno por llamada, en base64: PDF, PowerPoint, Word, Excel o imagen). Como en Filtros y en la Muestra.
 */
export default createEndpoint({
  authenticated: true,
  description: 'Suma o quita insumos de «Armar con IA» de un estudio de Prework',
  inputSchema: z.object({
    estudioId: z.string(),
    notas: z.string().max(100_000).optional(),
    reuniones: z.array(z.object({ id: z.string(), titulo: z.string(), fecha: z.string().optional() })).optional(),
    archivo: z.object({ nombre: z.string(), mime: z.string(), base64: z.string() }).optional(),
    quitarArchivo: z.string().optional(),
  }),
  outputSchema: z.object({ insumos: z.any() }),
  execute: async ({ input, context }) => {
    const { estudioId, ...cambio } = input;
    return { insumos: insumosParaNavegador(await cambiarInsumosPrework(estudioId, cambio, context.user?.email ?? '')) };
  },
});
