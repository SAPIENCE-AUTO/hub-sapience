import { z } from 'zod';
import { createEndpoint, pool } from '../../server/compat';

/** Todo lo que contestó UNA persona, actividad por actividad, en el orden de la dinámica (las que no contestó salen sin `valor`). */
export default createEndpoint({
  authenticated: true,
  description: 'Todas las respuestas de una persona en una dinámica',
  inputSchema: z.object({ participanteId: z.string().uuid() }),
  outputSchema: z.object({
    found: z.boolean(),
    persona: z.object({ id: z.string(), alias: z.string(), entro: z.string(), dinamica: z.string() }).optional(),
    actividades: z.array(z.object({
      id: z.string(),
      orden: z.number(),
      tipo: z.string(),
      titulo: z.string(),
      estado: z.string(),
      config: z.any(),
      valor: z.any().optional(),
    })).optional(),
  }),
  execute: async ({ input }) => {
    const p = (await pool.query(
      `select p.id, p.alias, p.created_at, p.sesion_id, s.nombre from dinamicas_participantes p join dinamicas_sesiones s on s.id = p.sesion_id where p.id = $1`,
      [input.participanteId],
    )).rows[0];
    if (!p) return { found: false };
    const r = await pool.query(
      `select a.id, a.orden, a.tipo, a.titulo, a.estado, a.config, r.valor
         from dinamicas_actividades a
         left join dinamicas_respuestas r on r.actividad_id = a.id and r.participante_id = $1
        where a.sesion_id = $2
        order by a.orden`,
      [input.participanteId, p.sesion_id],
    );
    return {
      found: true,
      persona: { id: p.id as string, alias: p.alias as string, entro: new Date(p.created_at).toISOString(), dinamica: p.nombre as string },
      actividades: r.rows.map((a) => ({
        id: a.id as string, orden: Number(a.orden), tipo: a.tipo as string, titulo: a.titulo as string, estado: a.estado as string, config: a.config, valor: a.valor ?? undefined,
      })),
    };
  },
});
