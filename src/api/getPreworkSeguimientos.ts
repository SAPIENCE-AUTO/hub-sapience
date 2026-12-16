import { z } from 'zod';
import { createEndpoint, pool } from '../../server/compat';

const seguimientoSchema = z.object({
  id: z.string(),
  participanteId: z.string(),
  misionId: z.string().optional(),
  misionTitulo: z.string().optional(),
  mensaje: z.string(),
  leido: z.boolean(),
  respuestaParticipante: z.string().optional(),
  /** Cuándo contestó (si contestó). */
  respondidoAt: z.string().optional(),
  createdAt: z.string(),
});

const iso = (v: Date | string) => (v instanceof Date ? v.toISOString() : String(v));

/**
 * Los follow-ups del equipo en un estudio: de una persona (su ficha y el detalle de una entrega) o de todas (la línea de cada
 * fila en Seguimiento). Con `leido` y la respuesta de la persona, para saber si lo vio y qué contestó.
 */
export default createEndpoint({
  authenticated: true,
  description: 'Lista los follow-ups enviados en un estudio de Prework, de una persona o de todas',
  inputSchema: z.object({ estudioId: z.string(), participanteId: z.string().optional() }),
  outputSchema: z.object({ seguimientos: z.array(seguimientoSchema) }),
  execute: async ({ input }) => {
    const { rows } = await pool.query<{
      id: string; participante_id: string; mision_id: string | null; mision_titulo: string | null; mensaje: string;
      leido: boolean; respuesta_participante: string | null; created_at: Date | string; updated_at: Date | string;
    }>(
      `select s.id, s.prework_participante_id as participante_id, s.mision_id, m.titulo as mision_titulo, s.mensaje, s.leido,
              s.respuesta_participante, s.created_at, s.updated_at
         from prework_seguimientos s
         left join prework_misiones m on m.id = s.mision_id
        where s.prework_estudio_id = $1 and ($2::uuid is null or s.prework_participante_id = $2::uuid)
        order by s.created_at desc`,
      [input.estudioId, input.participanteId ?? null],
    );

    return {
      seguimientos: rows.map((s) => ({
        id: s.id,
        participanteId: s.participante_id,
        misionId: s.mision_id ?? undefined,
        misionTitulo: s.mision_titulo ?? undefined,
        mensaje: s.mensaje,
        leido: s.leido,
        respuestaParticipante: s.respuesta_participante ?? undefined,
        respondidoAt: s.respuesta_participante ? iso(s.updated_at) : undefined,
        createdAt: iso(s.created_at),
      })),
    };
  },
});
