import { z } from 'zod';
import { createEndpoint, pool, ZiteError } from '../../server/compat';
import { TIPOS_ACTIVIDAD } from '../lib/dinamicas/tipos';
import { normalizarConfig, normalizarTitulo } from '../lib/dinamicas/validar';
import { actividadPorId, canonico } from '../serverUtils/dinamicas/datos';

/**
 * Crea una actividad al final de la dinámica, o cambia una que ya existe. Una actividad con respuestas ya no puede cambiar de tipo ni de opciones (las respuestas
 * apuntan a ellas): solo su título. Para otra versión se duplica o se borra y se crea de nuevo.
 */
export default createEndpoint({
  authenticated: true,
  description: 'Crea o edita una actividad de una dinámica (calificar, ordenar o elegir)',
  inputSchema: z.object({
    sesionId: z.string().uuid(),
    id: z.string().uuid().optional(),
    tipo: z.enum(TIPOS_ACTIVIDAD),
    titulo: z.string(),
    config: z.any(),
  }),
  outputSchema: z.object({ id: z.string() }),
  execute: async ({ input }) => {
    const titulo = normalizarTitulo(input.titulo);
    if (titulo.ok === false) throw new ZiteError({ code: 'BAD_REQUEST', message: titulo.motivo });
    const config = normalizarConfig(input.tipo, input.config);
    if (config.ok === false) throw new ZiteError({ code: 'BAD_REQUEST', message: config.motivo });
    const sesion = (await pool.query(`select id from dinamicas_sesiones where id = $1`, [input.sesionId])).rows[0];
    if (!sesion) throw new ZiteError({ code: 'NOT_FOUND', message: 'La dinámica no existe.' });

    if (input.id) {
      const actual = await actividadPorId(input.id);
      if (!actual || actual.sesion_id !== input.sesionId) throw new ZiteError({ code: 'NOT_FOUND', message: 'La actividad no existe.' });
      const respuestas = Number((await pool.query(`select count(*) as n from dinamicas_respuestas where actividad_id = $1`, [input.id])).rows[0].n);
      if (respuestas > 0 && (actual.tipo !== input.tipo || canonico(actual.config) !== canonico(config.valor))) {
        throw new ZiteError({ code: 'BAD_REQUEST', message: 'Esta actividad ya tiene respuestas: solo se puede cambiar el título. Para cambiar las opciones, crea otra.' });
      }
      await pool.query(`update dinamicas_actividades set titulo = $2, tipo = $3, config = $4::jsonb where id = $1`, [input.id, titulo.valor, input.tipo, JSON.stringify(config.valor)]);
      return { id: input.id };
    }

    const r = await pool.query(
      `insert into dinamicas_actividades (sesion_id, orden, tipo, titulo, config)
       values ($1, (select coalesce(max(orden), 0) + 1 from dinamicas_actividades where sesion_id = $1), $2, $3, $4::jsonb) returning id`,
      [input.sesionId, input.tipo, titulo.valor, JSON.stringify(config.valor)],
    );
    return { id: r.rows[0].id as string };
  },
});
