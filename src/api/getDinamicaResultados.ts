import { z } from 'zod';
import { createEndpoint, pool } from '../../server/compat';
import { actividadPorId, resumenDeActividad } from '../serverUtils/dinamicas/datos';

export default createEndpoint({
  authenticated: true,
  description: 'Los resultados de una actividad (ya resumidos según su tipo) para el panel del facilitador y la pantalla proyectada',
  inputSchema: z.object({ actividadId: z.string().uuid() }),
  outputSchema: z.object({
    found: z.boolean(),
    actividad: z.object({ id: z.string(), orden: z.number(), tipo: z.string(), titulo: z.string(), estado: z.string() }).optional(),
    /** Cuántas personas entraron a la dinámica (para decir «12 de 15 contestaron»). */
    participantes: z.number().optional(),
    resumen: z.any().optional(),
  }),
  execute: async ({ input }) => {
    const a = await actividadPorId(input.actividadId);
    if (!a) return { found: false };
    const [participantes, resumen] = await Promise.all([
      pool.query(`select count(*) as n from dinamicas_participantes where sesion_id = $1`, [a.sesion_id]),
      resumenDeActividad(a),
    ]);
    return { found: true, actividad: { id: a.id, orden: Number(a.orden), tipo: a.tipo, titulo: a.titulo, estado: a.estado }, participantes: Number(participantes.rows[0].n ?? 0), resumen };
  },
});
