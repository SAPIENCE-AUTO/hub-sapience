import { z } from 'zod';
import { createEndpoint, ZiteError, pool } from '../../server/compat';
import { verifySessionToken } from '../../server/preworkAuth';
import { publishEvent } from '../lib/ably';
import { IdiomaZ, idiomaOEspanol } from '../lib/prework/idioma';
import { textos } from '../lib/prework/textos';

/**
 * El participante abrió una misión con mensajes del equipo (o le dio «Entendido» a un mensaje general en «Hoy»): esos
 * follow-ups pasan a leídos. Solo los suyos: el participante sale de la sesión, nunca de la entrada. Avisa al panel del equipo
 * (`seguimiento.leido` en el canal del estudio) para que «Sin ver» cambie a «Visto» sin recargar.
 */
export default createEndpoint({
  authenticated: false,
  description: 'Marca como leídos los follow-ups de una misión (o unos mensajes) del participante con sesión en Prework',
  inputSchema: z.object({
    token: z.string(),
    misionId: z.string().uuid().optional(),
    ids: z.array(z.string().uuid()).max(50).optional(),
    /** En qué idioma contestar si algo falla (español si no viene). */
    idioma: IdiomaZ.optional(),
  }),
  outputSchema: z.object({ marcados: z.number() }),
  execute: async ({ input }) => {
    const t = textos(idiomaOEspanol(input.idioma));
    const session = verifySessionToken(input.token);
    if (!session) throw new ZiteError({ code: 'UNAUTHORIZED', message: t.sesionInvalida });
    if (!input.misionId && !input.ids?.length) throw new ZiteError({ code: 'BAD_REQUEST', message: t.faltaDecirQueMensajes });

    const { rows } = await pool.query<{ id: string; prework_estudio_id: string; mision_id: string | null }>(
      `update prework_seguimientos
          set leido = true, updated_at = now()
        where prework_participante_id = $1 and leido = false
          and (($2::uuid is not null and mision_id = $2::uuid) or ($3::uuid[] is not null and id = any($3::uuid[])))
        returning id, prework_estudio_id, mision_id`,
      [session.participanteId, input.misionId ?? null, input.ids?.length ? input.ids : null],
    );

    // Un aviso por estudio (casi siempre uno): el panel vuelve a pedir los follow-ups.
    for (const estudioId of new Set(rows.map((r) => r.prework_estudio_id))) {
      publishEvent(`prework:estudio:${estudioId}`, 'seguimiento.leido', {
        participanteId: session.participanteId, misionId: input.misionId ?? null, ids: rows.filter((r) => r.prework_estudio_id === estudioId).map((r) => r.id),
      }).catch(() => {});
    }
    return { marcados: rows.length };
  },
});
