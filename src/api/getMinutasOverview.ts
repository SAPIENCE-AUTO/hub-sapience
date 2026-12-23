import { z } from 'zod';
import { createEndpoint, ZiteError } from '../../server/compat';
import { rangoDeConsulta } from '../lib/minutas/rangoCalendario';
// La lógica (qué juntas y grabaciones ve cada quien) vive en src/serverUtils/minutas/juntas.ts, compartida con la agenda personal del Inicio.
import { juntasConGrabaciones } from '../serverUtils/minutas/juntas';

const recordingSummarySchema = z.object({
  id: z.string(),
  status: z.string().optional(),
  muxPlaybackId: z.string().optional(),
  assemblyTranscriptId: z.string().optional(),
  hasTranscript: z.boolean(),
  project: z.array(z.string()).optional(),
  deal: z.array(z.string()).optional(),
});

const sessionSchema = z.object({
  key: z.string(),
  subject: z.string(),
  start: z.string(),
  end: z.string(),
  joinUrl: z.string().optional(),
  provider: z.enum(['teams', 'zoom']).optional(),
  graphEventId: z.string().optional(),
  recording: recordingSummarySchema.optional(),
});

// Minutas / notetaker (sep 2026): "apartado de minutas donde vengan todas
// las sesiones (pasadas, ongoing y futuras)... si ya está vinculada... o
// vincular ahí mismo" (Sergio) — fusiona el calendario real (Graph) con las
// filas de meeting_recordings propias y las de proyectos donde el usuario es
// líder/analista, para que todo viva en un solo lugar. Correlaciona por
// graphEventId cuando existe (filas nuevas); las filas viejas o subidas a
// mano, sin ese campo, se muestran como sesiones propias sin intentar
// adivinar a qué evento de calendario pertenecen — es mejor mostrarlas de
// más que perderlas.
//
// Qué parte del calendario se pide (lib/minutas/rangoCalendario.ts): sin `desde`/`hasta`, la ventana de siempre (últimos 7 días y próximas 2
// semanas: la lista y la primera carga del calendario); con ellos, ese rango (el calendario pide la semana que se esté viendo, porque con las flechas se
// puede ir a cualquier semana y fuera de la ventana salía vacío aunque hubiera juntas). Las grabaciones no dependen del rango: siempre vienen todas
// las propias y las de los proyectos del usuario.
//
// Además (2026-11-26), una junta de SU calendario que sigue «Sin grabar» se muestra con la grabación que haya hecho otra persona de esa misma junta (mismo asunto y
// horario): estaba invitado, así que es suya aunque no haya apretado «Agregar Notetaker» (ver lib/minutas/juntasCompartidas.ts). Una grabación ajena de una junta
// a la que no fue invitado no sale.
export default createEndpoint({
  authenticated: true,
  description: 'Vista unificada de minutas: calendario (pasado/hoy/futuro) + grabaciones propias, con su estado de vínculo',
  inputSchema: z.object({
    /** Inicio del rango de calendario (fecha ISO con zona). Sin él ni `hasta`: la ventana de siempre. */
    desde: z.string().optional(),
    /** Fin del rango de calendario (fecha ISO con zona). */
    hasta: z.string().optional(),
  }),
  outputSchema: z.object({
    sessions: z.array(sessionSchema),
    /** `false`: no se pudo leer el calendario de Outlook (por ejemplo, una falla de Microsoft); solo vienen las juntas con grabación. */
    calendarioDisponible: z.boolean(),
  }),
  execute: async ({ input, context }) => {
    const email = context.user!.email;
    const now = new Date();
    const rango = rangoDeConsulta(input, now);
    if (rango.ok === false) throw new ZiteError({ code: 'BAD_REQUEST', message: rango.motivo }); // (=== false: sin el modo estricto, `!rango.ok` no estrecha el tipo)
    const rangeStart = rango.desde;
    const rangeEnd = rango.hasta;

    return juntasConGrabaciones(email, rangeStart, rangeEnd);
  },
});
