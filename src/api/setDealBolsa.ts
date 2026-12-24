import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { ponerDealEnBolsa } from '../serverUtils/bolsas/servicio';
import { BolsaOut, Uuid } from '../serverUtils/bolsas/esquemas';

export default createEndpoint({
  authenticated: true,
  description: 'Mete un deal a una bolsa como compra que la llena o como proyecto que se paga con ella, lo cambia de bolsa o de papel, o lo saca (bolsaId null). Devuelve la bolsa como queda y un aviso si se usó más de lo que entró.',
  inputSchema: z.object({
    dealId: Uuid,
    bolsaId: Uuid.nullable(),
    rol: z.enum(['llena', 'usa']).optional(),
  }),
  outputSchema: z.object({ bolsa: BolsaOut.nullable(), aviso: z.string().nullable() }),
  execute: async ({ input }) => ponerDealEnBolsa(input),
});
