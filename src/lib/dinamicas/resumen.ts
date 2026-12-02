// Dinámicas: de las respuestas de todos a lo que se ve en pantalla. Lógica pura: la usa el servidor para armar los resultados (y se prueba aparte).
import type { Config, ConfigCalificar, ConfigElegir, ConfigOrdenar, TipoActividad, Valor, ValorCalificar } from './tipos';

const dos = (n: number) => Math.round(n * 100) / 100;
const porcentaje = (parte: number, total: number) => (total > 0 ? Math.round((parte / total) * 1000) / 10 : 0);

export interface ResumenElegir {
  tipo: 'elegir';
  total: number;
  opciones: Array<{ id: string; label: string; votos: number; pct: number }>;
}
export interface ResumenOrdenar {
  tipo: 'ordenar';
  total: number;
  /** Cuántas opciones ordena cada persona (todas, o solo las primeras). */
  top: number;
  /** De la mejor posicionada a la peor; las que nadie ordenó, al final. `distribucion[i]` = cuántas personas la pusieron en el lugar i+1. */
  opciones: Array<{ id: string; label: string; promedio: number | null; primeros: number; pctPrimero: number; distribucion: number[]; n: number }>;
}
export interface ResumenCalificar {
  tipo: 'calificar';
  total: number;
  min: number;
  max: number;
  formato: 'deslizador' | 'estrellas';
  muestras: Array<{
    id: string;
    label: string;
    atributos: Array<{ id: string; label: string; izq?: string; der?: string; n: number; promedio: number | null; distribucion: number[] }>;
  }>;
}
export type Resumen = ResumenElegir | ResumenOrdenar | ResumenCalificar;

/** Resume las respuestas ya validadas de una actividad. Una respuesta que no calza con la configuración (porque se editó después) se ignora. */
export function resumir(tipo: TipoActividad, config: Config, respuestas: Valor[]): Resumen {
  if (tipo === 'elegir') {
    const c = config as ConfigElegir;
    const votos = new Map<string, number>(c.opciones.map((o) => [o.id, 0]));
    let total = 0;
    for (const r of respuestas) {
      if (!Array.isArray(r)) continue;
      const ids = r.filter((id) => votos.has(id));
      if (ids.length === 0) continue;
      total++;
      for (const id of new Set(ids)) votos.set(id, (votos.get(id) ?? 0) + 1);
    }
    return { tipo: 'elegir', total, opciones: c.opciones.map((o) => ({ id: o.id, label: o.label, votos: votos.get(o.id) ?? 0, pct: porcentaje(votos.get(o.id) ?? 0, total) })) };
  }

  if (tipo === 'ordenar') {
    const c = config as ConfigOrdenar;
    const top = c.top ?? c.opciones.length;
    const lugares = new Map<string, number[]>(c.opciones.map((o) => [o.id, Array.from({ length: top }, () => 0)]));
    let total = 0;
    for (const r of respuestas) {
      if (!Array.isArray(r)) continue;
      const ids = r.filter((id, i) => lugares.has(id) && i < top);
      if (ids.length === 0) continue;
      total++;
      ids.forEach((id, i) => { lugares.get(id)![i]++; });
    }
    const filas = c.opciones.map((o, orden) => {
      const dist = lugares.get(o.id)!;
      const n = dist.reduce((s, x) => s + x, 0);
      const suma = dist.reduce((s, x, i) => s + x * (i + 1), 0);
      return { id: o.id, label: o.label, promedio: n > 0 ? dos(suma / n) : null, primeros: dist[0], pctPrimero: porcentaje(dist[0], total), distribucion: dist, n, orden };
    });
    // Mejor lugar promedio primero; a igual promedio, quien más veces quedó primero; las que nadie ordenó, al final; el resto, en el orden en que se escribieron.
    filas.sort((a, b) => (a.promedio === null ? 1 : 0) - (b.promedio === null ? 1 : 0) || (a.promedio ?? 0) - (b.promedio ?? 0) || b.primeros - a.primeros || a.orden - b.orden);
    return { tipo: 'ordenar', total, top, opciones: filas.map(({ orden: _orden, ...f }) => f) };
  }

  const c = config as ConfigCalificar;
  const pasos = c.max - c.min + 1;
  let total = 0;
  const acumulado = new Map<string, number[]>();
  const clave = (m: string, a: string) => `${m}\u0000${a}`;
  for (const m of c.muestras) for (const a of c.atributos) acumulado.set(clave(m.id, a.id), Array.from({ length: pasos }, () => 0));
  for (const r of respuestas) {
    if (typeof r !== 'object' || r === null || Array.isArray(r)) continue;
    const v = r as ValorCalificar;
    let aporto = false;
    for (const m of c.muestras) {
      for (const a of c.atributos) {
        const x = v[m.id]?.[a.id];
        if (typeof x !== 'number' || x < c.min || x > c.max) continue;
        acumulado.get(clave(m.id, a.id))![Math.round(x) - c.min]++;
        aporto = true;
      }
    }
    if (aporto) total++;
  }
  return {
    tipo: 'calificar', total, min: c.min, max: c.max, formato: c.formato,
    muestras: c.muestras.map((m) => ({
      id: m.id, label: m.label,
      atributos: c.atributos.map((a) => {
        const dist = acumulado.get(clave(m.id, a.id))!;
        const n = dist.reduce((s, x) => s + x, 0);
        const suma = dist.reduce((s, x, i) => s + x * (i + c.min), 0);
        return { id: a.id, label: a.label, ...(a.izq ? { izq: a.izq } : {}), ...(a.der ? { der: a.der } : {}), n, promedio: n > 0 ? dos(suma / n) : null, distribucion: dist };
      }),
    })),
  };
}
