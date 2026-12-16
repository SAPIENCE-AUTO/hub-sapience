import { z } from 'zod';
import { createEndpoint, pool } from '../../server/compat';
import { PasoZ } from '../lib/prework/tipos';
import { filaAMision, type FilaMision } from '../serverUtils/prework/misiones';
import { urlsFirmadas } from '../serverUtils/prework/storage';
import type { ArchivoGuardado } from '../serverUtils/prework/transcribir';

const tagSchema = z.object({ id: z.string(), nombre: z.string(), color: z.string().optional() });

const archivoSchema = z.object({
  pasoId: z.string(),
  tipo: z.enum(['foto', 'audio', 'video']),
  ruta: z.string(),
  nombre: z.string().optional(),
  segundos: z.number().optional(),
  transcripcion: z.string().optional(),
  /** La nota de voz o el video no tenían voz (el transcriptor no oyó nada): no hay transcripción ni la va a haber. */
  sinVoz: z.boolean().optional(),
  /** La foto salió casi negra y la persona la dejó así. */
  aviso: z.enum(['oscura']).optional(),
  /** Liga firmada para verlo u oírlo (10 minutos). */
  url: z.string().optional(),
});

const respuestaSchema = z.object({
  id: z.string(),
  misionId: z.string(),
  misionTitulo: z.string(),
  /** Los pasos de la misión, para dibujar cada respuesta con su pregunta. */
  pasos: z.array(PasoZ),
  participanteId: z.string(),
  participanteNombre: z.string(),
  participanteEmail: z.string(),
  contenido: z.any(),
  archivos: z.array(archivoSchema),
  estado: z.string(),
  transcripcion: z.string().optional(),
  transcripcionGeneradaAt: z.string().optional(),
  analisisAi: z.any().optional(),
  entregadaAt: z.string().optional(),
  tags: z.array(tagSchema),
});

const iso = (v: Date | string | null) => (v instanceof Date ? v.toISOString() : v ? String(v) : undefined);

/** Las entregas de un estudio para el panel del equipo, con filtros, los pasos de su misión y ligas firmadas de los archivos. */
export default createEndpoint({
  authenticated: true,
  description: 'Lista entregas de un estudio de Prework, con filtros de misión/participante/estado/tag y ligas firmadas',
  inputSchema: z.object({
    estudioId: z.string(),
    misionId: z.string().optional(),
    participanteId: z.string().optional(),
    estado: z.enum(['pendiente', 'entregada', 'revisada']).optional(),
    tagId: z.string().optional(),
  }),
  outputSchema: z.object({ respuestas: z.array(respuestaSchema) }),
  execute: async ({ input }) => {
    const conditions = ['r.prework_estudio_id = $1'];
    const values: unknown[] = [input.estudioId];
    if (input.misionId) { values.push(input.misionId); conditions.push(`r.mision_id = $${values.length}`); }
    if (input.participanteId) { values.push(input.participanteId); conditions.push(`r.prework_participante_id = $${values.length}`); }
    if (input.estado) { values.push(input.estado); conditions.push(`r.estado = $${values.length}`); }
    if (input.tagId) {
      values.push(input.tagId);
      conditions.push(`exists (select 1 from prework_respuesta_tags rt where rt.respuesta_id = r.id and rt.tag_id = $${values.length})`);
    }

    const { rows } = await pool.query<{
      id: string; mision_id: string; mision: FilaMision;
      participante_id: string; participante_nombre: string; participante_email: string;
      contenido: unknown; archivos: unknown; estado: string; transcripcion: string | null;
      transcripcion_generada_at: Date | string | null; analisis_ai: unknown; entregada_at: Date | string | null;
    }>(
      `select r.id, r.mision_id, row_to_json(m) as mision,
              r.prework_participante_id as participante_id, p.nombre as participante_nombre, p.email as participante_email,
              r.contenido, r.archivos, r.estado, r.transcripcion, r.transcripcion_generada_at, r.analisis_ai, r.entregada_at
       from prework_respuestas r
       join prework_misiones m on m.id = r.mision_id
       join prework_participantes p on p.id = r.prework_participante_id
       where ${conditions.join(' and ')}
       order by r.entregada_at desc nulls last`,
      values,
    );
    if (rows.length === 0) return { respuestas: [] };

    const { rows: tagRows } = await pool.query<{ respuesta_id: string; id: string; nombre: string; color: string | null }>(
      `select rt.respuesta_id, t.id, t.nombre, t.color
       from prework_respuesta_tags rt join prework_tags t on t.id = rt.tag_id
       where rt.respuesta_id = any($1::uuid[])`,
      [rows.map((r) => r.id)],
    );
    const tagsPorRespuesta = new Map<string, { id: string; nombre: string; color?: string }[]>();
    for (const t of tagRows) {
      if (!tagsPorRespuesta.has(t.respuesta_id)) tagsPorRespuesta.set(t.respuesta_id, []);
      tagsPorRespuesta.get(t.respuesta_id)!.push({ id: t.id, nombre: t.nombre, color: t.color ?? undefined });
    }

    const archivosDe = (r: typeof rows[number]): ArchivoGuardado[] => (Array.isArray(r.archivos) ? r.archivos as ArchivoGuardado[] : []).filter((a) => a && typeof a.ruta === 'string');
    const urls = await urlsFirmadas(rows.flatMap((r) => archivosDe(r).map((a) => a.ruta)));

    return {
      respuestas: rows.map((r) => {
        const mision = filaAMision(r.mision);
        return {
          id: r.id,
          misionId: r.mision_id,
          misionTitulo: mision.titulo,
          pasos: mision.pasos,
          participanteId: r.participante_id,
          participanteNombre: r.participante_nombre,
          participanteEmail: r.participante_email,
          contenido: r.contenido,
          archivos: archivosDe(r).map((a) => ({
            pasoId: a.pasoId ?? '', tipo: a.tipo ?? 'foto', ruta: a.ruta, nombre: a.nombre, segundos: a.segundos,
            transcripcion: a.transcripcion, ...(a.sinVoz ? { sinVoz: true } : {}), ...(a.aviso ? { aviso: a.aviso } : {}), url: urls[a.ruta],
          })),
          estado: r.estado,
          transcripcion: r.transcripcion ?? undefined,
          transcripcionGeneradaAt: iso(r.transcripcion_generada_at),
          analisisAi: r.analisis_ai ?? undefined,
          entregadaAt: iso(r.entregada_at),
          tags: tagsPorRespuesta.get(r.id) ?? [],
        };
      }),
    };
  },
});
