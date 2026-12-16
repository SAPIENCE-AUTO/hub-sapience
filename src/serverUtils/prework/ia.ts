// «Armar con IA» del plan de Prework (docs/prework.md): a partir de los insumos del estudio (las notas o el brief pegado, los
// archivos PDF/PowerPoint/Word/Excel/imagen y las reuniones de Notetaker; src/serverUtils/prework/insumos.ts), los días y una
// nota del equipo, Claude propone las misiones por día con sus pasos del catálogo (src/lib/prework/tipos.ts). Nada se guarda
// aquí: el endpoint generatePreworkPlan devuelve la propuesta y el panel crea como borrador solo las que el equipo elige.
//
// Reutiliza el cliente de Claude de los Filtros (src/serverUtils/formularios/claude.ts: el mensaje es una lista de bloques, así
// los PDF y las imágenes van completos y los insumos en caché; JSON validado con zod, un reintento, errores en palabras) con su
// propia skill (skill/prework.md). Lo que contesta la IA se normaliza con `normalizarPlan`: cada paso se vuelve un paso válido
// del catálogo (ids p1, p2…, topes, opciones sin repetir) o se descarta, y una misión sin pasos válidos se descarta; así lo que
// llega al panel siempre pasa por EntradaMisionZ y createPreworkMision no rechaza nada.
//
// «Pedir un ajuste» (16-dic-2026, como en Guías): el panel manda el plan tal como lo tiene (con lo que ya corrigió a mano) y
// lo que pide en una frase; la IA devuelve el plan completo con ese cambio y lo demás intacto (ajustarPlanConIA). Y el idioma
// del estudio (src/lib/prework/idioma.ts) manda sobre lo que lee el participante: la IA escribe títulos, instrucciones,
// preguntas, opciones y etiquetas en ese idioma; los supuestos siguen en español porque son para el equipo.
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { ZiteError } from '../../../server/compat';
import type { Insumos } from '../../lib/formularios/generador';
import { llamarJSON, type Contenido } from '../formularios/claude';
import { contenidoDeInsumos } from '../formularios/insumos';
import { PasoZ, TIPOS_DE_PASO, type Paso, type TipoPaso } from '../../lib/prework/tipos';
import { plantillas } from '../../lib/prework/plantillas';
import { IDIOMA_PARA_IA, NOMBRE_IDIOMA, type Idioma } from '../../lib/prework/idioma';
import { EntradaMisionZ, revisarEntrada, type EntradaMision } from './misiones';

export const MODELO_PLAN = process.env.PREWORK_MODELO_IA || 'claude-opus-5-5';
/** Hasta cuántos días se le piden a la IA (la agencia vende 3; etnografía digital 4 o 5). */
export const MAX_DIAS = 7;

const SKILL_DIR = path.join(import.meta.dirname, 'skill');
let systemCache: string | null = null;
/** El system prompt: la referencia del prework de Sapience (skill/prework.md). */
export function systemPromptPrework(): string {
  if (!systemCache) systemCache = fs.readFileSync(path.join(SKILL_DIR, 'prework.md'), 'utf8');
  return systemCache;
}

// ── Lo que contesta la IA (laxo a propósito: la normalización decide qué sirve) ──────────────────────────────────────

const PasoIAZ = z.object({
  tipo: z.string(),
  titulo: z.string(),
  ayuda: z.string().nullish(),
  obligatorio: z.boolean().nullish(),
  fotos: z.coerce.number().nullish(),
  textoConFoto: z.enum(['no', 'opcional', 'obligatorio']).nullish(),
  pistaTexto: z.string().nullish(),
  segundos: z.coerce.number().nullish(),
  largo: z.enum(['corto', 'largo']).nullish(),
  minPalabras: z.coerce.number().nullish(),
  escala: z.coerce.number().nullish(),
  etiquetaMin: z.string().nullish(),
  etiquetaMax: z.string().nullish(),
  porQue: z.boolean().nullish(),
  opciones: z.array(z.string()).nullish(),
  varias: z.boolean().nullish(),
  otro: z.boolean().nullish(),
  cuantas: z.coerce.number().nullish(),
});
export type PasoIA = z.infer<typeof PasoIAZ>;

const MisionIAZ = z.object({
  dia: z.coerce.number(),
  titulo: z.string(),
  instruccion: z.string().nullish(),
  diario: z.boolean().nullish(),
  estimuloTexto: z.string().nullish(),
  pasos: z.array(PasoIAZ).default([]),
});
export const PlanIAZ = z.object({ supuestos: z.array(z.string()).default([]), misiones: z.array(MisionIAZ) });
export type PlanIA = z.infer<typeof PlanIAZ>;

// ── Normalización: de lo que dijo la IA a misiones del catálogo ────────────────────────────────────────────────────

/** Una línea: espacios de más fuera, recortada a `n`. */
const linea = (s: string | null | undefined, n: number) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
/** Un párrafo: conserva los saltos de línea (una instrucción de dos frases, un concepto), quita el resto del ruido. */
const parrafo = (s: string | null | undefined, n: number) =>
  (s ?? '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, n);
const entero = (v: unknown, def: number, min: number, max: number) => {
  const x = Math.round(Number(v));
  return Number.isFinite(x) && v !== null && v !== undefined ? Math.min(max, Math.max(min, x)) : def;
};
/** Opciones sin repetir (sin distinguir mayúsculas), sin vacías, hasta `max`. */
function sinRepetidas(lista: unknown[] | null | undefined, max: number): string[] {
  const vistas = new Set<string>();
  const out: string[] = [];
  for (const o of lista ?? []) {
    const t = linea(String(o ?? ''), 80);
    if (!t || vistas.has(t.toLowerCase())) continue;
    vistas.add(t.toLowerCase());
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

/** Nombres con los que la IA podría llamar a un tipo, aunque el formato pide los del catálogo. */
const ALIAS: Record<string, TipoPaso> = {
  'nota de voz': 'voz', audio: 'voz', grabacion: 'voz', grabación: 'voz',
  fotos: 'foto', imagen: 'foto', imágenes: 'foto', imagenes: 'foto',
  'video corto': 'video',
  abierta: 'texto', escrito: 'texto',
  rating: 'escala', calificacion: 'escala', calificación: 'escala',
  opcion: 'opciones', opción: 'opciones', seleccion: 'opciones', selección: 'opciones', 'opcion multiple': 'opciones', 'opción múltiple': 'opciones',
  ranking: 'ordenar', orden: 'ordenar', ordena: 'ordenar',
};
export function tipoDePaso(texto: string): TipoPaso | null {
  const t = texto.toLowerCase().trim();
  if ((TIPOS_DE_PASO as readonly string[]).includes(t)) return t as TipoPaso;
  return ALIAS[t] ?? null;
}

/** Un paso de la IA → un paso válido del catálogo con el id dado, o null si no se puede (tipo desconocido, sin título, opciones insuficientes). */
export function pasoDesdeIA(p: PasoIA, id: string): Paso | null {
  const tipo = tipoDePaso(p.tipo);
  const titulo = linea(p.titulo, 200);
  if (!tipo || !titulo) return null;
  const ayuda = linea(p.ayuda, 300);
  const base = { id, titulo, ...(ayuda ? { ayuda } : {}), obligatorio: p.obligatorio ?? true };
  let candidato: unknown;
  switch (tipo) {
    case 'foto': {
      const pistaTexto = linea(p.pistaTexto, 120);
      candidato = { ...base, tipo, config: { max: entero(p.fotos, 1, 1, 10), texto: p.textoConFoto ?? (pistaTexto ? 'opcional' : 'no'), ...(pistaTexto ? { pistaTexto } : {}) } };
      break;
    }
    case 'voz': candidato = { ...base, tipo, config: { maxSegundos: entero(p.segundos, 90, 15, 300) } }; break;
    case 'video': candidato = { ...base, tipo, config: { maxSegundos: entero(p.segundos, 60, 10, 180) } }; break;
    case 'texto': candidato = { ...base, tipo, config: { largo: p.largo ?? 'largo', minPalabras: entero(p.minPalabras, 0, 0, 200) } }; break;
    case 'escala': {
      const max = [5, 7, 10].includes(Number(p.escala)) ? Number(p.escala) : 5;
      const etiquetaMin = linea(p.etiquetaMin, 40);
      const etiquetaMax = linea(p.etiquetaMax, 40);
      candidato = { ...base, tipo, config: { max, ...(etiquetaMin ? { etiquetaMin } : {}), ...(etiquetaMax ? { etiquetaMax } : {}), porQue: p.porQue ?? true } };
      break;
    }
    case 'opciones': {
      const opciones = sinRepetidas(p.opciones, 20);
      if (opciones.length < 2) return null;
      const varias = p.varias ?? false;
      candidato = { ...base, tipo, config: { opciones, varias, otro: p.otro ?? false, ...(varias && p.cuantas ? { max: entero(p.cuantas, opciones.length, 1, 20) } : {}) } };
      break;
    }
    case 'ordenar': {
      const opciones = sinRepetidas(p.opciones, 12);
      if (opciones.length < 2) return null;
      candidato = { ...base, tipo, config: { opciones, ...(p.cuantas ? { cuantas: entero(p.cuantas, opciones.length, 1, opciones.length) } : {}) } };
      break;
    }
  }
  const r = PasoZ.safeParse(candidato);
  return r.success ? r.data : null;
}

export interface PlanNormalizado {
  /** Listas para createPreworkMision: borrador, «Día N», orden dentro del día. */
  misiones: EntradaMision[];
  supuestos: string[];
  /** Cuántas misiones de la IA se tiraron por no tener ni un paso válido. */
  descartadas: number;
}

/** De la respuesta de la IA a misiones válidas del catálogo, por día (1..dias). Lo que no se pueda arreglar se descarta, no truena. */
export function normalizarPlan(plan: PlanIA, dias: number): PlanNormalizado {
  const porDia = new Map<number, EntradaMision[]>();
  let descartadas = 0;
  for (const m of plan.misiones) {
    const titulo = linea(m.titulo, 120);
    const pasos: Paso[] = [];
    for (const p of m.pasos) {
      if (pasos.length >= 8) break;
      const paso = pasoDesdeIA(p, `p${pasos.length + 1}`);
      if (paso) pasos.push(paso);
    }
    if (!titulo || pasos.length === 0) { descartadas++; continue; }
    const dia = entero(m.dia, 1, 1, Math.max(1, dias));
    const estimuloTexto = parrafo(m.estimuloTexto, 3000);
    const candidata = {
      titulo,
      instruccion: parrafo(m.instruccion, 2000),
      pasos,
      permiteVarias: !!m.diario,
      visibilidad: 'privada',
      ...(estimuloTexto ? { estimulo: { tipo: 'texto', texto: estimuloTexto } } : {}),
      modoProgramacion: 'relativo_inicio',
      diaRelativo: dia,
      estado: 'borrador',
      orden: porDia.get(dia)?.length ?? 0,
    };
    const r = EntradaMisionZ.safeParse(candidata);
    if (!r.success || revisarEntrada(r.data as EntradaMision)) { descartadas++; continue; }
    porDia.set(dia, [...(porDia.get(dia) ?? []), r.data as EntradaMision]);
  }
  const misiones = [...porDia.keys()].sort((a, b) => a - b).flatMap((d) => porDia.get(d)!);
  const supuestos = plan.supuestos.map((s) => linea(s, 300)).filter(Boolean).slice(0, 12);
  return { misiones, supuestos, descartadas };
}

// ── El mensaje a la IA ─────────────────────────────────────────────────────────────────────────────────────────────

/** Un paso del catálogo en el formato plano que se le pide a la IA (para los ejemplos). */
function aplanarPaso(s: Paso): Record<string, unknown> {
  const base: Record<string, unknown> = { tipo: s.tipo, titulo: s.titulo, ...(s.ayuda ? { ayuda: s.ayuda } : {}), ...(s.obligatorio ? {} : { obligatorio: false }) };
  switch (s.tipo) {
    case 'foto': return { ...base, fotos: s.config.max, textoConFoto: s.config.texto, ...(s.config.pistaTexto ? { pistaTexto: s.config.pistaTexto } : {}) };
    case 'voz': case 'video': return { ...base, segundos: s.config.maxSegundos };
    case 'texto': return { ...base, largo: s.config.largo, minPalabras: s.config.minPalabras };
    case 'escala': return { ...base, escala: s.config.max, etiquetaMin: s.config.etiquetaMin, etiquetaMax: s.config.etiquetaMax, porQue: s.config.porQue };
    case 'opciones': return { ...base, opciones: s.config.opciones, varias: s.config.varias, otro: s.config.otro };
    case 'ordenar': return { ...base, opciones: s.config.opciones, ...(s.config.cuantas ? { cuantas: s.config.cuantas } : {}) };
  }
}

/** Las 12 misiones de siempre, como ejemplos de tono y forma (sin día: el brief decide), en el idioma del estudio. */
export const ejemplosDePlantillas = (idioma: Idioma = 'es') =>
  plantillas(idioma).map((p) => ({
    titulo: p.mision.titulo,
    instruccion: p.mision.instruccion,
    ...(p.mision.permiteVarias ? { diario: true } : {}),
    ...(p.mision.estimulo?.tipo === 'texto' ? { estimuloTexto: p.mision.estimulo.texto } : {}),
    pasos: p.mision.pasos.map(aplanarPaso),
  }));

const FORMATO = `Responde solo con este JSON (sin texto antes ni después, sin bloques de código):
{"supuestos": ["lo que decidiste sin que el brief lo resolviera, y lo que dejaste fuera"],
 "misiones": [{"dia": 1, "titulo": "Tu refri por dentro", "instruccion": "una o dos frases para el participante", "diario": false,
   "estimuloTexto": "solo si la misión muestra un concepto o un texto; si no, omítelo",
   "pasos": [
     {"tipo": "foto", "titulo": "pregunta o instrucción del paso", "ayuda": "una línea opcional", "obligatorio": true, "fotos": 3, "textoConFoto": "no | opcional | obligatorio", "pistaTexto": "lo que se lee en el cuadro de texto, si lo hay"},
     {"tipo": "voz", "titulo": "...", "segundos": 90},
     {"tipo": "video", "titulo": "...", "segundos": 60},
     {"tipo": "texto", "titulo": "...", "largo": "corto | largo", "minPalabras": 0},
     {"tipo": "escala", "titulo": "...", "escala": 5, "etiquetaMin": "Nada", "etiquetaMax": "Muchísimo", "porQue": true},
     {"tipo": "opciones", "titulo": "...", "opciones": ["de 3 a 6"], "varias": false, "otro": true},
     {"tipo": "ordenar", "titulo": "...", "opciones": ["de 2 a 12"], "cuantas": 3}
   ]}]}
Cada misión lleva de 1 a 4 pasos, en el orden en que se contestan; «tipo» es uno de: foto, voz, video, texto, escala, opciones, ordenar.`;

export interface PedidoDePlan {
  /** Lo que lee la IA: notas, archivos y reuniones guardados del estudio (ya comprobado que hay algo). */
  insumos: Insumos;
  dias: number;
  nota?: string;
  /** Nombre del proyecto y del estudio, para que la IA sepa de qué estudio es (no para nombrarlo frente al participante). */
  proyecto: string;
  /** En qué idioma lee el participante (el del estudio); si no viene, español. */
  idioma?: Idioma;
  signal?: AbortSignal;
}

/** La instrucción del idioma: solo cuando el participante no lee en español (así el pedido en español queda igual que siempre). */
export function instruccionDeIdioma(idioma: Idioma | undefined): string {
  if (!idioma || idioma === 'es') return '';
  return `\nIdioma del participante: ${NOMBRE_IDIOMA[idioma].toLowerCase()}. Todo lo que lee el participante (títulos de las misiones, instrucciones, preguntas y ayudas de los pasos, pistas de texto, opciones, etiquetas de las escalas y estímulos de texto) va en ${IDIOMA_PARA_IA[idioma]}, con la misma voz: de tú, sobrio y cálido, sin tono de IA. Los «supuestos» siguen en español, porque son para el equipo. No mezcles idiomas dentro de una misión.`;
}

/** El pedido, que va como último bloque del mensaje, después de los insumos (contenidoDeInsumos). */
export function promptPlan(e: Pick<PedidoDePlan, 'dias' | 'nota' | 'proyecto' | 'idioma'>): string {
  const dias = Math.min(MAX_DIAS, Math.max(1, e.dias));
  return `Arma el plan de prework de ${dias} día${dias === 1 ? '' : 's'} a partir de los insumos de arriba (el brief o las notas del equipo, la propuesta, la transcripción del kick-off; si van archivos adjuntos, léelos completos), con las reglas de la referencia: dos misiones por día (una ligera y una con más pasos), de 2 a 5 minutos cada una, pasos solo del catálogo, la foto primero y el porqué en nota de voz, de tú y con palabras de consumidor, primero lo espontáneo, sin nombrar la marca del cliente salvo que los insumos lo pidan. El día 1 abre con conocer a la persona; el último día cierra con lo que se llevará a la sesión. Las misiones se crean como borrador y el equipo las revisa, así que escríbelas completas, listas para publicar. Anota en «supuestos» lo que decidiste sin que los insumos lo resolvieran y lo que dejaste fuera por falta de días.

Proyecto: ${linea(e.proyecto, 200) || 'sin nombre'}
Días del prework: ${dias}${e.nota?.trim() ? `\nNota del equipo (manda sobre los insumos en lo que diga): ${parrafo(e.nota, 2000)}` : ''}${instruccionDeIdioma(e.idioma)}

Ejemplos de misiones de la agencia, por el tono y la forma (no las copies si los insumos piden otra cosa; adáptalas a la categoría del estudio):
${JSON.stringify(ejemplosDePlantillas(e.idioma ?? 'es'))}

${FORMATO}`;
}

// ── «Pedir un ajuste»: el plan que ya hay, con un cambio ──────────────────────────────────────────────────────────

/** Una misión del panel en el formato plano que entiende la IA (el mismo de los ejemplos y de su respuesta). */
export function aplanarMision(m: EntradaMision): Record<string, unknown> {
  return {
    dia: m.modoProgramacion === 'relativo_inicio' ? m.diaRelativo ?? 1 : 1,
    titulo: m.titulo,
    instruccion: m.instruccion,
    ...(m.permiteVarias ? { diario: true } : {}),
    ...(m.estimulo?.tipo === 'texto' ? { estimuloTexto: m.estimulo.texto } : {}),
    pasos: m.pasos.map(aplanarPaso),
  };
}

export interface PedidoDeAjuste {
  /** Los insumos del estudio, si los hay (van primero, en caché, para que el ajuste no pierda el contexto del brief). */
  insumos: Insumos | null;
  /** El plan tal como lo tiene el panel ahorita, con lo que el equipo ya corrigió a mano. */
  plan: { misiones: EntradaMision[]; supuestos: string[] };
  /** Lo que se pide, en una frase («que el día 2 sea sobre la compra», «menos pasos en la del refri», «quita la escala»). */
  pedido: string;
  dias: number;
  proyecto: string;
  idioma?: Idioma;
  signal?: AbortSignal;
}

/** El pedido del ajuste: el plan en JSON, el cambio, y la regla de conservar todo lo demás. */
export function promptAjuste(e: Pick<PedidoDeAjuste, 'plan' | 'pedido' | 'dias' | 'proyecto' | 'idioma'>): string {
  const dias = Math.min(MAX_DIAS, Math.max(1, e.dias));
  return `Este es el plan de prework actual de ${dias} día${dias === 1 ? '' : 's'}, en JSON (el equipo ya lo revisó y corrigió a mano):
${JSON.stringify({ supuestos: e.plan.supuestos, misiones: e.plan.misiones.map(aplanarMision) })}

Proyecto: ${linea(e.proyecto, 200) || 'sin nombre'}${instruccionDeIdioma(e.idioma)}

Se pide este ajuste:
"${parrafo(e.pedido, 2000)}"

Aplica el ajuste y conserva todo lo demás tal cual: los mismos títulos, instrucciones, pasos y opciones, en el mismo orden y en los mismos días, salvo lo que el ajuste pida cambiar. No agregues misiones ni pasos que no se pidieron. Si el ajuste pide algo que no cabe en ${dias} día${dias === 1 ? '' : 's'}, contradice la referencia o no se entiende, haz lo que sí se pueda y dilo en «supuestos». Responde con el plan completo.
${FORMATO}`;
}

/**
 * Tope de salida de la llamada. Con esfuerzo alto el modelo piensa largo antes de contestar y eso cuenta como salida: con
 * 8,000 la primera corrida real (15-dic-2026) se cortó «por largo» y el panel no recibió nada. Es un tope, no un gasto: solo se
 * paga lo que de verdad contesta (un plan de 3 días son unos miles de tokens).
 */
export const MAX_TOKENS_PLAN = 32_000;

/** Inyectable para las pruebas (una IA de mentira que contesta un plan). */
export const depsIA = {
  llamar: (opts: { usuario: Contenido; signal?: AbortSignal }): Promise<PlanIA> =>
    llamarJSON({ usuario: opts.usuario, sistema: systemPromptPrework(), esquema: PlanIAZ, modelo: MODELO_PLAN, esfuerzo: 'high', maxTokens: MAX_TOKENS_PLAN, signal: opts.signal }),
};

/** Pide el plan a la IA (los insumos primero, el pedido al final) y lo deja listo para el panel. Truena en claro si no salió ni una misión válida. */
export async function armarPlanConIA(e: PedidoDePlan): Promise<PlanNormalizado> {
  const usuario: Contenido = [...(await contenidoDeInsumos(e.insumos)), { type: 'text', text: promptPlan(e) }];
  const plan = await depsIA.llamar({ usuario, signal: e.signal });
  const r = normalizarPlan(plan, e.dias);
  if (r.misiones.length === 0) throw new ZiteError({ code: 'INTERNAL_ERROR', message: 'La IA no devolvió misiones válidas. Vuelve a intentar.' });
  return r;
}

/** Pide a la IA el plan con un ajuste (los insumos primero si los hay, luego el plan y el cambio) y lo deja listo para el panel. */
export async function ajustarPlanConIA(e: PedidoDeAjuste): Promise<PlanNormalizado> {
  if (!e.pedido.trim()) throw new ZiteError({ code: 'BAD_REQUEST', message: 'Escribe qué quieres cambiar del plan.' });
  if (e.plan.misiones.length === 0) throw new ZiteError({ code: 'BAD_REQUEST', message: 'No hay misiones que ajustar.' });
  const usuario: Contenido = [...(e.insumos ? await contenidoDeInsumos(e.insumos) : []), { type: 'text', text: promptAjuste(e) }];
  const plan = await depsIA.llamar({ usuario, signal: e.signal });
  const r = normalizarPlan(plan, e.dias);
  if (r.misiones.length === 0) throw new ZiteError({ code: 'INTERNAL_ERROR', message: 'La IA no devolvió misiones válidas con ese ajuste. El plan se queda como estaba; vuelve a intentar.' });
  return r;
}
