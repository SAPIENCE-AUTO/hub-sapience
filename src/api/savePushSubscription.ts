import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { guardarSuscripcion } from '../../server/avisos/push';

// Guarda la «dirección de avisos» de este aparato para quien tiene la sesión (docs/avisos.md). El correo sale siempre de la
// sesión, nunca de la petición. Si el aparato estaba a nombre de otra persona, pasa a quien la manda ahora.
export default createEndpoint({
  authenticated: true,
  description: 'Activa los avisos del Hub en este aparato para la persona con sesión',
  inputSchema: z.object({
    endpoint: z.string().url().refine((u) => u.startsWith('https://'), 'La dirección de avisos debe ser https.').refine((u) => u.length <= 2000),
    p256dh: z.string().min(10).max(200),
    auth: z.string().min(8).max(100),
    aparato: z.string().max(300).optional(),
  }),
  outputSchema: z.object({ ok: z.boolean() }),
  execute: async ({ input, context }) => {
    await guardarSuscripcion(context.user!.email, { endpoint: input.endpoint, p256dh: input.p256dh, auth: input.auth }, input.aparato);
    return { ok: true };
  },
});
