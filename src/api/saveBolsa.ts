import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { guardarBolsa } from '../serverUtils/bolsas/servicio';
import { BolsaOut, Uuid } from '../serverUtils/bolsas/esquemas';

export default createEndpoint({
  authenticated: true,
  description: 'Crea una bolsa de dinero (con las compras que la llenan) o le cambia el nombre y las notas.',
  inputSchema: z.object({
    id: Uuid.optional(),
    nombre: z.string(),
    notas: z.string().nullable().optional(),
    /** Solo al crear: los deals que la llenan (compras del cliente, con su ODC y su factura). */
    comprasQueLaLlenan: z.array(Uuid).max(50).optional(),
  }),
  outputSchema: z.object({ bolsa: BolsaOut }),
  execute: async ({ input, context }) => ({
    bolsa: await guardarBolsa({ ...input, creadaPor: (context.user as { email?: string } | null)?.email ?? null }),
  }),
});
