import { z } from 'zod';
import { createEndpoint, pool } from '../../server/compat';

/** Público: la entrada de quien participa. Idempotente por `(sesión, aparato)`: recargar la página o volver a abrir el link nunca crea una persona de más. */
export default createEndpoint({
  authenticated: false,
  description: 'Una persona entra a una dinámica con su alias y el identificador de su aparato',
  inputSchema: z.object({
    codigo: z.string().min(1).max(60),
    alias: z.string().trim().min(1).max(40),
    deviceToken: z.string().min(8).max(100),
  }),
  outputSchema: z.object({
    found: z.boolean(),
    participanteId: z.string().optional(),
    nombre: z.string().optional(),
    estadoSesion: z.string().optional(),
  }),
  execute: async ({ input }) => {
    const sesion = (await pool.query(`select id, nombre, estado from dinamicas_sesiones where codigo = $1`, [input.codigo])).rows[0];
    if (!sesion) return { found: false };
    const p = await pool.query(
      `insert into dinamicas_participantes (sesion_id, alias, device_token) values ($1, $2, $3)
       on conflict (sesion_id, device_token) do update set alias = excluded.alias returning id`,
      [sesion.id, input.alias, input.deviceToken],
    );
    return { found: true, participanteId: p.rows[0].id as string, nombre: sesion.nombre as string, estadoSesion: sesion.estado as string };
  },
});
