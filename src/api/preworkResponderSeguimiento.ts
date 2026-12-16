import { z } from 'zod';
import { createEndpoint, ZiteError, pool } from '../../server/compat';
import { verifySessionToken } from '../../server/preworkAuth';
import { publishEvent } from '../lib/ably';

export const TOPE_RESPUESTA_FOLLOW_UP = 2000;

/**
 * El participante contesta un follow-up del equipo desde el celular (dentro de la misión, o en «Hoy» si el mensaje no era
 * sobre una misión). Una respuesta por mensaje (si vuelve a contestar, reemplaza la anterior); contestar también lo marca
 * como leído. Solo un mensaje suyo: el participante sale de la sesión. Avisa al panel del equipo (`seguimiento.respondido`).
 */
export default createEndpoint({
  authenticated: false,
  description: 'El participante con sesión en Prework contesta un follow-up del equipo',
  inputSchema: z.object({ token: z.string(), seguimientoId: z.string().uuid(), respuesta: z.string() }),
  outputSchema: z.object({ ok: z.boolean(), respondidoAt: z.string() }),
  execute: async ({ input }) => {
    const session = verifySessionToken(input.token);
    if (!session) throw new ZiteError({ code: 'UNAUTHORIZED', message: 'Sesión inválida o expirada.' });
    const texto = input.respuesta.trim();
    if (!texto) throw new ZiteError({ code: 'BAD_REQUEST', message: 'Escribe tu respuesta antes de mandarla.' });
    if (texto.length > TOPE_RESPUESTA_FOLLOW_UP) throw new ZiteError({ code: 'BAD_REQUEST', message: `Tu respuesta es muy larga: el tope son ${TOPE_RESPUESTA_FOLLOW_UP.toLocaleString('es-MX')} letras.` });

    const { rows } = await pool.query<{ prework_estudio_id: string; mision_id: string | null; updated_at: Date | string }>(
      `update prework_seguimientos
          set respuesta_participante = $3, leido = true, updated_at = now()
        where id = $1 and prework_participante_id = $2
        returning prework_estudio_id, mision_id, updated_at`,
      [input.seguimientoId, session.participanteId, texto],
    );
    const fila = rows[0];
    if (!fila) throw new ZiteError({ code: 'NOT_FOUND', message: 'Ese mensaje ya no está o no es tuyo.' });

    publishEvent(`prework:estudio:${fila.prework_estudio_id}`, 'seguimiento.respondido', {
      seguimientoId: input.seguimientoId, participanteId: session.participanteId, misionId: fila.mision_id,
    }).catch(() => {});
    return { ok: true, respondidoAt: fila.updated_at instanceof Date ? fila.updated_at.toISOString() : String(fila.updated_at) };
  },
});
