// Las misiones en la base y lo que ve cada participante. Todo el SQL de misiones vive aquí; los endpoints solo validan y llaman.
// Columnas (ver server/scripts/add-prework-tables.ts y add-prework-v2.ts): titulo, descripcion (= instrucción), tipo (el del
// primer paso, para listar), configuracion jsonb = { pasos, estimulo }, permite_varias, visibilidad, modo_programacion,
// fecha_lanzamiento, dia_relativo, orden, estado.
import { z } from 'zod';
import { pool } from '../../../server/compat';
import { idiomaOEspanol, type Idioma } from '../../lib/prework/idioma';
import {
  EstimuloZ, MisionBaseZ, PasoZ, diaDelEstudio, estaDisponible, fechaDisponible, numeroDeDia, revisarPasos,
  type Estimulo, type MisionBase, type Paso, type Programacion,
} from '../../lib/prework/tipos';
import { CARPETA_ESTIMULOS, urlsFirmadas } from './storage';

export const ProgramacionZ = z.discriminatedUnion('modoProgramacion', [
  z.object({ modoProgramacion: z.literal('fecha_fija'), fechaLanzamiento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'fecha inválida') }),
  z.object({ modoProgramacion: z.literal('relativo_inicio'), diaRelativo: z.number().int().min(1).max(60) }),
]);
export const EstadoMisionZ = z.enum(['borrador', 'publicada', 'archivada']);

/** Lo que guarda la base de una misión, ya leído (los pasos validados; una misión vieja sin pasos sale con `pasos: []`). */
export interface Mision extends MisionBase, Programacion {
  id: string;
  estudioId: string;
  estado: 'borrador' | 'publicada' | 'archivada';
  orden: number;
  createdAt: string;
  updatedAt: string;
}

export interface FilaMision {
  id: string; prework_estudio_id: string; titulo: string; descripcion: string | null; tipo: string; configuracion: unknown;
  visibilidad: string; modo_programacion: string; fecha_lanzamiento: string | null; dia_relativo: number | null; orden: number;
  estado: string; permite_varias: boolean | null; created_at: Date | string; updated_at: Date | string;
}

const ConfiguracionZ = z.object({ pasos: z.array(PasoZ).default([]), estimulo: EstimuloZ.optional() });

export const COLUMNAS_MISION = `m.id, m.prework_estudio_id, m.titulo, m.descripcion, m.tipo, m.configuracion, m.visibilidad, m.modo_programacion,
  m.fecha_lanzamiento, m.dia_relativo, m.orden, m.estado, m.permite_varias, m.created_at, m.updated_at`;

const aFecha = (v: Date | string | null) => (v instanceof Date ? v.toISOString() : v ? String(v) : '');
const soloDia = (v: Date | string | null) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : null);

export function filaAMision(f: FilaMision): Mision {
  const conf = ConfiguracionZ.safeParse(f.configuracion ?? {});
  const pasos: Paso[] = conf.success ? conf.data.pasos : [];
  const estimulo: Estimulo | undefined = conf.success ? conf.data.estimulo : undefined;
  return {
    id: f.id,
    estudioId: f.prework_estudio_id,
    titulo: f.titulo,
    instruccion: f.descripcion ?? '',
    estimulo,
    pasos,
    permiteVarias: !!f.permite_varias,
    visibilidad: f.visibilidad === 'social' ? 'social' : 'privada',
    modoProgramacion: f.modo_programacion === 'relativo_inicio' ? 'relativo_inicio' : 'fecha_fija',
    fechaLanzamiento: soloDia(f.fecha_lanzamiento),
    diaRelativo: f.dia_relativo,
    orden: f.orden,
    estado: f.estado === 'publicada' || f.estado === 'archivada' ? f.estado : 'borrador',
    createdAt: aFecha(f.created_at),
    updatedAt: aFecha(f.updated_at),
  };
}

export type EntradaMision = MisionBase & z.infer<typeof ProgramacionZ> & { estado?: 'borrador' | 'publicada' | 'archivada'; orden?: number };

/** Revisa lo que manda el panel antes de guardar: pasos bien formados, sin ids repetidos, estímulo con ruta de la carpeta correcta. */
export function revisarEntrada(e: EntradaMision): string | null {
  const falla = revisarPasos(e.pasos);
  if (falla) return falla;
  if (e.estimulo?.tipo === 'imagen' && !e.estimulo.ruta.startsWith(CARPETA_ESTIMULOS)) return 'La imagen del estímulo no es de la carpeta de estímulos';
  if (e.pasos.some((p) => !p.titulo.trim())) return 'Cada paso necesita su pregunta o instrucción';
  return null;
}

export async function crearMision(estudioId: string, e: EntradaMision, createdBy: string | null): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `insert into prework_misiones (prework_estudio_id, titulo, descripcion, tipo, configuracion, visibilidad, modo_programacion,
       fecha_lanzamiento, dia_relativo, orden, estado, permite_varias, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     returning id`,
    [
      estudioId, e.titulo, e.instruccion || null, e.pasos[0].tipo, JSON.stringify({ pasos: e.pasos, ...(e.estimulo ? { estimulo: e.estimulo } : {}) }),
      e.visibilidad, e.modoProgramacion,
      e.modoProgramacion === 'fecha_fija' ? e.fechaLanzamiento : null,
      e.modoProgramacion === 'relativo_inicio' ? e.diaRelativo : null,
      e.orden ?? 0, e.estado ?? 'borrador', e.permiteVarias, createdBy,
    ],
  );
  return rows[0].id;
}

export async function actualizarMision(id: string, e: EntradaMision): Promise<boolean> {
  const r = await pool.query(
    `update prework_misiones set titulo = $2, descripcion = $3, tipo = $4, configuracion = $5, visibilidad = $6, modo_programacion = $7,
       fecha_lanzamiento = $8, dia_relativo = $9, orden = coalesce($10, orden), estado = coalesce($11, estado), permite_varias = $12, updated_at = now()
     where id = $1`,
    [
      id, e.titulo, e.instruccion || null, e.pasos[0].tipo, JSON.stringify({ pasos: e.pasos, ...(e.estimulo ? { estimulo: e.estimulo } : {}) }),
      e.visibilidad, e.modoProgramacion,
      e.modoProgramacion === 'fecha_fija' ? e.fechaLanzamiento : null,
      e.modoProgramacion === 'relativo_inicio' ? e.diaRelativo : null,
      e.orden ?? null, e.estado ?? null, e.permiteVarias,
    ],
  );
  return (r.rowCount ?? 0) > 0;
}

export async function misionPorId(id: string): Promise<Mision | null> {
  const { rows } = await pool.query<FilaMision>(`select ${COLUMNAS_MISION} from prework_misiones m where m.id = $1`, [id]);
  return rows[0] ? filaAMision(rows[0]) : null;
}

/** Las misiones de un estudio para el panel del equipo, con cuántas entregas y cuántas personas distintas entregaron (y la liga firmada de la imagen del estímulo, si la hay). */
export async function misionesDelEstudio(estudioId: string): Promise<(Mision & { entregas: number; personas: number; dia: number; estimuloUrl?: string })[]> {
  const { rows } = await pool.query<FilaMision & { entregas: number; personas: number }>(
    `select ${COLUMNAS_MISION},
            (select count(*)::int from prework_respuestas r where r.mision_id = m.id) as entregas,
            (select count(distinct r.prework_participante_id)::int from prework_respuestas r where r.mision_id = m.id) as personas
     from prework_misiones m
     where m.prework_estudio_id = $1
     order by m.dia_relativo asc nulls last, m.fecha_lanzamiento asc nulls last, m.orden asc, m.created_at asc`,
    [estudioId],
  );
  const misiones = rows.map((f) => ({ ...filaAMision(f), entregas: f.entregas, personas: f.personas }));
  const urls = await urlsFirmadas(misiones.map((m) => (m.estimulo?.tipo === 'imagen' ? m.estimulo.ruta : '')).filter(Boolean));
  return misiones.map((m) => ({
    ...m,
    dia: numeroDeDia(m, misiones),
    ...(m.estimulo?.tipo === 'imagen' && urls[m.estimulo.ruta] ? { estimuloUrl: urls[m.estimulo.ruta] } : {}),
  }));
}

export interface MisionDelParticipante extends Mision {
  estudioNombre: string;
  dia: number;
  fechaDisponible: string | null;
  disponible: boolean;
  entregas: number;
  ultimaEntregaAt: string | null;
  /** La liga firmada de la imagen del estímulo, si lo hay (10 min). */
  estimuloUrl?: string;
}

export interface EstudioDelParticipante { id: string; nombre: string; fechaInicio: string | null; dia: { hoy: number | null; total: number }; /** En qué idioma corre el estudio (lo que ve la persona). */ idioma: Idioma }

/** Todo lo publicado de los estudios activos en los que la persona está incluida, con si ya se abrió para ella y cuántas veces entregó, y el idioma de cada estudio. */
export async function misionesDelParticipante(participanteId: string, hoy: string): Promise<{ estudios: EstudioDelParticipante[]; misiones: MisionDelParticipante[] }> {
  const { rows } = await pool.query<FilaMision & { estudio_nombre: string; estudio_idioma: string | null; fecha_inicio: Date | string | null; entregas: number; ultima_entrega_at: Date | string | null }>(
    `select ${COLUMNAS_MISION}, e.nombre as estudio_nombre, e.idioma as estudio_idioma, a.fecha_inicio,
            (select count(*)::int from prework_respuestas r where r.mision_id = m.id and r.prework_participante_id = $1) as entregas,
            (select max(r.entregada_at) from prework_respuestas r where r.mision_id = m.id and r.prework_participante_id = $1) as ultima_entrega_at
     from prework_misiones m
     join prework_estudios e on e.id = m.prework_estudio_id
     join prework_asignaciones a on a.prework_estudio_id = m.prework_estudio_id and a.prework_participante_id = $1
     where a.incluido = true and e.activo = true and m.estado = 'publicada'
     order by m.dia_relativo asc nulls last, m.fecha_lanzamiento asc nulls last, m.orden asc, m.created_at asc`,
    [participanteId],
  );
  const porEstudio = new Map<string, { nombre: string; idioma: Idioma; fechaInicio: string | null; filas: typeof rows }>();
  for (const f of rows) {
    if (!porEstudio.has(f.prework_estudio_id)) porEstudio.set(f.prework_estudio_id, { nombre: f.estudio_nombre, idioma: idiomaOEspanol(f.estudio_idioma), fechaInicio: soloDia(f.fecha_inicio), filas: [] });
    porEstudio.get(f.prework_estudio_id)!.filas.push(f);
  }
  const estudios: EstudioDelParticipante[] = [];
  const misiones: MisionDelParticipante[] = [];
  for (const [id, e] of porEstudio) {
    const lista = e.filas.map(filaAMision);
    estudios.push({ id, nombre: e.nombre, fechaInicio: e.fechaInicio, dia: diaDelEstudio(lista, e.fechaInicio, hoy), idioma: e.idioma });
    e.filas.forEach((f, i) => {
      const m = lista[i];
      misiones.push({
        ...m,
        estudioNombre: e.nombre,
        dia: numeroDeDia(m, lista),
        fechaDisponible: fechaDisponible(m, e.fechaInicio),
        disponible: estaDisponible(m, e.fechaInicio, hoy),
        entregas: f.entregas,
        ultimaEntregaAt: f.ultima_entrega_at ? aFecha(f.ultima_entrega_at) : null,
      });
    });
  }
  const rutas = misiones.map((m) => (m.estimulo?.tipo === 'imagen' ? m.estimulo.ruta : '')).filter(Boolean);
  if (rutas.length) {
    const urls = await urlsFirmadas(rutas);
    for (const m of misiones) if (m.estimulo?.tipo === 'imagen' && urls[m.estimulo.ruta]) m.estimuloUrl = urls[m.estimulo.ruta];
  }
  return { estudios, misiones };
}

/** La misión si hoy está abierta para esta persona (publicada, estudio activo, incluida y ya llegó su día); null si no. */
export async function misionAbiertaPara(misionId: string, participanteId: string, hoy: string): Promise<(Mision & { fechaInicio: string | null; entregas: number }) | null> {
  const { rows } = await pool.query<FilaMision & { fecha_inicio: Date | string | null; entregas: number }>(
    `select ${COLUMNAS_MISION}, a.fecha_inicio,
            (select count(*)::int from prework_respuestas r where r.mision_id = m.id and r.prework_participante_id = $2) as entregas
     from prework_misiones m
     join prework_estudios e on e.id = m.prework_estudio_id
     join prework_asignaciones a on a.prework_estudio_id = m.prework_estudio_id and a.prework_participante_id = $2
     where m.id = $1 and a.incluido = true and e.activo = true and m.estado = 'publicada'
     limit 1`,
    [misionId, participanteId],
  );
  const f = rows[0];
  if (!f) return null;
  const m = filaAMision(f);
  const fechaInicio = soloDia(f.fecha_inicio);
  if (!estaDisponible(m, fechaInicio, hoy)) return null;
  return { ...m, fechaInicio, entregas: f.entregas };
}

/** Lo que el panel manda al crear o editar: la misión completa más su programación y estado. */
export const EntradaMisionZ = MisionBaseZ.and(ProgramacionZ).and(z.object({ estado: EstadoMisionZ.optional(), orden: z.number().int().min(0).optional() }));
