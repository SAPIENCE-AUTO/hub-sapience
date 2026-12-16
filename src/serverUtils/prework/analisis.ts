// El análisis con IA de las entregas del Prework, honesto a fuerza: la IA VE las fotos (reducidas, fotos.ts), lee las
// transcripciones y los textos paso por paso, y recibe dicho en claro lo que no se puede leer (una foto casi negra, una nota
// sin sonido, una grabación sin transcribir). El servidor junta esa lista por su cuenta (`sinLeer`), así que aparece aunque la
// IA la omita. Se llama a Claude con el cliente de los Filtros (formularios/claude.ts) y la referencia skill/analisis.md.
// Antes (prototipo de septiembre) el análisis era gpt-4o solo con texto: recibía «1 foto» y el título del paso, y de ahí
// inventaba lo que la foto mostraba; en la primera prueba real (15-dic-2026) además una nota sin sonido se transcribió como
// «Он былем.» y el análisis construyó una «identidad cultural» de eso.
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { ZiteError } from '../../../server/compat';
import { llamarJSON, type Contenido } from '../formularios/claude';
import type { ContenidoEntrega, MisionBase } from '../../lib/prework/tipos';
import { descargar } from './storage';
import { fotoParaIA, UMBRAL_OSCURA } from './fotos';
import type { ArchivoGuardado } from './transcribir';

export const MODELO_ANALISIS = process.env.PREWORK_MODELO_ANALISIS || 'claude-opus-5-5';
/** Tope de salida: con esfuerzo medio lo que el modelo piensa cuenta aquí; la respuesta en sí son unos cientos de tokens. */
export const MAX_TOKENS_ANALISIS = 16_000;
/** Fotos que se adjuntan como máximo en el análisis de un estudio (las entregas más recientes primero); el resto se anuncia sin adjuntar. */
export const MAX_FOTOS_ESTUDIO = 40;
/** Fotos que se adjuntan como máximo al analizar una sola entrega. */
export const MAX_FOTOS_ENTREGA = 20;
export const MAX_CARACTERES = 600_000;

const SKILL_DIR = path.join(import.meta.dirname, 'skill');
let systemCache: string | undefined;

/** El system prompt: la referencia de cómo leer entregas (skill/analisis.md). */
export function systemPromptAnalisis(): string {
  if (!systemCache) systemCache = fs.readFileSync(path.join(SKILL_DIR, 'analisis.md'), 'utf8');
  return systemCache;
}

export const AnalisisEntregaZ = z.object({
  resumen: z.string().min(1),
  porPaso: z.array(z.object({ paso: z.string(), loQueHay: z.string() })).default([]),
  sinLeer: z.array(z.string()).default([]),
  tagsSugeridos: z.array(z.string()).max(6).default([]),
});
export type AnalisisEntrega = z.infer<typeof AnalisisEntregaZ>;

export const AnalisisEstudioZ = z.object({
  resumenGeneral: z.string().min(1),
  porMision: z.array(z.object({ mision: z.string(), loQueSeVe: z.string() })).default([]),
  porPersona: z.array(z.object({ persona: z.string(), loQueDice: z.string() })).default([]),
  temas: z.array(z.object({ tema: z.string(), detalle: z.string() })).max(8).default([]),
  sinLeer: z.array(z.string()).default([]),
  alertas: z.array(z.string()).default([]),
});
export type AnalisisEstudio = z.infer<typeof AnalisisEstudioZ>;

export interface EntregaParaIA {
  mision: Pick<MisionBase, 'titulo' | 'instruccion' | 'pasos'>;
  contenido: ContenidoEntrega;
  archivos: ArchivoGuardado[];
  participanteNombre: string;
  entregadaAt?: string | Date | null;
}

/** Inyectable para las pruebas: la llamada a la IA y la lectura de cada foto. */
export const depsAnalisis = {
  llamar: <S extends z.ZodTypeAny>(opts: { usuario: Contenido; sistema: string; esquema: S; signal?: AbortSignal }): Promise<z.infer<S>> =>
    llamarJSON({ usuario: opts.usuario, sistema: opts.sistema, esquema: opts.esquema, modelo: MODELO_ANALISIS, esfuerzo: 'medium', maxTokens: MAX_TOKENS_ANALISIS, signal: opts.signal }),
  leerFoto: async (ruta: string) => fotoParaIA(await descargar(ruta)),
};

/** Lo guardado en prework_respuestas.contenido, con forma segura aunque venga del prototipo viejo. */
export function contenidoSeguro(x: unknown): ContenidoEntrega {
  const c = x as { pasos?: unknown } | null;
  return c && typeof c === 'object' && c.pasos && typeof c.pasos === 'object' ? (c as ContenidoEntrega) : { pasos: {} };
}

const fecha = (d?: string | Date | null) => {
  if (!d) return '';
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? '' : t.toISOString().slice(0, 10);
};
const comillas = (t: string) => `«${t.trim()}»`;
const mayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * Los bloques de una entrega para la IA: el texto paso por paso y cada foto como imagen (mientras alcance `presupuesto.fotos`),
 * con lo que no se puede leer dicho en claro. `legible` dice si hay algo que una IA pueda leer de verdad (una foto que se ve, un
 * texto, una transcripción, una escala…); `sinLeer` junta lo que no, con persona y paso, para que el resultado lo traiga siempre.
 */
export async function bloquesDeEntrega(e: EntregaParaIA, presupuesto: { fotos: number }, titulo: string): Promise<{ bloques: Contenido; sinLeer: string[]; legible: boolean }> {
  const bloques: Contenido = [];
  const sinLeer: string[] = [];
  let legible = false;
  const lineas: string[] = [
    `${titulo}: ${e.participanteNombre} — misión «${e.mision.titulo}»${e.mision.instruccion ? ` (lo que se le pidió: ${e.mision.instruccion})` : ''}${fecha(e.entregadaAt) ? `, entregada el ${fecha(e.entregadaAt)}` : ''}`,
  ];
  const vaciar = () => { if (lineas.length) { bloques.push({ type: 'text', text: lineas.join('\n') }); lineas.length = 0; } };
  let n = 0;
  for (const paso of e.mision.pasos) {
    n++;
    const r = e.contenido.pasos[paso.id];
    const cab = `Paso ${n} «${paso.titulo}»`;
    if (!r || typeof r !== 'object') { lineas.push(`${cab}: sin contestar`); continue; }
    if ('fotos' in r) {
      lineas.push(`${cab} (foto): ${r.fotos.length} foto${r.fotos.length === 1 ? '' : 's'}${r.texto?.trim() ? `, con esta línea de la persona: ${comillas(r.texto)}` : ''}`);
      if (r.texto?.trim()) legible = true;
      for (let i = 0; i < r.fotos.length; i++) {
        const f = r.fotos[i];
        const etiqueta = `Foto ${i + 1} del paso «${paso.titulo}» de ${e.participanteNombre}`;
        if (presupuesto.fotos <= 0) { lineas.push(`${etiqueta}: no va adjunta (se llegó al tope de fotos por análisis)`); continue; }
        const foto = await depsAnalisis.leerFoto(f.ruta).catch(() => null);
        if (!foto) { lineas.push(`${etiqueta}: no se pudo leer el archivo`); sinLeer.push(`${etiqueta}: no se pudo leer el archivo`); continue; }
        presupuesto.fotos--;
        const oscura = f.aviso === 'oscura' || (foto.brillo !== null && foto.brillo < UMBRAL_OSCURA);
        if (oscura) {
          const aviso = `${etiqueta}: salió casi negra, no se distingue nada`;
          lineas.push(`${aviso} (brillo medio ${foto.brillo === null ? 'muy bajo' : `${Math.round(foto.brillo)} de 255`}); va adjunta solo para que lo compruebes, no describas lo que no se ve`);
          sinLeer.push(aviso);
        } else {
          lineas.push(`${etiqueta}: va adjunta a continuación`);
          legible = true;
        }
        vaciar();
        bloques.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: foto.base64 } });
      }
      continue;
    }
    if ('audio' in r || 'video' in r) {
      const que = 'audio' in r ? 'nota de voz' : 'video';
      const ruta = 'audio' in r ? r.audio.ruta : r.video.ruta;
      const a = e.archivos.find((x) => x.ruta === ruta);
      if (a?.transcripcion) { lineas.push(`${cab} (${que}, transcrita): ${comillas(a.transcripcion)}`); legible = true; }
      else if (a?.sinVoz) {
        lineas.push(`${cab} (${que}): SIN SONIDO, no se escuchó nada; no hay nada que leer de aquí`);
        sinLeer.push(`${mayuscula(que)} del paso «${paso.titulo}» de ${e.participanteNombre}: sin sonido, no se escuchó nada`);
      } else {
        lineas.push(`${cab} (${que}): todavía sin transcribir; no hay texto que leer`);
        sinLeer.push(`${mayuscula(que)} del paso «${paso.titulo}» de ${e.participanteNombre}: sin transcribir todavía`);
      }
      continue;
    }
    if ('texto' in r) { lineas.push(`${cab} (texto): ${comillas(r.texto)}`); legible = true; continue; }
    if ('valor' in r) {
      lineas.push(`${cab} (escala): ${r.valor}${paso.tipo === 'escala' ? ` de ${paso.config.max}` : ''}${r.porQue?.trim() ? `, y por qué: ${comillas(r.porQue)}` : ''}`);
      legible = true;
      continue;
    }
    if ('elegidas' in r) { lineas.push(`${cab} (opciones): ${[...r.elegidas, ...(r.otro ? [`Otro: ${r.otro}`] : [])].join(', ') || 'sin elegir'}`); legible = true; continue; }
    if ('orden' in r) { lineas.push(`${cab} (ordenar): ${r.orden.map((o, i) => `${i + 1}. ${o}`).join('  ')}`); legible = true; continue; }
  }
  vaciar();
  return { bloques, sinLeer, legible };
}

/** Une lo que el servidor sabe que no se pudo leer con lo que dijo la IA, sin repetidos (lo del servidor primero). */
export function unirSinLeer(servidor: string[], ia: string[]): string[] {
  const vistos = new Set<string>();
  const salida: string[] = [];
  for (const s of [...servidor, ...ia]) {
    const clave = s.trim().toLowerCase().replace(/[.\s]+$/, '');
    if (!clave || vistos.has(clave)) continue;
    vistos.add(clave);
    salida.push(s.trim());
  }
  return salida;
}

const PEDIDO_ENTREGA = `Lee esta entrega con las reglas de la referencia y contesta solo con JSON de esta forma:
{"resumen": "dos o tres frases", "porPaso": [{"paso": "título del paso tal cual", "loQueHay": "lo que de verdad hay en ese paso"}], "sinLeer": ["lo que no se pudo leer"], "tagsSugeridos": ["hasta cuatro etiquetas cortas en minúsculas"]}`;

const PEDIDO_ESTUDIO = `Lee todas las entregas de arriba con las reglas de la referencia y contesta solo con JSON de esta forma:
{"resumenGeneral": "de cuatro a seis frases sobre el conjunto", "porMision": [{"mision": "título de la misión", "loQueSeVe": "qué se ve y qué dicen en esa misión, con ejemplos con nombre"}], "porPersona": [{"persona": "nombre", "loQueDice": "qué mandó y qué dice, en una o dos frases"}], "temas": [{"tema": "...", "detalle": "en qué entregas aparece"}], "sinLeer": ["lo que no se pudo leer, con persona y misión"], "alertas": ["solo lo que requiere que el equipo haga algo"]}`;

/**
 * El análisis de una entrega. Si no hay nada legible (todo salió negro o sin sonido), no se llama a la IA: la respuesta honesta
 * ya se sabe y se arma aquí.
 */
export async function analizarEntrega(e: EntregaParaIA, signal?: AbortSignal): Promise<AnalisisEntrega> {
  const { bloques, sinLeer, legible } = await bloquesDeEntrega(e, { fotos: MAX_FOTOS_ENTREGA }, 'ENTREGA');
  if (!legible) {
    if (sinLeer.length === 0) throw new ZiteError({ code: 'BAD_REQUEST', message: 'Esta entrega no tiene nada que leer todavía.' });
    return {
      resumen: `${e.participanteNombre} entregó «${e.mision.titulo}», pero no hay nada que leer. ${sinLeer.join('. ')}.`,
      porPaso: [],
      sinLeer,
      tagsSugeridos: [],
    };
  }
  const usuario: Contenido = [...bloques, { type: 'text', text: PEDIDO_ENTREGA }];
  const r = await depsAnalisis.llamar({ usuario, sistema: systemPromptAnalisis(), esquema: AnalisisEntregaZ, signal });
  return { ...r, sinLeer: unirSinLeer(sinLeer, r.sinLeer) };
}

export interface PedidoEstudio { estudioNombre: string; proyectoNombre: string; entregas: EntregaParaIA[]; signal?: AbortSignal }

/** El análisis de un estudio: todas las entregas (de la más reciente a la más vieja) en una sola lectura, con hasta MAX_FOTOS_ESTUDIO fotos. */
export async function analizarEstudio(p: PedidoEstudio): Promise<AnalisisEstudio> {
  const personas = new Set(p.entregas.map((e) => e.participanteNombre)).size;
  const bloques: Contenido = [{
    type: 'text',
    text: `ESTUDIO «${p.estudioNombre}» del proyecto «${p.proyectoNombre}»: ${p.entregas.length} entrega${p.entregas.length === 1 ? '' : 's'} de ${personas} persona${personas === 1 ? '' : 's'}, de la más reciente a la más vieja.`,
  }];
  const presupuesto = { fotos: MAX_FOTOS_ESTUDIO };
  const sinLeer: string[] = [];
  let legibles = 0;
  for (let i = 0; i < p.entregas.length; i++) {
    const r = await bloquesDeEntrega(p.entregas[i], presupuesto, `ENTREGA ${i + 1} de ${p.entregas.length}`);
    bloques.push(...r.bloques);
    sinLeer.push(...r.sinLeer);
    if (r.legible) legibles++;
  }
  if (legibles === 0) {
    throw new ZiteError({
      code: 'BAD_REQUEST',
      message: sinLeer.length ? `No hay nada que leer todavía: ${sinLeer.slice(0, 3).join('; ')}${sinLeer.length > 3 ? '…' : ''}.` : 'No hay entregas que leer todavía.',
    });
  }
  const caracteres = bloques.reduce((s, b) => s + (b.type === 'text' ? b.text.length : 0), 0);
  if (caracteres > MAX_CARACTERES) throw new ZiteError({ code: 'BAD_REQUEST', message: 'Hay demasiado texto para leerlo junto. Analiza entrega por entrega.' });
  const usuario: Contenido = [...bloques, { type: 'text', text: PEDIDO_ESTUDIO }];
  const r = await depsAnalisis.llamar({ usuario, sistema: systemPromptAnalisis(), esquema: AnalisisEstudioZ, signal: p.signal });
  return { ...r, sinLeer: unirSinLeer(sinLeer, r.sinLeer) };
}
