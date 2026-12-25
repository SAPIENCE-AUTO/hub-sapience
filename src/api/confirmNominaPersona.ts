import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { confirmarPersona, exigirAdminNomina } from '../serverUtils/nomina/servicio';

/** Pagos del equipo, apartado Nómina: de quién es un RFC. Desde ese momento la persona ve sus recibos (los de antes y los que vengan). */
export default createEndpoint({
  authenticated: true,
  description: 'Pagos del equipo: confirmar de quién es el RFC de unos recibos de nómina',
  inputSchema: z.object({ rfc: z.string().min(10).max(13), userId: z.string().uuid() }),
  outputSchema: z.object({ recibos: z.number() }),
  execute: async ({ input, context }) => ({ recibos: await confirmarPersona(exigirAdminNomina(context), input.rfc, input.userId) }),
});
