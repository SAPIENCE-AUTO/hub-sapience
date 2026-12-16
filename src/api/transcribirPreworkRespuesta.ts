import { z } from 'zod';
import { createEndpoint, ZiteError, pool } from '../../server/compat';
import { depsTranscribir, transcribirEntrega } from '../serverUtils/prework/transcribir';

// El botón «Transcribir» del panel: lo que no se transcribió solo al entregar (o falló) se vuelve a intentar aquí.
export default createEndpoint({
  authenticated: true,
  description: 'Transcribe las notas de voz y videos de una entrega de Prework',
  inputSchema: z.object({ respuestaId: z.string() }),
  outputSchema: z.object({ transcripcion: z.string(), transcritos: z.number(), /** Grabaciones que resultaron sin voz (quedan marcadas, no se reintentan). */ sinVoz: z.number() }),
  execute: async ({ input }) => {
    const { rows } = await pool.query(`select 1 from prework_respuestas where id = $1`, [input.respuestaId]);
    if (!rows[0]) throw new ZiteError({ code: 'NOT_FOUND', message: 'Respuesta no encontrada' });
    if (!depsTranscribir.activo()) throw new ZiteError({ code: 'BAD_REQUEST', message: 'No está configurada la transcripción en el servidor (falta la llave de OpenAI).' });
    const r = await transcribirEntrega(input.respuestaId);
    if (r.transcritos === 0 && r.sinVoz === 0 && !r.transcripcion) throw new ZiteError({ code: 'BAD_REQUEST', message: 'Esta entrega no tiene nota de voz ni video que transcribir.' });
    return r;
  },
});
