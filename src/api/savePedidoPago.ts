import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { MAX_NOTA } from '../lib/cuentas/reglas';
import { guardarPedido, quienEs } from '../serverUtils/cuentas/servicio';

/**
 * «Mis pagos», «Revisar y mandar» (dic 2026): quien lidera un proyecto manda a aprobación un pago para alguien de su equipo (Producción, Extra,
 * Bono u Otro), sin monto: lo ponen Ricardo, Luis o Sergio al aprobarlo. Nadie manda uno para sí mismo. Mientras espera, se puede corregir.
 * Ver docs/mis-pagos.md.
 */
export default createEndpoint({
  authenticated: true,
  description: 'Manda (o corrige) a aprobación un pago para alguien del equipo de un proyecto que lidera, sin monto',
  inputSchema: z.object({
    id: z.string().uuid().nullable().optional(),
    userId: z.string().uuid(),
    tipo: z.string().max(30),
    fecha: z.string(),
    projectId: z.string().uuid(),
    nota: z.string().max(MAX_NOTA + 50).nullable().optional(),
  }),
  outputSchema: z.object({ id: z.string() }),
  execute: async ({ input, context }) => guardarPedido(quienEs(context), input),
});
