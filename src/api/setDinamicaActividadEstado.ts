import { z } from 'zod';
import { createEndpoint, pool, ZiteError } from '../../server/compat';
import { actividadPorId } from '../serverUtils/dinamicas/datos';

/**
 * Abre o cierra una actividad. Solo hay una abierta a la vez: abrir una cierra la que estuviera abierta (en una sola instrucción, así quien participa nunca ve «ninguna»
 * entre las dos) y pone la dinámica «en vivo». Una actividad cerrada se puede volver a abrir: sus respuestas se conservan y se pueden cambiar mientras esté abierta.
 */
export default createEndpoint({
  authenticated: true,
  description: 'Abre o cierra una actividad de una dinámica',
  inputSchema: z.object({ id: z.string().uuid(), estado: z.enum(['pendiente', 'abierta', 'cerrada']) }),
  outputSchema: z.object({ ok: z.boolean() }),
  execute: async ({ input }) => {
    const act = await actividadPorId(input.id);
    if (!act) throw new ZiteError({ code: 'NOT_FOUND', message: 'La actividad no existe.' });
    if (input.estado === 'abierta') {
      await pool.query(
        `update dinamicas_actividades
            set estado = case when id = $2 then 'abierta' else 'cerrada' end
          where sesion_id = $1 and (id = $2 or estado = 'abierta')`,
        [act.sesion_id, input.id],
      );
      await pool.query(`update dinamicas_sesiones set estado = 'en_vivo' where id = $1 and estado <> 'en_vivo'`, [act.sesion_id]);
    } else {
      await pool.query(`update dinamicas_actividades set estado = $2 where id = $1`, [input.id, input.estado]);
    }
    return { ok: true };
  },
});
