import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { exigirAdminCuentas, quienEs } from '../serverUtils/cuentas/servicio';
import { resolverPorAprobar } from '../serverUtils/cuentas/aprobaciones';

/**
 * «Pagos del equipo» (dic 2026), solo Ricardo, Luis y Sergio: aprueba o no algo que espera su visto bueno. Una moderación del calendario con el
 * moderador puesto tarde (precio fijo), una moderación que quien lidera mandó a mano (se puede cambiar el precio de cada una) o un pago que
 * mandó sin monto (Producción, Extra, Bono, Otro: el monto se pone aquí). Nadie aprueba lo suyo. Ver docs/mis-pagos.md.
 */
export default createEndpoint({
  authenticated: true,
  description: 'Aprueba o no algo que espera visto bueno en Pagos del equipo, con su precio o monto',
  inputSchema: z.object({
    origen: z.enum(['moderacion', 'pago']),
    id: z.string().uuid(),
    aprobar: z.boolean(),
    precio: z.number().nullable().optional(),
    monto: z.number().nullable().optional(),
  }),
  outputSchema: z.object({ ok: z.boolean() }),
  execute: async ({ input, context }) => {
    exigirAdminCuentas(context);
    const yo = quienEs(context);
    await resolverPorAprobar(yo, input);
    return { ok: true };
  },
});
