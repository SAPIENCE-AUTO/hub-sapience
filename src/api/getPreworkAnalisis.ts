import { z } from 'zod';
import { createEndpoint, ZiteError, pool } from '../../server/compat';
import { AnalisisEstudioZ } from '../serverUtils/prework/analisis';

/** El análisis del estudio guardado (lo que contestó analizarPreworkEstudio la última vez), cuándo se hizo, cuántas entregas leyó y cuántas hay ahora. */
export default createEndpoint({
  authenticated: true,
  description: 'El análisis con IA guardado de un estudio de Prework, con su fecha y cuántas entregas había',
  inputSchema: z.object({ estudioId: z.string() }),
  outputSchema: z.object({
    analisis: AnalisisEstudioZ.optional(),
    analizadoAt: z.string().optional(),
    entregasAnalizadas: z.number().optional(),
    entregasAhora: z.number(),
  }),
  execute: async ({ input }) => {
    let rows: { analisis: unknown; analisis_at: Date | string | null; analisis_entregas: number | null; ahora: number | string }[];
    try {
      ({ rows } = await pool.query(
        `select e.analisis, e.analisis_at, e.analisis_entregas,
                (select count(*) from prework_respuestas r where r.prework_estudio_id = e.id) as ahora
         from prework_estudios e where e.id = $1`,
        [input.estudioId],
      ));
    } catch (err) {
      if ((err as { code?: string }).code === '42703') throw new ZiteError({ code: 'BAD_REQUEST', message: 'Falta correr server/scripts/add-prework-v5.ts en la base: el análisis guardado todavía no tiene dónde vivir.' });
      throw err;
    }
    if (!rows[0]) throw new ZiteError({ code: 'NOT_FOUND', message: 'Estudio no encontrado' });
    const r = rows[0];
    const leido = r.analisis ? AnalisisEstudioZ.safeParse(r.analisis) : null;
    return {
      analisis: leido?.success ? leido.data : undefined,
      analizadoAt: r.analisis_at ? (r.analisis_at instanceof Date ? r.analisis_at.toISOString() : String(r.analisis_at)) : undefined,
      entregasAnalizadas: r.analisis_entregas ?? undefined,
      entregasAhora: Number(r.ahora ?? 0),
    };
  },
});
