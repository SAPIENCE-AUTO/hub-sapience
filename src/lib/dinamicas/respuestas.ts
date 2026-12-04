// Dinámicas: lo que contestó UNA persona, en palabras (no en ids). Las respuestas se guardan con los ids de las opciones, muestras y atributos; para verlas hay que ponerles
// de vuelta su texto. Lógica pura: la usa la pantalla del facilitador (y se prueba aparte).
import type { Config, ConfigCalificar, ConfigElegir, ConfigOrdenar, TipoActividad, Valor, ValorCalificar } from './tipos';

export interface VistaElegir { tipo: 'elegir'; elegidas: string[] }
/** Las opciones en el orden en que las puso la persona (el lugar es su posición + 1). */
export interface VistaOrdenar { tipo: 'ordenar'; orden: string[] }
export interface VistaCalificar {
  tipo: 'calificar';
  muestras: Array<{ id: string; label: string; valores: Array<{ id: string; label: string; valor: number | null }> }>;
}
export type VistaRespuesta = VistaElegir | VistaOrdenar | VistaCalificar;

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * La respuesta de una persona con el texto de cada opción, o `null` si no hay nada que mostrar (no contestó, o lo guardado ya no calza con la configuración). Lo que apunta a
 * una opción que no existe se ignora, igual que en los resultados.
 */
export function verRespuesta(tipo: TipoActividad, config: Config, valor: Valor | undefined | null): VistaRespuesta | null {
  if (valor === undefined || valor === null) return null;

  if (tipo === 'elegir' || tipo === 'ordenar') {
    if (!Array.isArray(valor)) return null;
    const c = config as ConfigElegir | ConfigOrdenar;
    const textos = new Map(c.opciones.map((o) => [o.id, o.label]));
    const tope = tipo === 'ordenar' ? ((c as ConfigOrdenar).top ?? c.opciones.length) : Infinity;
    const ids = valor.filter((id, i) => textos.has(id) && i < tope);
    if (ids.length === 0) return null;
    const palabras = ids.map((id) => textos.get(id) as string);
    return tipo === 'elegir' ? { tipo: 'elegir', elegidas: palabras } : { tipo: 'ordenar', orden: palabras };
  }

  if (!esObjeto(valor)) return null;
  const c = config as ConfigCalificar;
  const v = valor as ValorCalificar;
  let hay = false;
  const muestras = c.muestras.map((m) => ({
    id: m.id, label: m.label,
    valores: c.atributos.map((a) => {
      const x = v[m.id]?.[a.id];
      const valido = typeof x === 'number' && Number.isFinite(x) && x >= c.min && x <= c.max;
      if (valido) hay = true;
      return { id: a.id, label: a.label, valor: valido ? (x as number) : null };
    }),
  }));
  return hay ? { tipo: 'calificar', muestras } : null;
}

/** El promedio de unos números (sin contar los vacíos), con dos decimales; `null` si no hay ninguno. Mismo redondeo que los resultados. */
export function promedioDe(valores: ReadonlyArray<number | null>): number | null {
  const hay = valores.filter((x): x is number => typeof x === 'number');
  if (hay.length === 0) return null;
  return Math.round((hay.reduce((s, x) => s + x, 0) / hay.length) * 100) / 100;
}
