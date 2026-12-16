// Los archivos de los participantes del Prework (fotos de su casa, su voz, sus videos) van al mismo bucket PRIVADO que las fotos
// de los Filtros, en la carpeta prework/<participante>/…; el equipo los ve con ligas firmadas de 10 minutos y nada queda público.
// Las imágenes de estímulo que sube el equipo van a prework/estimulos/… en el mismo bucket.
import { getSupabaseAdmin } from '../../../server/supabaseAdmin';

export const BUCKET = process.env.PREWORK_BUCKET ?? process.env.FORMULARIOS_BUCKET ?? 'formularios';

export const carpetaDe = (participanteId: string) => `prework/${participanteId}/`;
export const CARPETA_ESTIMULOS = 'prework/estimulos/';

/** Una ruta que esta persona pudo haber subido (su carpeta, sin trucos de «..»). */
export function esRutaDe(participanteId: string, ruta: string): boolean {
  return ruta.startsWith(carpetaDe(participanteId)) && !ruta.includes('..') && ruta.length <= 300;
}

export const esRutaDeEstimulo = (ruta: string) => ruta.startsWith(CARPETA_ESTIMULOS) && !ruta.includes('..') && ruta.length <= 300;

/** Lo que habla con Supabase Storage; las pruebas lo reemplazan por una versión en memoria. */
export const depsStorage = {
  async subir(ruta: string, data: Buffer, contentType: string): Promise<void> {
    const { error } = await getSupabaseAdmin().storage.from(BUCKET).upload(ruta, data, { contentType, upsert: false });
    if (error) throw new Error(`No se pudo guardar el archivo: ${error.message}`);
  },
  async firmar(rutas: string[], segundos: number): Promise<Record<string, string>> {
    const { data, error } = await getSupabaseAdmin().storage.from(BUCKET).createSignedUrls(rutas, segundos);
    if (error || !data) return {};
    return Object.fromEntries(data.filter((d) => d.signedUrl && d.path).map((d) => [d.path as string, d.signedUrl as string]));
  },
  async descargar(ruta: string): Promise<Buffer> {
    const { data, error } = await getSupabaseAdmin().storage.from(BUCKET).download(ruta);
    if (error || !data) throw new Error(`No se pudo leer el archivo: ${error?.message ?? 'sin datos'}`);
    return Buffer.from(await data.arrayBuffer());
  },
  async borrar(rutas: string[]): Promise<void> {
    const { error } = await getSupabaseAdmin().storage.from(BUCKET).remove(rutas);
    if (error) console.error('[prework] no se pudieron borrar archivos de Storage', { total: rutas.length, error: error.message });
  },
  /** Una liga firmada que descarga con nombre (los exportes: zip, PowerPoint, PDF). */
  async firmarDescarga(ruta: string, segundos: number, nombre: string): Promise<string> {
    const { data, error } = await getSupabaseAdmin().storage.from(BUCKET).createSignedUrl(ruta, segundos, { download: nombre });
    if (error || !data) throw new Error(`No se pudo firmar la liga de descarga: ${error?.message ?? 'sin datos'}`);
    return data.signedUrl;
  },
};

/** Los archivos que baja el equipo (zip de fotos, PowerPoint, fichas en PDF) van aquí, por estudio; se firman con nombre por 1 hora. */
export const CARPETA_EXPORTES = 'prework/exportes/';
export const urlFirmadaDescarga = (ruta: string, segundos: number, nombre: string) => depsStorage.firmarDescarga(ruta, segundos, nombre);

export const subirArchivo = (ruta: string, data: Buffer, contentType: string) => depsStorage.subir(ruta, data, contentType);

/** Ligas firmadas (10 min) de varias rutas, por ruta. Las que fallan simplemente no vienen. */
export async function urlsFirmadas(rutas: string[], segundos = 600): Promise<Record<string, string>> {
  const unicas = [...new Set(rutas.filter(Boolean))];
  if (unicas.length === 0) return {};
  return depsStorage.firmar(unicas, segundos);
}

/** El archivo entero (para transcribir una nota de voz). */
export const descargar = (ruta: string) => depsStorage.descargar(ruta);

export async function borrar(rutas: string[]): Promise<void> {
  if (rutas.length === 0) return;
  await depsStorage.borrar(rutas);
}
