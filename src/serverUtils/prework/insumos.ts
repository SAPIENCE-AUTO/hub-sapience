// Los insumos de «Armar con IA» del Prework (docs/prework.md), por estudio: lo que lee la IA para proponer las misiones. El
// mismo modelo que los Filtros y la Muestra (src/lib/formularios/generador.ts → Insumos): notas (el brief pegado), archivos
// (PDF e imágenes a la carpeta privada, para que la IA los lea completos; del Word, el PowerPoint y el Excel se guarda el
// texto) y reuniones de Notetaker (su transcripción se lee en cada llamada). Se leen y se guardan con las mismas piezas de
// src/serverUtils/formularios/insumos.ts; aquí solo va lo propio del Prework: la tabla `prework_insumos`
// (server/scripts/add-prework-v3.ts) y la carpeta `insumos/prework-<estudio>/`.
import { idiomaOEspanol, type Idioma } from '../../lib/prework/idioma';
import { randomUUID } from 'node:crypto';
import { pool, ZiteError } from '../../../server/compat';
import type { ArchivoInsumo, Insumos, ReunionInsumo } from '../../lib/formularios/generador';
import { borrarArchivoInsumo, leerArchivoInsumo, reunionesDelProyecto } from '../formularios/insumos';

export const carpetaDeInsumos = (estudioId: string) => `prework-${estudioId}`;

export interface CambioDeInsumos {
  notas?: string;
  reuniones?: ReunionInsumo[];
  archivo?: { nombre: string; mime: string; base64: string };
  quitarArchivo?: string;
}

function leerInsumos(json: unknown): Insumos {
  const d = (json && typeof json === 'object' ? json : {}) as Partial<Insumos>;
  return {
    ...(typeof d.notas === 'string' ? { notas: d.notas } : {}),
    archivos: Array.isArray(d.archivos) ? d.archivos : [],
    reuniones: Array.isArray(d.reuniones) ? d.reuniones : [],
  };
}

/** El estudio con su proyecto (para las reuniones y el nombre que ve la IA). NOT_FOUND si no existe. */
export async function estudioConProyecto(estudioId: string): Promise<{ id: string; proyectoId: string; nombre: string; idioma: Idioma }> {
  const { rows } = await pool.query<{ id: string; proyecto_id: string; nombre: string; idioma: string | null }>(`select id, proyecto_id, nombre, idioma from prework_estudios where id = $1`, [estudioId]);
  if (!rows[0]) throw new ZiteError({ code: 'NOT_FOUND', message: 'Estudio no encontrado' });
  return { id: rows[0].id, proyectoId: rows[0].proyecto_id, nombre: rows[0].nombre, idioma: idiomaOEspanol(rows[0].idioma) };
}

const sinTabla = (e: unknown) => (e as { code?: string }).code === '42P01';
const FALTA_TABLA = new ZiteError({ code: 'INTERNAL_ERROR', message: 'Falta la tabla de insumos del Prework: hay que correr server/scripts/add-prework-v3.ts.' });

async function guardados(estudioId: string, cliente?: { query: typeof pool.query }): Promise<Insumos | null> {
  try {
    const { rows: [m] } = await (cliente ?? pool).query(`select insumos from prework_insumos where prework_estudio_id = $1${cliente ? ' for update' : ''}`, [estudioId]);
    return m ? leerInsumos(m.insumos) : null;
  } catch (e) {
    if (sinTabla(e)) throw FALTA_TABLA;
    throw e;
  }
}

/** Lo guardado para el estudio (vacío si nadie ha subido nada). */
export async function insumosDelEstudio(estudioId: string): Promise<Insumos> {
  return (await guardados(estudioId)) ?? { archivos: [], reuniones: [] };
}

/** Para la pantalla: sin el texto de los archivos ni su ruta (el texto puede ser muy largo; la ruta no le sirve al navegador). */
export const insumosParaNavegador = (i: Insumos): Insumos => ({ ...i, archivos: i.archivos.map(({ texto: _t, ruta: _r, ...a }) => a) });

/** Reuniones de Notetaker con transcripción del proyecto del estudio (o de su deal), las más recientes primero. */
export async function reunionesDelEstudio(estudioId: string) {
  const { proyectoId } = await estudioConProyecto(estudioId);
  return reunionesDelProyecto(proyectoId);
}

/** Suma o quita un insumo (un archivo por llamada, en base64) y devuelve lo que quedó guardado. */
export async function cambiarInsumosPrework(estudioId: string, cambio: CambioDeInsumos, por: string): Promise<Insumos> {
  await estudioConProyecto(estudioId);
  // El archivo se lee antes de abrir la transacción: subir un PDF tarda.
  const nuevo = cambio.archivo
    ? await leerArchivoInsumo(carpetaDeInsumos(estudioId), randomUUID(), cambio.archivo.nombre, cambio.archivo.mime, Buffer.from(cambio.archivo.base64, 'base64'))
    : undefined;
  let quitado: ArchivoInsumo | undefined;
  let base: Insumos;
  const client = await pool.connect();
  try {
    await client.query('begin');
    base = (await guardados(estudioId, client)) ?? { archivos: [], reuniones: [] };
    if (cambio.notas !== undefined) base.notas = cambio.notas;
    if (cambio.reuniones) base.reuniones = cambio.reuniones.map((r) => ({ id: r.id, titulo: r.titulo, ...(r.fecha ? { fecha: r.fecha } : {}) }));
    if (nuevo) base.archivos = [...base.archivos, nuevo];
    quitado = cambio.quitarArchivo ? base.archivos.find((a) => a.id === cambio.quitarArchivo) : undefined;
    if (quitado) base.archivos = base.archivos.filter((a) => a.id !== quitado!.id);
    await client.query(
      `insert into prework_insumos (prework_estudio_id, insumos, updated_by) values ($1, $2, $3)
       on conflict (prework_estudio_id) do update set insumos = excluded.insumos, updated_by = excluded.updated_by, updated_at = now()`,
      [estudioId, JSON.stringify(base), por],
    );
    await client.query('commit');
  } catch (err) {
    try { await client.query('rollback'); } catch { /* la conexión ya murió */ }
    if (nuevo) await borrarArchivoInsumo(nuevo);
    throw sinTabla(err) ? FALTA_TABLA : err;
  } finally {
    client.release();
  }
  if (quitado?.ruta?.startsWith(`insumos/${carpetaDeInsumos(estudioId)}/`)) await borrarArchivoInsumo(quitado);
  return base;
}
