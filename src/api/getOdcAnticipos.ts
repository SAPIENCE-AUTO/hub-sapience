// Anticipos que se pueden descontar en una ODC que no es anticipo (D6, dic 2026): del mismo proveedor, no cancelados, que
// la persona ve y libres (o ya descontados en esta orden). Primero los que ya descuenta, luego los del mismo proyecto.
// Con lo que se debe, lo pagado y lo que falta de cada uno, para armar la orden con lo que de verdad se pagó.
// Lógica en src/serverUtils/compras/anticipos.ts.
import { z } from 'zod';
import { createEndpoint, pool } from '../../server/compat';
import { anticiposParaOrden, personaParaVer } from '../serverUtils/compras/anticipos';

export default createEndpoint({
  authenticated: true,
  description: 'Anticipos del mismo proveedor que se pueden descontar en una orden de compra',
  inputSchema: z.object({
    supplierName: z.string(),
    projectCode: z.string().optional(),
    /** La orden que se está editando (los anticipos que ya descuenta salen marcados). */
    ordenId: z.string().optional(),
  }),
  outputSchema: z.object({
    anticipos: z.array(z.object({
      id: z.string(),
      poNumber: z.string(),
      projectCode: z.string().optional(),
      total: z.number(),
      moneda: z.string(),
      status: z.string().optional(),
      seDebe: z.number(),
      pagado: z.number(),
      falta: z.number(),
      ligado: z.boolean(),
      proyectoNombre: z.string().optional(),
      concepto: z.string().optional(),
      fecha: z.string().optional(),
    })),
  }),
  execute: async ({ input, context }) => {
    if (!input.supplierName.trim()) return { anticipos: [] };
    const anticipos = await anticiposParaOrden(pool, {
      persona: personaParaVer(context.user as unknown as Record<string, unknown>),
      supplierName: input.supplierName,
      projectCode: input.projectCode,
      ordenId: input.ordenId,
    });
    return { anticipos };
  },
});
