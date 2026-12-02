import { z } from 'zod';
import { createEndpoint, pool } from '../../server/compat';

export default createEndpoint({
  authenticated: true,
  description: 'Borra una actividad de una dinámica y sus respuestas',
  inputSchema: z.object({ id: z.string().uuid() }),
  outputSchema: z.object({ ok: z.boolean() }),
  execute: async ({ input }) => {
    await pool.query(`delete from dinamicas_actividades where id = $1`, [input.id]);
    return { ok: true };
  },
});
