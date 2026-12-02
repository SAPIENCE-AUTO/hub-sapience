// Dinámicas (Tools): actividades en vivo para sesiones de grupo. Cada actividad es de uno de tres tipos y guarda su configuración como data (JSON), igual que los
// formularios de Filtros: el mismo contrato lo usan el celular de quien participa, la pantalla del facilitador y el servidor (que valida y calcula los resultados).
//   · calificar: varias muestras por varios atributos, con deslizador o estrellas y extremos de texto («Nada dulce» / «Muy dulce»).
//   · ordenar: cada persona ordena las opciones (todas, o solo sus primeras `top`).
//   · elegir: una o varias opciones.

export const TIPOS_ACTIVIDAD = ['calificar', 'ordenar', 'elegir'] as const;
export type TipoActividad = (typeof TIPOS_ACTIVIDAD)[number];

export const NOMBRE_TIPO: Record<TipoActividad, string> = { calificar: 'Calificar', ordenar: 'Ordenar', elegir: 'Elegir' };
export const AYUDA_TIPO: Record<TipoActividad, string> = {
  calificar: 'Cada persona califica muestras en atributos con deslizador o estrellas.',
  ordenar: 'Cada persona ordena las opciones de la que más a la que menos.',
  elegir: 'Cada persona marca una opción, o varias.',
};

export type EstadoActividad = 'pendiente' | 'abierta' | 'cerrada';
export type EstadoSesion = 'borrador' | 'en_vivo' | 'cerrada';

/** Una opción de elegir u ordenar, o una muestra de calificar. El id es estable: las respuestas guardadas apuntan a él. */
export interface Opcion { id: string; label: string }
/** Un atributo de calificar, con el texto de cada extremo de la escala (opcional). */
export interface Atributo { id: string; label: string; izq?: string; der?: string }

export interface ConfigElegir { opciones: Opcion[]; multiple: boolean; max?: number }
export interface ConfigOrdenar { opciones: Opcion[]; top?: number }
export interface ConfigCalificar { muestras: Opcion[]; atributos: Atributo[]; formato: 'deslizador' | 'estrellas'; min: number; max: number }
export type Config = ConfigElegir | ConfigOrdenar | ConfigCalificar;

/** Lo que contesta una persona: elegir y ordenar, la lista de ids (en orden, en ordenar); calificar, un número por muestra y atributo. */
export type ValorCalificar = Record<string, Record<string, number>>;
export type Valor = string[] | ValorCalificar;

export interface Actividad { id: string; orden: number; tipo: TipoActividad; titulo: string; config: Config; estado: EstadoActividad }

export const LIMITES = {
  titulo: 200,
  texto: 120,
  extremo: 40,
  elegir: 12,
  ordenar: 10,
  muestras: 8,
  atributos: 10,
  /** Más pasos que esto en un deslizador no tiene sentido. */
  pasos: 100,
} as const;

export const esTipoActividad = (t: unknown): t is TipoActividad => typeof t === 'string' && (TIPOS_ACTIVIDAD as readonly string[]).includes(t);
