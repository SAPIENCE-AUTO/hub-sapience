// La papelera de las órdenes de compra (E8, 24-dic-2026): lo que se borró y se puede regresar. Socios, Finanzas y quien tiene
// libertad total ven todo; los demás, lo que ellos borraron. Lógica en src/serverUtils/compras/papelera.ts.
import { z } from 'zod';
import { createEndpoint, pool } from '../../server/compat';
import { listarPapelera, veTodaLaPapelera } from '../serverUtils/compras/papelera';

const enPapeleraSchema = z.object({
  id: z.string(),
  poId: z.string(),
  poNumber: z.string(),
  supplierName: z.string().optional(),
  projectCode: z.string().optional(),
  category: z.string().optional(),
  serviceDescription: z.string().optional(),
  totalAmount: z.number().optional(),
  currency: z.string().optional(),
  status: z.string().optional(),
  borradaPor: z.string(),
  borradaPorNombre: z.string().optional(),
  borradaEn: z.string(),
});

export default createEndpoint({
  authenticated: true,
  description: 'Órdenes de compra en la papelera que esta persona puede ver y regresar',
  inputSchema: z.object({}),
  outputSchema: z.object({ items: z.array(enPapeleraSchema), veTodo: z.boolean() }),
  execute: async ({ context }) => {
    const email = context.user!.email;
    const todo = veTodaLaPapelera(context.user!.purchaseLevel, email);
    const items = await listarPapelera(pool, { email, todo });
    return { items, veTodo: todo };
  },
});
