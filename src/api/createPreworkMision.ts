import { z } from 'zod';
import { createEndpoint, ZiteError, pool } from '../../server/compat';
import { publishEvent } from '../lib/ably';
import { EntradaMisionZ, crearMision, revisarEntrada } from '../serverUtils/prework/misiones';

// Una misión nueva en un estudio: título, instrucción, estímulo opcional y de 1 a 8 pasos del catálogo (src/lib/prework/tipos.ts),
// programada en fecha fija o en «Día N» desde que cada persona entra. Nace como borrador salvo que se pida publicarla.
export default createEndpoint({
  authenticated: true,
  description: 'Crea una misión con pasos dentro de un estudio de Prework',
  inputSchema: z.object({ estudioId: z.string(), mision: EntradaMisionZ }),
  outputSchema: z.object({ id: z.string() }),
  execute: async ({ input, context }) => {
    const { rows } = await pool.query<{ id: string }>(`select id from prework_estudios where id = $1`, [input.estudioId]);
    if (!rows[0]) throw new ZiteError({ code: 'NOT_FOUND', message: 'Estudio no encontrado' });
    const falla = revisarEntrada(input.mision);
    if (falla) throw new ZiteError({ code: 'BAD_REQUEST', message: falla });

    const id = await crearMision(input.estudioId, input.mision, context.user?.id ?? null);
    if (input.mision.estado === 'publicada') {
      publishEvent(`prework:estudio:${input.estudioId}`, 'mision.created', { misionId: id }).catch(() => {});
    }
    return { id };
  },
});
