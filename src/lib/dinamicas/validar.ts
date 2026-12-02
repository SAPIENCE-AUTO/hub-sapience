// Dinámicas: lo que se acepta al armar una actividad (normalizarConfig) y al contestarla (validarRespuesta). Lo usan el servidor, para no guardar nada raro, y el
// editor, para avisar antes de guardar. Lógica pura: sin base de datos ni pantalla.
import {
  LIMITES, esTipoActividad,
  type Atributo, type Config, type ConfigCalificar, type ConfigElegir, type ConfigOrdenar, type Opcion, type TipoActividad, type Valor, type ValorCalificar,
} from './tipos';

export type Resultado<T> = { ok: true; valor: T } | { ok: false; motivo: string };
const bien = <T>(valor: T): Resultado<T> => ({ ok: true, valor });
const mal = <T = never>(motivo: string): Resultado<T> => ({ ok: false, motivo });

const limpiar = (s: unknown): string => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');
/** Para comparar: sin acentos ni mayúsculas. */
const clave = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const esEntero = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

/** Un título de actividad: 1 a 200 caracteres. */
export function normalizarTitulo(titulo: unknown): Resultado<string> {
  const t = limpiar(titulo);
  if (!t) return mal('Escribe qué se les pregunta.');
  if (t.length > LIMITES.titulo) return mal(`El título pasa de ${LIMITES.titulo} caracteres.`);
  return bien(t);
}

const ID_VALIDO = /^[a-z]\d{1,3}$/;

/**
 * Una lista de opciones (o de muestras, o de atributos): cada una con su texto, sin vacías ni repetidas (sin importar acentos ni mayúsculas). Las que ya traen un id
 * estable lo conservan (al editar una actividad, las respuestas apuntan a él); si no, se les da `prefijo` + su lugar (o1, o2…).
 */
function normalizarLista<T extends { id: string; label: string }>(
  entrada: unknown, prefijo: string, minimo: number, maximo: number, nombre: string, extras: (e: Record<string, unknown>) => Omit<T, 'id' | 'label'>,
): Resultado<T[]> {
  if (!Array.isArray(entrada)) return mal(`Faltan ${nombre}.`);
  const items: Array<{ id?: string; label: string; extra: Omit<T, 'id' | 'label'> }> = [];
  for (const e of entrada) {
    const o = typeof e === 'string' ? { label: e } : esObjeto(e) ? e : {};
    const label = limpiar(o.label);
    if (!label) continue;
    if (label.length > LIMITES.texto) return mal(`«${label.slice(0, 30)}…» pasa de ${LIMITES.texto} caracteres.`);
    items.push({ id: typeof o.id === 'string' && ID_VALIDO.test(o.id) ? o.id : undefined, label, extra: extras(o as Record<string, unknown>) });
  }
  if (items.length < minimo) return mal(minimo === 1 ? `Escribe al menos una de ${nombre}.` : `Escribe al menos ${minimo} ${nombre}.`);
  if (items.length > maximo) return mal(`Máximo ${maximo} ${nombre}.`);
  const vistos = new Set<string>();
  for (const it of items) {
    const k = clave(it.label);
    if (vistos.has(k)) return mal(`«${it.label}» está dos veces.`);
    vistos.add(k);
  }
  // Los ids que ya traían se conservan solo si todos son válidos y distintos; si no, se numeran de nuevo.
  const ids = items.map((i) => i.id);
  const conservar = ids.every((i) => i !== undefined) && new Set(ids).size === ids.length;
  return bien(items.map((it, i): T => ({ id: conservar ? (it.id as string) : `${prefijo}${i + 1}`, label: it.label, ...it.extra }) as unknown as T));
}

const extremo = (v: unknown): string | undefined => {
  const t = limpiar(v);
  return t ? t.slice(0, LIMITES.extremo) : undefined;
};

/** La configuración de una actividad, revisada y con los textos limpios. `entrada` es lo que mande la pantalla. */
export function normalizarConfig(tipo: TipoActividad, entrada: unknown): Resultado<Config> {
  if (!esTipoActividad(tipo)) return mal('Tipo de actividad desconocido.');
  if (!esObjeto(entrada)) return mal('Falta la configuración de la actividad.');

  if (tipo === 'elegir') {
    const lista = normalizarLista<Opcion>(entrada.opciones, 'o', 2, LIMITES.elegir, 'opciones', () => ({}));
    if (lista.ok === false) return lista;
    const multiple = entrada.multiple === true;
    const config: ConfigElegir = { opciones: lista.valor, multiple };
    if (multiple && esEntero(entrada.max) && entrada.max >= 1 && entrada.max < lista.valor.length) config.max = entrada.max;
    return bien(config);
  }

  if (tipo === 'ordenar') {
    const lista = normalizarLista<Opcion>(entrada.opciones, 'o', 2, LIMITES.ordenar, 'opciones', () => ({}));
    if (lista.ok === false) return lista;
    const config: ConfigOrdenar = { opciones: lista.valor };
    if (esEntero(entrada.top) && entrada.top >= 1 && entrada.top < lista.valor.length) config.top = entrada.top;
    return bien(config);
  }

  const muestras = normalizarLista<Opcion>(entrada.muestras, 'm', 1, LIMITES.muestras, 'muestras', () => ({}));
  if (muestras.ok === false) return muestras;
  const atributos = normalizarLista<Atributo>(entrada.atributos, 'a', 1, LIMITES.atributos, 'atributos', (e) => {
    const izq = extremo(e.izq);
    const der = extremo(e.der);
    return { ...(izq ? { izq } : {}), ...(der ? { der } : {}) };
  });
  if (atributos.ok === false) return atributos;
  const formato = entrada.formato === 'estrellas' ? 'estrellas' : 'deslizador';
  let min = 1;
  let max = 5;
  if (formato === 'deslizador') {
    min = entrada.min === undefined ? 0 : (entrada.min as number);
    max = entrada.max === undefined ? 10 : (entrada.max as number);
    if (!esEntero(min) || !esEntero(max)) return mal('La escala va de un número entero a otro.');
    if (max <= min) return mal('El máximo de la escala tiene que ser mayor que el mínimo.');
    if (max - min > LIMITES.pasos) return mal(`La escala no puede tener más de ${LIMITES.pasos} pasos.`);
  }
  const config: ConfigCalificar = { muestras: muestras.valor, atributos: atributos.valor, formato, min, max };
  return bien(config);
}

/** Lo que contestó una persona, revisado contra la configuración: ids que existen, sin repetir, completo y dentro de la escala. */
export function validarRespuesta(tipo: TipoActividad, config: Config, valor: unknown): Resultado<Valor> {
  if (tipo === 'elegir' || tipo === 'ordenar') {
    const c = config as ConfigElegir & ConfigOrdenar;
    if (!Array.isArray(valor) || valor.some((v) => typeof v !== 'string')) return mal('La respuesta no es una lista de opciones.');
    const ids = valor as string[];
    if (new Set(ids).size !== ids.length) return mal('Una opción está repetida.');
    const existentes = new Set(c.opciones.map((o) => o.id));
    if (ids.some((id) => !existentes.has(id))) return mal('Una de las opciones ya no existe.');
    if (tipo === 'elegir') {
      if (ids.length < 1) return mal('Elige al menos una opción.');
      if (!c.multiple && ids.length !== 1) return mal('Elige una sola opción.');
      if (c.multiple && c.max && ids.length > c.max) return mal(`Elige hasta ${c.max}.`);
      return bien(ids);
    }
    const esperadas = c.top ?? c.opciones.length;
    if (ids.length !== esperadas) return mal(esperadas === c.opciones.length ? 'Ordena todas las opciones.' : `Ordena tus ${esperadas} primeras.`);
    return bien(ids);
  }

  const c = config as ConfigCalificar;
  if (!esObjeto(valor)) return mal('La respuesta no es una calificación.');
  const salida: ValorCalificar = {};
  for (const m of c.muestras) {
    const fila = valor[m.id];
    if (!esObjeto(fila)) return mal(`Falta calificar «${m.label}».`);
    salida[m.id] = {};
    for (const a of c.atributos) {
      const v = fila[a.id];
      if (typeof v !== 'number' || !Number.isFinite(v)) return mal(`Falta «${a.label}» en «${m.label}».`);
      const redondeado = Math.round(v);
      if (redondeado < c.min || redondeado > c.max) return mal(`«${a.label}» tiene que estar entre ${c.min} y ${c.max}.`);
      salida[m.id][a.id] = redondeado;
    }
  }
  // Una muestra o un atributo que no está en la configuración no se acepta: la respuesta tiene que ser de ESTA actividad.
  if (Object.keys(valor).some((k) => !c.muestras.some((m) => m.id === k))) return mal('Hay una muestra que ya no existe.');
  for (const m of c.muestras) if (Object.keys(valor[m.id] as object).some((k) => !c.atributos.some((a) => a.id === k))) return mal('Hay un atributo que ya no existe.');
  return bien(salida);
}
