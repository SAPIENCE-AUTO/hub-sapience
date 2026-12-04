// Dinámicas: comparar resultados en una tabla. Sirve para dos cosas: poner lado a lado la MISMA actividad de varias dinámicas (una columna por sesión y el total) y poner lado
// a lado las muestras de una actividad de calificar (una columna por muestra). Lógica pura: recibe resultados ya resumidos y devuelve renglones y columnas de texto, para que
// la pantalla solo los dibuje.
import type { Resumen, ResumenCalificar, ResumenElegir, ResumenOrdenar } from './resumen';

export interface CeldaComparada {
  texto: string;
  /** Cuántas personas hay detrás del número (para mostrarlo chico junto al valor). */
  n?: number;
  /** La mejor del renglón o de la columna (según el tipo). La pantalla la marca con negritas y fondo, nunca solo con color. */
  destacada?: boolean;
}
export interface FilaComparada { id: string; titulo: string; celdas: CeldaComparada[] }
export interface SeccionComparada { titulo?: string; filas: FilaComparada[] }
export interface TablaComparada {
  /** Una por columna de datos (la primera columna, la de los renglones, no cuenta). */
  encabezados: string[];
  /** Cuántas personas contestaron (o calificaron) en cada columna: la base de los números de esa columna. */
  totales?: number[];
  secciones: SeccionComparada[];
}
export interface GrupoComparado { label: string; resumen: Resumen }

const VACIA: CeldaComparada = { texto: '–' };
const celdaPromedio = (promedio: number | null, n: number): CeldaComparada => (promedio === null ? { ...VACIA } : { texto: String(promedio), n });

/** Marca como destacadas las celdas de la columna que valen lo mismo que el mejor valor (el más alto o el más bajo); si nadie tiene valor, ninguna. */
function destacarMejor(valores: Array<number | null>, mejor: 'alto' | 'bajo'): boolean[] {
  const hay = valores.filter((v): v is number => v !== null);
  if (hay.length === 0) return valores.map(() => false);
  const tope = mejor === 'alto' ? Math.max(...hay) : Math.min(...hay);
  return valores.map((v) => v !== null && v === tope);
}

/**
 * La tabla de una misma actividad en varios grupos de personas (por ejemplo, las sesiones de un proyecto y el total). Los grupos deben ser del mismo tipo de actividad; si no,
 * o si no hay ninguno, no hay tabla. Los renglones siguen el orden del último grupo (el total, si se pone al final): en ordenar es el lugar que le dio toda la gente.
 *   · elegir: porcentaje y votos; destaca la opción más elegida de cada columna.
 *   · ordenar: lugar promedio (1 es el primero); destaca el mejor lugar de cada columna.
 *   · calificar: promedio por muestra y atributo; no destaca nada (más alto no es mejor ni peor: depende del atributo).
 */
export function compararGrupos(grupos: readonly GrupoComparado[]): TablaComparada | null {
  if (grupos.length === 0) return null;
  const tipo = grupos[0].resumen.tipo;
  if (grupos.some((g) => g.resumen.tipo !== tipo)) return null;
  const encabezados = grupos.map((g) => g.label);
  const totales = grupos.map((g) => g.resumen.total);
  const ultimo = grupos[grupos.length - 1].resumen;

  if (tipo === 'elegir') {
    const resumenes = grupos.map((g) => g.resumen as ResumenElegir);
    const lideres = resumenes.map((r) => (r.total > 0 ? Math.max(0, ...r.opciones.map((o) => o.votos)) : 0));
    const filas = (ultimo as ResumenElegir).opciones.map((o) => ({
      id: o.id, titulo: o.label,
      celdas: resumenes.map((r, i): CeldaComparada => {
        const x = r.opciones.find((p) => p.id === o.id);
        // Donde nadie ha contestado no hay porcentajes: «–», igual que en ordenar y calificar (un «0%» de nadie parecería un resultado).
        if (!x || r.total === 0) return { ...VACIA };
        return { texto: `${x.pct}% (${x.votos})`, n: x.votos, destacada: lideres[i] > 0 && x.votos === lideres[i] };
      }),
    }));
    return { encabezados, totales, secciones: [{ filas }] };
  }

  if (tipo === 'ordenar') {
    const resumenes = grupos.map((g) => g.resumen as ResumenOrdenar);
    const filas = (ultimo as ResumenOrdenar).opciones.map((o) => ({
      id: o.id, titulo: o.label,
      celdas: resumenes.map((r): CeldaComparada => {
        const x = r.opciones.find((p) => p.id === o.id);
        return x ? celdaPromedio(x.promedio, x.n) : { ...VACIA };
      }),
    }));
    // El mejor lugar de cada columna: el promedio más bajo entre las opciones de ese grupo.
    resumenes.forEach((r, col) => {
      const marcas = destacarMejor(filas.map((f) => r.opciones.find((p) => p.id === f.id)?.promedio ?? null), 'bajo');
      marcas.forEach((m, fila) => { if (m) filas[fila].celdas[col].destacada = true; });
    });
    return { encabezados, totales, secciones: [{ filas }] };
  }

  const resumenes = grupos.map((g) => g.resumen as ResumenCalificar);
  const varias = (ultimo as ResumenCalificar).muestras.length > 1;
  const secciones = (ultimo as ResumenCalificar).muestras.map((m): SeccionComparada => ({
    ...(varias ? { titulo: m.label } : {}),
    filas: m.atributos.map((a) => ({
      id: `${m.id}:${a.id}`, titulo: a.label,
      celdas: resumenes.map((r): CeldaComparada => {
        const atributo = r.muestras.find((x) => x.id === m.id)?.atributos.find((x) => x.id === a.id);
        return atributo ? celdaPromedio(atributo.promedio, atributo.n) : { ...VACIA };
      }),
    })),
  }));
  return { encabezados, totales, secciones };
}

/**
 * La tabla de las muestras de una actividad de calificar: un renglón por atributo y una columna por muestra, con el promedio y, arriba, cuántas personas calificaron cada una.
 * Con una sola muestra no hay nada que comparar y no hay tabla.
 */
export function compararMuestras(r: ResumenCalificar): TablaComparada | null {
  if (r.muestras.length < 2) return null;
  const filas = r.muestras[0].atributos.map((a) => ({
    id: a.id, titulo: a.label,
    celdas: r.muestras.map((m): CeldaComparada => {
      const x = m.atributos.find((p) => p.id === a.id);
      return x ? celdaPromedio(x.promedio, x.n) : { ...VACIA };
    }),
  }));
  // Cuántas personas calificaron cada muestra: las que calificaron al menos un atributo (en la práctica, todos).
  const totales = r.muestras.map((m) => Math.max(0, ...m.atributos.map((a) => a.n)));
  return { encabezados: r.muestras.map((m) => m.label), totales, secciones: [{ filas }] };
}
