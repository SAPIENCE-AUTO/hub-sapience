import { z } from 'zod';
import { createEndpoint, ZiteError, pool } from '../../server/compat';
import { verifySessionToken } from '../../server/preworkAuth';
import { urlsFirmadas } from '../serverUtils/prework/storage';
import type { ArchivoGuardado } from '../serverUtils/prework/transcribir';

const archivoSchema = z.object({
  pasoId: z.string().optional(),
  tipo: z.enum(['foto', 'audio', 'video']).optional(),
  ruta: z.string(),
  segundos: z.number().optional(),
  aviso: z.string().optional(),
  sinVoz: z.boolean().optional(),
  /** Liga firmada (10 min). */
  url: z.string().optional(),
});

/**
 * Lo que la propia persona ya entregó en una misión, para verlo desde el celular al abrirla de nuevo (por ejemplo cuando el
 * equipo le manda un follow-up sobre esa entrega: así sabe de qué le hablan). Solo sus entregas: el participante sale de la
 * sesión. Los archivos van con liga firmada, como al equipo.
 */
export default createEndpoint({
  authenticated: false,
  description: 'Las entregas del participante con sesión en Prework a una misión, con sus archivos firmados',
  inputSchema: z.object({ token: z.string(), misionId: z.string() }),
  outputSchema: z.object({
    entregas: z.array(z.object({ id: z.string(), entregadaAt: z.string(), contenido: z.any(), archivos: z.array(archivoSchema) })),
  }),
  execute: async ({ input }) => {
    const session = verifySessionToken(input.token);
    if (!session) throw new ZiteError({ code: 'UNAUTHORIZED', message: 'Sesión inválida o expirada.' });

    const { rows } = await pool.query<{ id: string; contenido: unknown; archivos: unknown; entregada_at: Date | string }>(
      `select id, contenido, archivos, entregada_at
         from prework_respuestas
        where mision_id = $1 and prework_participante_id = $2
        order by entregada_at asc`,
      [input.misionId, session.participanteId],
    );
    const archivosDe = (r: { archivos: unknown }): ArchivoGuardado[] =>
      (Array.isArray(r.archivos) ? (r.archivos as ArchivoGuardado[]) : []).filter((a) => a && typeof a.ruta === 'string');
    const urls = await urlsFirmadas(rows.flatMap((r) => archivosDe(r).map((a) => a.ruta)));

    return {
      entregas: rows.map((r) => ({
        id: r.id,
        entregadaAt: r.entregada_at instanceof Date ? r.entregada_at.toISOString() : String(r.entregada_at),
        contenido: r.contenido,
        archivos: archivosDe(r).map((a) => ({
          pasoId: a.pasoId, tipo: a.tipo, ruta: a.ruta, segundos: a.segundos,
          ...(a.aviso ? { aviso: a.aviso } : {}), ...(a.sinVoz ? { sinVoz: true } : {}), url: urls[a.ruta],
        })),
      })),
    };
  },
});
