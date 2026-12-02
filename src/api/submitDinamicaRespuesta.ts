import { z } from 'zod';
import { createEndpoint, pool } from '../../server/compat';
import { validarRespuesta } from '../lib/dinamicas/validar';
import { actividadPorId } from '../serverUtils/dinamicas/datos';

/**
 * Público: guarda lo que contestó una persona. Una respuesta por actividad; mientras la actividad siga abierta se puede cambiar. La respuesta se revisa contra la
 * configuración (opciones que existen, escala, completa) antes de guardarla. Si algo no cuadra contesta `ok: false` con el motivo en palabras llanas.
 */
export default createEndpoint({
  authenticated: false,
  description: 'Guarda (o cambia) la respuesta de una persona en una actividad abierta',
  inputSchema: z.object({ participanteId: z.string().uuid(), actividadId: z.string().uuid(), valor: z.any() }),
  outputSchema: z.object({ ok: z.boolean(), motivo: z.string().optional() }),
  execute: async ({ input }) => {
    const a = await actividadPorId(input.actividadId);
    if (!a) return { ok: false, motivo: 'Esta actividad ya no existe.' };
    const persona = (await pool.query(`select 1 from dinamicas_participantes where id = $1 and sesion_id = $2`, [input.participanteId, a.sesion_id])).rows[0];
    if (!persona) return { ok: false, motivo: 'No estás en esta dinámica: vuelve a entrar con el link.' };
    if (a.estado !== 'abierta') return { ok: false, motivo: 'Esta actividad ya se cerró.' };
    const v = validarRespuesta(a.tipo, a.config, input.valor);
    if (v.ok === false) return { ok: false, motivo: v.motivo };
    await pool.query(
      `insert into dinamicas_respuestas (actividad_id, participante_id, valor) values ($1, $2, $3::jsonb)
       on conflict (actividad_id, participante_id) do update set valor = excluded.valor, updated_at = now()`,
      [input.actividadId, input.participanteId, JSON.stringify(v.valor)],
    );
    return { ok: true };
  },
});
