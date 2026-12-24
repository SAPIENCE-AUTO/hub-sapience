import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { borrarBolsa } from '../serverUtils/bolsas/servicio';
import { Uuid } from '../serverUtils/bolsas/esquemas';

export default createEndpoint({
  authenticated: true,
  description: 'Borra una bolsa de dinero. Sus deals no se tocan: solo dejan de estar agrupados.',
  inputSchema: z.object({ id: Uuid }),
  outputSchema: z.object({ deals: z.number() }),
  execute: async ({ input }) => borrarBolsa(input.id),
});
