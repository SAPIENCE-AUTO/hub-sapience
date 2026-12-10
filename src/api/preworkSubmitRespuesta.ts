import { z } from 'zod';
import { createEndpoint, ZiteError, pool } from '../../server/compat';
import { verifySessionToken } from '../../server/preworkAuth';
import { fechaHoyMexico } from '../../server/preworkDate';
import { publishEvent } from '../lib/ably';
import { ContenidoEntregaZ, archivosDeEntrega, validarEntrega } from '../lib/prework/tipos';
import { misionAbiertaPara } from '../serverUtils/prework/misiones';
import { esRutaDe } from '../serverUtils/prework/storage';
import { transcribirEnSegundoPlano } from '../serverUtils/prework/transcribir';

/**
 * La entrega de una misión: la respuesta de cada paso, validada con las mismas reglas que el celular (validarEntrega), y los
 * archivos solo de la carpeta de esta persona en el bucket privado. Una misión que no «permite varias» se entrega una sola vez.
 */
export default createEndpoint({
  authenticated: false,
  description: 'El participante entrega una misión de Prework (la respuesta de cada paso)',
  inputSchema: z.object({ token: z.string(), misionId: z.string(), contenido: ContenidoEntregaZ }),
  outputSchema: z.object({ success: z.boolean(), id: z.string() }),
  execute: async ({ input }) => {
    const session = verifySessionToken(input.token);
    if (!session) throw new ZiteError({ code: 'UNAUTHORIZED', message: 'Sesión inválida o expirada.' });

    const mision = await misionAbiertaPara(input.misionId, session.participanteId, fechaHoyMexico());
    if (!mision) throw new ZiteError({ code: 'NOT_FOUND', message: 'Esta actividad no está disponible.' });
    if (mision.pasos.length === 0) throw new ZiteError({ code: 'BAD_REQUEST', message: 'Esta actividad todavía no tiene pasos.' });
    if (!mision.permiteVarias && mision.entregas > 0) throw new ZiteError({ code: 'CONFLICT', message: 'Ya entregaste esta actividad.' });

    const v = validarEntrega(mision, input.contenido);
    // El celular ya revisó con las mismas reglas (validarEntrega), así que aquí basta el primer error en palabras.
    if (!v.ok) throw new ZiteError({ code: 'BAD_REQUEST', message: Object.values(v.errores)[0] ?? 'Falta contestar algo' });

    const archivos = archivosDeEntrega(mision, v.contenido);
    if (archivos.some((a) => !esRutaDe(session.participanteId, a.ruta))) {
      throw new ZiteError({ code: 'BAD_REQUEST', message: 'Uno de los archivos no es de esta persona.' });
    }

    const { rows } = await pool.query<{ id: string }>(
      `insert into prework_respuestas (mision_id, prework_participante_id, prework_estudio_id, contenido, archivos, estado, entregada_at)
       values ($1, $2, $3, $4, $5, 'entregada', now())
       returning id`,
      [mision.id, session.participanteId, mision.estudioId, JSON.stringify(v.contenido), JSON.stringify(archivos)],
    );
    const id = rows[0].id;

    // Ni el aviso al panel ni la transcripción detienen la respuesta al celular: la persona ya terminó.
    publishEvent(`prework:estudio:${mision.estudioId}`, 'respuesta.created', { misionId: mision.id }).catch(() => {});
    if (archivos.some((a) => a.tipo === 'audio' || a.tipo === 'video')) transcribirEnSegundoPlano(id);

    return { success: true, id };
  },
});
