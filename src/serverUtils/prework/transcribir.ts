// Las notas de voz y los videos de una entrega se transcriben solos al entregar (y a mano con el botón del panel). Cada archivo
// guarda su texto en prework_respuestas.archivos[i].transcripcion; la columna transcripcion junta todos (para la IA y el Excel).
// Se usa el modelo de transcripción de OpenAI con la llave que ya tiene el Hub (ZITE_OPENAI_ACCESS_TOKEN); sin llave no se
// transcribe y el panel lo dice.
import { pool } from '../../../server/compat';
import type { ArchivoDeEntrega, ContenidoEntrega } from '../../lib/prework/tipos';
import { textoDeEntrega } from '../../lib/prework/tipos';
import { idiomaOEspanol, type Idioma } from '../../lib/prework/idioma';
import { filaAMision, type FilaMision, COLUMNAS_MISION } from './misiones';
import { descargar } from './storage';

export type ArchivoGuardado = ArchivoDeEntrega & { transcripcion?: string; mimeType?: string; /** El transcriptor no oyó voz: no hay texto ni se vuelve a intentar. */ sinVoz?: boolean };

/**
 * Lo que las pruebas reemplazan: la llamada real al modelo. Recibe el archivo, su nombre y el idioma del estudio (es, en o pt:
 * decirle al transcriptor en qué idioma habla la persona evita que «oiga» otro idioma); devuelve el texto.
 */
export const depsTranscribir: { transcribir: (archivo: Buffer, nombre: string, idioma: Idioma) => Promise<string>; activo: () => boolean } = {
  activo: () => !!process.env.ZITE_OPENAI_ACCESS_TOKEN,
  transcribir: async (archivo, nombre, idioma) => {
    const { default: OpenAI, toFile } = await import('openai');
    const client = new OpenAI({ apiKey: process.env.ZITE_OPENAI_ACCESS_TOKEN });
    const file = await toFile(archivo, nombre || 'audio');
    const r = await client.audio.transcriptions.create({ file, model: 'gpt-4o-transcribe', language: idioma });
    return r.text.trim();
  },
};

/** Frases que el transcriptor «oye» cuando no hay voz: son de los subtítulos de internet con los que se entrenó (en español, inglés y portugués, los tres idiomas de un estudio). */
const FRASES_INVENTADAS = [
  'subtítulos realizados por', 'subtitulos realizados por', 'amara.org', 'gracias por ver', 'suscríbete', 'suscribete', 'subtitles by',
  'thank you for watching', 'thanks for watching', 'please subscribe', 'like and subscribe', 'sous-titres', 'sous-titrage', 'untertitel',
  'obrigado por assistir', 'obrigada por assistir', 'valeu por assistir', 'legendas pela comunidade', 'legendas por', 'inscreva-se', 'se inscreva',
  'até o próximo vídeo', 'ate o proximo video',
];
/** Las letras del español, el inglés y el portugués (ã, õ, ç, â, ê, ô, à): lo que se escribe con otro alfabeto se toma como inventado. */
const LETRAS_LATINAS = /[a-záéíóúüñãõçâêôàìòù]/gi;
const LETRAS_DE_OTROS_ALFABETOS = /[\u0400-\u04FF\u0370-\u03FF\u0590-\u05FF\u0600-\u06FF\u0900-\u097F\u0E00-\u0E7F\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/g;

/**
 * Si lo que devolvió el transcriptor no es voz de verdad. Con silencio o puro ruido, los modelos de transcripción no contestan
 * vacío: inventan («Он былем.», «Gracias por ver el video», una palabra repetida), y de ahí la IA inventaba análisis enteros
 * (primera prueba real, 15-dic-2026). Se toma como «sin voz»: texto vacío, otro alfabeto, una de esas frases en un texto corto,
 * una o dos palabras para una grabación de 8 segundos o más, o la misma palabra repetida.
 */
export function transcripcionDudosa(texto: string, segundos?: number): boolean {
  const t = texto.trim();
  if (!t) return true;
  const latinas = (t.match(LETRAS_LATINAS) ?? []).length;
  const otras = (t.match(LETRAS_DE_OTROS_ALFABETOS) ?? []).length;
  if (otras > latinas) return true;
  const palabras = t.toLowerCase().split(/\s+/).map((p) => p.replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean);
  if (palabras.length === 0) return true;
  if (palabras.length <= 12 && FRASES_INVENTADAS.some((f) => t.toLowerCase().includes(f))) return true;
  if (palabras.length <= 2 && (segundos ?? 0) >= 8) return true;
  if (palabras.length >= 6 && new Set(palabras).size <= 2) return true;
  return false;
}

/**
 * Transcribe lo que falte de una entrega y lo guarda. `transcritos` son los archivos que quedaron con texto; `sinVoz`, los que el
 * transcriptor no pudo oír (quedan marcados y no se vuelven a intentar); 0 y 0 si no había nada pendiente o no hay llave.
 */
export async function transcribirEntrega(respuestaId: string): Promise<{ transcritos: number; sinVoz: number; transcripcion: string }> {
  const { rows } = await pool.query<{ contenido: ContenidoEntrega; archivos: ArchivoGuardado[]; mision: FilaMision; idioma: string | null }>(
    `select r.contenido, r.archivos, row_to_json(m) as mision, e.idioma
     from prework_respuestas r
       join (select ${COLUMNAS_MISION} from prework_misiones m) m on m.id = r.mision_id
       left join prework_estudios e on e.id = m.prework_estudio_id
     where r.id = $1`,
    [respuestaId],
  );
  const fila = rows[0];
  if (!fila) throw new Error('Respuesta no encontrada');
  const mision = filaAMision(fila.mision);
  const idioma = idiomaOEspanol(fila.idioma);
  const archivos = Array.isArray(fila.archivos) ? fila.archivos : [];
  const pendientes = archivos.filter((a) => (a.tipo === 'audio' || a.tipo === 'video') && !a.transcripcion && !a.sinVoz);

  let transcritos = 0;
  let sinVoz = 0;
  if (pendientes.length && depsTranscribir.activo()) {
    for (const a of pendientes) {
      try {
        const texto = await depsTranscribir.transcribir(await descargar(a.ruta), a.nombre ?? a.ruta.split('/').pop() ?? 'audio', idioma);
        if (transcripcionDudosa(texto, a.segundos)) { a.sinVoz = true; delete a.transcripcion; sinVoz++; }
        else { a.transcripcion = texto.trim(); delete a.sinVoz; transcritos++; }
      } catch (e) {
        console.error('[prework] no se pudo transcribir un archivo', { respuestaId, error: (e as Error).message });
      }
    }
  }
  const porRuta = Object.fromEntries(archivos.filter((a) => a.transcripcion).map((a) => [a.ruta, a.transcripcion!]));
  const rutasSinVoz = new Set(archivos.filter((a) => a.sinVoz).map((a) => a.ruta));
  const transcripcion = archivos.some((a) => a.transcripcion || a.sinVoz) ? textoDeEntrega(mision, fila.contenido, porRuta, { sinVoz: rutasSinVoz }) : '';
  if (transcritos + sinVoz > 0) {
    await pool.query(
      `update prework_respuestas set archivos = $2, transcripcion = $3, transcripcion_generada_at = now(), updated_at = now() where id = $1`,
      [respuestaId, JSON.stringify(archivos), transcripcion],
    );
  }
  return { transcritos, sinVoz, transcripcion };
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
