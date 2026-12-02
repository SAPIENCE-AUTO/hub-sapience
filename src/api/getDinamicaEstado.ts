import { z } from 'zod';
import { createEndpoint, pool } from '../../server/compat';

/**
 * Público: lo que ve el celular cada pocos segundos. La actividad abierta (si hay una) con su configuración, y lo que esta persona ya contestó en ella. Nunca trae lo que
 * contestaron las demás.
 */
export default createEndpoint({
  authenticated: false,
  description: 'Estado público de una dinámica: la actividad abierta y la respuesta de esta persona',
  inputSchema: z.object({ codigo: z.string().min(1).max(60), participanteId: z.string().uuid().optional() }),
  outputSchema: z.object({
    found: z.boolean(),
    nombre: z.string().optional(),
    estadoSesion: z.string().optional(),
    actividad: z.object({ id: z.string(), orden: z.number(), total: z.number(), tipo: z.string(), titulo: z.string(), config: z.any() }).nullable().optional(),
    miRespuesta: z.any().optional(),
  }),
  execute: async ({ input }) => {
    const sesion = (await pool.query(`select id, nombre, estado from dinamicas_sesiones where codigo = $1`, [input.codigo])).rows[0];
    if (!sesion) return { found: false };
    const a = (await pool.query(
      `select a.id, a.orden, a.tipo, a.titulo, a.config, (select count(*) from dinamicas_actividades x where x.sesion_id = a.sesion_id) as total
         from dinamicas_actividades a where a.sesion_id = $1 and a.estado = 'abierta' order by a.orden limit 1`,
      [sesion.id],
    )).rows[0];
    let miRespuesta: unknown = undefined;
    if (a && input.participanteId) {
      const r = (await pool.query(`select valor from dinamicas_respuestas where actividad_id = $1 and participante_id = $2`, [a.id, input.participanteId])).rows[0];
      miRespuesta = r?.valor ?? undefined;
    }
    return {
      found: true,
      nombre: sesion.nombre as string,
      estadoSesion: sesion.estado as string,
      actividad: a ? { id: a.id as string, orden: Number(a.orden), total: Number(a.total), tipo: a.tipo as string, titulo: a.titulo as string, config: a.config } : null,
      ...(miRespuesta !== undefined ? { miRespuesta } : {}),
    };
  },
});
