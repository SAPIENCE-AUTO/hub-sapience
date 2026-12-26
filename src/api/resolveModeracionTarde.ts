import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { exigirAdminCuentas, quienEs } from '../serverUtils/cuentas/servicio';
import { resolverPuestaTarde } from '../serverUtils/cuentas/calendario';

/**
 * «Pagos del equipo» (dic 2026), solo Ricardo, Luis y Sergio: una moderación del calendario cuyo moderador se puso después del plazo espera su
 * visto bueno. «Aprobar» la hace contar; «No pagar» la deja fuera. A quien moderó le llega un aviso. Ver docs/mis-pagos.md.
 */
export default createEndpoint({
  authenticated: true,
  description: 'Aprueba o no una moderación del calendario con el moderador puesto tarde',
  inputSchema: z.object({ id: z.string().uuid(), aprobar: z.boolean() }),
  outputSchema: z.object({ ok: z.boolean() }),
  execute: async ({ input, context }) => {
    exigirAdminCuentas(context);
    const yo = quienEs(context);
    await resolverPuestaTarde(yo, input.id, input.aprobar);
    return { ok: true };
  },
});
