// Dinámicas: la lógica del editor de actividades, sin pantalla. Nadie tiene que escribir «una por línea» ni separar con «|»: cada opción, muestra o atributo es su
// propio renglón, y los extremos de la escala de cada atributo son dos casillas aparte. Aquí vive todo lo que no es dibujo:
//   · el estado del editor (`EstadoEditor`, hecho de renglones) y cómo se arma a partir de una actividad que ya existe (`estadoDe`);
//   · cómo se convierte a la configuración que entiende el servidor (`entradaDe`): los mismos campos de siempre, así que `normalizarConfig` y lo ya guardado no cambian;
//   · qué falta para poder guardar, dicho en palabras llanas (`pendientes`);
//   · cómo se vería en el celular mientras se arma (`vistaDe`, tolerante: dibuja lo que ya hay aunque todavía falte lo demás);
//   · las operaciones de los renglones (agregar, quitar, mover) y los atajos (atributos sugeridos, escalas comunes).
import { LIMITES, type Config, type ConfigCalificar, type ConfigElegir, type ConfigOrdenar, type Opcion, type TipoActividad } from './tipos';
import { normalizarConfig, normalizarTitulo } from './validar';

/** Un renglón del editor: una opción, una muestra o un atributo. Solo lo que ya estaba guardado trae `id` (las respuestas apuntan a él); lo nuevo lo recibe al guardar. */
export interface Fila { clave: string; id?: string; label: string; izq: string; der: string }

export interface EstadoEditor {
  titulo: string;
  /** Elegir y ordenar. */
  opciones: Fila[];
  multiple: boolean;
  /** Vacío = las que quieran. */
  maximo: string;
  /** Vacío = todas. */
  top: string;
  muestras: Fila[];
  atributos: Fila[];
  formato: 'deslizador' | 'estrellas';
  escalaMin: string;
  escalaMax: string;
}

let contador = 0;
/** Un renglón nuevo. `clave` es solo para la pantalla (qué renglón es cuál al moverlos): nunca se guarda. */
export const filaNueva = (datos: Partial<Omit<Fila, 'clave'>> = {}): Fila => ({ clave: `f${++contador}`, label: '', izq: '', der: '', ...datos });
const vacias = (n: number): Fila[] => Array.from({ length: n }, () => filaNueva());

/** Un texto como lo guarda el servidor: sin espacios de más. */
export const limpio = (s: string): string => s.replace(/\s+/g, ' ').trim();
/** Para comparar: sin acentos ni mayúsculas (igual que el servidor). */
export const claveDe = (s: string): string => limpio(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export const conTexto = (filas: Fila[]): Fila[] => filas.filter((f) => limpio(f.label));
const estaVacia = (f: Fila): boolean => !limpio(f.label) && !limpio(f.izq) && !limpio(f.der);

/** Estado de una actividad nueva: tres renglones para escribir en cada lista (los vacíos no cuentan) y la escala de 0 a 10. */
export const estadoInicial = (): EstadoEditor => ({
  titulo: '', opciones: vacias(3), multiple: false, maximo: '', top: '',
  muestras: vacias(3), atributos: vacias(1), formato: 'deslizador', escalaMin: '0', escalaMax: '10',
});

/** El estado del editor para una actividad que ya existe (o uno nuevo si no hay): cada elemento guardado conserva su id. */
export function estadoDe(actividad?: { tipo: TipoActividad; titulo: string; config: Config }): EstadoEditor {
  const e = estadoInicial();
  if (!actividad) return e;
  e.titulo = actividad.titulo;
  if (actividad.tipo === 'elegir') {
    const c = actividad.config as ConfigElegir;
    e.opciones = c.opciones.map((o) => filaNueva({ id: o.id, label: o.label }));
    e.multiple = c.multiple;
    e.maximo = c.max ? String(c.max) : '';
  } else if (actividad.tipo === 'ordenar') {
    const c = actividad.config as ConfigOrdenar;
    e.opciones = c.opciones.map((o) => filaNueva({ id: o.id, label: o.label }));
    e.top = c.top ? String(c.top) : '';
  } else {
    const c = actividad.config as ConfigCalificar;
    e.muestras = c.muestras.map((m) => filaNueva({ id: m.id, label: m.label }));
    e.atributos = c.atributos.map((a) => filaNueva({ id: a.id, label: a.label, izq: a.izq ?? '', der: a.der ?? '' }));
    e.formato = c.formato;
    e.escalaMin = String(c.min);
    e.escalaMax = String(c.max);
  }
  return e;
}

const numero = (t: string): number | null => (t.trim() === '' ? null : Number(t));
const sinId = (f: Fila) => (f.id ? { id: f.id, label: f.label } : { label: f.label });

/**
 * Lo que se le manda al servidor (y a `normalizarConfig`): los renglones con texto, cada uno con el id que ya tenía si lo tenía. Los renglones vacíos se ignoran.
 * Un campo de la escala vacío o raro se manda como `null` para que se avise (en vez de tomarlo por un 0).
 */
export function entradaDe(tipo: TipoActividad, e: EstadoEditor): unknown {
  if (tipo === 'elegir') return { opciones: conTexto(e.opciones).map(sinId), multiple: e.multiple, max: e.multiple && e.maximo.trim() ? Number(e.maximo) : undefined };
  if (tipo === 'ordenar') return { opciones: conTexto(e.opciones).map(sinId), top: e.top.trim() ? Number(e.top) : undefined };
  return {
    muestras: conTexto(e.muestras).map(sinId),
    atributos: conTexto(e.atributos).map((f) => ({ ...sinId(f), izq: f.izq, der: f.der })),
    formato: e.formato, min: numero(e.escalaMin), max: numero(e.escalaMax),
  };
}

/** El tope de «elegir varias» que sí vale: de 1 a una menos que las opciones (si no, es como no ponerlo). */
export function maximoValido(maximo: string, opciones: number): number | undefined {
  const m = Number(maximo);
  return maximo.trim() !== '' && Number.isInteger(m) && m >= 1 && m < opciones ? m : undefined;
}
/** Igual para «solo ordenan sus primeras». */
export const topValido = maximoValido;

/** Los topes que se ofrecen para `opciones` opciones: de 2 a una menos que ellas (más el que ya estuviera guardado, aunque sea raro). */
export function topesPosibles(opciones: number, actual?: number, desde = 2): number[] {
  const lista = new Set<number>();
  for (let k = desde; k < opciones; k++) lista.add(k);
  if (actual !== undefined) lista.add(actual);
  return [...lista].sort((a, b) => a - b);
}

/** Escalas de deslizador de uso común; cualquier otra se pone a mano. */
export const ESCALAS = [
  { min: 0, max: 10, texto: '0 a 10' },
  { min: 1, max: 5, texto: '1 a 5' },
  { min: 1, max: 7, texto: '1 a 7' },
  { min: 1, max: 9, texto: '1 a 9' },
] as const;
export const esEscalaComun = (min: string, max: string): boolean => ESCALAS.some((s) => String(s.min) === min.trim() && String(s.max) === max.trim());

/** Qué está mal en la escala del deslizador, dicho en llano (null si está bien). */
export function problemaDeEscala(min: string, max: string): string | null {
  const a = numero(min);
  const b = numero(max);
  if (a === null || b === null || !Number.isInteger(a) || !Number.isInteger(b)) return 'poner la escala con dos números enteros';
  if (b <= a) return 'poner en «Hasta» un número más grande que en «Desde»';
  if (b - a > LIMITES.pasos) return `usar una escala de máximo ${LIMITES.pasos} pasos`;
  return null;
}

/** Atributos que se pueden agregar con un toque, ya con el texto de sus extremos. Son un atajo: se pueden cambiar, quitar o ignorar. */
export interface Sugerido { label: string; izq: string; der: string }
export const SUGERIDOS: readonly Sugerido[] = [
  { label: 'Gusto general', izq: 'Me disgusta mucho', der: 'Me gusta mucho' },
  { label: 'Dulzor', izq: 'Nada dulce', der: 'Muy dulce' },
  { label: 'Amargor', izq: 'Nada amargo', der: 'Muy amargo' },
  { label: 'Acidez', izq: 'Nada ácido', der: 'Muy ácido' },
  { label: 'Aroma', izq: 'Nada intenso', der: 'Muy intenso' },
  { label: 'Sabor', izq: 'Nada intenso', der: 'Muy intenso' },
  { label: 'Frescura', izq: 'Nada fresco', der: 'Muy fresco' },
  { label: 'Intención de compra', izq: 'Seguro no lo compraría', der: 'Seguro lo compraría' },
];

// ── Operaciones de los renglones (puras: devuelven la lista nueva) ──────────────────────────────────────────────────────────────────────────────────────────────

export const ponerFila = (filas: Fila[], i: number, cambio: Partial<Omit<Fila, 'clave'>>): Fila[] => filas.map((f, k) => (k === i ? { ...f, ...cambio } : f));
export const quitarFila = (filas: Fila[], i: number): Fila[] => filas.filter((_, k) => k !== i);
export const insertarFila = (filas: Fila[], en: number, fila: Fila): Fila[] => [...filas.slice(0, en), fila, ...filas.slice(en)];
/** Sube (-1) o baja (1) un renglón; en las orillas no hace nada. */
export function moverFila(filas: Fila[], i: number, paso: -1 | 1): Fila[] {
  const j = i + paso;
  if (i < 0 || i >= filas.length || j < 0 || j >= filas.length) return filas;
  const copia = [...filas];
  [copia[i], copia[j]] = [copia[j], copia[i]];
  return copia;
}

/** Agrega un atributo sugerido: si ya está, no lo repite; si hay un renglón en blanco, lo llena ahí (no deja un hueco arriba); si no, lo pone al final (si cabe). */
export function agregarSugerido(filas: Fila[], s: Sugerido, maximo: number): { filas: Fila[]; clave?: string } {
  if (filas.some((f) => claveDe(f.label) === claveDe(s.label))) return { filas };
  const hueco = filas.findIndex(estaVacia);
  if (hueco >= 0) return { filas: ponerFila(filas, hueco, { label: s.label, izq: s.izq, der: s.der }), clave: filas[hueco].clave };
  if (filas.length >= maximo) return { filas };
  const nueva = filaNueva({ label: s.label, izq: s.izq, der: s.der });
  return { filas: [...filas, nueva], clave: nueva.clave };
}

/** Las claves (sin acentos ni mayúsculas) de lo que está escrito dos veces en la lista. */
export function repetidasDe(filas: Fila[]): Set<string> {
  const cuenta = new Map<string, number>();
  for (const f of conTexto(filas)) cuenta.set(claveDe(f.label), (cuenta.get(claveDe(f.label)) ?? 0) + 1);
  return new Set([...cuenta].filter(([, n]) => n > 1).map(([k]) => k));
}

// ── Qué falta para guardar ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const sinPunto = (t: string): string => t.replace(/[.\s]+$/, '');
/** «a», «a y b», «a, b y c». */
export const unirFrases = (frases: string[]): string => (frases.length <= 1 ? (frases[0] ?? '') : `${frases.slice(0, -1).join(', ')} y ${frases[frases.length - 1]}`);

/**
 * Lo que falta para poder guardar, en frases cortas y llanas («poner qué se les pregunta», «agregar al menos 2 opciones»). Vacío = ya se puede guardar. Si el servidor
 * rechazaría algo que aquí no se previó, su motivo se agrega al final: nunca se habilita «Guardar» para algo que no se va a poder guardar.
 */
export function pendientes(tipo: TipoActividad, e: EstadoEditor): string[] {
  const faltan: string[] = [];
  const titulo = normalizarTitulo(e.titulo);
  if (titulo.ok === false) faltan.push(limpio(e.titulo) ? sinPunto(titulo.motivo) : 'poner qué se les pregunta');
  if (tipo === 'calificar') {
    if (conTexto(e.muestras).length < 1) faltan.push('agregar al menos una muestra');
    if (conTexto(e.atributos).length < 1) faltan.push('agregar al menos un atributo');
    if (repetidasDe(e.muestras).size || repetidasDe(e.atributos).size) faltan.push('quitar lo que está repetido');
    if (e.formato === 'deslizador') { const p = problemaDeEscala(e.escalaMin, e.escalaMax); if (p) faltan.push(p); }
  } else {
    const n = conTexto(e.opciones).length;
    if (n < 2) faltan.push(n === 0 ? 'agregar al menos 2 opciones' : 'agregar una opción más');
    if (repetidasDe(e.opciones).size) faltan.push('quitar lo que está repetido');
  }
  if (faltan.length === 0) {
    const r = normalizarConfig(tipo, entradaDe(tipo, e));
    if (r.ok === false) faltan.push(sinPunto(r.motivo));
  }
  return faltan;
}

// ── Cómo se vería en el celular ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * La configuración con la que se dibuja la vista previa: lo que ya hay escrito, aunque todavía no alcance para guardar (así se ve cada cosa al momento). Sigue las
 * mismas reglas que `normalizarConfig` (el tope solo vale si es menor que las opciones; una escala rara se dibuja de 0 a 10). Los ids son de mentiras: es solo para ver.
 */
export function vistaDe(tipo: TipoActividad, e: EstadoEditor): Config {
  const opcionesDe = (filas: Fila[]): Opcion[] => conTexto(filas).map((f, i) => ({ id: f.id ?? `v${i + 1}`, label: limpio(f.label) }));
  if (tipo === 'elegir') {
    const opciones = opcionesDe(e.opciones);
    const max = e.multiple ? maximoValido(e.maximo, opciones.length) : undefined;
    return { opciones, multiple: e.multiple, ...(max ? { max } : {}) } satisfies ConfigElegir;
  }
  if (tipo === 'ordenar') {
    const opciones = opcionesDe(e.opciones);
    const top = topValido(e.top, opciones.length);
    return { opciones, ...(top ? { top } : {}) } satisfies ConfigOrdenar;
  }
  let min = 1;
  let max = 5;
  if (e.formato === 'deslizador') {
    min = 0;
    max = 10;
    if (!problemaDeEscala(e.escalaMin, e.escalaMax)) { min = Number(e.escalaMin); max = Number(e.escalaMax); }
  }
  return {
    muestras: opcionesDe(e.muestras),
    atributos: conTexto(e.atributos).map((f, i) => {
      const izq = limpio(f.izq).slice(0, LIMITES.extremo);
      const der = limpio(f.der).slice(0, LIMITES.extremo);
      return { id: f.id ?? `v${i + 1}`, label: limpio(f.label), ...(izq ? { izq } : {}), ...(der ? { der } : {}) };
    }),
    formato: e.formato, min, max,
  } satisfies ConfigCalificar;
}
