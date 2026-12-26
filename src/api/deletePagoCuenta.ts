import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { borrarPago, exigirAdminCuentas, quienEs } from '../serverUtils/cuentas/servicio';

/** «Pagos del equipo» (dic 2026), solo Ricardo, Luis y Sergio: borrar un pago directo que se metió por error. Ver docs/mis-pagos.md. */
export default createEndpoint({
  authenticated: true,
  description: 'Borra un pago directo que se metió por error',
  inputSchema: z.object({ id: z.string().uuid() }),
  outputSchema: z.object({ ok: z.boolean() }),
  execute: async ({ input, context }) => {
    exigirAdminCuentas(context);
    await borrarPago(quienEs(context), input.id);
    return { ok: true };
  },
});
