import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { exigirAdminNomina, hayTablasNomina, nominaDelEquipo } from '../serverUtils/nomina/servicio';
import { ReciboDelEquipoSchema } from '../serverUtils/nomina/esquemas';

/** Pagos del equipo, apartado Nómina: los recibos de todos en un año, y los RFC que falta confirmar de quién son. */
export default createEndpoint({
  authenticated: true,
  description: 'Pagos del equipo: la nómina de todos y los recibos por confirmar',
  inputSchema: z.object({ anio: z.number().int().min(2000).max(2100).optional() }),
  outputSchema: z.object({
    sinTablas: z.boolean(),
    anio: z.number(),
    anios: z.array(z.number()),
    porConfirmar: z.array(z.object({ rfc: z.string(), nombre: z.string(), recibos: z.number(), sugeridoId: z.string().nullable() })),
    recibos: z.array(ReciboDelEquipoSchema),
    usuarios: z.array(z.object({ id: z.string(), nombre: z.string() })),
  }),
  execute: async ({ input, context }) => {
    exigirAdminNomina(context);
    if (!(await hayTablasNomina())) return { sinTablas: true, anio: 0, anios: [], porConfirmar: [], recibos: [], usuarios: [] };
    return { sinTablas: false, ...(await nominaDelEquipo(input.anio ?? null)) };
  },
});
