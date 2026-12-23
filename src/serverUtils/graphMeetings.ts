import { graphFetch, graphMailboxBase } from '../../server/microsoft/graph';

// Query compartido por getMinutasOverview.ts — criterio de extracción de
// link: Teams estructurado, Zoom por regex en el body porque el add-in de
// Outlook no lo expone como campo propio.
const ZOOM_URL_RE = /https?:\/\/[\w.-]*zoom\.us\/(?:j|my)\/\S+?(?=["'<\s])/i;

function extractZoomUrl(bodyHtml: string): string | null {
  const match = bodyHtml.match(ZOOM_URL_RE);
  if (!match) return null;
  return match[0].replace(/&amp;/g, '&');
}

interface GraphEvent {
  id: string;
  subject?: string;
  start: { dateTime: string; timeZone: string };
  end: { dateTime: string; timeZone: string };
  isOnlineMeeting?: boolean;
  onlineMeeting?: { joinUrl?: string };
  onlineMeetingProvider?: string;
  body?: { content?: string };
  isCancelled?: boolean;
  // Solo los pide la agenda personal (fetchCalendarEvents); el Notetaker no los usa.
  isAllDay?: boolean;
  location?: { displayName?: string };
  sensitivity?: string;
  responseStatus?: { response?: string };
}

export interface CalendarMeeting {
  id: string;
  subject: string;
  start: string;
  end: string;
  joinUrl: string;
  provider: 'teams' | 'zoom';
}

// Graph regresa start.dateTime SIN offset ("2026-09-24T16:00:00.0000000") —
// Date lo interpretaría como hora LOCAL del proceso que lo lee, no UTC (que
// es lo que Graph realmente manda por default, sin pedir un Prefer:
// outlook.timezone). Se normaliza AQUÍ, en la única fuente compartida, para
// que ningún caller nuevo pueda repetir el bug por no acordarse de aplicarlo
// — "me las mostraba como zona utc 0 y no como hora de cdmx" (Sergio) fue
// justo eso: un caller anterior de este mismo helper nunca tuvo el fix.
function toUtcIso(iso: string): string {
  return new Date(/[Zz]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`).toISOString();
}

async function leerCalendario(email: string, startDate: Date, endDate: Date, camposExtra = ''): Promise<GraphEvent[]> {
  const url = `${graphMailboxBase(email)}/calendar/calendarView?startDateTime=${encodeURIComponent(startDate.toISOString())}&endDateTime=${encodeURIComponent(endDate.toISOString())}&$select=id,subject,start,end,isOnlineMeeting,onlineMeeting,onlineMeetingProvider,body,isCancelled${camposExtra}&$top=200`;
  const res = await graphFetch(url);
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`No se pudo leer el calendario (${res.status}): ${detail.slice(0, 300)}`);
  }
  const json = (await res.json()) as { value: GraphEvent[] };
  return json.value;
}

// La liga de la junta: Teams estructurado, o Zoom buscado en el cuerpo.
function ligaDeLaJunta(e: GraphEvent): { joinUrl: string; provider: 'teams' | 'zoom' } | null {
  if (e.isOnlineMeeting && e.onlineMeeting?.joinUrl) return { joinUrl: e.onlineMeeting.joinUrl, provider: 'teams' };
  const zoomUrl = e.body?.content ? extractZoomUrl(e.body.content) : null;
  return zoomUrl ? { joinUrl: zoomUrl, provider: 'zoom' } : null;
}

export async function fetchCalendarMeetings(email: string, startDate: Date, endDate: Date): Promise<CalendarMeeting[]> {
  const eventos = await leerCalendario(email, startDate, endDate);
  return eventos
    .filter(e => !e.isCancelled)
    .map((e): CalendarMeeting | null => {
      const liga = ligaDeLaJunta(e);
      return liga ? { id: e.id, subject: e.subject ?? 'Sin título', start: toUtcIso(e.start.dateTime), end: toUtcIso(e.end.dateTime), ...liga } : null;
    })
    .filter((m): m is CalendarMeeting => m !== null);
}

/** Una cita del calendario de Outlook para la agenda personal: todas, tengan o no liga de Teams o Zoom. */
export interface CalendarEvent {
  id: string;
  subject: string;
  start: string;
  end: string;
  joinUrl?: string;
  provider?: 'teams' | 'zoom';
  lugar?: string;
  privada?: boolean;
  todoElDia?: boolean;
  /** Solo en las de todo el día: el primer día y el día siguiente al último (AAAA-MM-DD), tal como los guarda Outlook, sin pasar por zonas horarias. */
  dia?: string;
  diaFin?: string;
}

// La agenda personal (Inicio → «Mi agenda», docs/inicio.md) usa TODAS las citas, no solo las juntas con liga: también las presenciales, las de
// todo el día y los bloqueos. Se quitan las canceladas y las que la persona rechazó (Outlook ya no se las muestra). Una cita de todo el día guarda su día
// tal cual (sin pasar por UTC): si se convirtiera, la de un 24 caería el 23 en la tarde en la hora de México.
export async function fetchCalendarEvents(email: string, startDate: Date, endDate: Date): Promise<CalendarEvent[]> {
  const eventos = await leerCalendario(email, startDate, endDate, ',isAllDay,location,sensitivity,responseStatus');
  return eventos
    .filter(e => !e.isCancelled && e.responseStatus?.response !== 'declined')
    .map((e): CalendarEvent => {
      const liga = ligaDeLaJunta(e);
      const lugar = e.location?.displayName?.trim();
      return {
        id: e.id,
        subject: e.subject?.trim() || 'Sin título',
        start: toUtcIso(e.start.dateTime),
        end: toUtcIso(e.end.dateTime),
        ...(liga ?? {}),
        ...(lugar ? { lugar } : {}),
        ...(e.sensitivity === 'private' || e.sensitivity === 'confidential' ? { privada: true } : {}),
        ...(e.isAllDay ? { todoElDia: true, dia: e.start.dateTime.slice(0, 10), diaFin: e.end.dateTime.slice(0, 10) } : {}),
      };
    });
}
