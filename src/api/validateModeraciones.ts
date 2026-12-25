import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { quienEs, validarModeraciones } from '../serverUtils/cuentas/servicio';

/**
 * «Mis pagos» (dic 2026): validar o regresar moderaciones. Las valida el líder del proyecto; si no hay líder o el líder es quien moderó, Ricardo,
 * Luis o Sergio. Nadie valida lo suyo. Al validar, el precio queda fijo. Ver docs/mis-pagos.md.
 */
export default createEndpoint({
  authenticated: true,
  description: 'Valida o regresa moderaciones por validar',
  inputSchema: z.object({
    ids: z.array(z.string().uuid()).min(1).max(200),
    accion: z.enum(['validar', 'rechazar']),
    motivo: z.string().max(400).nullable().optional(),
  }),
  outputSchema: z.object({ hechas: z.number(), saltadas: z.array(z.object({ id: z.string(), motivo: z.string() })) }),
  execute: async ({ input, context }) => validarModeraciones(quienEs(context), input.ids, input.accion, input.motivo ?? null),
});
