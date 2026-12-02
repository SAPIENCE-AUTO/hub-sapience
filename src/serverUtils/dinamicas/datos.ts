// Dinámicas: lo que comparten los endpoints (leer una actividad con su configuración, resumir sus respuestas). Todo el SQL de las tablas dinamicas_* vive en estos
// archivos y en los endpoints; las tablas las crea server/scripts/add-dinamicas-tables.ts.
import { pool } from '../../../server/compat';
import { resumir, type Resumen } from '../../lib/dinamicas/resumen';
import type { Actividad, Config, EstadoActividad, TipoActividad, Valor } from '../../lib/dinamicas/tipos';

/** Postgres: la tabla no existe (todavía no se corrió add-dinamicas-tables.ts). */
export const faltaLaTabla = (err: unknown) => (err as { code?: string } | null)?.code === '42P01';
export const MENSAJE_SIN_TABLAS = 'Faltan las tablas de Dinámicas en la base de datos (add-dinamicas-tables.ts).';

export interface FilaActividad { id: string; sesion_id: string; orden: number; tipo: TipoActividad; titulo: string; config: Config; estado: EstadoActividad }

export const aActividad = (r: FilaActividad): Actividad => ({ id: r.id, orden: Number(r.orden), tipo: r.tipo, titulo: r.titulo, config: r.config, estado: r.estado });

export async function actividadPorId(id: string): Promise<FilaActividad | undefined> {
  const { rows } = await pool.query(`select id, sesion_id, orden, tipo, titulo, config, estado from dinamicas_actividades where id = $1`, [id]);
  return rows[0] as FilaActividad | undefined;
}

/** Las respuestas de una actividad, ya resumidas según su tipo. */
export async function resumenDeActividad(a: Pick<FilaActividad, 'id' | 'tipo' | 'config'>): Promise<Resumen> {
  const { rows } = await pool.query(`select valor from dinamicas_respuestas where actividad_id = $1`, [a.id]);
  return resumir(a.tipo, a.config, rows.map((r) => r.valor as Valor));
}

/** El JSON con las llaves en orden, para comparar dos configuraciones sin que importe cómo las ordenó cada quien (Postgres reordena las de un jsonb). */
export const canonico = (v: unknown): string =>
  JSON.stringify(v, (_k, val) => (val && typeof val === 'object' && !Array.isArray(val) ? Object.fromEntries(Object.entries(val as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))) : val));
