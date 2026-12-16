import { z } from 'zod';
import { createEndpoint, ZiteError, pool } from '../../server/compat';
import { cuotaIA } from '../serverUtils/guias/acceso';
import { AnalisisEntregaZ, MODELO_ANALISIS, analizarEntrega, contenidoSeguro } from '../serverUtils/prework/analisis';
import { filaAMision, type FilaMision } from '../serverUtils/prework/misiones';
import type { ArchivoGuardado } from '../serverUtils/prework/transcribir';

/**
 * Análisis con IA de una entrega: la IA ve las fotos (reducidas) y lee las transcripciones y los textos paso por paso, con lo
 * que no se puede leer dicho en claro (foto casi negra, nota sin sonido). Se guarda en analisis_ai. El estado de la entrega
 * ya no cambia (antes se marcaba «revisada» sola; revisar es del equipo, no de la IA).
 */
export default createEndpoint({
  authenticated: true,
  description: 'Analiza una entrega de Prework con IA (fotos incluidas) y guarda el resultado',
  inputSchema: z.object({ respuestaId: z.string() }),
  outputSchema: AnalisisEntregaZ,
  execute: async ({ input, context }) => {
    const { rows } = await pool.query<{ contenido: unknown; archivos: unknown; mision: FilaMision; participante_nombre: string; entregada_at: Date | string | null }>(
      `select r.contenido, r.archivos, row_to_json(m) as mision, p.nombre as participante_nombre, r.entregada_at
       from prework_respuestas r
       join prework_misiones m on m.id = r.mision_id
       join prework_participantes p on p.id = r.prework_participante_id
       where r.id = $1`,
      [input.respuestaId],
    );
    const fila = rows[0];
    if (!fila) throw new ZiteError({ code: 'NOT_FOUND', message: 'Respuesta no encontrada' });
    cuotaIA(context);
    const analisis = await analizarEntrega({
      mision: filaAMision(fila.mision),
      contenido: contenidoSeguro(fila.contenido),
      archivos: Array.isArray(fila.archivos) ? (fila.archivos as ArchivoGuardado[]) : [],
      participanteNombre: fila.participante_nombre,
      entregadaAt: fila.entregada_at,
    });
    await pool.query(
      `update prework_respuestas set analisis_ai = $1, updated_at = now() where id = $2`,
      [JSON.stringify({ ...analisis, generadoAt: new Date().toISOString(), modelo: MODELO_ANALISIS }), input.respuestaId],
    );
    return analisis;
  },
});
