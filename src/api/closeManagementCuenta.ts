import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { cerrarManagement, exigirAdminCuentas, quienEs } from '../serverUtils/cuentas/servicio';

/**
 * «Pagos del equipo» (dic 2026), solo Ricardo, Luis y Sergio: cerrar el management de un proyecto (desde ahí cuenta en la cuenta de cada quien
 * que lo recibe), marcarlo «ya pagado antes» (no cuenta) o reabrirlo. Ver docs/mis-pagos.md.
 */
export default createEndpoint({
  authenticated: true,
  description: 'Cierra, marca como ya pagado o reabre el management de un proyecto en las cuentas del equipo',
  inputSchema: z.object({ repartoId: z.string().uuid(), accion: z.enum(['cerrar', 'yaPagado', 'reabrir']) }),
  outputSchema: z.object({
    personas: z.array(z.object({
      userId: z.string().nullable(), nombre: z.string(), porcentaje: z.number(), monto: z.number(), cuenta: z.boolean(), motivo: z.string().optional(),
    })),
  }),
  execute: async ({ input, context }) => {
    exigirAdminCuentas(context);
    return cerrarManagement(quienEs(context), input.repartoId, input.accion);
  },
});
