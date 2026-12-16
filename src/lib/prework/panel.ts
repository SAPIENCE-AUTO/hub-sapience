// La lógica del panel del equipo del Prework (Tools → Prework), sin React, para probarla sin navegador: cómo se agrupa el plan
// por días, el estado del editor de una misión y cómo se convierte en lo que se manda al servidor, el plan de tres días, la
// lista de invitados escrita a mano y cómo se resume una entrega en una línea. Los componentes (src/components/project-hub/
// Prework*.tsx y prework/*) solo dibujan y llaman endpoints.
import {
  MisionBaseZ, PASOS, idDePasoNuevo, minutosDePasos, pasoNuevo, resumenDePasos, revisarPasos,
  type Estimulo, type MisionBase, type Paso, type RespuestaPaso, type TipoPaso,
} from './tipos';
import { PLAN_TRES_DIAS, plantilla, type Plantilla } from './plantillas';

/** La liga general que se le da a los participantes (la misma para todos; entran con su correo y un código). */
export const LIGA_GENERAL_PREWORK = 'https://sharpli.mx/prework';

export type EstadoMision = 'borrador' | 'publicada' | 'archivada';
export const ETIQUETA_ESTADO: Record<EstadoMision, string> = { borrador: 'Borrador', publicada: 'Publicada', archivada: 'Archivada' };

export type Programado =
  | { modoProgramacion: 'relativo_inicio'; diaRelativo: number }
  | { modoProgramacion: 'fecha_fija'; fechaLanzamiento: string };

/** Lo que se manda a createPreworkMision / updatePreworkMision: la misión completa. */
export type MisionParaGuardar = MisionBase & Programado & { estado?: EstadoMision; orden?: number };

/** Una misión como la manda getPreworkMisiones al panel. */
export interface MisionPanel extends MisionBase {
  id: string;
  estudioId: string;
  /** Liga firmada (10 min) de la imagen del estímulo, si la hay; la ruta de `estimulo` no sirve como src. */
  estimuloUrl?: string;
  modoProgramacion: 'fecha_fija' | 'relativo_inicio';
  fechaLanzamiento?: string;
  diaRelativo?: number;
  dia: number;
  orden: number;
  estado: EstadoMision;
  entregas: number;
  personas: number;
  createdAt: string;
  updatedAt: string;
}

// ── El plan por días ────────────────────────────────────────────────────────────────────────────────────────────────────

const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** «10 dic» a partir de 2026-12-10. */
export function fechaCorta(iso: string | undefined | null): string {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${MESES_CORTOS[m - 1]}`;
}

/** «Día 2» o «Día 2 · 12 dic» cuando es fecha fija. */
export function etiquetaDeDia(m: Pick<MisionPanel, 'modoProgramacion' | 'fechaLanzamiento' | 'dia'>): string {
  return m.modoProgramacion === 'fecha_fija' && m.fechaLanzamiento ? `Día ${m.dia} · ${fechaCorta(m.fechaLanzamiento)}` : `Día ${m.dia}`;
}

export interface GrupoDia { dia: number; titulo: string; detalle?: string; misiones: MisionPanel[] }

/** El plan: las misiones vivas agrupadas por día (en orden) y las archivadas aparte. */
export function planDeMisiones(misiones: MisionPanel[]): { dias: GrupoDia[]; archivadas: MisionPanel[] } {
  const porDia = new Map<number, MisionPanel[]>();
  const archivadas: MisionPanel[] = [];
  for (const m of misiones) {
    if (m.estado === 'archivada') { archivadas.push(m); continue; }
    if (!porDia.has(m.dia)) porDia.set(m.dia, []);
    porDia.get(m.dia)!.push(m);
  }
  const orden = (a: MisionPanel, b: MisionPanel) => a.orden - b.orden || a.createdAt.localeCompare(b.createdAt);
  const dias = [...porDia.entries()].sort((a, b) => a[0] - b[0]).map(([dia, lista]) => {
    const ordenadas = [...lista].sort(orden);
    const fechas = [...new Set(ordenadas.filter((m) => m.modoProgramacion === 'fecha_fija' && m.fechaLanzamiento).map((m) => fechaCorta(m.fechaLanzamiento)))];
    return { dia, titulo: `Día ${dia}`, detalle: fechas.length ? fechas.join(', ') : undefined, misiones: ordenadas };
  });
  return { dias, archivadas: archivadas.sort(orden) };
}

/** El último día del plan (0 si no hay nada vivo): donde cae una misión nueva. */
export const ultimoDia = (misiones: MisionPanel[]) => misiones.filter((m) => m.estado !== 'archivada').reduce((t, m) => Math.max(t, m.dia), 0);

/** «Foto y nota de voz · 3 min», o «Sin pasos» en una misión vieja. */
export function resumenDeTarjeta(m: Pick<MisionBase, 'pasos'>): string {
  if (!m.pasos.length) return 'Sin pasos';
  return `${resumenDePasos(m.pasos)} · ${minutosDePasos(m.pasos)} min`;
}

/** «3 entregas · 2 personas». */
export function textoDeEntregas(m: Pick<MisionPanel, 'entregas' | 'personas'>): string {
  if (m.entregas === 0) return 'Sin entregas';
  return `${m.entregas} entrega${m.entregas === 1 ? '' : 's'} · ${m.personas} persona${m.personas === 1 ? '' : 's'}`;
}

/** Las misiones del prework de tres días de siempre, listas para crear como borrador. */
export function misionesDelPlanDeTresDias(): MisionParaGuardar[] {
  return PLAN_TRES_DIAS.flatMap((d) => d.claves.map((clave, i): MisionParaGuardar => ({
    ...plantilla(clave)!.mision,
    modoProgramacion: 'relativo_inicio',
    diaRelativo: d.dia,
    estado: 'borrador',
    orden: i,
  })));
}

// ── «Armar con IA»: la propuesta antes de crearla ───────────────────────────────────────────────

/** Las misiones propuestas agrupadas por día, con su índice en la lista original (para marcar cuáles se crean). */
export function agruparPropuestaPorDia<M extends { modoProgramacion: string; diaRelativo?: number }>(misiones: M[]): { dia: number; misiones: { indice: number; mision: M }[] }[] {
  const porDia = new Map<number, { indice: number; mision: M }[]>();
  misiones.forEach((mision, indice) => {
    const dia = mision.modoProgramacion === 'relativo_inicio' ? mision.diaRelativo ?? 1 : 1;
    porDia.set(dia, [...(porDia.get(dia) ?? []), { indice, mision }]);
  });
  return [...porDia.keys()].sort((a, b) => a - b).map((dia) => ({ dia, misiones: porDia.get(dia)! }));
}

/** «6 misiones en 3 días · unos 20 min por persona en total». */
export function resumenDePropuesta(misiones: { pasos: Paso[]; modoProgramacion: string; diaRelativo?: number }[]): string {
  if (misiones.length === 0) return 'Ninguna misión elegida';
  const dias = agruparPropuestaPorDia(misiones).length;
  const minutos = misiones.reduce((t, m) => t + minutosDePasos(m.pasos), 0);
  return `${misiones.length} ${misiones.length === 1 ? 'misión' : 'misiones'} en ${dias} ${dias === 1 ? 'día' : 'días'} · unos ${minutos} min por persona en total`;
}

// ── El editor de una misión ─────────────────────────────────────────────────────────────────────────────────────────────

export type EstimuloEditor =
  | { tipo: 'ninguno' }
  | { tipo: 'texto'; texto: string }
  | { tipo: 'imagen'; ruta: string; pie: string }
  | { tipo: 'enlace'; url: string; pie: string };

export interface EditorEstado {
  id?: string;
  titulo: string;
  instruccion: string;
  estimulo: EstimuloEditor;
  pasos: Paso[];
  permiteVarias: boolean;
  visibilidad: 'privada' | 'social';
  modoProgramacion: 'fecha_fija' | 'relativo_inicio';
  diaRelativo: number;
  fechaLanzamiento: string;
  estado: EstadoMision;
  /** Cuántas entregas tiene ya (para avisar antes de cambiar los pasos). */
  entregas: number;
  /** Para ver la imagen de estímulo ya guardada (liga firmada que manda el servidor). */
  estimuloUrl?: string;
}

export function editorVacio(dia: number, hoy: string): EditorEstado {
  return {
    titulo: '', instruccion: '', estimulo: { tipo: 'ninguno' }, pasos: [pasoNuevo('foto', 'p1')],
    permiteVarias: false, visibilidad: 'privada',
    modoProgramacion: 'relativo_inicio', diaRelativo: Math.max(1, dia), fechaLanzamiento: hoy, estado: 'borrador', entregas: 0,
  };
}

const estimuloAlEditor = (e: Estimulo | undefined): EstimuloEditor => {
  if (!e) return { tipo: 'ninguno' };
  if (e.tipo === 'texto') return { tipo: 'texto', texto: e.texto };
  if (e.tipo === 'imagen') return { tipo: 'imagen', ruta: e.ruta, pie: e.pie ?? '' };
  return { tipo: 'enlace', url: e.url, pie: e.pie ?? '' };
};

export function editorDesdeMision(m: MisionPanel, hoy: string): EditorEstado {
  return {
    id: m.id,
    titulo: m.titulo,
    instruccion: m.instruccion,
    estimulo: estimuloAlEditor(m.estimulo),
    estimuloUrl: m.estimuloUrl,
    pasos: m.pasos.map((p) => ({ ...p })),
    permiteVarias: m.permiteVarias,
    visibilidad: m.visibilidad,
    modoProgramacion: m.modoProgramacion,
    diaRelativo: m.diaRelativo ?? Math.max(1, m.dia),
    fechaLanzamiento: m.fechaLanzamiento?.slice(0, 10) || hoy,
    estado: m.estado,
    entregas: m.entregas,
  };
}

/** Una plantilla precargada en el editor, como misión nueva en el día que se diga. */
export function editorDesdePlantilla(p: Plantilla, dia: number, hoy: string): EditorEstado {
  return {
    ...editorVacio(dia, hoy),
    titulo: p.mision.titulo,
    instruccion: p.mision.instruccion,
    estimulo: estimuloAlEditor(p.mision.estimulo),
    pasos: p.mision.pasos.map((x) => ({ ...x, config: { ...x.config } as Paso['config'] })) as Paso[],
    permiteVarias: p.mision.permiteVarias,
    visibilidad: p.mision.visibilidad,
  };
}

export function estimuloParaGuardar(e: EstimuloEditor): Estimulo | undefined {
  if (e.tipo === 'ninguno') return undefined;
  if (e.tipo === 'texto') return { tipo: 'texto', texto: e.texto.trim() };
  if (e.tipo === 'imagen') return { tipo: 'imagen', ruta: e.ruta, ...(e.pie.trim() ? { pie: e.pie.trim() } : {}) };
  return { tipo: 'enlace', url: e.url.trim(), ...(e.pie.trim() ? { pie: e.pie.trim() } : {}) };
}

const limpiarLista = (lista: string[]) => lista.map((o) => o.trim()).filter(Boolean);

/** Los pasos tal como se guardan: textos recortados y listas sin renglones vacíos. */
export function pasosParaGuardar(pasos: Paso[]): Paso[] {
  return pasos.map((p): Paso => {
    const base = { ...p, titulo: p.titulo.trim(), ayuda: p.ayuda?.trim() || undefined };
    if (base.tipo === 'opciones') return { ...base, config: { ...base.config, opciones: limpiarLista(base.config.opciones) } };
    if (base.tipo === 'ordenar') return { ...base, config: { ...base.config, opciones: limpiarLista(base.config.opciones) } };
    if (base.tipo === 'foto') return { ...base, config: { ...base.config, pistaTexto: base.config.pistaTexto?.trim() || undefined } };
    if (base.tipo === 'escala') return { ...base, config: { ...base.config, etiquetaMin: base.config.etiquetaMin?.trim() || undefined, etiquetaMax: base.config.etiquetaMax?.trim() || undefined } };
    return base;
  });
}

/** Convierte el editor en la misión que se guarda, o dice en claro qué falta. */
export function armarMision(e: EditorEstado, estado: EstadoMision): { ok: true; mision: MisionParaGuardar } | { ok: false; error: string } {
  const falla = (error: string) => ({ ok: false as const, error });
  if (!e.titulo.trim()) return falla('Falta el título de la misión');
  if (e.pasos.length === 0) return falla('Agrega al menos un paso');
  if (e.pasos.length > 8) return falla('Una misión lleva como máximo 8 pasos');
  const pasos = pasosParaGuardar(e.pasos);
  for (let i = 0; i < pasos.length; i++) {
    const p = pasos[i];
    const n = i + 1;
    if (!p.titulo) return falla(`El paso ${n} necesita su pregunta o instrucción`);
    if ((p.tipo === 'opciones' || p.tipo === 'ordenar') && p.config.opciones.length < 2) return falla(`El paso ${n} necesita al menos 2 opciones`);
  }
  if (e.estimulo.tipo === 'texto' && !e.estimulo.texto.trim()) return falla('Escribe el texto del estímulo o quítalo');
  if (e.estimulo.tipo === 'imagen' && !e.estimulo.ruta) return falla('Falta subir la imagen del estímulo');
  if (e.estimulo.tipo === 'enlace' && !/^https?:\/\/\S+$/.test(e.estimulo.url.trim())) return falla('La liga del estímulo no es válida (debe empezar con https://)');
  if (e.modoProgramacion === 'fecha_fija' && !/^\d{4}-\d{2}-\d{2}$/.test(e.fechaLanzamiento)) return falla('Falta la fecha en que se abre');
  if (e.modoProgramacion === 'relativo_inicio' && (!Number.isInteger(e.diaRelativo) || e.diaRelativo < 1)) return falla('El día tiene que ser 1 o más');

  const base = {
    titulo: e.titulo.trim(),
    instruccion: e.instruccion.trim(),
    estimulo: estimuloParaGuardar(e.estimulo),
    pasos,
    permiteVarias: e.permiteVarias,
    visibilidad: e.visibilidad,
  };
  const leido = MisionBaseZ.safeParse(base);
  if (!leido.success) {
    const issue = leido.error.issues[0];
    return falla(`Revisa ${issue?.path?.length ? `«${issue.path.join('.')}»` : 'la misión'}: ${issue?.message ?? 'algo no cuadra'}`);
  }
  const repetido = revisarPasos(leido.data.pasos);
  if (repetido) return falla(repetido);
  const programado: Programado = e.modoProgramacion === 'fecha_fija'
    ? { modoProgramacion: 'fecha_fija', fechaLanzamiento: e.fechaLanzamiento }
    : { modoProgramacion: 'relativo_inicio', diaRelativo: e.diaRelativo };
  return { ok: true, mision: { ...leido.data, ...programado, estado } };
}

/** Lo que se manda al servidor para cambiar solo el estado de una misión que ya existe (va completa, como pide el endpoint). */
export function misionConEstado(m: MisionPanel, estado: EstadoMision): MisionParaGuardar {
  const programado: Programado = m.modoProgramacion === 'fecha_fija'
    ? { modoProgramacion: 'fecha_fija', fechaLanzamiento: m.fechaLanzamiento?.slice(0, 10) ?? '' }
    : { modoProgramacion: 'relativo_inicio', diaRelativo: m.diaRelativo ?? Math.max(1, m.dia) };
  return { titulo: m.titulo, instruccion: m.instruccion, estimulo: m.estimulo, pasos: m.pasos, permiteVarias: m.permiteVarias, visibilidad: m.visibilidad, ...programado, estado, orden: m.orden };
}

// Los pasos dentro del editor.
export const agregarPaso = (pasos: Paso[], tipo: TipoPaso): Paso[] => [...pasos, pasoNuevo(tipo, idDePasoNuevo(pasos))];
export const quitarPaso = (pasos: Paso[], i: number): Paso[] => pasos.filter((_, k) => k !== i);
export function moverPaso(pasos: Paso[], i: number, direccion: -1 | 1): Paso[] {
  const j = i + direccion;
  if (j < 0 || j >= pasos.length) return pasos;
  const copia = [...pasos];
  [copia[i], copia[j]] = [copia[j], copia[i]];
  return copia;
}
export const reemplazarPaso = (pasos: Paso[], i: number, nuevo: Paso): Paso[] => pasos.map((p, k) => (k === i ? nuevo : p));

/** Los tipos del catálogo en el orden del menú «Agregar paso». */
export const TIPOS_DEL_MENU: { tipo: TipoPaso; nombre: string; pide: string }[] =
  (['foto', 'voz', 'video', 'texto', 'escala', 'opciones', 'ordenar'] as TipoPaso[]).map((tipo) => ({ tipo, nombre: PASOS[tipo].nombre, pide: PASOS[tipo].pide }));

// ── Invitar a mano ──────────────────────────────────────────────────────────────────────────────────────────────────────

const CORREO = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

/**
 * Lee la lista que el equipo pega en el cuadro: un renglón por persona, «Nombre, correo», «Nombre <correo>», «Nombre correo»
 * o solo el correo (el nombre sale de lo que va antes de la @). Los correos repetidos se quedan una vez.
 */
export function leerInvitadosAMano(texto: string): { invitados: { nombre: string; email: string }[]; errores: string[] } {
  const invitados: { nombre: string; email: string }[] = [];
  const errores: string[] = [];
  const vistos = new Set<string>();
  texto.split(/\r?\n/).forEach((renglon, i) => {
    const linea = renglon.trim();
    if (!linea) return;
    let nombre = '';
    let email = '';
    const conAngulos = linea.match(/^(.*?)\s*<([^>]+)>\s*$/);
    if (conAngulos) { nombre = conAngulos[1]; email = conAngulos[2]; }
    else {
      const partes = linea.split(/[,;\t]/).map((p) => p.trim()).filter(Boolean);
      const conArroba = partes.find((p) => p.includes('@')) ?? linea.split(/\s+/).find((p) => p.includes('@')) ?? '';
      email = conArroba;
      nombre = partes.length > 1 ? partes.filter((p) => p !== conArroba).join(' ') : linea.replace(conArroba, '').trim();
    }
    email = email.trim().toLowerCase();
    nombre = nombre.replace(/[,;]+$/, '').trim();
    if (!CORREO.test(email)) { errores.push(`Renglón ${i + 1}: no se encontró un correo válido («${linea}»)`); return; }
    if (!nombre) nombre = email.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    if (vistos.has(email)) return;
    vistos.add(email);
    invitados.push({ nombre, email });
  });
  return { invitados, errores };
}

/** «3 invitados nuevos, 1 ya existía» para el aviso. */
export function textoDeInvitacion(r: { invitadosNuevos: number; yaExistian: number }): string {
  const nuevos = `${r.invitadosNuevos} invitado${r.invitadosNuevos === 1 ? '' : 's'} nuevo${r.invitadosNuevos === 1 ? '' : 's'}`;
  if (r.yaExistian === 0) return nuevos;
  return `${nuevos}, ${r.yaExistian} ya ${r.yaExistian === 1 ? 'existía' : 'existían'}`;
}

/** «Entró el 10 dic» o «No ha entrado». */
export function textoDeEntrada(p: { fechaInicio?: string | null }): string {
  return p.fechaInicio ? `Entró el ${fechaCorta(p.fechaInicio)}` : 'No ha entrado';
}

// ── Las entregas ────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface ArchivoEntrega {
  pasoId: string;
  tipo: 'foto' | 'audio' | 'video';
  ruta: string;
  nombre?: string;
  segundos?: number;
  transcripcion?: string;
  /** La grabación no tenía voz: no hay transcripción ni la va a haber. */
  sinVoz?: boolean;
  /** La foto salió casi negra y la persona la dejó así. */
  aviso?: 'oscura';
  /** Liga firmada (10 min); sin ella no se puede mostrar. */
  url?: string;
}

/** Una entrega como la manda getPreworkRespuestas. */
export interface Entrega {
  id: string;
  misionId: string;
  misionTitulo: string;
  pasos: Paso[];
  participanteId: string;
  participanteNombre: string;
  participanteEmail: string;
  contenido: { pasos?: Record<string, RespuestaPaso> } | null;
  archivos: ArchivoEntrega[];
  estado: string;
  transcripcion?: string;
  transcripcionGeneradaAt?: string;
  /** El análisis con IA guardado (AnalisisEntrega de src/serverUtils/prework/analisis.ts); los de antes del 16-dic-2026 traen además sentimiento. */
  analisisAi?: AnalisisEntregaGuardado;
  entregadaAt?: string;
  tags: { id: string; nombre: string; color?: string }[];
}

/** Lo que guarda analizarPreworkRespuesta. porPaso y sinLeer llegaron el 16-dic-2026; sentimiento es de los análisis viejos. */
export interface AnalisisEntregaGuardado {
  resumen: string;
  porPaso?: { paso: string; loQueHay: string }[];
  sinLeer?: string[];
  tagsSugeridos?: string[];
  sentimiento?: string;
  generadoAt?: string;
}

/** Lo que contesta analizarPreworkEstudio (streaming). */
export interface AnalisisEstudio {
  resumenGeneral: string;
  porMision: { mision: string; loQueSeVe: string }[];
  porPersona: { persona: string; loQueDice: string }[];
  temas: { tema: string; detalle: string }[];
  sinLeer: string[];
  alertas: string[];
}

export const respuestaDelPaso = (e: Pick<Entrega, 'contenido'>, pasoId: string): RespuestaPaso | undefined => e.contenido?.pasos?.[pasoId];
export const archivosDelPaso = (e: Pick<Entrega, 'archivos'>, pasoId: string): ArchivoEntrega[] => (e.archivos ?? []).filter((a) => a.pasoId === pasoId);

/** Si hay una nota de voz o un video sin transcribir. */
export const faltaTranscribir = (e: Pick<Entrega, 'archivos'>) => (e.archivos ?? []).some((a) => (a.tipo === 'audio' || a.tipo === 'video') && !a.transcripcion && !a.sinVoz);

/** Una línea por paso, para listas: «2 fotos — «arriba y la puerta»». */
export function lineaDeRespuesta(paso: Paso, r: RespuestaPaso | undefined, archivos: ArchivoEntrega[]): string {
  if (!r) return 'Sin contestar';
  if ('fotos' in r) {
    const oscuras = r.fotos.filter((f) => f.aviso === 'oscura').length;
    return `${r.fotos.length} foto${r.fotos.length === 1 ? '' : 's'}${oscuras ? ` (${oscuras === 1 && r.fotos.length === 1 ? 'muy oscura' : `${oscuras} muy oscura${oscuras === 1 ? '' : 's'}`})` : ''}${r.texto ? ` — «${r.texto}»` : ''}`;
  }
  if ('audio' in r) { const a = archivos.find((x) => x.ruta === r.audio.ruta); return a?.transcripcion ? `«${a.transcripcion}»` : a?.sinVoz ? 'Nota de voz sin sonido' : 'Nota de voz sin transcribir'; }
  if ('video' in r) { const a = archivos.find((x) => x.ruta === r.video.ruta); return a?.transcripcion ? `Video: «${a.transcripcion}»` : a?.sinVoz ? 'Video sin sonido' : 'Video sin transcribir'; }
  if ('texto' in r) return `«${r.texto}»`;
  if ('valor' in r) {
    const escala = paso.tipo === 'escala' ? `${r.valor} de ${paso.config.max}` : String(r.valor);
    return `${escala}${r.porQue ? ` — «${r.porQue}»` : ''}`;
  }
  if ('elegidas' in r) return [...r.elegidas, ...(r.otro ? [`Otro: ${r.otro}`] : [])].join(', ') || 'Sin elegir';
  if ('orden' in r) return r.orden.map((o, i) => `${i + 1}. ${o}`).join('  ');
  return '';
}

/** La entrega en una línea para la lista: lo más dicho primero, acortado. */
export function resumenDeEntrega(e: Pick<Entrega, 'pasos' | 'contenido' | 'archivos'>, maximo = 140): string {
  const partes = e.pasos.map((p) => lineaDeRespuesta(p, respuestaDelPaso(e, p.id), archivosDelPaso(e, p.id))).filter((t) => t && t !== 'Sin contestar');
  const texto = partes.join(' · ');
  if (!texto) return 'Sin contenido';
  return texto.length > maximo ? `${texto.slice(0, maximo - 1)}…` : texto;
}

/** «hace 2 h», «ayer», «10 dic» para la lista. */
export function textoDeHace(iso: string | undefined, ahora: Date = new Date()): string {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const min = Math.round((ahora.getTime() - t) / 60_000);
  if (min < 1) return 'ahora';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  if (d === 1) return 'ayer';
  if (d < 7) return `hace ${d} días`;
  return fechaCorta(new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' }));
}
