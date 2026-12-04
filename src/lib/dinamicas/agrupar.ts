// Dinámicas: «agrupar por». Los resultados de una actividad se pueden ver todos juntos o agrupados: por persona, por sesión (la misma actividad en las otras dinámicas del
// proyecto) o por muestra (cada muestra con todos sus atributos). Aquí se decide qué opciones hay para cada actividad. Lógica pura: sin base de datos ni pantalla.
//
// «La misma actividad» en otra dinámica del proyecto = mismo tipo, mismas opciones (muestras, atributos, escala) y mismo título, sin importar mayúsculas. Esa regla vive en el
// SQL de getDinamicaDetalle (cuántas hay) y de getDinamicaResultadosPorSesion (cuáles son); aquí solo se usa el conteo que sale de ahí.
import type { TipoActividad } from './tipos';

export const AGRUPACIONES = ['todos', 'persona', 'sesion', 'muestra'] as const;
export type Agrupar = (typeof AGRUPACIONES)[number];

export interface OpcionAgrupar {
  valor: Agrupar;
  etiqueta: string;
  /** Una frase que dice qué se ve. */
  ayuda: string;
  /** Si no se puede elegir ahora, por qué (en palabras llanas). */
  motivoSinUso?: string;
}

/**
 * Las formas de agrupar que hay para una actividad. «Todos juntos» y «Persona» siempre; «Sesión» siempre se muestra pero solo se puede elegir si otra dinámica del proyecto
 * tiene la misma actividad (`hermanas` cuenta esas dinámicas); «Muestra» solo existe en calificar con dos o más muestras.
 */
export function opcionesDeAgrupar(o: { tipo: TipoActividad; muestras: number; hermanas: number }): OpcionAgrupar[] {
  const lista: OpcionAgrupar[] = [
    { valor: 'todos', etiqueta: 'Todos juntos', ayuda: 'Lo que contestó toda la gente de esta dinámica.' },
    { valor: 'persona', etiqueta: 'Persona', ayuda: 'Lo que contestó cada persona, una por renglón.' },
    {
      valor: 'sesion', etiqueta: 'Sesión', ayuda: 'La misma actividad en las dinámicas de este proyecto, una columna por cada una y el total.',
      ...(o.hermanas > 0 ? {} : { motivoSinUso: 'Ninguna otra dinámica de este proyecto tiene esta actividad con el mismo título y las mismas opciones. Si duplicas la dinámica, las actividades quedan iguales y se pueden comparar.' }),
    },
  ];
  if (o.tipo === 'calificar' && o.muestras >= 2) lista.push({ valor: 'muestra', etiqueta: 'Muestra', ayuda: 'Cada muestra con todos sus atributos, una columna por muestra.' });
  return lista;
}

/** Lo elegido si se puede usar con esta actividad; si no (cambió de actividad, o ya no hay otras dinámicas), «todos». */
export function agrupacionValida(elegida: Agrupar, opciones: readonly OpcionAgrupar[]): Agrupar {
  const o = opciones.find((x) => x.valor === elegida);
  return o && !o.motivoSinUso ? elegida : 'todos';
}
