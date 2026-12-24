import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { listarBolsas } from '../serverUtils/bolsas/servicio';
import { BolsaOut } from '../serverUtils/bolsas/esquemas';

export default createEndpoint({
  authenticated: true,
  description: 'Las bolsas de dinero de los clientes: cada una con sus compras (los deals que la llenan, con sus facturas), los proyectos que se pagan con ella y cuánto entró, se usó y queda. `disponible` es false si aún no existen las tablas.',
  inputSchema: z.object({}),
  outputSchema: z.object({ disponible: z.boolean(), bolsas: z.array(BolsaOut) }),
  execute: async () => listarBolsas(),
});
