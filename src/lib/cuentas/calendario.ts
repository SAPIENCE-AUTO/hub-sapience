// Moderaciones desde el calendario (dic 2026): cada sesión del calendario de un proyecto lleva su moderador (columna «Moderador», la que antes
// se llamaba «Responsable»). Cuando la sesión ya pasó, cuenta sola en la cuenta de quien moderó, con el precio de su nivel. Si el moderador se
// puso después del plazo, la moderación queda en espera hasta que Ricardo, Luis o Sergio la aprueben. Sergio: «si condiciono el pago de
// moderaciones a haberlas registrado en tiempo, pues se van a disciplinar a irlo llenando», y sobre el plazo: «idealmente antes de la sesión
// pero no quiero ser super rígido al inicio». Por eso el plazo se aprieta por etapas (PLAZOS). Reglas puras, sin base. Ver docs/mis-pagos.md.
import type { TipoModeracion } from './reglas';

/** El nombre de la columna de persona del calendario donde va quien modera la sesión. */
export const COLUMNA_MODERADOR = 'Moderador';
/** Las dinámicas que viven en el calendario: esas no se registran a mano si el proyecto tiene sesiones ese día. */
export const TIPOS_DEL_CALENDARIO: readonly TipoModeracion[] = ['Sesión de grupo', 'Entrevista', 'Tríada o díada', 'Etnografía o acompañamiento'];
/** Con estos estados la sesión no se hizo y no se paga. */
export const ESTADOS_SIN_PAGO: readonly string[] = ['Cancelada', 'Caída', 'Reprogramada'];
export const sinPago = (estado?: string | null) => !!estado && ESTADOS_SIN_PAGO.includes(estado.trim());

// ── el plazo para poner al moderador ────────────────────────────────────────
export type ReglaPlazo = 'viernes' | 'dia-siguiente' | 'antes';
/** Desde qué día de sesión vale cada regla. Se aprieta por etapas; para ir más lento basta con mover las fechas. */
export const PLAZOS: readonly { desde: string; regla: ReglaPlazo }[] = [
  { desde: '2027-01-01', regla: 'viernes' },
  { desde: '2027-02-01', regla: 'dia-siguiente' },
  { desde: '2027-03-01', regla: 'antes' },
];
export const TEXTO_PLAZO: Record<ReglaPlazo, string> = {
  viernes: 'a más tardar el viernes de la semana de la sesión',
  'dia-siguiente': 'a más tardar el día siguiente de la sesión',
  antes: 'antes de que empiece la sesión',
};

/** Lo mismo, corto, para la línea de etapas de la pantalla. */
export const TEXTO_PLAZO_CORTO: Record<ReglaPlazo, string> = {
  viernes: 'Hasta el viernes de esa semana',
  'dia-siguiente': 'Hasta el día siguiente',
  antes: 'Antes de la sesión',
};

/** La regla que vale para una sesión de ese día (YYYY-MM-DD). */
export function reglaDelDia(dia: string): ReglaPlazo {
  let regla = PLAZOS[0].regla;
  for (const p of PLAZOS) if (dia >= p.desde) regla = p.regla;
  return regla;
}

// Ciudad de México no cambia de horario desde 2022.
const MEXICO = '-06:00';
/** El día (YYYY-MM-DD) de un instante, en México. */
export const diaEnMexico = (d: Date): string => d.toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
function sumarDias(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const finDelDia = (dia: string) => new Date(`${dia}T23:59:59.999${MEXICO}`);

/** Hasta qué momento se puede poner al moderador de una sesión que empieza en `inicio` para que cuente a tiempo. */
export function limiteParaModerador(inicio: Date): Date {
  const dia = diaEnMexico(inicio);
  const regla = reglaDelDia(dia);
  if (regla === 'antes') return inicio;
  if (regla === 'dia-siguiente') return finDelDia(sumarDias(dia, 1));
  // El viernes de esa semana; una sesión de sábado o domingo tiene hasta el viernes siguiente.
  const diaSemana = new Date(`${dia}T12:00:00Z`).getUTCDay();
  return finDelDia(sumarDias(dia, (5 - diaSemana + 7) % 7));
}
export const aTiempo = (asignadoAt: Date, inicio: Date): boolean => asignadoAt.getTime() <= limiteParaModerador(inicio).getTime();

/** Si la sesión ya terminó (sin duración, se toma una hora). */
export function yaPaso(inicio: Date, duracionHrs: number | null | undefined, ahora: Date): boolean {
  const horas = duracionHrs && duracionHrs > 0 ? duracionHrs : 1;
  return inicio.getTime() + horas * 3600_000 <= ahora.getTime();
}

// ── el tipo de dinámica, de lo que dice la columna «Dinámica» ───────────────
const normal = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
// El orden importa: «micro sesión» es sesión de grupo, pero «entrevista» o «tríada» ganan aunque el texto también diga «sesión».
const REGLAS_TIPO: [TipoModeracion, RegExp][] = [
  ['Entrevista', /entrevista|\bidi\b|one on one|1 ?a ?1|1:1/],
  ['Tríada o díada', /triada|diada|dupla|\bduo\b/],
  ['Etnografía o acompañamiento', /in[- ]?home|shop[- ]?along|acompanamiento|etnograf|visita|inmersion|safari|on premise|reunion|salida|fiesta|comida|cena|almuerzo|brunch|\bbar\b|karaoke|noche de|precopeo|tragos/],
  ['Seguimiento', /seguimiento/],
  ['Comunidad online o prework', /comunidad|prework|diario|bitacora/],
  ['Sesión de grupo', /sesion|grupo|focus|\bfg\b|micro|mesas? de/],
];
/** El tipo de moderación que corresponde a lo que dice la columna «Dinámica» (null si no se reconoce: el líder la corrige en el calendario). */
export function tipoDeDinamica(texto?: string | null): TipoModeracion | null {
  const t = normal(texto ?? '').trim();
  if (!t) return null;
  for (const [tipo, rx] of REGLAS_TIPO) if (rx.test(t)) return tipo;
  return null;
}

/** Lo que le falta a una sesión del calendario para contar. */
export type MotivoPendiente = 'sin-moderador' | 'sin-tipo' | 'sin-precio' | 'tarde';
export const TEXTO_PENDIENTE: Record<MotivoPendiente, string> = {
  'sin-moderador': 'Falta moderador',
  'sin-tipo': 'Falta la dinámica',
  'sin-precio': 'Sin precio',
  tarde: 'Puesto tarde',
};
