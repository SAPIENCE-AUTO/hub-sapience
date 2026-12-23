// «Mi agenda» del Inicio (docs/inicio.md): las citas de Outlook de la persona y las sesiones del Hub donde está asignada, juntas y por día.
// Sin pantalla ni servidor, para poder probarlo (server/scripts/test-mi-agenda.ts).
//
// Las fechas se cuentan en la hora de la Ciudad de México (el equipo está aquí): una junta a las 11 pm es de ese día, no del siguiente como diría UTC.

const ZONA = 'America/Mexico_City';
const MIN_MS = 60 * 1000;
const DIA_MS = 24 * 60 * MIN_MS;

/** Lo de la grabación que se necesita para la lista (el resto se pide al abrirla). */
export interface GrabacionDeAgenda {
  id: string;
  status?: string;
  muxPlaybackId?: string;
  assemblyTranscriptId?: string;
  hasTranscript: boolean;
  project?: string[];
  deal?: string[];
}

/** Una cita del calendario de Outlook (o una grabación suelta) tal como la arma src/serverUtils/minutas/juntas.ts. */
export interface JuntaDeAgenda {
  key: string;
  subject: string;
  start: string;
  end: string;
  joinUrl?: string;
  provider?: 'teams' | 'zoom';
  graphEventId?: string;
  recording?: GrabacionDeAgenda;
  lugar?: string;
  privada?: boolean;
  todoElDia?: boolean;
  dia?: string;
  diaFin?: string;
}

/** Una sesión del calendario de un proyecto del Hub donde la persona está invitada o es «Responsable». */
export interface SesionDelHub {
  id: string;
  nombre: string;
  inicio: string;
  fin: string;
  projectCode?: string;
  proyecto?: string;
  lugar?: string;
  /** El «Perfil» del evento en el calendario del proyecto (columna de texto). */
  perfil?: string;
  /** No está asignada a la persona: sale porque es de un proyecto donde está en el equipo (solo con «Ver las de mis proyectos»). */
  delEquipo?: boolean;
}

export type TipoDeCita = 'outlook' | 'hub' | 'grabacion';

export interface CitaDeAgenda extends JuntaDeAgenda {
  tipo: TipoDeCita;
  /** Si la cita es (o también es) una sesión del Hub: de qué proyecto. */
  hub?: { eventoId: string; projectCode?: string; proyecto?: string; perfil?: string; delEquipo?: boolean };
}

/** «Hola Mundo» y «hola  mundo » son el mismo asunto; sin acentos ni mayúsculas. */
export function normalizarAsunto(s: string | undefined | null): string {
  return (s ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Una invitación de Outlook es la misma sesión del Hub si empieza a la misma hora (±5 min) y su asunto es el nombre de la sesión (así la manda el Hub). */
export function esLaMismaSesion(junta: Pick<JuntaDeAgenda, 'subject' | 'start' | 'todoElDia'>, sesion: Pick<SesionDelHub, 'nombre' | 'inicio'>): boolean {
  if (junta.todoElDia) return false;
  const a = Date.parse(junta.start);
  const b = Date.parse(sesion.inicio);
  if (Number.isNaN(a) || Number.isNaN(b) || Math.abs(a - b) > 5 * MIN_MS) return false;
  const x = normalizarAsunto(junta.subject);
  const y = normalizarAsunto(sesion.nombre);
  return !!x && !!y && (x === y || x.includes(y) || y.includes(x));
}

/**
 * Junta lo de Outlook con las sesiones del Hub, sin repetir: si la sesión del Hub también llegó como invitación de Outlook, sale una sola vez (la de
 * Outlook, que trae la liga y el Notetaker) con la marca del proyecto. Solo queda lo que cae en la semana pedida; las grabaciones sin fecha no se pueden
 * ubicar en un día y se quedan fuera (siguen en la pestaña Minutas de su proyecto). Ordenado por hora; las de todo el día primero.
 */
export function unirAgenda(juntas: JuntaDeAgenda[], sesiones: SesionDelHub[], desde: Date, hasta: Date): CitaDeAgenda[] {
  const ini = desde.getTime();
  const fin = hasta.getTime();
  const usadas = new Set<string>();
  const citas: CitaDeAgenda[] = [];

  for (const j of juntas) {
    const tipo: TipoDeCita = j.key.startsWith('rec-') ? 'grabacion' : 'outlook';
    const cita: CitaDeAgenda = { ...j, tipo };
    if (tipo === 'outlook') {
      const s = sesiones.find((x) => !usadas.has(x.id) && esLaMismaSesion(j, x));
      if (s) {
        usadas.add(s.id);
        // Ya está en su Outlook: es suya aunque en el Hub no la hayan asignado.
        cita.hub = { eventoId: s.id, projectCode: s.projectCode, proyecto: s.proyecto, ...(s.perfil ? { perfil: s.perfil } : {}) };
        if (!cita.lugar && s.lugar) cita.lugar = s.lugar;
      }
    }
    citas.push(cita);
  }
  for (const s of sesiones) {
    if (usadas.has(s.id)) continue;
    citas.push({
      key: `hub-${s.id}`,
      tipo: 'hub',
      subject: s.nombre,
      start: s.inicio,
      end: s.fin,
      ...(s.lugar ? { lugar: s.lugar } : {}),
      hub: {
        eventoId: s.id, projectCode: s.projectCode, proyecto: s.proyecto,
        ...(s.perfil ? { perfil: s.perfil } : {}),
        ...(s.delEquipo ? { delEquipo: true } : {}),
      },
    });
  }

  return citas
    .filter((c) => {
      if (c.todoElDia && c.dia) {
        // Se cruza con la semana si empieza a más tardar su último día y acaba después del primero (el día final no cuenta: así lo guarda Outlook).
        const primerDia = diaEnMexico(ini);
        const ultimoDia = diaEnMexico(fin - 1);
        const acaba = c.diaFin && c.diaFin > c.dia ? c.diaFin : sumarDias(c.dia, 1);
        return c.dia <= ultimoDia && acaba > primerDia;
      }
      const t = Date.parse(c.start);
      return !Number.isNaN(t) && t >= ini && t < fin;
    })
    .sort((a, b) => (!!a.todoElDia === !!b.todoElDia ? Date.parse(a.start) - Date.parse(b.start) : a.todoElDia ? -1 : 1));
}

// ── Días y semanas en la hora de México ──

/** El día (AAAA-MM-DD) de un instante, en la hora de México. */
export function diaEnMexico(fecha: Date | string | number): string {
  return new Date(fecha).toLocaleDateString('en-CA', { timeZone: ZONA });
}

/** El instante en que empieza un día (AAAA-MM-DD) en México. México no cambia de horario desde 2022: siempre UTC−6. */
export function inicioDelDia(dia: string): Date {
  return new Date(`${dia}T06:00:00.000Z`);
}

function sumarDias(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** La semana (de lunes a domingo) que contiene ese día: sus 7 días y el rango que hay que pedir al servidor. */
export function semanaDe(fecha: Date | string | number): { dias: string[]; desde: Date; hasta: Date } {
  const hoy = diaEnMexico(fecha);
  const diaSemana = new Date(`${hoy}T12:00:00Z`).getUTCDay(); // 0 = domingo
  const lunes = sumarDias(hoy, -((diaSemana + 6) % 7));
  const dias = Array.from({ length: 7 }, (_, i) => sumarDias(lunes, i));
  return { dias, desde: inicioDelDia(lunes), hasta: inicioDelDia(sumarDias(lunes, 7)) };
}

/** Mover la semana: -1 la anterior, +1 la siguiente. */
export function moverSemana(semana: { dias: string[] }, n: number): { dias: string[]; desde: Date; hasta: Date } {
  return semanaDe(inicioDelDia(sumarDias(semana.dias[0], 7 * n)).getTime() + DIA_MS / 2);
}

/** Las citas de cada día. Una de todo el día de varios días sale en cada uno. */
export function citasPorDia(citas: CitaDeAgenda[], dias: string[]): Map<string, CitaDeAgenda[]> {
  const mapa = new Map<string, CitaDeAgenda[]>(dias.map((d) => [d, []]));
  for (const c of citas) {
    if (c.todoElDia && c.dia) {
      const ultimo = c.diaFin && c.diaFin > c.dia ? c.diaFin : sumarDias(c.dia, 1);
      for (const d of dias) if (d >= c.dia && d < ultimo) mapa.get(d)!.push(c);
      continue;
    }
    mapa.get(diaEnMexico(c.start))?.push(c);
  }
  // Dentro de cada día: las de todo el día arriba, luego por hora.
  for (const lista of mapa.values()) lista.sort((a, b) => (!!a.todoElDia === !!b.todoElDia ? Date.parse(a.start) - Date.parse(b.start) : a.todoElDia ? -1 : 1));
  return mapa;
}

// ── Textos ──

const DIAS_ES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** «Hoy», «Mañana», «Ayer» o «jueves 8 ene». */
export function nombreDelDia(dia: string, ahora: Date | number = Date.now()): { titulo: string; fecha: string } {
  const hoy = diaEnMexico(ahora);
  const d = new Date(`${dia}T12:00:00Z`);
  const fecha = `${d.getUTCDate()} ${MESES_ES[d.getUTCMonth()]}`;
  const nombre = DIAS_ES[d.getUTCDay()];
  if (dia === hoy) return { titulo: 'Hoy', fecha: `${nombre} ${fecha}` };
  if (dia === sumarDias(hoy, 1)) return { titulo: 'Mañana', fecha: `${nombre} ${fecha}` };
  if (dia === sumarDias(hoy, -1)) return { titulo: 'Ayer', fecha: `${nombre} ${fecha}` };
  return { titulo: nombre.charAt(0).toUpperCase() + nombre.slice(1), fecha };
}

/** «22 – 28 dic» o «29 dic – 4 ene». */
export function textoDeLaSemana(dias: string[]): string {
  const a = new Date(`${dias[0]}T12:00:00Z`);
  const b = new Date(`${dias[dias.length - 1]}T12:00:00Z`);
  return a.getUTCMonth() === b.getUTCMonth()
    ? `${a.getUTCDate()} – ${b.getUTCDate()} ${MESES_ES[b.getUTCMonth()]}`
    : `${a.getUTCDate()} ${MESES_ES[a.getUTCMonth()]} – ${b.getUTCDate()} ${MESES_ES[b.getUTCMonth()]}`;
}

/** «6:00 pm», en la hora de México. */
export function hora(iso: string): string {
  return new Date(iso)
    .toLocaleTimeString('es-MX', { timeZone: ZONA, hour: 'numeric', minute: '2-digit', hour12: true })
    .replace(/\s?a\.?\s?m\.?/i, ' am').replace(/\s?p\.?\s?m\.?/i, ' pm');
}

/** Antes, durante o después de la cita. */
export function momentoDe(c: Pick<CitaDeAgenda, 'start' | 'end'>, ahora: number = Date.now()): 'antes' | 'en-curso' | 'despues' {
  const a = Date.parse(c.start);
  const b = Date.parse(c.end) || a + 60 * MIN_MS;
  if (ahora < a) return 'antes';
  return ahora <= b ? 'en-curso' : 'despues';
}

// ── Vista de semana (tipo Outlook) ──

/** La hora del día en México como número (18.5 = 6:30 pm). */
export function horaDelDia(iso: string): number {
  const partes = new Intl.DateTimeFormat('en-GB', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso));
  const h = Number(partes.find((p) => p.type === 'hour')?.value ?? 0);
  const m = Number(partes.find((p) => p.type === 'minute')?.value ?? 0);
  return (h % 24) + m / 60;
}

export interface CitaUbicada {
  cita: CitaDeAgenda;
  desde: number;
  hasta: number;
  columna: number;
  columnas: number;
}

/**
 * Las citas con hora de un día, acomodadas para la vista de semana: cada una de su hora de inicio a la de fin (mínimo un cuarto de hora para que se
 * vea), y las que se enciman lado a lado en columnas, como en Outlook. Una que termina después de medianoche llega hasta el final del día.
 */
export function acomodarDia(citas: CitaDeAgenda[]): CitaUbicada[] {
  const items = citas
    .filter((c) => !c.todoElDia)
    .map((c) => {
      const desde = horaDelDia(c.start);
      const finMs = Date.parse(c.end);
      const mismoDia = !Number.isNaN(finMs) && diaEnMexico(finMs) === diaEnMexico(c.start);
      const fin = Number.isNaN(finMs) ? desde + 1 : mismoDia ? horaDelDia(c.end) : 24;
      return { cita: c, desde, hasta: Math.max(desde + 0.25, fin) };
    })
    .sort((a, b) => a.desde - b.desde || (b.hasta - b.desde) - (a.hasta - a.desde));

  // Grupos de citas que se enciman entre sí (directa o indirectamente); dentro de cada grupo, cada cita toma la primera columna libre.
  const resultado: CitaUbicada[] = [];
  let grupo: typeof items = [];
  let finDelGrupo = -1;
  const cerrar = () => {
    const finesPorColumna: number[] = [];
    const columnaDe = new Map<(typeof items)[number], number>();
    for (const it of grupo) {
      let col = finesPorColumna.findIndex((f) => f <= it.desde);
      if (col === -1) { col = finesPorColumna.length; finesPorColumna.push(0); }
      finesPorColumna[col] = it.hasta;
      columnaDe.set(it, col);
    }
    for (const it of grupo) resultado.push({ ...it, columna: columnaDe.get(it)!, columnas: finesPorColumna.length });
    grupo = [];
  };
  for (const it of items) {
    if (grupo.length && it.desde >= finDelGrupo) cerrar();
    grupo.push(it);
    finDelGrupo = Math.max(finDelGrupo, it.hasta);
    if (grupo.length === 1) finDelGrupo = it.hasta;
  }
  if (grupo.length) cerrar();
  return resultado;
}

/** De qué hora a qué hora dibujar la semana: de 8 am a 7 pm, ampliado si alguna cita cae fuera. */
export function horarioDeLaSemana(ubicadas: CitaUbicada[]): { desde: number; hasta: number } {
  const desde = Math.min(8, ...ubicadas.map((u) => Math.floor(u.desde)));
  const hasta = Math.max(19, ...ubicadas.map((u) => Math.ceil(u.hasta)));
  return { desde: Math.max(0, desde), hasta: Math.min(24, hasta) };
}
