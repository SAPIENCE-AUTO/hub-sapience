import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { borrarRecibo, exigirAdminNomina } from '../serverUtils/nomina/servicio';

/** Pagos del equipo, apartado Nómina: quita un recibo subido por error, con sus archivos. */
export default createEndpoint({
  authenticated: true,
  description: 'Pagos del equipo: quitar un recibo de nómina subido por error',
  inputSchema: z.object({ id: z.string().uuid() }),
  outputSchema: z.object({ ok: z.boolean() }),
  execute: async ({ input, context }) => {
    exigirAdminNomina(context);
    await borrarRecibo(input.id);
    return { ok: true };
  },
});
