// El color en Prework es lenguaje (21-dic-2026). Sergio: «ahorita que todo es casi que blanco con texto siento que me pierdo y
// la gente se puede perder… no color por color mismo sino para organizar, ordenar, separar visualmente». Cada color tiene un solo
// trabajo en toda la sección y siempre va con su texto o su ícono, nunca solo (en el equipo hay una persona daltónica):
// - Teal: la estructura y lo que está vivo: el encabezado de un prework activo, los días del plan, la sección en la que estás.
// - Qué material pide o trae una misión, en tres familias que son las mismas vistas de Material: fotos en azul, voz y video en
//   dorado, texto y preguntas en teal.
// - Cómo va la gente, igual que en Seguimiento: al día verde, sin entrar gris, atrasada rojo.
// - El estado: activo o publicada en verde; inactivo o borrador en gris (el borrador además con borde punteado); archivada neutro.
// Medido con la simulación de daltonismo del Hub (la de server/scripts/test-colores-reclutadores.ts): las tres familias se
// separan por 27 o más (8 ya se distingue bien); el verde y el rojo quedan en 7.3, «apenas», por eso en la barra de «cómo va» el
// gris va en medio y cada color lleva al lado su número y su nombre. El dorado casi no se lee sobre blanco (1.7 a 1): va de fondo,
// con letra oscura encima, nunca como letra.
import type { TipoPaso } from '@/lib/prework/tipos';
import type { ClaveDeSituacion } from '@/lib/prework/panel';
import { EXITO, GOLD, GRIS, INFO, NEUTRAL, TEAL, TEAL_2 } from '@/lib/toolColors';

export type Familia = 'fotos' | 'grabaciones' | 'textos';

export const FAMILIA_DE_PASO: Record<TipoPaso, Familia> = {
  foto: 'fotos',
  voz: 'grabaciones',
  video: 'grabaciones',
  texto: 'textos',
  escala: 'textos',
  opciones: 'textos',
  ordenar: 'textos',
};

/**
 * Cada familia de material: `color` es el sólido (el botón elegido en Material), `fondo` la pastilla clara, `tinta` la letra y el
 * ícono sobre ese fondo, y `sobreColor` la letra sobre el sólido.
 */
export const FAMILIA: Record<Familia, { nombre: string; color: string; fondo: string; tinta: string; sobreColor: string }> = {
  fotos: { nombre: 'Fotos', color: INFO, fondo: 'hsl(200 80% 93%)', tinta: 'hsl(200 85% 28%)', sobreColor: '#fff' },
  grabaciones: { nombre: 'Voz y video', color: GOLD, fondo: 'hsl(45 92% 88%)', tinta: 'hsl(36 75% 27%)', sobreColor: TEAL_2 },
  textos: { nombre: 'Texto', color: TEAL, fondo: 'hsl(195 30% 92%)', tinta: TEAL, sobreColor: '#fff' },
};

/** Cómo va cada persona: los mismos colores en las tarjetas de la entrada y en Seguimiento. */
export const COLOR_SITUACION: Record<ClaveDeSituacion, string> = {
  al_dia: EXITO,
  sin_entrar: GRIS,
  atrasada: '#C0392B',
  fuera: NEUTRAL,
};

/**
 * El encabezado de un prework (su tarjeta y su barra de arriba al abrirlo) y el de cada día del plan: teal claro y encendido si
 * está activo, gris clarito si no. Sergio lo pidió «un poquito más encendido» (21-dic-2026): de 195 32 % 93 % a 191 58 % 83 %.
 */
export const FONDO_ACTIVO = 'hsl(191 58% 83%)';
export const FONDO_INACTIVO = 'hsl(220 14% 94%)';
/**
 * La letra secundaria sobre esos encabezados. El gris de siempre queda en 3.1 a 1 sobre el teal encendido (y en 3.7 sobre el de
 * antes; para letra chica se pide 4.5): el teal al 80 % queda en 5.2 a 1, y el neutro sobre el gris en 4.9 a 1.
 */
export const TINTA_ACTIVO = 'rgba(15, 61, 77, 0.8)';
export const TINTA_INACTIVO = NEUTRAL;
/** La caja de cada día del plan, más clara que su encabezado para que las misiones resalten encima. */
export const FONDO_DIA = 'hsl(195 30% 97%)';
