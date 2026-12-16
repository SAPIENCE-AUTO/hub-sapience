import { z } from 'zod';
import { createEndpoint, ZiteError, pool, Projects } from '../../server/compat';
import { idiomaOEspanol } from '../lib/prework/idioma';
import { correoDeInvitacion, depsCorreo, remitentePrework, urlDelPortal } from '../serverUtils/prework/correo';

/**
 * Invita participantes a un estudio: crea su cuenta si no existe (solo nombre y correo: ya no hay contraseña), los incluye en el
 * estudio y les manda la invitación con la liga general. Para entrar escriben su correo y les llega un código (ver codigo.ts).
 * Acepta la lista que arma el panel desde los grupos de Reclutamiento o una lista a mano (nombre + correo). La invitación sale
 * en el idioma del estudio, con la liga que abre la entrada en ese idioma (urlDelPortal).
 */
export default createEndpoint({
  authenticated: true,
  description: 'Crea/asigna participantes a un estudio de Prework y les manda la invitación por correo',
  inputSchema: z.object({
    estudioId: z.string(),
    participantes: z.array(z.object({
      nombre: z.string().trim().min(1).max(120),
      email: z.string().trim().email().max(200),
      recruitmentRowId: z.string().optional(),
    })).min(1).max(200),
    /** Solo dar de alta, sin correo (por ejemplo, para avisarles por WhatsApp). */
    sinCorreo: z.boolean().optional(),
  }),
  outputSchema: z.object({
    invitadosNuevos: z.number(),
    yaExistian: z.number(),
    fallosEnvio: z.array(z.string()),
  }),
  execute: async ({ input }) => {
    const { rows: estudioRows } = await pool.query<{ proyecto_id: string; nombre: string; idioma: string | null }>(`select proyecto_id, nombre, idioma from prework_estudios where id = $1`, [input.estudioId]);
    if (!estudioRows[0]) throw new ZiteError({ code: 'NOT_FOUND', message: 'Estudio no encontrado' });
    const { proyecto_id: proyectoId, nombre: estudioNombre } = estudioRows[0];
    const idioma = idiomaOEspanol(estudioRows[0].idioma);

    const proyecto = await Projects.findOne({ id: proyectoId, fields: ['fullName', 'projectCode'] });
    if (!proyecto) throw new ZiteError({ code: 'NOT_FOUND', message: 'Proyecto no encontrado' });
    const proyectoNombre = proyecto.fullName || proyecto.projectCode || 'tu estudio';

    let invitadosNuevos = 0;
    let yaExistian = 0;
    const fallosEnvio: string[] = [];
    const vistos = new Set<string>();

    for (const p of input.participantes) {
      const email = p.email.trim().toLowerCase();
      if (vistos.has(email)) continue;
      vistos.add(email);

      const { rows: existentes } = await pool.query<{ id: string }>(`select id from prework_participantes where lower(email) = $1 limit 1`, [email]);
      let participanteId: string;
      if (existentes[0]) {
        participanteId = existentes[0].id;
        yaExistian++;
      } else {
        const { rows } = await pool.query<{ id: string }>(
          `insert into prework_participantes (email, nombre) values ($1, $2) returning id`,
          [email, p.nombre.trim()],
        );
        participanteId = rows[0].id;
        invitadosNuevos++;
      }

      await pool.query(
        `insert into prework_asignaciones (prework_participante_id, prework_estudio_id, recruitment_row_id, invitado_at)
         values ($1, $2, $3, now())
         on conflict (prework_participante_id, prework_estudio_id)
         do update set incluido = true, invitado_at = now(),
           recruitment_row_id = coalesce(excluded.recruitment_row_id, prework_asignaciones.recruitment_row_id)`,
        [participanteId, input.estudioId, p.recruitmentRowId ?? null],
      );

      if (input.sinCorreo) continue;
      try {
        const { asunto, html } = correoDeInvitacion({ nombre: p.nombre.trim(), estudioNombre, proyectoNombre, url: urlDelPortal(idioma), idioma });
        await depsCorreo.enviar({ desde: remitentePrework(), para: email, asunto, html });
      } catch (e) {
        console.error('[prework] no se pudo mandar la invitación', { error: (e as Error).message });
        fallosEnvio.push(email);
      }
    }

    return { invitadosNuevos, yaExistian, fallosEnvio };
  },
});
