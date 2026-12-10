// Una entrega en texto plano para la IA y los exportes: todos los pasos, con la transcripción de cada nota de voz o video
// si ya existe. Lo usan analizarPreworkRespuesta y analizarPreworkEstudio (la IA de hoy solo lee texto; leer fotos es otra etapa).
import { textoDeEntrega, type ContenidoEntrega, type MisionBase } from '../../lib/prework/tipos';
import type { ArchivoGuardado } from './transcribir';

export interface FilaParaTexto { contenido: unknown; archivos: unknown; pasos: MisionBase['pasos'] }

const transcripcionesDe = (archivos: unknown): Record<string, string> =>
  Object.fromEntries(
    (Array.isArray(archivos) ? (archivos as ArchivoGuardado[]) : [])
      .filter((a) => a && typeof a.ruta === 'string' && a.transcripcion)
      .map((a) => [a.ruta, a.transcripcion as string]),
  );

/** El texto completo de la entrega (vacío si no tiene forma de entrega con pasos). */
export function textoDeRespuesta(f: FilaParaTexto): string {
  const c = f.contenido as ContenidoEntrega | null;
  if (!c || typeof c !== 'object' || !c.pasos || typeof c.pasos !== 'object') return '';
  return textoDeEntrega({ pasos: f.pasos }, c, transcripcionesDe(f.archivos));
}

/** Si hay algo que una IA de texto pueda leer: una respuesta escrita, una escala, opciones, un orden o una transcripción. */
export function tieneTextoParaAnalizar(f: FilaParaTexto): boolean {
  const c = f.contenido as ContenidoEntrega | null;
  if (!c || typeof c !== 'object' || !c.pasos || typeof c.pasos !== 'object') return false;
  const transcripciones = transcripcionesDe(f.archivos);
  return Object.values(c.pasos).some((r) => {
    if (!r || typeof r !== 'object') return false;
    if ('texto' in r && typeof r.texto === 'string' && r.texto.trim()) return true;
    if ('valor' in r || 'elegidas' in r || 'orden' in r) return true;
    if ('audio' in r && r.audio && transcripciones[r.audio.ruta]) return true;
    if ('video' in r && r.video && transcripciones[r.video.ruta]) return true;
    return false;
  });
}
