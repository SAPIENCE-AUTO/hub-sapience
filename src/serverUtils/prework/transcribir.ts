// Las notas de voz y los videos de una entrega se transcriben solos al entregar (y a mano con el botón del panel). Cada archivo
// guarda su texto en prework_respuestas.archivos[i].transcripcion; la columna transcripcion junta todos (para la IA y el Excel).
// Se usa el modelo de transcripción de OpenAI con la llave que ya tiene el Hub (ZITE_OPENAI_ACCESS_TOKEN); sin llave no se
// transcribe y el panel lo dice.
import { pool } from '../../../server/compat';
import type { ArchivoDeEntrega, ContenidoEntrega } from '../../lib/prework/tipos';
import { textoDeEntrega } from '../../lib/prework/tipos';
import { filaAMision, type FilaMision, COLUMNAS_MISION } from './misiones';
import { descargar } from './storage';

export type ArchivoGuardado = ArchivoDeEntrega & { transcripcion?: string; mimeType?: string };

/** Lo que las pruebas reemplazan: la llamada real al modelo. Recibe el archivo y su nombre; devuelve el texto. */
export const depsTranscribir: { transcribir: (archivo: Buffer, nombre: string) => Promise<string>; activo: () => boolean } = {
  activo: () => !!process.env.ZITE_OPENAI_ACCESS_TOKEN,
  transcribir: async (archivo, nombre) => {
    const { default: OpenAI, toFile } = await import('openai');
    const client = new OpenAI({ apiKey: process.env.ZITE_OPENAI_ACCESS_TOKEN });
    const file = await toFile(archivo, nombre || 'audio');
    const r = await client.audio.transcriptions.create({ file, model: 'gpt-4o-transcribe', language: 'es' });
    return r.text.trim();
  },
};

/** Transcribe lo que falte de una entrega y lo guarda. Devuelve cuántos archivos transcribió (0 si no había nada o no hay llave). */
export async function transcribirEntrega(respuestaId: string): Promise<{ transcritos: number; transcripcion: string }> {
  const { rows } = await pool.query<{ contenido: ContenidoEntrega; archivos: ArchivoGuardado[]; mision: FilaMision }>(
    `select r.contenido, r.archivos, row_to_json(m) as mision
     from prework_respuestas r join (select ${COLUMNAS_MISION} from prework_misiones m) m on m.id = r.mision_id
     where r.id = $1`,
    [respuestaId],
  );
  const fila = rows[0];
  if (!fila) throw new Error('Respuesta no encontrada');
  const mision = filaAMision(fila.mision);
  const archivos = Array.isArray(fila.archivos) ? fila.archivos : [];
  const pendientes = archivos.filter((a) => (a.tipo === 'audio' || a.tipo === 'video') && !a.transcripcion);

  let transcritos = 0;
  if (pendientes.length && depsTranscribir.activo()) {
    for (const a of pendientes) {
      try {
        const texto = await depsTranscribir.transcribir(await descargar(a.ruta), a.nombre ?? a.ruta.split('/').pop() ?? 'audio');
        if (texto) { a.transcripcion = texto; transcritos++; }
      } catch (e) {
        console.error('[prework] no se pudo transcribir un archivo', { respuestaId, error: (e as Error).message });
      }
    }
  }
  const porRuta = Object.fromEntries(archivos.filter((a) => a.transcripcion).map((a) => [a.ruta, a.transcripcion!]));
  const transcripcion = archivos.some((a) => a.transcripcion) ? textoDeEntrega(mision, fila.contenido, porRuta) : '';
  if (transcritos > 0) {
    await pool.query(
      `update prework_respuestas set archivos = $2, transcripcion = $3, transcripcion_generada_at = now(), updated_at = now() where id = $1`,
      [respuestaId, JSON.stringify(archivos), transcripcion],
    );
  }
  return { transcritos, transcripcion };
}

const enCurso = new Set<string>();

/** Lo que dispara la entrega: no espera, no truena, y no corre dos veces la misma. Las pruebas pueden esperarlo con esperarTranscripciones. */
export function transcribirEnSegundoPlano(respuestaId: string): void {
  if (!depsTranscribir.activo() || enCurso.has(respuestaId)) return;
  enCurso.add(respuestaId);
  const p = transcribirEntrega(respuestaId)
    .catch((e) => console.error('[prework] transcripción en segundo plano', { respuestaId, error: (e as Error).message }))
    .finally(() => { enCurso.delete(respuestaId); tareas.delete(p); });
  tareas.add(p);
}

const tareas = new Set<Promise<unknown>>();
export const esperarTranscripciones = () => Promise.all([...tareas]);
