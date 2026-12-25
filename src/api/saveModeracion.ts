import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { MAX_NOTA } from '../lib/cuentas/reglas';
import { guardarModeracion, quienEs } from '../serverUtils/cuentas/servicio';

/** «Mis pagos» (dic 2026): registrar o corregir una moderación propia. Queda «Por validar» y se le avisa a quien la valida. Ver docs/mis-pagos.md. */
export default createEndpoint({
  authenticated: true,
  description: 'Registra o corrige una moderación de quien entra; queda por validar',
  inputSchema: z.object({
    id: z.string().uuid().nullable().optional(),
    projectId: z.string().uuid(),
    fecha: z.string(),
    tipo: z.string().max(60),
    cantidad: z.number(),
    precio: z.number().nullable().optional(),
    nota: z.string().max(MAX_NOTA + 50).nullable().optional(),
  }),
  outputSchema: z.object({ id: z.string() }),
  execute: async ({ input, context }) => guardarModeracion(quienEs(context), input),
});
