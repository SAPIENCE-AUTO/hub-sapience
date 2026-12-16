// El catálogo de actividades del Prework y sus reglas. Lo comparten el servidor (src/serverUtils/prework, src/api/*Prework*),
// el portal del participante (src/pages/Prework*) y el panel del equipo (src/components/project-hub/Prework*); por eso vive aquí.
//
// Una misión es lo que el participante contesta de una sentada («Tu refri por dentro», «Misión de compra»): trae una
// instrucción, un estímulo opcional (una imagen, un texto o una liga que ve antes de contestar) y de 1 a 8 PASOS. Cada paso es
// de un tipo del catálogo (foto, nota de voz, video, texto, escala, opciones u ordenar) y guarda su propia respuesta. Así una
// «misión de compra» es foto del anaquel + qué compraste (opciones) + por qué (nota de voz), sin un tipo especial para cada
// combinación. Una entrega es la respuesta a una misión; si la misión «permite varias» (un diario), la misma persona puede
// entregar más de una vez.
//
// En la base: prework_misiones.configuracion = { pasos, estimulo } (jsonb), prework_misiones.tipo = el tipo del primer paso
// (solo para listar), prework_respuestas.contenido = { pasos: { [pasoId]: respuesta } } y prework_respuestas.archivos = los
// archivos de la entrega aplanados (ver archivosDeEntrega). Los archivos son rutas en el bucket privado, nunca ligas públicas.
import { z } from 'zod';

export const TIPOS_DE_PASO = ['foto', 'voz', 'video', 'texto', 'escala', 'opciones', 'ordenar'] as const;
export type TipoPaso = (typeof TIPOS_DE_PASO)[number];

/** Qué es cada tipo, en palabras del equipo, y qué forma tiene lo que guarda. */
export const PASOS: Record<TipoPaso, { nombre: string; pide: string; respuesta: 'fotos' | 'audio' | 'video' | 'texto' | 'numero' | 'opciones' | 'orden' }> = {
  foto: { nombre: 'Foto', pide: 'Una o varias fotos desde el celular, con una línea de texto si se pide', respuesta: 'fotos' },
  voz: { nombre: 'Nota de voz', pide: 'Graba con el micrófono del celular; se transcribe sola', respuesta: 'audio' },
  video: { nombre: 'Video corto', pide: 'Graba con la cámara o sube un video corto', respuesta: 'video' },
  texto: { nombre: 'Texto', pide: 'Escribe una respuesta corta o larga', respuesta: 'texto' },
  escala: { nombre: 'Escala', pide: 'Califica del 1 al 5, 7 o 10, y dice por qué si se pide', respuesta: 'numero' },
  opciones: { nombre: 'Opciones', pide: 'Elige una o varias de una lista, con «Otro» si se pide', respuesta: 'opciones' },
  ordenar: { nombre: 'Ordenar', pide: 'Acomoda una lista en orden, de lo que más a lo que menos', respuesta: 'orden' },
};

// ── Lo que configura el equipo en cada paso ─────────────────────────────────────────────────────────────────────────────

export const ConfigFotoZ = z.object({
  /** Cuántas fotos puede subir (1 a 10). */
  max: z.number().int().min(1).max(10).default(1),
  /** Si además escribe una línea: no se pide, es opcional o es obligatoria. */
  texto: z.enum(['no', 'opcional', 'obligatorio']).default('opcional'),
  /** Lo que se lee en el cuadro de texto («¿Qué es lo que nunca falta?»). */
  pistaTexto: z.string().max(120).optional(),
});
export const ConfigVozZ = z.object({ maxSegundos: z.number().int().min(15).max(300).default(90) });
export const ConfigVideoZ = z.object({ maxSegundos: z.number().int().min(10).max(180).default(60) });
export const ConfigTextoZ = z.object({
  largo: z.enum(['corto', 'largo']).default('largo'),
  /** 0 = sin mínimo. */
  minPalabras: z.number().int().min(0).max(200).default(0),
});
export const ConfigEscalaZ = z.object({
  max: z.union([z.literal(5), z.literal(7), z.literal(10)]).default(5),
  etiquetaMin: z.string().max(40).optional(),
  etiquetaMax: z.string().max(40).optional(),
  /** Si después de calificar se le pide «¿por qué?» (texto opcional). */
  porQue: z.boolean().default(true),
});
export const ConfigOpcionesZ = z.object({
  opciones: z.array(z.string().trim().min(1).max(80)).min(2).max(20),
  varias: z.boolean().default(false),
  /** Agrega «Otro» con un cuadro para escribir. */
  otro: z.boolean().default(false),
  /** Con `varias`, hasta cuántas puede marcar. */
  max: z.number().int().min(1).max(20).optional(),
});
export const ConfigOrdenarZ = z.object({
  opciones: z.array(z.string().trim().min(1).max(80)).min(2).max(12),
  /** Si solo ordena sus primeras N; sin esto ordena todas. */
  cuantas: z.number().int().min(1).max(12).optional(),
});

const pasoBase = {
  /** Identificador corto y estable dentro de la misión (las respuestas se guardan con él). */
  id: z.string().regex(/^[a-z0-9_-]{1,24}$/, 'id de paso inválido'),
  /** La pregunta o instrucción del paso, como la lee el participante. */
  titulo: z.string().trim().min(1).max(200),
  /** Una ayuda corta debajo del título. */
  ayuda: z.string().trim().max(300).optional(),
  obligatorio: z.boolean().default(true),
};

export const PasoZ = z.discriminatedUnion('tipo', [
  z.object({ ...pasoBase, tipo: z.literal('foto'), config: ConfigFotoZ.default(ConfigFotoZ.parse({})) }),
  z.object({ ...pasoBase, tipo: z.literal('voz'), config: ConfigVozZ.default(ConfigVozZ.parse({})) }),
  z.object({ ...pasoBase, tipo: z.literal('video'), config: ConfigVideoZ.default(ConfigVideoZ.parse({})) }),
  z.object({ ...pasoBase, tipo: z.literal('texto'), config: ConfigTextoZ.default(ConfigTextoZ.parse({})) }),
  z.object({ ...pasoBase, tipo: z.literal('escala'), config: ConfigEscalaZ.default(ConfigEscalaZ.parse({})) }),
  z.object({ ...pasoBase, tipo: z.literal('opciones'), config: ConfigOpcionesZ }),
  z.object({ ...pasoBase, tipo: z.literal('ordenar'), config: ConfigOrdenarZ }),
]);
export type Paso = z.infer<typeof PasoZ>;
export type PasoDe<T extends TipoPaso> = Extract<Paso, { tipo: T }>;

/** Lo que el participante ve antes de contestar: una imagen (ruta en el bucket privado), un texto o una liga. */
export const EstimuloZ = z.discriminatedUnion('tipo', [
  z.object({ tipo: z.literal('imagen'), ruta: z.string().min(1).max(300), pie: z.string().max(200).optional() }),
  z.object({ tipo: z.literal('texto'), texto: z.string().trim().min(1).max(3000) }),
  z.object({ tipo: z.literal('enlace'), url: z.string().url().max(500), pie: z.string().max(200).optional() }),
]);
export type Estimulo = z.infer<typeof EstimuloZ>;

/** La parte de la misión que no depende de la programación ni del estado. */
export const MisionBaseZ = z.object({
  titulo: z.string().trim().min(1).max(120),
  /** Lo que se lee arriba de los pasos (puede ir vacío si el título basta). */
  instruccion: z.string().trim().max(2000).default(''),
  estimulo: EstimuloZ.optional(),
  pasos: z.array(PasoZ).min(1).max(8),
  /** Un diario: la misma persona puede entregar varias veces. */
  permiteVarias: z.boolean().default(false),
  visibilidad: z.enum(['privada', 'social']).default('privada'),
});
export type MisionBase = z.infer<typeof MisionBaseZ>;

/** Un id de paso que no choca con los que ya hay («p1», «p2»…). */
export function idDePasoNuevo(pasos: { id: string }[]): string {
  const usados = new Set(pasos.map((p) => p.id));
  for (let n = 1; ; n++) if (!usados.has(`p${n}`)) return `p${n}`;
}

/** Un paso recién agregado en el editor, con la configuración por defecto de su tipo. */
export function pasoNuevo(tipo: TipoPaso, id: string): Paso {
  const base = { id, titulo: '', obligatorio: true };
  switch (tipo) {
    case 'foto': return { ...base, tipo, config: ConfigFotoZ.parse({}) };
    case 'voz': return { ...base, tipo, config: ConfigVozZ.parse({}) };
    case 'video': return { ...base, tipo, config: ConfigVideoZ.parse({}) };
    case 'texto': return { ...base, tipo, config: ConfigTextoZ.parse({}) };
    case 'escala': return { ...base, tipo, config: ConfigEscalaZ.parse({}) };
    case 'opciones': return { ...base, tipo, config: { opciones: ['Opción 1', 'Opción 2'], varias: false, otro: false } };
    case 'ordenar': return { ...base, tipo, config: { opciones: ['Opción 1', 'Opción 2', 'Opción 3'] } };
  }
}

/** Los ids de paso no se repiten dentro de la misión; devuelve el mensaje si algo falla. */
export function revisarPasos(pasos: Paso[]): string | null {
  const vistos = new Set<string>();
  for (const p of pasos) {
    if (vistos.has(p.id)) return `El paso «${p.id}» está repetido`;
    vistos.add(p.id);
    if ((p.tipo === 'opciones' || p.tipo === 'ordenar') && new Set(p.config.opciones.map((o) => o.toLowerCase())).size !== p.config.opciones.length) {
      return `El paso «${p.titulo}» tiene opciones repetidas`;
    }
    if (p.tipo === 'ordenar' && p.config.cuantas && p.config.cuantas > p.config.opciones.length) return `El paso «${p.titulo}» pide ordenar más opciones de las que tiene`;
    if (p.tipo === 'opciones' && p.config.max && p.config.max > p.config.opciones.length) return `El paso «${p.titulo}» deja marcar más opciones de las que tiene`;
  }
  return null;
}

// ── Lo que contesta el participante ─────────────────────────────────────────────────────────────────────────────────────

/** Un archivo subido por el participante: la ruta en el bucket privado (prework/<participante>/…), nunca una liga. */
export const ArchivoZ = z.object({
  ruta: z.string().min(1).max(300),
  nombre: z.string().max(200).optional(),
  /** Duración en segundos de un audio o video, si el celular la supo. */
  segundos: z.number().min(0).max(3600).optional(),
  /** Lo que el servidor detectó al subirla y la persona decidió dejar así: «oscura» = foto casi negra, no se distingue nada. */
  aviso: z.enum(['oscura']).optional(),
});
export type Archivo = z.infer<typeof ArchivoZ>;

export const RespuestaPasoZ = z.union([
  z.object({ fotos: z.array(ArchivoZ).max(10), texto: z.string().trim().max(2000).optional() }),
  z.object({ audio: ArchivoZ }),
  z.object({ video: ArchivoZ }),
  z.object({ texto: z.string().trim().max(5000) }),
  z.object({ valor: z.number().int(), porQue: z.string().trim().max(2000).optional() }),
  z.object({ elegidas: z.array(z.string().max(80)).max(20), otro: z.string().trim().max(200).optional() }),
  z.object({ orden: z.array(z.string().max(80)).max(12) }),
]);
export type RespuestaPaso = z.infer<typeof RespuestaPasoZ>;

/** Lo que viaja del celular al servidor y lo que se guarda en prework_respuestas.contenido. */
export const ContenidoEntregaZ = z.object({ pasos: z.record(z.string(), RespuestaPasoZ) });
export type ContenidoEntrega = z.infer<typeof ContenidoEntregaZ>;

export interface ArchivoDeEntrega extends Archivo { pasoId: string; tipo: 'foto' | 'audio' | 'video' }

const palabras = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;

/**
 * Revisa una entrega contra los pasos de su misión. Devuelve el contenido limpio (solo los pasos que existen, sin basura)
 * o un error por paso, en palabras para el participante. Es puro: lo usan el servidor antes de guardar y el celular
 * antes de mandar, así los dos dicen lo mismo.
 */
export function validarEntrega(mision: Pick<MisionBase, 'pasos'>, contenido: unknown):
  | { ok: true; contenido: ContenidoEntrega }
  | { ok: false; errores: Record<string, string> } {
  const leido = ContenidoEntregaZ.safeParse(contenido);
  if (!leido.success) return { ok: false, errores: { _: 'La respuesta no tiene la forma esperada' } };
  const errores: Record<string, string> = {};
  const limpio: ContenidoEntrega = { pasos: {} };

  for (const paso of mision.pasos) {
    const r = leido.data.pasos[paso.id];
    const falta = (msj = 'Falta contestar este paso') => { if (paso.obligatorio) errores[paso.id] = msj; };
    if (r === undefined) { falta(); continue; }
    switch (paso.tipo) {
      case 'foto': {
        if (!('fotos' in r)) { errores[paso.id] = 'Aquí va una foto'; break; }
        if (r.fotos.length === 0) { if (paso.obligatorio) errores[paso.id] = 'Falta la foto'; else if (r.texto?.trim()) limpio.pasos[paso.id] = { fotos: [], texto: r.texto.trim() }; break; }
        if (r.fotos.length > paso.config.max) { errores[paso.id] = paso.config.max === 1 ? 'Solo se puede subir una foto' : `Se pueden subir hasta ${paso.config.max} fotos`; break; }
        const texto = r.texto?.trim() || undefined;
        if (paso.config.texto === 'obligatorio' && !texto) { errores[paso.id] = 'Falta escribir la línea de texto'; break; }
        limpio.pasos[paso.id] = { fotos: r.fotos, ...(paso.config.texto !== 'no' && texto ? { texto } : {}) };
        break;
      }
      case 'voz': {
        if (!('audio' in r)) { errores[paso.id] = 'Aquí va una nota de voz'; break; }
        limpio.pasos[paso.id] = { audio: r.audio };
        break;
      }
      case 'video': {
        if (!('video' in r)) { errores[paso.id] = 'Aquí va un video'; break; }
        limpio.pasos[paso.id] = { video: r.video };
        break;
      }
      case 'texto': {
        if (!('texto' in r) || 'fotos' in r) { errores[paso.id] = 'Aquí va un texto'; break; }
        const texto = r.texto.trim();
        if (!texto) { falta('Falta escribir la respuesta'); break; }
        if (paso.config.minPalabras > 0 && palabras(texto) < paso.config.minPalabras) { errores[paso.id] = `Cuéntanos un poco más (al menos ${paso.config.minPalabras} palabras)`; break; }
        limpio.pasos[paso.id] = { texto };
        break;
      }
      case 'escala': {
        if (!('valor' in r)) { errores[paso.id] = 'Falta elegir un número'; break; }
        if (r.valor < 1 || r.valor > paso.config.max) { errores[paso.id] = `Elige un número del 1 al ${paso.config.max}`; break; }
        const porQue = paso.config.porQue ? r.porQue?.trim() || undefined : undefined;
        limpio.pasos[paso.id] = { valor: r.valor, ...(porQue ? { porQue } : {}) };
        break;
      }
      case 'opciones': {
        if (!('elegidas' in r)) { errores[paso.id] = 'Falta elegir una opción'; break; }
        const validas = new Set(paso.config.opciones);
        const elegidas = [...new Set(r.elegidas)].filter((o) => validas.has(o));
        const otro = paso.config.otro ? r.otro?.trim() || undefined : undefined;
        if (elegidas.length + (otro ? 1 : 0) === 0) { falta('Falta elegir una opción'); break; }
        if (!paso.config.varias && elegidas.length + (otro ? 1 : 0) > 1) { errores[paso.id] = 'Elige solo una opción'; break; }
        if (paso.config.varias && paso.config.max && elegidas.length + (otro ? 1 : 0) > paso.config.max) { errores[paso.id] = `Marca hasta ${paso.config.max}`; break; }
        limpio.pasos[paso.id] = { elegidas, ...(otro ? { otro } : {}) };
        break;
      }
      case 'ordenar': {
        if (!('orden' in r)) { errores[paso.id] = 'Falta ordenar las opciones'; break; }
        const validas = new Set(paso.config.opciones);
        const orden = [...new Set(r.orden)].filter((o) => validas.has(o));
        const esperadas = paso.config.cuantas ?? paso.config.opciones.length;
        if (orden.length === 0) { falta('Falta ordenar las opciones'); break; }
        if (orden.length !== esperadas) { errores[paso.id] = esperadas === paso.config.opciones.length ? 'Ordena todas las opciones' : `Elige tus ${esperadas} primeras en orden`; break; }
        limpio.pasos[paso.id] = { orden };
        break;
      }
    }
  }
  return Object.keys(errores).length ? { ok: false, errores } : { ok: true, contenido: limpio };
}

/** Los archivos de una entrega, aplanados, en el orden de los pasos: es lo que se guarda en prework_respuestas.archivos. */
export function archivosDeEntrega(mision: Pick<MisionBase, 'pasos'>, contenido: ContenidoEntrega): ArchivoDeEntrega[] {
  const lista: ArchivoDeEntrega[] = [];
  for (const paso of mision.pasos) {
    const r = contenido.pasos[paso.id];
    if (!r) continue;
    if ('fotos' in r) for (const f of r.fotos) lista.push({ ...f, pasoId: paso.id, tipo: 'foto' });
    if ('audio' in r) lista.push({ ...r.audio, pasoId: paso.id, tipo: 'audio' });
    if ('video' in r) lista.push({ ...r.video, pasoId: paso.id, tipo: 'video' });
  }
  return lista;
}

/** Todas las rutas de archivo de una entrega (para firmarlas, borrarlas o comprobar de quién son). */
export const rutasDeEntrega = (mision: Pick<MisionBase, 'pasos'>, contenido: ContenidoEntrega) => archivosDeEntrega(mision, contenido).map((a) => a.ruta);

/**
 * La entrega en texto plano, paso por paso, para la IA, la transcripción y el Excel. Las notas de voz y los videos ponen su
 * transcripción si ya existe (por ruta); si no, dicen que hay un audio sin transcribir.
 */
export const SIN_SONIDO = 'sin sonido: no se escuchó nada';

export function textoDeEntrega(
  mision: Pick<MisionBase, 'pasos'>, contenido: ContenidoEntrega, transcripciones: Record<string, string> = {},
  opciones: { sinVoz?: ReadonlySet<string> } = {},
): string {
  const lineas: string[] = [];
  const grabacion = (que: string, ruta: string) =>
    transcripciones[ruta] ? `«${transcripciones[ruta]}»` : opciones.sinVoz?.has(ruta) ? `(${que} ${SIN_SONIDO})` : `(${que} sin transcribir)`;
  for (const paso of mision.pasos) {
    const r = contenido.pasos[paso.id];
    if (!r) continue;
    const t = paso.titulo;
    if ('fotos' in r) {
      const oscuras = r.fotos.filter((f) => f.aviso === 'oscura').length;
      const nota = oscuras ? ` (${oscuras === r.fotos.length ? (oscuras === 1 ? 'muy oscura' : 'todas muy oscuras') : `${oscuras} muy oscura${oscuras === 1 ? '' : 's'}`}: no se distingue nada)` : '';
      lineas.push(`${t}: ${r.fotos.length} foto${r.fotos.length === 1 ? '' : 's'}${nota}${r.texto ? ` — «${r.texto}»` : ''}`);
    }
    else if ('audio' in r) lineas.push(`${t}: ${grabacion('nota de voz', r.audio.ruta)}`);
    else if ('video' in r) lineas.push(`${t}: ${grabacion('video', r.video.ruta)}`);
    else if ('texto' in r) lineas.push(`${t}: «${r.texto}»`);
    else if ('valor' in r) lineas.push(`${t}: ${r.valor}${r.porQue ? ` — «${r.porQue}»` : ''}`);
    else if ('elegidas' in r) lineas.push(`${t}: ${[...r.elegidas, ...(r.otro ? [`Otro: ${r.otro}`] : [])].join(', ')}`);
    else if ('orden' in r) lineas.push(`${t}: ${r.orden.map((o, i) => `${i + 1}. ${o}`).join(' ')}`);
  }
  return lineas.join('\n');
}

// ── Los días del estudio ─────────────────────────────────────────────────────────────────────────────────────────────────
// Dos formas de programar una misión (ya estaban en la base): fecha fija para todos, o «Día N» contado desde el día en que
// cada persona entró por primera vez (prework_asignaciones.fecha_inicio). Las fechas son YYYY-MM-DD en hora de México.

export interface Programacion {
  modoProgramacion: 'fecha_fija' | 'relativo_inicio';
  fechaLanzamiento?: string | null;
  diaRelativo?: number | null;
}

export function sumarDias(fecha: string, n: number): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Días de `desde` a `hasta` (negativo si `hasta` es antes). */
export function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86_400_000);
}

/** El día en que una misión se abre para una persona; null si es relativa y la persona todavía no entra nunca. */
export function fechaDisponible(m: Programacion, fechaInicio: string | null | undefined): string | null {
  if (m.modoProgramacion === 'fecha_fija') return m.fechaLanzamiento?.slice(0, 10) ?? null;
  if (!fechaInicio || !m.diaRelativo) return null;
  return sumarDias(fechaInicio.slice(0, 10), m.diaRelativo - 1);
}

export const estaDisponible = (m: Programacion, fechaInicio: string | null | undefined, hoy: string) => {
  const f = fechaDisponible(m, fechaInicio);
  return f !== null && f <= hoy;
};

/** Las fechas fijas distintas del estudio, ordenadas: la primera es el «Día 1» de las misiones con fecha fija. */
const fechasFijas = (misiones: Programacion[]) =>
  [...new Set(misiones.filter((m) => m.modoProgramacion === 'fecha_fija' && m.fechaLanzamiento).map((m) => m.fechaLanzamiento!.slice(0, 10)))].sort();

/** El número de día de una misión dentro del estudio («Día 2»): el relativo, o el lugar de su fecha entre las fechas fijas. */
export function numeroDeDia(m: Programacion, misiones: Programacion[]): number {
  if (m.modoProgramacion === 'relativo_inicio') return m.diaRelativo ?? 1;
  const fechas = fechasFijas(misiones);
  const i = fechas.indexOf(m.fechaLanzamiento?.slice(0, 10) ?? '');
  return i === -1 ? 1 : i + 1;
}

/** «Día 2 de 3» para una persona: total = el último día programado; hoy = en qué día va (null si aún no empieza o ya pasó). */
export function diaDelEstudio(misiones: Programacion[], fechaInicio: string | null | undefined, hoy: string): { hoy: number | null; total: number } {
  const total = misiones.length ? Math.max(...misiones.map((m) => numeroDeDia(m, misiones))) : 0;
  if (total === 0) return { hoy: null, total };
  const relativas = misiones.some((m) => m.modoProgramacion === 'relativo_inicio');
  let dia: number | null = null;
  if (relativas) {
    if (fechaInicio) dia = diasEntre(fechaInicio.slice(0, 10), hoy) + 1;
  } else {
    const fechas = fechasFijas(misiones);
    const pasadas = fechas.filter((f) => f <= hoy);
    dia = pasadas.length ? pasadas.length : null;
  }
  if (dia !== null && (dia < 1 || dia > total)) dia = dia > total ? total : null;
  return { hoy: dia, total };
}

/** Cómo se acomoda la lista del participante: lo de hoy, lo que dejó pendiente de antes, lo que viene y lo ya entregado. */
export function agruparMisiones<M extends Programacion & { entregas: number; permiteVarias: boolean }>(
  misiones: M[], fechaInicio: string | null | undefined, hoy: string,
): { hoy: M[]; pendientes: M[]; proximas: M[]; listas: M[] } {
  const g = { hoy: [] as M[], pendientes: [] as M[], proximas: [] as M[], listas: [] as M[] };
  for (const m of misiones) {
    const f = fechaDisponible(m, fechaInicio);
    const abierta = f !== null && f <= hoy;
    if (!abierta) { g.proximas.push(m); continue; }
    if (m.entregas > 0 && !m.permiteVarias) { g.listas.push(m); continue; }
    if (f === hoy || (m.permiteVarias && m.entregas > 0)) g.hoy.push(m);
    else g.pendientes.push(m);
  }
  const porFecha = (a: M, b: M) => (fechaDisponible(a, fechaInicio) ?? '').localeCompare(fechaDisponible(b, fechaInicio) ?? '');
  g.proximas.sort(porFecha);
  g.pendientes.sort(porFecha);
  return g;
}

/** Lo que se lee en una tarjeta de misión: «Foto y nota de voz · 3 min». */
export function resumenDePasos(pasos: Pick<Paso, 'tipo'>[]): string {
  const nombres = [...new Set(pasos.map((p) => PASOS[p.tipo].nombre.toLowerCase()))];
  const texto = nombres.length <= 1 ? nombres[0] ?? '' : `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`;
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** Minutos estimados para contestar: lo que tarda cada paso, redondeado hacia arriba. */
export function minutosDePasos(pasos: Paso[]): number {
  const seg = pasos.reduce((t, p) => {
    switch (p.tipo) {
      case 'foto': return t + 40 * p.config.max + (p.config.texto === 'no' ? 0 : 30);
      case 'voz': return t + Math.min(p.config.maxSegundos, 90) + 20;
      case 'video': return t + Math.min(p.config.maxSegundos, 60) + 40;
      case 'texto': return t + (p.config.largo === 'corto' ? 40 : 90) + p.config.minPalabras * 2;
      case 'escala': return t + 15 + (p.config.porQue ? 30 : 0);
      case 'opciones': return t + 20;
      case 'ordenar': return t + 10 * p.config.opciones.length;
    }
  }, 0);
  return Math.max(1, Math.ceil(seg / 60));
}
