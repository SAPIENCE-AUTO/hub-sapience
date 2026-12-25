import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { exigirAdminCuentas, guardarNiveles } from '../serverUtils/cuentas/servicio';

/** «Pagos del equipo» (dic 2026), solo Ricardo, Luis y Sergio: los niveles de moderación y lo que paga cada uno por tipo de dinámica. */
export default createEndpoint({
  authenticated: true,
  description: 'Guarda los niveles de moderación con su precio por tipo de dinámica',
  inputSchema: z.object({
    niveles: z.array(z.object({
      id: z.string().uuid().nullable().optional(),
      nombre: z.string().max(60),
      precios: z.record(z.string(), z.number().nullable()),
    })).max(20),
  }),
  outputSchema: z.object({ ok: z.boolean() }),
  execute: async ({ input, context }) => {
    exigirAdminCuentas(context);
    await guardarNiveles(input.niveles);
    return { ok: true };
  },
});
