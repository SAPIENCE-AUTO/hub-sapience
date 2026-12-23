// La columna «Prework» de la tabla de Reclutamiento: lee de la base lo de un proyecto y lo arma con la lógica pura de
// src/lib/prework/reclutamiento.ts (la misma cuenta que Seguimiento). Una sola vuelta para toda la tabla: los preworks activos
// del proyecto, sus misiones, la gente, las entregas, las filas vivas de Reclutamiento y los recordatorios.
import { z } from 'zod';
import { pool } from '../../../server/compat';
import { numeroDeDia } from '../../lib/prework/tipos';
import {
  armarPreworkDeReclutamiento, sinNombresDeMisiones, type EstudioEnReclutamiento, type PreworkDeFila, type PreworkDeReclutamiento,
} from '../../lib/prework/reclutamiento';
import type { EstadoDeAvisos } from '../../lib/prework/avisos';
import { COLUMNAS_MISION, filaAMision, type FilaMision, type Mision } from './misiones';
import { estadoDeAvisosDelEstudio } from './avisos';

// Lo que viaja de cada persona, igual en la tabla del equipo (getPreworkReclutamiento) y en la vista compartida
// (getSharedViewData): el avance, nunca fotos, notas de voz, respuestas, correos ni nombres.
export const esquemaDiaPrework = z.object({
  dia: z.number(),
  estado: z.enum(['entrego', 'parcial', 'pendiente', 'futuro', 'sin_entrar']),
  abiertas: z.number(),
  entregadas: z.number(),
  pendientes: z.array(z.string()),
  abreEl: z.string().optional(),
});

export const esquemaFilaPrework = z.object({
  rowId: z.string(),
  estudioId: z.string(),
  situacion: z.enum(['atrasada', 'al_dia', 'sin_entrar', 'fuera']),
  dejoDeContestar: z.boolean(),
  motivoFuera: z.enum(['excluida', 'pausada', 'abandono']).optional(),
  entregadas: z.number(),
  abiertas: z.number(),
  fechaInicio: z.string().optional(),
  ultimaEntregaAt: z.string().optional(),
  dias: z.array(esquemaDiaPrework),
  avisos: z.object({ enviados: z.number(), ultimoFecha: z.string().optional(), sinRespuesta: z.number() }).optional(),
});

export const esquemaEstudioPrework = z.object({ id: z.string(), nombre: z.string(), dias: z.number() });

const soloDia = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : undefined);
const iso = (v: unknown) => {
  if (!v) return undefined;
  const t = new Date(v instanceof Date ? v.getTime() : String(v));
  return Number.isNaN(t.getTime()) ? undefined : t.toISOString();
};

export async function preworkDeReclutamiento(projectCode: string, hoy: string): Promise<PreworkDeReclutamiento> {
  const vacio: PreworkDeReclutamiento = { estudios: [], filas: [] };
  const { rows: estudios } = await pool.query<{ id: string; nombre: string; activo: boolean }>(
    `select e.id, e.nombre, e.activo
       from prework_estudios e
       join projects p on p.id = e.proyecto_id
      where p.project_code = $1 and e.activo
      order by e.created_at asc`,
    [projectCode],
  );
  if (!estudios.length) return vacio;

  const ids = estudios.map((e) => e.id);
  const { rows: filasMision } = await pool.query<FilaMision>(
    `select ${COLUMNAS_MISION} from prework_misiones m where m.prework_estudio_id = any($1::uuid[])`,
    [ids],
  );
  const misiones: Mision[] = filasMision.map(filaAMision);
  const lanzados = ids.filter((id) => misiones.some((m) => m.estudioId === id && m.estado === 'publicada'));
  if (!lanzados.length) return vacio;

  const [asignaciones, entregas, filas] = await Promise.all([
    pool.query<{
      prework_estudio_id: string; prework_participante_id: string; recruitment_row_id: string | null; email: string;
      incluido: boolean; estado_participacion: string | null; fecha_inicio: unknown;
    }>(
      `select a.prework_estudio_id, a.prework_participante_id, a.recruitment_row_id, p.email, a.incluido, a.estado_participacion, a.fecha_inicio
         from prework_asignaciones a
         join prework_participantes p on p.id = a.prework_participante_id
        where a.prework_estudio_id = any($1::uuid[])`,
      [lanzados],
    ),
    // Por la misión y no por la columna de la entrega, como la tarjeta de cada prework: así cuentan también las entregas viejas.
    pool.query<{ prework_estudio_id: string; mision_id: string; prework_participante_id: string; at: unknown }>(
      `select m.prework_estudio_id, r.mision_id, r.prework_participante_id, coalesce(r.entregada_at, r.created_at) as at
         from prework_respuestas r
         join prework_misiones m on m.id = r.mision_id
        where m.prework_estudio_id = any($1::uuid[])`,
      [lanzados],
    ),
    // deleted_at es texto: una fila viva lo tiene vacío o nulo.
    pool.query<{ id: string; email: string | null }>(
      `select id, email from recruitment_rows where project_code = $1 and (deleted_at is null or deleted_at = '')`,
      [projectCode],
    ),
  ]);
  if (!asignaciones.rows.length || !filas.rows.length) return vacio;

  // Los recordatorios no deben tumbar la columna: si algo falla (por ejemplo, falta la tabla de add-prework-v7.ts), sale sin ellos.
  const avisos = new Map<string, Map<string, EstadoDeAvisos>>();
  for (const id of lanzados) {
    try {
      avisos.set(id, await estadoDeAvisosDelEstudio(id, hoy));
    } catch (e) {
      console.error('[getPreworkReclutamiento] no se pudieron leer los recordatorios:', (e as Error).message);
    }
  }

  return armarPreworkDeReclutamiento({
    estudios: estudios.filter((e) => lanzados.includes(e.id)),
    misiones: misiones
      .filter((m) => lanzados.includes(m.estudioId))
      .map((m, _i, todas) => {
        const suyas = todas.filter((x) => x.estudioId === m.estudioId);
        return {
          id: m.id, estudioId: m.estudioId, titulo: m.titulo, dia: numeroDeDia(m, suyas), estado: m.estado,
          modoProgramacion: m.modoProgramacion,
          ...(m.fechaLanzamiento ? { fechaLanzamiento: m.fechaLanzamiento } : {}),
          ...(m.diaRelativo != null ? { diaRelativo: m.diaRelativo } : {}),
        };
      }),
    asignaciones: asignaciones.rows.map((a) => ({
      estudioId: a.prework_estudio_id,
      participanteId: a.prework_participante_id,
      recruitmentRowId: a.recruitment_row_id,
      email: a.email,
      incluido: a.incluido,
      estadoParticipacion: a.estado_participacion ?? 'activo',
      ...(soloDia(a.fecha_inicio) ? { fechaInicio: soloDia(a.fecha_inicio) } : {}),
    })),
    entregas: entregas.rows.map((r) => ({
      estudioId: r.prework_estudio_id, participanteId: r.prework_participante_id, misionId: r.mision_id,
      ...(iso(r.at) ? { at: iso(r.at) } : {}),
    })),
    filas: filas.rows,
    avisos,
    hoy,
  });
}

/** Como preworkDeReclutamiento, pero si las tablas del Prework todavía no existen devuelve vacío (la tabla sigue como siempre). */
export async function preworkDeReclutamientoSiHay(projectCode: string, hoy: string): Promise<PreworkDeReclutamiento> {
  try {
    return await preworkDeReclutamiento(projectCode, hoy);
  } catch (e) {
    const m = (e as Error).message;
    if (/prework_/.test(m) && /does not exist|no existe/i.test(m)) return { estudios: [], filas: [] };
    throw e;
  }
}

/**
 * Para la vista que se comparte por liga (los reclutadores de fuera, getSharedViewData): lo mismo que ve el equipo pero sin el
 * nombre de cada misión, agrupado por fila.
 */
export async function preworkParaVistaCompartida(projectCode: string, hoy: string): Promise<{
  estudios: EstudioEnReclutamiento[];
  porFila: Map<string, PreworkDeFila[]>;
}> {
  const { estudios, filas } = await preworkDeReclutamientoSiHay(projectCode, hoy);
  const porFila = new Map<string, PreworkDeFila[]>();
  for (const f of filas) {
    const lista = porFila.get(f.rowId) ?? [];
    lista.push(sinNombresDeMisiones(f));
    porFila.set(f.rowId, lista);
  }
  return { estudios, porFila };
}
