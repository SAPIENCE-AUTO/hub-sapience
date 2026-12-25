import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { exigirAdminCuentas, guardarPersona, quienEs } from '../serverUtils/cuentas/servicio';

/** «Pagos del equipo» (dic 2026), solo Ricardo, Luis y Sergio: nivel, fijo mensual, si recibe management y saldo inicial de una persona. */
export default createEndpoint({
  authenticated: true,
  description: 'Configura la cuenta de una persona: nivel, fijo mensual, management y saldo inicial',
  inputSchema: z.object({
    userId: z.string().uuid(),
    nivelId: z.string().uuid().nullable(),
    recibeManagement: z.boolean(),
    saldoInicial: z.number(),
    fijoMensual: z.number(),
    fijoDesde: z.string(),
  }),
  outputSchema: z.object({ ok: z.boolean() }),
  execute: async ({ input, context }) => {
    exigirAdminCuentas(context);
    await guardarPersona(quienEs(context), { ...input, nivelId: input.nivelId ?? null });
    return { ok: true };
  },
});
