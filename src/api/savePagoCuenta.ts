import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { MAX_NOTA } from '../lib/cuentas/reglas';
import { exigirAdminCuentas, guardarPago, quienEs } from '../serverUtils/cuentas/servicio';

/**
 * «Pagos del equipo» (dic 2026), solo Ricardo, Luis y Sergio: meter (o corregir) un pago directo a la cuenta de alguien: Producción, Bono,
 * Extra u Otro. Cuenta en ese momento y a esa persona le llega un aviso. Nadie se mete un pago a sí mismo. Ver docs/mis-pagos.md.
 */
export default createEndpoint({
  authenticated: true,
  description: 'Mete o corrige un pago directo (Producción, Bono, Extra, Otro) en la cuenta de una persona',
  inputSchema: z.object({
    id: z.string().uuid().nullable().optional(),
    userId: z.string().uuid(),
    tipo: z.string().max(30),
    fecha: z.string(),
    monto: z.number(),
    projectId: z.string().uuid().nullable().optional(),
    nota: z.string().max(MAX_NOTA + 50).nullable().optional(),
  }),
  outputSchema: z.object({ id: z.string() }),
  execute: async ({ input, context }) => {
    exigirAdminCuentas(context);
    return guardarPago(quienEs(context), input);
  },
});
