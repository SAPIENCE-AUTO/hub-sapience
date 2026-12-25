import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { ligaDeRecibo, quienNomina } from '../serverUtils/nomina/servicio';

/** Liga de 5 minutos para bajar el PDF o el XML de un recibo de nómina: solo la dueña del recibo o quien ve la nómina de todos. */
export default createEndpoint({
  authenticated: true,
  description: 'Mis pagos: liga para bajar el PDF o el XML de un recibo de nómina',
  inputSchema: z.object({ id: z.string().uuid(), tipo: z.enum(['pdf', 'xml']) }),
  outputSchema: z.object({ url: z.string() }),
  execute: async ({ input, context }) => ({ url: await ligaDeRecibo(quienNomina(context), input.id, input.tipo) }),
});
