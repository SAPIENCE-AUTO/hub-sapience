import { z } from 'zod';
import { createEndpoint, pool } from '../../server/compat';

/** Borrado permanente: el candado de «escribe BORRAR» vive en la pantalla. `on delete cascade` se lleva actividades, participantes y respuestas. */
export default createEndpoint({
  authenticated: true,
  description: 'Elimina permanentemente una dinámica y todo lo que contiene',
  inputSchema: z.object({ id: z.string().uuid() }),
  outputSchema: z.object({ ok: z.boolean() }),
  execute: async ({ input }) => {
    await pool.query(`delete from dinamicas_sesiones where id = $1`, [input.id]);
    return { ok: true };
  },
});
