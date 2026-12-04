import { z } from 'zod';
import { createEndpoint, pool } from '../../server/compat';
import { actividadPorId } from '../serverUtils/dinamicas/datos';

/**
 * Lo que contestó cada persona en UNA actividad, una por renglón, en el orden en que entraron. Salen también las que entraron y todavía no contestan (sin `valor`). El valor viene
 * tal como se guardó (ids); la pantalla le pone el texto con la configuración, que viaja en la misma respuesta.
 */
export default createEndpoint({
  authenticated: true,
  description: 'Lo que contestó cada persona en una actividad, para ver las respuestas persona por persona',
  inputSchema: z.object({ actividadId: z.string().uuid() }),
  outputSchema: z.object({
    found: z.boolean(),
    actividad: z.object({ id: z.string(), orden: z.number(), tipo: z.string(), titulo: z.string(), estado: z.string(), config: z.any() }).optional(),
    personas: z.array(z.object({
      id: z.string(),
      alias: z.string(),
      entro: z.string(),
      contesto: z.boolean(),
      valor: z.any().optional(),
      contestoEn: z.string().optional(),
    })).optional(),
  }),
  execute: async ({ input }) => {
    const a = await actividadPorId(input.actividadId);
    if (!a) return { found: false };
    const r = await pool.query(
      `select p.id, p.alias, p.created_at as entro, r.valor, r.updated_at as contesto_en
         from dinamicas_participantes p
         left join dinamicas_respuestas r on r.participante_id = p.id and r.actividad_id = $2
        where p.sesion_id = $1
        order by p.created_at, p.alias, p.id`,
      [a.sesion_id, a.id],
    );
    return {
      found: true,
      actividad: { id: a.id, orden: Number(a.orden), tipo: a.tipo, titulo: a.titulo, estado: a.estado, config: a.config },
      personas: r.rows.map((x) => ({
        id: x.id as string,
        alias: x.alias as string,
        entro: new Date(x.entro).toISOString(),
        contesto: x.contesto_en !== null && x.contesto_en !== undefined,
        valor: x.valor ?? undefined,
        contestoEn: x.contesto_en ? new Date(x.contesto_en).toISOString() : undefined,
      })),
    };
  },
});
