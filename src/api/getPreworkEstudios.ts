import { z } from 'zod';
import { createEndpoint, pool } from '../../server/compat';
import { fechaHoyMexico } from '../../server/preworkDate';
import { IdiomaZ, idiomaOEspanol } from '../lib/prework/idioma';
import { numeroDeDia } from '../lib/prework/tipos';
import { armarSeguimiento, diasDelPlan } from '../lib/prework/panel';
import { COLUMNAS_MISION, filaAMision, type FilaMision, type Mision } from '../serverUtils/prework/misiones';

const seguimientoSchema = z.object({
  personas: z.number(),
  entraron: z.number(),
  alDia: z.number(),
  atrasadas: z.number(),
  sinEntrar: z.number(),
  fuera: z.number(),
});

const estudioSchema = z.object({
  id: z.string(),
  nombre: z.string(),
  activo: z.boolean(),
  /** En qué idioma corre (lo que ve el participante): español, inglés o portugués. */
  idioma: IdiomaZ,
  totalParticipantes: z.number(),
  totalMisiones: z.number(),
  createdAt: z.string(),
  // Para la tarjeta de cada estudio en la entrada de Prework (21-dic-2026).
  misionesPublicadas: z.number(),
  misionesBorrador: z.number(),
  /** En cuántos días corre lo publicado: días relativos distintos más fechas fijas distintas (la misma cuenta que la guía). */
  dias: z.number(),
  entregas: z.number(),
  ultimaEntregaAt: z.string().optional(),
  analisisAt: z.string().optional(),
  /** Cómo va la gente, con la misma cuenta que la pestaña Seguimiento. */
  seguimiento: seguimientoSchema,
});

const iso = (d: unknown) => {
  const t = new Date(String(d));
  return Number.isNaN(t.getTime()) ? null : t.toISOString();
};

function agrupar<T>(filas: T[], clave: (f: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const f of filas) {
    const k = clave(f);
    const lista = m.get(k);
    if (lista) lista.push(f);
    else m.set(k, [f]);
  }
  return m;
}

/**
 * Lista los "Prework" (estudios) de un proyecto — un proyecto puede tener varios, cada uno con sus propios participantes y
 * misiones — con lo que pide su tarjeta: el plan publicado, la gente, cómo va (al día, atrasadas, sin entrar) y la última entrega.
 */
export default createEndpoint({
  authenticated: true,
  description: 'Lista los estudios de Prework de un proyecto, con el resumen de cada uno',
  inputSchema: z.object({ proyectoId: z.string() }),
  outputSchema: z.object({ estudios: z.array(estudioSchema) }),
  execute: async ({ input }) => {
    const { rows: estudios } = await pool.query<{
      id: string; nombre: string; activo: boolean; idioma: string | null; created_at: string; analisis_at: string | null;
    }>(
      `select e.id, e.nombre, e.activo, e.idioma, e.created_at, e.analisis_at
         from prework_estudios e
        where e.proyecto_id = $1
        order by e.created_at asc`,
      [input.proyectoId],
    );
    if (!estudios.length) return { estudios: [] };

    const ids = estudios.map((e) => e.id);
    const [misiones, asignaciones, entregas] = await Promise.all([
      pool.query<FilaMision>(`select ${COLUMNAS_MISION} from prework_misiones m where m.prework_estudio_id = any($1::uuid[])`, [ids]),
      pool.query<{ prework_estudio_id: string; prework_participante_id: string; incluido: boolean; estado_participacion: string | null; fecha_inicio: string | null }>(
        `select prework_estudio_id, prework_participante_id, incluido, estado_participacion, fecha_inicio
           from prework_asignaciones
          where prework_estudio_id = any($1::uuid[])`,
        [ids],
      ),
      // Por la misión y no por la columna de la entrega: así cuentan también las entregas viejas que no la traen.
      pool.query<{ prework_estudio_id: string; mision_id: string; prework_participante_id: string; at: string | null }>(
        `select m.prework_estudio_id, r.mision_id, r.prework_participante_id, coalesce(r.entregada_at, r.created_at) as at
           from prework_respuestas r
           join prework_misiones m on m.id = r.mision_id
          where m.prework_estudio_id = any($1::uuid[])`,
        [ids],
      ),
    ]);

    const misionesPor = agrupar<Mision>(misiones.rows.map(filaAMision), (m) => m.estudioId);
    const asignacionesPor = agrupar(asignaciones.rows, (a) => a.prework_estudio_id);
    const entregasPor = agrupar(entregas.rows, (r) => r.prework_estudio_id);
    const hoy = fechaHoyMexico();

    return {
      estudios: estudios.map((e) => {
        const suyas = misionesPor.get(e.id) ?? [];
        const publicadas = suyas.filter((m) => m.estado === 'publicada');
        const gente = asignacionesPor.get(e.id) ?? [];
        const recibidas = entregasPor.get(e.id) ?? [];
        const seguimiento = armarSeguimiento(
          gente.map((a) => ({
            participanteId: a.prework_participante_id,
            nombre: '',
            email: '',
            incluido: a.incluido,
            estadoParticipacion: a.estado_participacion ?? 'activo',
            ...(a.fecha_inicio ? { fechaInicio: String(a.fecha_inicio).slice(0, 10) } : {}),
          })),
          suyas.map((m) => ({
            id: m.id,
            titulo: m.titulo,
            dia: numeroDeDia(m, suyas),
            estado: m.estado,
            modoProgramacion: m.modoProgramacion,
            fechaLanzamiento: m.fechaLanzamiento ?? undefined,
            diaRelativo: m.diaRelativo ?? undefined,
          })),
          recibidas.map((r) => ({ participanteId: r.prework_participante_id, misionId: r.mision_id })),
          hoy,
        );
        let ultima: string | null = null;
        for (const r of recibidas) {
          const t = r.at ? iso(r.at) : null;
          if (t && (!ultima || t > ultima)) ultima = t;
        }
        const analisisAt = e.analisis_at ? iso(e.analisis_at) : null;
        return {
          id: e.id,
          nombre: e.nombre,
          activo: e.activo,
          idioma: idiomaOEspanol(e.idioma),
          totalParticipantes: gente.filter((a) => a.incluido).length,
          totalMisiones: suyas.length,
          createdAt: iso(e.created_at) ?? String(e.created_at),
          misionesPublicadas: publicadas.length,
          misionesBorrador: suyas.filter((m) => m.estado === 'borrador').length,
          dias: diasDelPlan(publicadas),
          entregas: recibidas.length,
          ...(ultima ? { ultimaEntregaAt: ultima } : {}),
          ...(analisisAt ? { analisisAt } : {}),
          seguimiento: seguimiento.resumen,
        };
      }),
    };
  },
});
