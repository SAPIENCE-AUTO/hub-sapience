import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { borrarModeracion, quienEs } from '../serverUtils/cuentas/servicio';

/** «Mis pagos» (dic 2026): el líder del proyecto (o Ricardo, Luis o Sergio) borra una moderación que registró por error. Ver docs/mis-pagos.md. */
export default createEndpoint({
  authenticated: true,
  description: 'Borra una moderación registrada por error (el líder del proyecto o Ricardo, Luis o Sergio)',
  inputSchema: z.object({ id: z.string().uuid() }),
  outputSchema: z.object({ ok: z.boolean() }),
  execute: async ({ input, context }) => {
    await borrarModeracion(quienEs(context), input.id);
    return { ok: true };
  },
});
