import { z } from 'zod';
import { createEndpoint, ZiteError, pool } from '../../server/compat';
import { verifySessionToken } from '../../server/preworkAuth';
import { fechaHoyMexico } from '../../server/preworkDate';
import { IdiomaZ } from '../lib/prework/idioma';
import { EstimuloZ, PasoZ } from '../lib/prework/tipos';
import { misionesDelParticipante } from '../serverUtils/prework/misiones';

const misionSchema = z.object({
  id: z.string(),
  estudioId: z.string(),
  estudioNombre: z.string(),
  titulo: z.string(),
  instruccion: z.string(),
  estimulo: EstimuloZ.optional(),
  /** Liga firmada (10 min) de la imagen del estímulo, si lo hay. */
  estimuloUrl: z.string().optional(),
  pasos: z.array(PasoZ),
  permiteVarias: z.boolean(),
  visibilidad: z.enum(['privada', 'social']),
  modoProgramacion: z.enum(['fecha_fija', 'relativo_inicio']),
  fechaLanzamiento: z.string().optional(),
  diaRelativo: z.number().optional(),
  /** «Día 2» dentro del estudio. */
  dia: z.number(),
  /** El día en que se abre para esta persona (YYYY-MM-DD, hora de México); ausente si aún no arranca. */
  fechaDisponible: z.string().optional(),
  disponible: z.boolean(),
  /** Cuántas veces ya la entregó esta persona. */
  entregas: z.number(),
  ultimaEntregaAt: z.string().optional(),
});

const seguimientoSchema = z.object({
  id: z.string(),
  misionId: z.string().optional(),
  /** El título de la misión sobre la que va el mensaje (para decirlo aunque la misión ya no esté en la lista). */
  misionTitulo: z.string().optional(),
  mensaje: z.string(),
  leido: z.boolean(),
  respuestaParticipante: z.string().optional(),
  /** Cuándo contestó (si contestó). */
  respondidoAt: z.string().optional(),
  createdAt: z.string(),
});

/**
 * Portal del participante: todo lo publicado de sus estudios activos (lo de hoy, lo pendiente, lo que viene y lo ya entregado
 * se separan en el celular con agruparMisiones de src/lib/prework/tipos.ts), «Día N de M» por estudio y sus follow-ups.
 * «Hoy» es la fecha de México (server/preworkDate.ts); no hay cron: lo que se abre se abre al consultar. Cada estudio trae su
 * `idioma` (español, inglés o portugués): el celular lo usa para todo lo que lee (src/lib/prework/textos.ts).
 */
export default createEndpoint({
  authenticated: false,
  description: 'Misiones, día del estudio y follow-ups del participante con sesión en Prework',
  inputSchema: z.object({ token: z.string() }),
  outputSchema: z.object({
    participanteNombre: z.string(),
    hoy: z.string(),
    estudios: z.array(z.object({
      id: z.string(), nombre: z.string(), fechaInicio: z.string().optional(),
      dia: z.object({ hoy: z.number().optional(), total: z.number() }),
      /** En qué idioma corre el estudio: el celular lo usa para todo lo que lee. */
      idioma: IdiomaZ,
    })),
    misiones: z.array(misionSchema),
    seguimientos: z.array(seguimientoSchema),
  }),
  execute: async ({ input }) => {
    const session = verifySessionToken(input.token);
    if (!session) throw new ZiteError({ code: 'UNAUTHORIZED', message: 'Sesión inválida o expirada.' });

    const { rows: participanteRows } = await pool.query<{ nombre: string }>(`select nombre from prework_participantes where id = $1`, [session.participanteId]);
    if (!participanteRows[0]) throw new ZiteError({ code: 'NOT_FOUND', message: 'Participante no encontrado.' });

    const hoy = fechaHoyMexico();
    const { estudios, misiones } = await misionesDelParticipante(session.participanteId, hoy);

    const { rows: seguimientos } = await pool.query<{
      id: string; mision_id: string | null; mision_titulo: string | null; mensaje: string; leido: boolean; respuesta_participante: string | null;
      created_at: Date | string; updated_at: Date | string;
    }>(
      `select s.id, s.mision_id, m.titulo as mision_titulo, s.mensaje, s.leido, s.respuesta_participante, s.created_at, s.updated_at
         from prework_seguimientos s
         left join prework_misiones m on m.id = s.mision_id
        where s.prework_participante_id = $1
        order by s.created_at desc`,
      [session.participanteId],
    );
    const iso = (v: Date | string) => (v instanceof Date ? v.toISOString() : String(v));

    return {
      participanteNombre: participanteRows[0].nombre,
      hoy,
      estudios: estudios.map((e) => ({ id: e.id, nombre: e.nombre, fechaInicio: e.fechaInicio ?? undefined, dia: { hoy: e.dia.hoy ?? undefined, total: e.dia.total }, idioma: e.idioma })),
      misiones: misiones.map((m) => ({
        id: m.id,
        estudioId: m.estudioId,
        estudioNombre: m.estudioNombre,
        titulo: m.titulo,
        instruccion: m.instruccion,
        estimulo: m.estimulo,
        estimuloUrl: m.estimuloUrl,
        pasos: m.pasos,
        permiteVarias: m.permiteVarias,
        visibilidad: m.visibilidad,
        modoProgramacion: m.modoProgramacion,
        fechaLanzamiento: m.fechaLanzamiento ?? undefined,
        diaRelativo: m.diaRelativo ?? undefined,
        dia: m.dia,
        fechaDisponible: m.fechaDisponible ?? undefined,
        disponible: m.disponible,
        entregas: m.entregas,
        ultimaEntregaAt: m.ultimaEntregaAt ?? undefined,
      })),
      seguimientos: seguimientos.map((s) => ({
        id: s.id,
        misionId: s.mision_id ?? undefined,
        misionTitulo: s.mision_titulo ?? undefined,
        mensaje: s.mensaje,
        leido: s.leido,
        respuestaParticipante: s.respuesta_participante ?? undefined,
        respondidoAt: s.respuesta_participante ? iso(s.updated_at) : undefined,
        createdAt: iso(s.created_at),
      })),
    };
  },
});
