import { z } from 'zod';
import { createEndpoint, ZiteError, pool } from '../../server/compat';
import { conLatido } from '../serverUtils/formularios/claude';
import { cuotaIA } from '../serverUtils/guias/acceso';
import { AnalisisEstudioZ, analizarEstudio, contenidoSeguro, type EntregaParaIA } from '../serverUtils/prework/analisis';
import { filaAMision, type FilaMision } from '../serverUtils/prework/misiones';
import type { ArchivoGuardado } from '../serverUtils/prework/transcribir';

/**
 * Análisis con IA de todas las entregas de un estudio (las 300 más recientes), con sus fotos hasta el tope de analisis.ts y lo
 * que no se puede leer dicho en claro. En streaming, porque con fotos tarda: la sección Análisis muestra el avance y un
 * «Detener». El resultado se guarda en el estudio (prework_estudios.analisis, add-prework-v5.ts) con la fecha y cuántas entregas
 * leyó, para verlo al volver y saber si hay entregas nuevas desde entonces; si esas columnas faltan, se contesta igual y se avisa
 * en el registro.
 */
export default createEndpoint({
  authenticated: true,
  streaming: true,
  description: 'Analiza con IA todas las entregas de un estudio de Prework (fotos incluidas), en streaming',
  inputSchema: z.object({ estudioId: z.string() }),
  outputSchema: AnalisisEstudioZ.extend({ analizadoAt: z.string().optional(), entregasAnalizadas: z.number().optional() }),
  execute: async ({ input, context, stream }) => {
    const { rows: est } = await pool.query<{ nombre: string; proyecto: string | null }>(
      `select e.nombre, coalesce(pr.full_name, pr.project_code) as proyecto
       from prework_estudios e left join projects pr on pr.id = e.proyecto_id where e.id = $1`,
      [input.estudioId],
    );
    if (!est[0]) throw new ZiteError({ code: 'NOT_FOUND', message: 'Estudio no encontrado' });
    const { rows } = await pool.query<{ mision: FilaMision; participante_nombre: string; contenido: unknown; archivos: unknown; entregada_at: Date | string | null }>(
      `select row_to_json(m) as mision, p.nombre as participante_nombre, r.contenido, r.archivos, r.entregada_at
       from prework_respuestas r
       join prework_misiones m on m.id = r.mision_id
       join prework_participantes p on p.id = r.prework_participante_id
       where r.prework_estudio_id = $1
       order by r.entregada_at desc nulls last
       limit 300`,
      [input.estudioId],
    );
    if (rows.length === 0) throw new ZiteError({ code: 'BAD_REQUEST', message: 'No hay entregas todavía.' });
    cuotaIA(context);
    const entregas: EntregaParaIA[] = rows.map((r) => ({
      mision: filaAMision(r.mision),
      contenido: contenidoSeguro(r.contenido),
      archivos: Array.isArray(r.archivos) ? (r.archivos as ArchivoGuardado[]) : [],
      participanteNombre: r.participante_nombre,
      entregadaAt: r.entregada_at,
    }));
    const analisis = await conLatido(stream, 'Leyendo las entregas y mirando las fotos…', () =>
      analizarEstudio({ estudioNombre: est[0].nombre, proyectoNombre: est[0].proyecto ?? 'el proyecto', entregas, signal: stream?.signal }));
    const analizadoAt = new Date();
    try {
      await pool.query(`update prework_estudios set analisis = $2, analisis_at = $3, analisis_entregas = $4 where id = $1`, [input.estudioId, JSON.stringify(analisis), analizadoAt, rows.length]);
    } catch (err) {
      console.warn('[prework] el análisis del estudio no se pudo guardar (¿falta correr server/scripts/add-prework-v5.ts?)', { estudioId: input.estudioId, error: (err as Error).message });
      return analisis;
    }
    return { ...analisis, analizadoAt: analizadoAt.toISOString(), entregasAnalizadas: rows.length };
  },
});
