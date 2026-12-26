import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { MAX_NOTA } from '../lib/cuentas/reglas';
import { guardarModeracion, quienEs } from '../serverUtils/cuentas/servicio';

/**
 * «Mis pagos» (dic 2026): el líder de un proyecto registra (o corrige) la moderación de alguien de su equipo. Cuenta en ese momento, con el
 * precio del nivel de quien moderó, y a esa persona le llega un aviso. Las del propio líder, o de un proyecto sin líder, las registran Ricardo,
 * Luis o Sergio; nadie registra las suyas. Ver docs/mis-pagos.md.
 */
export default createEndpoint({
  authenticated: true,
  description: 'El líder del proyecto registra o corrige la moderación de alguien de su equipo; cuenta en ese momento',
  inputSchema: z.object({
    id: z.string().uuid().nullable().optional(),
    userId: z.string().uuid(),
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
