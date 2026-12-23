import { z } from 'zod';
import { createEndpoint, ZiteError } from '../../server/compat';
import { rangoDeConsulta } from '../lib/minutas/rangoCalendario';
import { juntasConGrabaciones } from '../serverUtils/minutas/juntas';
import { sesionesDelHub } from '../serverUtils/inicio/agenda';
import { unirAgenda, type SesionDelHub } from '../lib/agenda';

const grabacion = z.object({
  id: z.string(),
  status: z.string().optional(),
  muxPlaybackId: z.string().optional(),
  assemblyTranscriptId: z.string().optional(),
  hasTranscript: z.boolean(),
  project: z.array(z.string()).optional(),
  deal: z.array(z.string()).optional(),
});

const cita = z.object({
  key: z.string(),
  tipo: z.enum(['outlook', 'hub', 'grabacion']),
  subject: z.string(),
  start: z.string(),
  end: z.string(),
  joinUrl: z.string().optional(),
  provider: z.enum(['teams', 'zoom']).optional(),
  graphEventId: z.string().optional(),
  recording: grabacion.optional(),
  lugar: z.string().optional(),
  privada: z.boolean().optional(),
  todoElDia: z.boolean().optional(),
  dia: z.string().optional(),
  diaFin: z.string().optional(),
  hub: z.object({
    eventoId: z.string(),
    projectCode: z.string().optional(),
    proyecto: z.string().optional(),
    /** El «Perfil» del evento en el calendario del proyecto. */
    perfil: z.string().optional(),
    /** Sesión de un proyecto suyo a la que no la asignaron (solo con `equipo`). */
    delEquipo: z.boolean().optional(),
  }).optional(),
});

// «Mi agenda» del Inicio (docs/inicio.md, 23-dic-2026). Sergio: «una pestaña con un calendario personal donde vengan los meetings de Outlook y los
// eventos agendados asignados a cada persona» y «la sección de Notetaker debería desaparecer y más bien ahí, en los meetings que vienen de Outlook y
// donde aplique, que salgan los features que tenemos en Notetaker».
//
// Una semana a la vez: todas las citas de Outlook de la persona (con lo del Notetaker: grabación propia o de un compañero de la misma junta, rescate
// de transcripciones; misma lógica que getMinutasOverview, en src/serverUtils/minutas/juntas.ts) más las sesiones del Hub donde está invitada o es
// «Responsable» y, si lo pide (`equipo`), las demás de los proyectos donde está en el equipo. El correo y la persona salen de la sesión, nunca de
// la petición.
export default createEndpoint({
  authenticated: true,
  description: 'Agenda personal de una semana: citas de Outlook (con su grabación del Notetaker) y sesiones del Hub asignadas',
  inputSchema: z.object({
    /** Inicio de la semana (fecha ISO con zona). */
    desde: z.string(),
    /** Fin de la semana (fecha ISO con zona). */
    hasta: z.string(),
    /** «Ver las de mis proyectos»: también las sesiones de los proyectos donde está en el equipo, aunque no la hayan asignado. */
    equipo: z.boolean().optional(),
  }),
  outputSchema: z.object({
    citas: z.array(cita),
    /** `false`: Microsoft no contestó; solo vienen las sesiones del Hub y las grabaciones. */
    calendarioDisponible: z.boolean(),
  }),
  execute: async ({ input, context }) => {
    const rango = rangoDeConsulta(input, new Date());
    if (rango.ok === false) throw new ZiteError({ code: 'BAD_REQUEST', message: rango.motivo });
    if (!rango.personalizado) throw new ZiteError({ code: 'BAD_REQUEST', message: 'Falta la semana que se quiere ver.' });
    const email = context.user!.email;
    const userId = context.user!.id;

    const [juntas, sesiones] = await Promise.all([
      juntasConGrabaciones(email, rango.desde, rango.hasta, { todas: true }),
      sesionesDelHub(email, userId, rango.desde, rango.hasta, { equipo: input.equipo === true }).catch((err) => {
        console.error('[getMiAgenda] no se pudieron leer las sesiones del Hub:', String((err as Error)?.message ?? err).slice(0, 80));
        return [] as SesionDelHub[];
      }),
    ]);

    return {
      citas: unirAgenda(juntas.sessions, sesiones, rango.desde, rango.hasta),
      calendarioDisponible: juntas.calendarioDisponible,
    };
  },
});
