import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { borrarSuscripcion } from '../../server/avisos/push';

// Apaga los avisos del Hub en este aparato (docs/avisos.md). Solo borra la dirección si es de quien tiene la sesión.
export default createEndpoint({
  authenticated: true,
  description: 'Apaga los avisos del Hub en este aparato',
  inputSchema: z.object({ endpoint: z.string().url() }),
  outputSchema: z.object({ ok: z.boolean() }),
  execute: async ({ input, context }) => {
    await borrarSuscripcion(context.user!.email, input.endpoint);
    return { ok: true };
  },
});
