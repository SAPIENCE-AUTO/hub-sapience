// El home del Hub («Inicio», ruta /dashboard): tarjetas de los proyectos en curso de cada persona, el último que abrió
// primero (docs/inicio.md). Aquí va lo que no depende de la pantalla ni del servidor, para poder probarlo.

export interface ProyectoDelInicio {
  id: string;
  projectCode: string;
  fullName?: string;
  client?: string;
  /** Su papel en el equipo del proyecto, si está en él. */
  miPapel?: 'Líder' | 'Analista' | 'Moderador' | 'Asistente';
  /** La última vez que abrió el proyecto en los últimos 30 días (ISO). */
  ultimaVisita?: string;
  /** La primera sesión del calendario del proyecto en las próximas dos semanas (ISO). */
  proximaSesion?: string;
  proximaSesionNombre?: string;
}

/** Prefijo con el que el registro de uso guarda el tiempo en cada proyecto (src/hooks/useActivityTracker.ts). */
export const PREFIJO_SECCION_PROYECTO = 'Proyecto · ';

const ZONA = 'America/Mexico_City';

/** La fecha (AAAA-MM-DD) de un instante en la Ciudad de México. */
function diaEnMexico(fecha: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(fecha);
}

function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
}

/** «Entraste hoy», «Entraste ayer», «Entraste hace 4 días» o, si no lo abrió en el último mes, «Sin abrir este mes». */
export function textoUltimaVisita(iso: string | undefined, ahora: Date = new Date()): string {
  if (!iso) return 'Sin abrir este mes';
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return 'Sin abrir este mes';
  const dias = diasEntre(diaEnMexico(fecha), diaEnMexico(ahora));
  if (dias <= 0) return 'Entraste hoy';
  if (dias === 1) return 'Entraste ayer';
  return `Entraste hace ${dias} días`;
}

/** Si la visita fue hoy (para resaltarla). */
export function visitaDeHoy(iso: string | undefined, ahora: Date = new Date()): boolean {
  return !!iso && diaEnMexico(new Date(iso)) === diaEnMexico(ahora);
}

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** «Hoy, 6:00 pm», «Mañana, 10:30 am» o «jue 8 ene, 6:00 pm», en hora de la Ciudad de México. */
export function textoProximaSesion(iso: string, ahora: Date = new Date()): string {
  const fecha = new Date(iso);
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: ZONA, year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit', hour12: true,
    }).formatToParts(fecha).map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  const hora = `${partes.hour}:${partes.minute} ${partes.dayPeriod?.toLowerCase() === 'pm' ? 'pm' : 'am'}`;
  const dias = diasEntre(diaEnMexico(ahora), diaEnMexico(fecha));
  if (dias === 0) return `Hoy, ${hora}`;
  if (dias === 1) return `Mañana, ${hora}`;
  const diaSemana = DIAS[['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(partes.weekday)] ?? '';
  return `${diaSemana} ${partes.day} ${MESES[Number(partes.month) - 1]}, ${hora}`;
}

const sinAcentos = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Proyectos (de cualquier estado) que coinciden con lo escrito en el buscador, por código, nombre o cliente. */
export function buscarProyectos<T extends { projectCode?: string | null; fullName?: string | null; client?: string | null }>(
  proyectos: T[],
  texto: string,
  maximo = 8,
): T[] {
  const q = sinAcentos(texto.trim());
  if (!q) return [];
  const empieza: T[] = [];
  const contiene: T[] = [];
  for (const p of proyectos) {
    if (!p.projectCode) continue;
    const codigo = sinAcentos(p.projectCode);
    const resto = sinAcentos(`${p.fullName ?? ''} ${p.client ?? ''}`);
    if (codigo.startsWith(q)) empieza.push(p);
    else if (codigo.includes(q) || resto.includes(q)) contiene.push(p);
  }
  return [...empieza, ...contiene].slice(0, maximo);
}
