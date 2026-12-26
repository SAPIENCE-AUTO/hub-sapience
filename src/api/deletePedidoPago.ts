import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { borrarPedido, quienEs } from '../serverUtils/cuentas/servicio';

/** «Mis pagos», «Revisar y mandar» (dic 2026): quien lo mandó quita un pago que todavía espera aprobación. Ver docs/mis-pagos.md. */
export default createEndpoint({
  authenticated: true,
  description: 'Quita un pago mandado a aprobación que todavía no se resuelve',
  inputSchema: z.object({ id: z.string().uuid() }),
  outputSchema: z.object({ ok: z.boolean() }),
  execute: async ({ input, context }) => {
    await borrarPedido(quienEs(context), input.id);
    return { ok: true };
  },
});
