// La lógica del panel del equipo del Prework (Tools → Prework), sin React, para probarla sin navegador: cómo se agrupa el plan
// por días, el estado del editor de una misión y cómo se convierte en lo que se manda al servidor, el plan de tres días, la
// lista de invitados escrita a mano, cómo se resume una entrega en una línea, la cuadrícula de Seguimiento (persona por día)
// y el Material (todas las fotos, grabaciones y textos con sus filtros y la búsqueda). Los componentes (src/components/project-hub/
// Prework*.tsx y prework/*) solo dibujan y llaman endpoints. La ficha por persona está en ficha.ts, el Excel en excel.ts y el plan
// del PowerPoint y el zip en exportes.ts.
import {
  MisionBaseZ, PASOS, estaDisponible, fechaDisponible, idDePasoNuevo, minutosDePasos, pasoNuevo, resumenDePasos, revisarPasos,
  type Estimulo, type MisionBase, type Paso, type Programacion, type RespuestaPaso, type TipoPaso,
} from './tipos';
import { PLAN_TRES_DIAS, plantilla, type Plantilla } from './plantillas';
import type { Idioma } from './idioma';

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

/** Las misiones del prework de tres días de siempre, listas para crear como borrador, en el idioma del estudio. */
export function misionesDelPlanDeTresDias(idioma: Idioma = 'es'): MisionParaGuardar[] {
  return PLAN_TRES_DIAS.flatMap((d) => d.claves.map((clave, i): MisionParaGuardar => ({
    ...plantilla(clave, idioma)!.mision,
    modoProgramacion: 'relativo_inicio',
    diaRelativo: d.dia,
    estado: 'borrador',
    orden: i,
  })));
}

// ── «Armar con IA»: la propuesta antes de crearla ───────────────────────────────────────────────

// La propuesta se corrige a mano antes de crearla (16-dic-2026, como el roadmap de Guías): título, instrucción, día, la pregunta
// de cada paso, quitar un paso o una misión, y moverla dentro de su día. Todo sobre la lista de misiones de la propuesta; el
// orden dentro del día es el de la lista (renumerarOrden lo vuelve a escribir en `orden`).

/** Las misiones con `orden` 0, 1, 2… según su posición en la lista, día por día. */
export function renumerarOrden<M extends { modoProgramacion: string; diaRelativo?: number; orden?: number }>(misiones: M[]): M[] {
  const cuenta = new Map<number, number>();
  return misiones.map((m) => {
    const dia = m.modoProgramacion === 'relativo_inicio' ? m.diaRelativo ?? 1 : 1;
    const orden = cuenta.get(dia) ?? 0;
    cuenta.set(dia, orden + 1);
    return { ...m, orden };
  });
}

/** Una misión movida un lugar arriba (-1) o abajo (+1) dentro de su día; si ya está en la orilla, la lista queda igual. */
export function moverMisionEnDia<M extends { modoProgramacion: string; diaRelativo?: number; orden?: number }>(misiones: M[], indice: number, direccion: -1 | 1): M[] {
  const dia = (m: M) => (m.modoProgramacion === 'relativo_inicio' ? m.diaRelativo ?? 1 : 1);
  const actual = misiones[indice];
  if (!actual) return misiones;
  const vecinos = misiones.map((m, i) => ({ m, i })).filter(({ m }) => dia(m) === dia(actual));
  const pos = vecinos.findIndex(({ i }) => i === indice);
  const destino = vecinos[pos + direccion];
  if (!destino) return misiones;
  const lista = [...misiones];
  lista[indice] = destino.m;
  lista[destino.i] = actual;
  return renumerarOrden(lista);
}

/** Una misión pasada a otro día (al final de ese día). */
export function cambiarDiaDeMision<M extends { modoProgramacion: string; diaRelativo?: number; orden?: number }>(misiones: M[], indice: number, dia: number): M[] {
  const actual = misiones[indice];
  if (!actual) return misiones;
  const sinElla = misiones.filter((_, i) => i !== indice);
  const movida = { ...actual, modoProgramacion: 'relativo_inicio', diaRelativo: Math.max(1, Math.round(dia)) } as M;
  // Al final de su día nuevo: después de la última misión de ese día (o al final de todo si el día todavía no existe).
  const diaDe = (m: M) => (m.modoProgramacion === 'relativo_inicio' ? m.diaRelativo ?? 1 : 1);
  let pos = 0;
  for (let i = 0; i < sinElla.length; i++) if (diaDe(sinElla[i]) <= movida.diaRelativo!) pos = i + 1;
  const lista = [...sinElla.slice(0, pos), movida, ...sinElla.slice(pos)];
  return renumerarOrden(lista);
}

/** La misión sin ese paso (nunca se queda sin pasos: con uno solo, se devuelve igual). */
export function quitarPasoDeMision<M extends { pasos: Paso[] }>(mision: M, pasoId: string): M {
  if (mision.pasos.length <= 1) return mision;
  return { ...mision, pasos: mision.pasos.filter((p) => p.id !== pasoId) };
}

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

// ── Hoy, en México ────────────────────────────────────────────────────────────�

/** YYYY-MM-DD de hoy en hora de México ('en-CA' da ese formato), para no adelantar el día desde media tarde (UTC-6). */
export const hoyMexico = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });

// ── Perfil de Reclutamiento (género, edad, NSE, región) ─────────────────────────────────────�

export type Dimension = 'genero' | 'edad' | 'nse' | 'region';
export const DIMENSIONES: { key: Dimension; label: string }[] = [
  { key: 'genero', label: 'Género' }, { key: 'edad', label: 'Edad' }, { key: 'nse', label: 'NSE' }, { key: 'region', label: 'Región' },
];
/** El perfil de una persona como lo manda getPreworkPerfilesEstudio (jalado de su fila de Reclutamiento). */
export interface Perfil { participanteId: string; genero?: string; edad?: string; nse?: string; region?: string }

/** Los valores distintos de cada dimensión, en orden alfabético, para armar los filtros. */
export function valoresDePerfil(perfiles: Perfil[]): Record<Dimension, string[]> {
  const r: Record<Dimension, string[]> = { genero: [], edad: [], nse: [], region: [] };
  for (const { key } of DIMENSIONES) {
    r[key] = [...new Set(perfiles.map((p) => p[key]).filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b, 'es'));
  }
  return r;
}

/** Las opciones del filtro «Perfil», planas: «Género: Mujer», «Edad: 25 a 34»… (clave `dimension=valor`). */
export function opcionesDePerfil(perfiles: Perfil[]): { clave: string; dimension: Dimension; label: string; valor: string }[] {
  const valores = valoresDePerfil(perfiles);
  return DIMENSIONES.flatMap((d) => valores[d.key].map((valor) => ({ clave: `${d.key}=${valor}`, dimension: d.key, label: d.label, valor })));
}

// ── Seguimiento: persona por día ──────────────────────────────────────────────────�

/** Una persona como la manda getPreworkParticipacionStatus (lo que Seguimiento necesita de ella). */
export interface ParticipanteSeguimiento {
  participanteId: string;
  nombre: string;
  email: string;
  incluido: boolean;
  estadoParticipacion: string;
  fechaInicio?: string;
  ultimaActividad?: string;
  /** La estrella: a quién llevarse a la sesión. */
  inspirador?: boolean;
}

export type EstadoDia = 'entrego' | 'parcial' | 'pendiente' | 'futuro' | 'sin_entrar';
export const ETIQUETA_DIA: Record<EstadoDia, string> = {
  entrego: 'Entregó todo', parcial: 'Entregó una parte', pendiente: 'Pendiente', futuro: 'Todavía no se abre', sin_entrar: 'No ha entrado',
};

export interface DiaSeguimiento {
  dia: number;
  estado: EstadoDia;
  /** Misiones de ese día ya abiertas para esta persona y cuántas entregó. */
  abiertas: number;
  entregadas: number;
  /** Las abiertas que todavía no entrega (para el follow-up). */
  pendientes: { id: string; titulo: string }[];
  /** El día en que se abrió (o se abre) la primera misión del día para esta persona, si se sabe. */
  abreEl?: string;
}

export type Situacion = 'atrasada' | 'al_dia' | 'sin_entrar' | 'fuera';
export const ETIQUETA_SITUACION: Record<Situacion, string> = { atrasada: 'Atrasada', al_dia: 'Al día', sin_entrar: 'No ha entrado', fuera: 'Fuera' };

export interface FilaSeguimiento extends ParticipanteSeguimiento {
  dias: DiaSeguimiento[];
  entregadas: number;
  abiertas: number;
  situacion: Situacion;
}

export interface Seguimiento {
  /** Los días con misiones publicadas, en orden. */
  dias: number[];
  filas: FilaSeguimiento[];
  resumen: { personas: number; entraron: number; alDia: number; atrasadas: number; sinEntrar: number; fuera: number };
}

type MisionSeguimiento = Pick<MisionPanel, 'id' | 'titulo' | 'dia' | 'estado' | 'modoProgramacion' | 'fechaLanzamiento' | 'diaRelativo'>;

const ORDEN_SITUACION: Record<Situacion, number> = { atrasada: 0, al_dia: 1, sin_entrar: 2, fuera: 3 };

/**
 * La cuadrícula de Seguimiento: cada persona por día («entregó todo», «una parte», «pendiente», «todavía no se abre», «no ha
 * entrado») a partir de las misiones publicadas, de cuándo entró cada quien y de sus entregas. Una persona va «atrasada» si
 * dejó pendiente un día que se abrió antes de hoy; «fuera» si está excluida, pausada o en abandono (se ve, pero no cuenta).
 */
export function armarSeguimiento(
  participantes: ParticipanteSeguimiento[],
  misiones: MisionSeguimiento[],
  entregas: { participanteId: string; misionId: string }[],
  hoy: string,
): Seguimiento {
  const vivas = misiones.filter((m) => m.estado === 'publicada');
  const dias = [...new Set(vivas.map((m) => m.dia))].sort((a, b) => a - b);
  const entregadasPor = new Map<string, Set<string>>();
  for (const e of entregas) {
    if (!entregadasPor.has(e.participanteId)) entregadasPor.set(e.participanteId, new Set());
    entregadasPor.get(e.participanteId)!.add(e.misionId);
  }

  const filas = participantes.map((p): FilaSeguimiento => {
    const hechas = entregadasPor.get(p.participanteId) ?? new Set<string>();
    const fuera = !p.incluido || p.estadoParticipacion === 'pausado' || p.estadoParticipacion === 'abandono';
    let atrasada = false;
    const porDia = dias.map((dia): DiaSeguimiento => {
      const delDia = vivas.filter((m) => m.dia === dia);
      const abiertas = delDia.filter((m) => estaDisponible(m, p.fechaInicio, hoy));
      const fechas = delDia.map((m) => fechaDisponible(m, p.fechaInicio)).filter((f): f is string => f !== null).sort();
      const abreEl = fechas[0];
      if (abiertas.length === 0) {
        const sinEntrar = !p.fechaInicio && delDia.some((m) => m.modoProgramacion === 'relativo_inicio');
        return { dia, estado: sinEntrar ? 'sin_entrar' : 'futuro', abiertas: 0, entregadas: 0, pendientes: [], abreEl };
      }
      const pendientes = abiertas.filter((m) => !hechas.has(m.id)).map((m) => ({ id: m.id, titulo: m.titulo }));
      const entregadas = abiertas.length - pendientes.length;
      const estado: EstadoDia = pendientes.length === 0 ? 'entrego' : entregadas > 0 ? 'parcial' : 'pendiente';
      if (estado !== 'entrego' && abreEl && abreEl < hoy) atrasada = true;
      return { dia, estado, abiertas: abiertas.length, entregadas, pendientes, abreEl };
    });
    const abiertasTotal = porDia.reduce((t, d) => t + d.abiertas, 0);
    const entregadasTotal = porDia.reduce((t, d) => t + d.entregadas, 0);
    const situacion: Situacion = fuera ? 'fuera' : (!p.fechaInicio && abiertasTotal === 0) ? 'sin_entrar' : atrasada ? 'atrasada' : 'al_dia';
    return { ...p, dias: porDia, abiertas: abiertasTotal, entregadas: entregadasTotal, situacion };
  });
  filas.sort((a, b) => ORDEN_SITUACION[a.situacion] - ORDEN_SITUACION[b.situacion] || a.nombre.localeCompare(b.nombre, 'es'));

  const cuenta = (s: Situacion) => filas.filter((f) => f.situacion === s).length;
  const dentro = filas.filter((f) => f.situacion !== 'fuera');
  return {
    dias,
    filas,
    resumen: {
      personas: dentro.length,
      entraron: dentro.filter((f) => !!f.fechaInicio).length,
      alDia: cuenta('al_dia'),
      atrasadas: cuenta('atrasada'),
      sinEntrar: cuenta('sin_entrar'),
      fuera: cuenta('fuera'),
    },
  };
}

/** «3 al día · 1 atrasada · 2 sin entrar» para el encabezado. */
export function textoDeResumenSeguimiento(r: Seguimiento['resumen']): string {
  if (r.personas === 0) return 'Todavía no hay nadie invitado';
  const partes = [
    `${r.alDia} al día`,
    r.atrasadas ? `${r.atrasadas} ${r.atrasadas === 1 ? 'atrasada' : 'atrasadas'}` : '',
    r.sinEntrar ? `${r.sinEntrar} sin entrar` : '',
    r.fuera ? `${r.fuera} fuera` : '',
  ].filter(Boolean);
  return partes.join(' · ');
}

// ── Material: las fotos y las grabaciones de todas las entregas ────────────────────────────�

interface BaseMaterial {
  /** Única por entrega y archivo (una misma ruta no se repite entre entregas, pero por si acaso lleva la entrega). */
  clave: string;
  ruta: string;
  /** Liga firmada (10 min); sin ella no se puede mostrar. */
  url?: string;
  entregaId: string;
  participanteId: string;
  participanteNombre: string;
  misionId: string;
  misionTitulo: string;
  pasoId: string;
  pasoTitulo: string;
  dia: number;
  entregadaAt?: string;
}

export interface FotoMaterial extends BaseMaterial {
  /** La línea que escribió la persona con sus fotos (es una por paso, no por foto). */
  linea?: string;
  oscura: boolean;
  /** Foto n de m dentro del paso. */
  indice: number;
  total: number;
}

export interface GrabacionMaterial extends BaseMaterial {
  tipo: 'audio' | 'video';
  segundos?: number;
  transcripcion?: string;
  sinVoz: boolean;
}

const porReciente = (a: { entregadaAt?: string }, b: { entregadaAt?: string }) => (b.entregadaAt ?? '').localeCompare(a.entregadaAt ?? '');

/** Todas las fotos de las entregas, de la más reciente a la más vieja, con quién, qué misión, qué paso, su línea y su día. */
export function fotosDeEntregas(entregas: Entrega[], diaDe: (misionId: string) => number | undefined): FotoMaterial[] {
  const fotos: FotoMaterial[] = [];
  for (const e of [...entregas].sort(porReciente)) {
    for (const paso of e.pasos ?? []) {
      if (paso.tipo !== 'foto') continue;
      const r = respuestaDelPaso(e, paso.id);
      if (!r || !('fotos' in r)) continue;
      r.fotos.forEach((f, i) => {
        const a = (e.archivos ?? []).find((x) => x.ruta === f.ruta);
        fotos.push({
          clave: `${e.id}:${f.ruta}`, ruta: f.ruta, url: a?.url,
          entregaId: e.id, participanteId: e.participanteId, participanteNombre: e.participanteNombre,
          misionId: e.misionId, misionTitulo: e.misionTitulo, pasoId: paso.id, pasoTitulo: paso.titulo,
          dia: diaDe(e.misionId) ?? 1, entregadaAt: e.entregadaAt,
          linea: r.texto?.trim() || undefined, oscura: f.aviso === 'oscura' || a?.aviso === 'oscura', indice: i + 1, total: r.fotos.length,
        });
      });
    }
  }
  return fotos;
}

/** Todas las notas de voz y videos de las entregas, de la más reciente a la más vieja, con su transcripción si ya existe. */
export function grabacionesDeEntregas(entregas: Entrega[], diaDe: (misionId: string) => number | undefined): GrabacionMaterial[] {
  const lista: GrabacionMaterial[] = [];
  for (const e of [...entregas].sort(porReciente)) {
    for (const paso of e.pasos ?? []) {
      if (paso.tipo !== 'voz' && paso.tipo !== 'video') continue;
      const r = respuestaDelPaso(e, paso.id);
      if (!r || !('audio' in r || 'video' in r)) continue;
      const archivo = 'audio' in r ? r.audio : r.video;
      const a = (e.archivos ?? []).find((x) => x.ruta === archivo.ruta);
      lista.push({
        clave: `${e.id}:${archivo.ruta}`, ruta: archivo.ruta, url: a?.url, tipo: 'audio' in r ? 'audio' : 'video',
        entregaId: e.id, participanteId: e.participanteId, participanteNombre: e.participanteNombre,
        misionId: e.misionId, misionTitulo: e.misionTitulo, pasoId: paso.id, pasoTitulo: paso.titulo,
        dia: diaDe(e.misionId) ?? 1, entregadaAt: e.entregadaAt,
        segundos: a?.segundos ?? archivo.segundos, transcripcion: a?.transcripcion, sinVoz: !!a?.sinVoz,
      });
    }
  }
  return lista;
}

/** Lo que se puede filtrar en Material (una opción por filtro; vacío = todo). */
export interface FiltroMaterial {
  misionId?: string;
  participanteId?: string;
  dia?: number;
  /** «dimension=valor», como lo arma opcionesDePerfil. */
  perfil?: string;
  soloInspiradores?: boolean;
}

/** Aplica el filtro a fotos, grabaciones o entregas (cualquier cosa con persona, misión y día). */
export function filtrarMaterial<T extends { participanteId: string; misionId: string; dia: number }>(
  items: T[], f: FiltroMaterial, perfilDe: (participanteId: string) => Perfil | undefined = () => undefined, inspiradores: ReadonlySet<string> = new Set(),
): T[] {
  const [dimension, valor] = f.perfil ? (f.perfil.split('=') as [Dimension, string]) : [undefined, undefined];
  return items.filter((x) =>
    (!f.misionId || x.misionId === f.misionId)
    && (!f.participanteId || x.participanteId === f.participanteId)
    && (f.dia === undefined || x.dia === f.dia)
    && (!dimension || perfilDe(x.participanteId)?.[dimension] === valor)
    && (!f.soloInspiradores || inspiradores.has(x.participanteId)));
}

/** Las grabaciones que dicen una palabra (en la transcripción, el nombre o la misión), sin acentos ni mayúsculas. */
export function buscarEnGrabaciones(grabaciones: GrabacionMaterial[], texto: string): GrabacionMaterial[] {
  const t = normalizar(texto);
  if (!t) return grabaciones;
  return grabaciones.filter((g) => normalizar(`${g.transcripcion ?? ''} ${g.participanteNombre} ${g.misionTitulo}`).includes(t));
}

const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Las entregas con su día (para la lista «Todo» y sus filtros). */
export const entregasConDia = (entregas: Entrega[], diaDe: (misionId: string) => number | undefined) =>
  [...entregas].sort(porReciente).map((e) => ({ ...e, dia: diaDe(e.misionId) ?? 1 }));

/** «0:42» para una grabación. */
export function textoDeDuracion(segundos: number | undefined): string {
  if (!segundos || segundos <= 0) return '';
  const s = Math.round(segundos);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ── Material: «Texto» por pregunta y la búsqueda en todo el material ─────────────────────────────────

/** Lo que una persona escribió o eligió en un paso: el texto, la escala con su porqué, las opciones, el orden o la línea de una foto. */
export interface TextoMaterial {
  /** Única por entrega y paso. */
  clave: string;
  entregaId: string;
  participanteId: string;
  participanteNombre: string;
  misionId: string;
  misionTitulo: string;
  pasoId: string;
  pasoTitulo: string;
  /** «linea» es la línea que acompañó a las fotos de un paso de foto. */
  tipo: 'texto' | 'escala' | 'opciones' | 'ordenar' | 'linea';
  /** Lo dicho, listo para mostrar («4 de 5 — «porque…»» en una escala). */
  texto: string;
  dia: number;
  entregadaAt?: string;
}

/** Todo lo escrito o elegido en las entregas (sin las grabaciones, que van en «Voz y video»), de lo más reciente a lo más viejo. */
export function textosDeEntregas(entregas: Entrega[], diaDe: (misionId: string) => number | undefined): TextoMaterial[] {
  const lista: TextoMaterial[] = [];
  for (const e of [...entregas].sort(porReciente)) {
    for (const paso of e.pasos ?? []) {
      const r = respuestaDelPaso(e, paso.id);
      if (!r) continue;
      let tipo: TextoMaterial['tipo'] | null = null;
      let texto = '';
      if ('fotos' in r) { if (r.texto?.trim()) { tipo = 'linea'; texto = r.texto.trim(); } }
      else if ('texto' in r) { if (r.texto.trim()) { tipo = 'texto'; texto = r.texto.trim(); } }
      else if ('valor' in r) { tipo = 'escala'; texto = lineaDeRespuesta(paso, r, []); }
      else if ('elegidas' in r) { tipo = 'opciones'; texto = lineaDeRespuesta(paso, r, []); }
      else if ('orden' in r) { tipo = 'ordenar'; texto = lineaDeRespuesta(paso, r, []); }
      if (!tipo || !texto) continue;
      lista.push({
        clave: `${e.id}:${paso.id}`, entregaId: e.id, participanteId: e.participanteId, participanteNombre: e.participanteNombre,
        misionId: e.misionId, misionTitulo: e.misionTitulo, pasoId: paso.id, pasoTitulo: paso.titulo, tipo, texto,
        dia: diaDe(e.misionId) ?? 1, entregadaAt: e.entregadaAt,
      });
    }
  }
  return lista;
}

export interface GrupoPregunta {
  clave: string;
  misionId: string;
  misionTitulo: string;
  dia: number;
  pasoId: string;
  pasoTitulo: string;
  tipo: TextoMaterial['tipo'];
  textos: TextoMaterial[];
}

/** Los textos agrupados por pregunta (misión → paso), en el orden del plan si se da; dentro de cada pregunta, por nombre de persona. */
export function agruparPorPregunta(textos: TextoMaterial[], ordenMisiones: string[] = []): GrupoPregunta[] {
  const grupos = new Map<string, GrupoPregunta>();
  for (const t of textos) {
    const clave = `${t.misionId}:${t.pasoId}`;
    if (!grupos.has(clave)) grupos.set(clave, { clave, misionId: t.misionId, misionTitulo: t.misionTitulo, dia: t.dia, pasoId: t.pasoId, pasoTitulo: t.pasoTitulo, tipo: t.tipo, textos: [] });
    grupos.get(clave)!.textos.push(t);
  }
  const lugar = (misionId: string) => { const i = ordenMisiones.indexOf(misionId); return i === -1 ? Number.MAX_SAFE_INTEGER : i; };
  const lista = [...grupos.values()];
  for (const g of lista) g.textos.sort((a, b) => a.participanteNombre.localeCompare(b.participanteNombre, 'es') || (a.entregadaAt ?? '').localeCompare(b.entregadaAt ?? ''));
  return lista.sort((a, b) => a.dia - b.dia || lugar(a.misionId) - lugar(b.misionId) || a.misionTitulo.localeCompare(b.misionTitulo, 'es') || a.pasoId.localeCompare(b.pasoId));
}

/** Lo que dice una cosa del material, para buscar: una palabra se busca ahí sin acentos ni mayúsculas. */
export function buscarEnMaterial<T>(items: T[], texto: string, campos: (x: T) => string): T[] {
  const t = normalizar(texto);
  if (!t) return items;
  return items.filter((x) => normalizar(campos(x)).includes(t));
}
export const camposDeFoto = (f: FotoMaterial) => `${f.linea ?? ''} ${f.participanteNombre} ${f.misionTitulo} ${f.pasoTitulo}`;
export const camposDeGrabacion = (g: GrabacionMaterial) => `${g.transcripcion ?? ''} ${g.participanteNombre} ${g.misionTitulo} ${g.pasoTitulo}`;
export const camposDeTexto = (t: TextoMaterial) => `${t.texto} ${t.participanteNombre} ${t.misionTitulo} ${t.pasoTitulo}`;
export const camposDeEntrega = (e: Entrega) => `${resumenDeEntrega(e, 100_000)} ${e.participanteNombre} ${e.misionTitulo}`;

/** «3 fotos, 2 grabaciones y 4 textos» o «nada», para decir qué se va a bajar. */
export function textoDeConteo(c: { fotos?: number; grabaciones?: number; textos?: number; entregas?: number; personas?: number }): string {
  const partes = [
    c.entregas !== undefined ? `${c.entregas} entrega${c.entregas === 1 ? '' : 's'}` : '',
    c.personas !== undefined ? `${c.personas} persona${c.personas === 1 ? '' : 's'}` : '',
    c.fotos !== undefined ? `${c.fotos} foto${c.fotos === 1 ? '' : 's'}` : '',
    c.grabaciones !== undefined ? `${c.grabaciones} grabaci${c.grabaciones === 1 ? 'ón' : 'ones'}` : '',
    c.textos !== undefined ? `${c.textos} texto${c.textos === 1 ? '' : 's'}` : '',
  ].filter(Boolean);
  if (partes.length === 0) return 'nada';
  if (partes.length === 1) return partes[0];
  return `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}`;
}

/** «16 de diciembre de 2026, 6:02» en hora de México, para fechas que se leen (análisis guardado, fichas). */
export function fechaLargaMx(iso: string | undefined | null, conHora = true): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const fecha = d.toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Mexico_City' });
  if (!conHora) return fecha;
  return `${fecha}, ${d.toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Mexico_City' })}`;
}

// ── Follow-ups: cómo van (sin ver, visto, contestó) ──────────────────────────────────────────────
// El equipo manda un follow-up desde Seguimiento, la ficha de la persona o el detalle de una entrega; la persona lo lee al
// abrir la misión en el celular (o en «Hoy» si no es sobre una misión) y puede contestar. Aquí se decide qué dice cada fila.

/** Un follow-up como lo manda getPreworkSeguimientos. */
export interface FollowUp {
  id: string;
  participanteId: string;
  misionId?: string;
  misionTitulo?: string;
  mensaje: string;
  leido: boolean;
  respuestaParticipante?: string;
  respondidoAt?: string;
  createdAt: string;
}

export type EstadoFollowUp = 'contesto' | 'visto' | 'sin_ver';
export const ETIQUETA_FOLLOW_UP: Record<EstadoFollowUp, string> = { contesto: 'Contestó', visto: 'Visto, sin contestar', sin_ver: 'Sin ver' };

export const estadoDeFollowUp = (s: Pick<FollowUp, 'leido' | 'respuestaParticipante'>): EstadoFollowUp =>
  (s.respuestaParticipante ? 'contesto' : s.leido ? 'visto' : 'sin_ver');

/** Los follow-ups de una persona, el más reciente primero. */
export const followUpsDe = <S extends Pick<FollowUp, 'participanteId' | 'createdAt'>>(lista: S[], participanteId: string): S[] =>
  lista.filter((s) => s.participanteId === participanteId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

const recortar = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

/**
 * La línea de la cuadrícula de Seguimiento: cómo va el último follow-up de esa persona («Contestó: «…»», «Follow-up visto,
 * sin contestar», «Follow-up sin ver») y cuántos más hay. Nada si no le han mandado ninguno.
 */
export function textoDeFollowUps(lista: FollowUp[], participanteId: string): { texto: string; estado: EstadoFollowUp } | null {
  const propios = followUpsDe(lista, participanteId);
  const ultimo = propios[0];
  if (!ultimo) return null;
  const estado = estadoDeFollowUp(ultimo);
  const base = estado === 'contesto' ? `Contestó: «${recortar(ultimo.respuestaParticipante ?? '', 60)}»`
    : estado === 'visto' ? 'Follow-up visto, sin contestar' : 'Follow-up sin ver';
  const mas = propios.length - 1;
  return { texto: mas > 0 ? `${base} · ${mas} más` : base, estado };
}

/**
 * Sobre qué misiones puede ir un follow-up a esa persona: primero las que le faltan (en el orden de los días), luego las que
 * ya entregó (en el orden del plan). Antes solo se podía elegir entre las pendientes, y casi siempre se pregunta por una entrega.
 */
export function misionesParaFollowUp(
  fila: Pick<FilaSeguimiento, 'participanteId' | 'dias'>,
  misiones: Pick<MisionPanel, 'id' | 'titulo'>[],
  entregas: { participanteId: string; misionId: string }[],
): { pendientes: { id: string; titulo: string }[]; entregadas: { id: string; titulo: string }[] } {
  const vistas = new Set<string>();
  const pendientes = fila.dias.flatMap((d) => d.pendientes).filter((p) => (vistas.has(p.id) ? false : (vistas.add(p.id), true))).map((p) => ({ id: p.id, titulo: p.titulo }));
  const conEntrega = new Set(entregas.filter((e) => e.participanteId === fila.participanteId).map((e) => e.misionId));
  const entregadas = misiones.filter((m) => conEntrega.has(m.id) && !vistas.has(m.id)).map((m) => ({ id: m.id, titulo: m.titulo }));
  return { pendientes, entregadas };
}

// ── La entrada de Prework: una tarjeta por estudio (21-dic-2026) ─────────────
// Sergio: «me aparecen en lista y es confuso». Cada estudio va en una tarjeta que se entiende de un vistazo: si está activo, en
// qué idioma corre, el plan («6 misiones en 3 días»), cuánta gente hay, cómo va (al día, atrasadas, sin entrar) y cuándo llegó
// la última entrega. Los números los arma getPreworkEstudios; aquí solo se vuelven texto y orden.

/** En cuántos días corre un plan: días relativos distintos más fechas fijas distintas (la misma cuenta que la guía). */
export function diasDelPlan(misiones: Programacion[]): number {
  const relativos = new Set(misiones.filter((m) => m.modoProgramacion === 'relativo_inicio').map((m) => m.diaRelativo ?? 1));
  const fechas = new Set(misiones.filter((m) => m.modoProgramacion === 'fecha_fija').map((m) => (m.fechaLanzamiento ?? '').slice(0, 10)));
  return relativos.size + fechas.size;
}

/** Lo que trae cada estudio para su tarjeta (lo manda getPreworkEstudios). */
export interface ResumenDeEstudio {
  id: string;
  nombre: string;
  activo: boolean;
  idioma: Idioma;
  totalParticipantes: number;
  totalMisiones: number;
  misionesPublicadas: number;
  misionesBorrador: number;
  /** En cuántos días corre lo publicado (ver diasDelPlan). */
  dias: number;
  entregas: number;
  ultimaEntregaAt?: string;
  analisisAt?: string;
  createdAt: string;
  seguimiento: Seguimiento['resumen'];
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** «6 misiones en 3 días · 2 borradores»; si no hay nada publicado, lo dice. */
export function textoDelPlan(e: Pick<ResumenDeEstudio, 'totalMisiones' | 'misionesPublicadas' | 'misionesBorrador' | 'dias'>): string {
  const borradores = e.misionesBorrador ? plural(e.misionesBorrador, 'borrador', 'borradores') : '';
  if (!e.misionesPublicadas) {
    if (borradores) return `Nada publicado todavía · ${borradores}`;
    return e.totalMisiones ? 'Sin misiones publicadas' : 'Todavía no tiene misiones';
  }
  const plan = `${plural(e.misionesPublicadas, 'misión', 'misiones')} en ${plural(e.dias, 'día', 'días')}`;
  return borradores ? `${plan} · ${borradores}` : plan;
}

/** «Última entrega: hace 2 h» / «ayer» / «15 dic»; o «Sin entregas todavía». */
export function textoDeUltimaEntrega(e: Pick<ResumenDeEstudio, 'entregas' | 'ultimaEntregaAt'>, ahora: Date = new Date()): string {
  if (!e.entregas || !e.ultimaEntregaAt) return 'Sin entregas todavía';
  return `Última entrega: ${textoDeHace(e.ultimaEntregaAt, ahora)}`;
}

/** «15 dic», la fecha de México de un momento (para «creado el…» y «análisis del…»). */
export function fechaCortaDeMomento(iso: string | undefined): string {
  if (!iso) return '';
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return '';
  return fechaCorta(t.toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' }));
}

export type ClaveDeSituacion = 'al_dia' | 'atrasada' | 'sin_entrar' | 'fuera';

/**
 * Cómo va la gente, solo lo que tiene a alguien: «1 al día», «2 sin entrar», «3 atrasadas», «1 fuera». En el orden de la barra de
 * la tarjeta, con el gris de «sin entrar» en medio para que el verde y el rojo no queden pegados (en el equipo hay una persona
 * daltónica y esos dos se distinguen apenas).
 */
export function chipsDeSeguimiento(r: Seguimiento['resumen']): { clave: ClaveDeSituacion; texto: string }[] {
  const chips: { clave: ClaveDeSituacion; texto: string }[] = [];
  if (r.alDia) chips.push({ clave: 'al_dia', texto: `${r.alDia} al día` });
  if (r.sinEntrar) chips.push({ clave: 'sin_entrar', texto: `${r.sinEntrar} sin entrar` });
  if (r.atrasadas) chips.push({ clave: 'atrasada', texto: plural(r.atrasadas, 'atrasada', 'atrasadas') });
  if (r.fuera) chips.push({ clave: 'fuera', texto: `${r.fuera} fuera` });
  return chips;
}

/**
 * La barra de «cómo va» de la tarjeta: un tramo por situación de quien está dentro (al día, sin entrar, atrasadas; quien está
 * fuera no entra), con su ancho en porcentaje. Vacía si no hay nadie dentro.
 */
export function barraDeSeguimiento(r: Seguimiento['resumen']): { clave: Exclude<ClaveDeSituacion, 'fuera'>; n: number; pct: number }[] {
  const total = r.alDia + r.sinEntrar + r.atrasadas;
  if (!total) return [];
  const tramos: [Exclude<ClaveDeSituacion, 'fuera'>, number][] = [['al_dia', r.alDia], ['sin_entrar', r.sinEntrar], ['atrasada', r.atrasadas]];
  return tramos.filter(([, n]) => n > 0).map(([clave, n]) => ({ clave, n, pct: Math.round((n / total) * 1000) / 10 }));
}

/** Los tipos de paso de una misión sin repetir, en el orden en que aparecen: las pastillas de material de su tarjeta en el Plan. */
export function tiposDeMision(m: Pick<MisionBase, 'pasos'>): TipoPaso[] {
  return [...new Set(m.pasos.map((p) => p.tipo))];
}

/** El encabezado de un día del plan: «2 misiones · unos 7 min por persona». */
export function textoDeDia(misiones: Pick<MisionBase, 'pasos'>[]): string {
  const n = misiones.length;
  const minutos = misiones.reduce((t, m) => t + (m.pasos.length ? minutosDePasos(m.pasos) : 0), 0);
  return `${n} ${n === 1 ? 'misión' : 'misiones'}${minutos ? ` · unos ${minutos} min por persona` : ''}`;
}

/** Los activos primero; dentro de cada grupo, el más nuevo primero. */
export function ordenarEstudios<T extends { activo: boolean; createdAt: string; nombre: string }>(estudios: T[]): T[] {
  return [...estudios].sort((a, b) =>
    Number(b.activo) - Number(a.activo) || Date.parse(b.createdAt) - Date.parse(a.createdAt) || a.nombre.localeCompare(b.nombre, 'es'),
  );
}
