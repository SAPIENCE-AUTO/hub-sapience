import { z } from 'zod';
import { createEndpoint, pool } from '../../server/compat';

/** Cambia el estado de la dinámica completa. Al cerrarla se cierra también la actividad que estuviera abierta (quien participa ve que terminó). */
export default createEndpoint({
  authenticated: true,
  description: 'Pone una dinámica en borrador, en vivo o cerrada',
  inputSchema: z.object({ id: z.string().uuid(), estado: z.enum(['borrador', 'en_vivo', 'cerrada']) }),
  outputSchema: z.object({ ok: z.boolean() }),
  execute: async ({ input }) => {
    await pool.query(`update dinamicas_sesiones set estado = $2 where id = $1`, [input.id, input.estado]);
    if (input.estado === 'cerrada') await pool.query(`update dinamicas_actividades set estado = 'cerrada' where sesion_id = $1 and estado = 'abierta'`, [input.id]);
    return { ok: true };
  },
});
