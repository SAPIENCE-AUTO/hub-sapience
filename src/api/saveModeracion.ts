import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { MAX_NOTA } from '../lib/cuentas/reglas';
import { guardarModeracion, quienEs } from '../serverUtils/cuentas/servicio';

/**
 * «Mis pagos» (dic 2026): el líder de un proyecto manda a aprobación (o corrige mientras espera) la moderación de alguien de su equipo que no
 * vive en el calendario, con el precio del nivel de quien moderó ya puesto; cuenta cuando Ricardo, Luis o Sergio la aprueban (pueden cambiar
 * el precio). Si la registran ellos, cuenta en ese momento. Las del propio líder, o de un proyecto sin líder, las registran Ricardo, Luis o
 * Sergio; nadie registra las suyas. Ver docs/mis-pagos.md.
 */
export default createEndpoint({
  authenticated: true,
  description: 'El líder del proyecto manda a aprobación la moderación de alguien de su equipo; Ricardo, Luis o Sergio la registran directo',
  inputSchema: z.object({
    id: z.string().uuid().nullable().optional(),
    userId: z.string().uuid(),
    projectId: z.string().uuid(),
    fecha: z.string(),
    tipo: z.string().max(60),
    cantidad: z.number(),
    precio: z.number().nullable().optional(),
    nota: z.string().max(MAX_NOTA + 50).nullable().optional(),
    /** Solo Ricardo, Luis o Sergio: mandarla a aprobación en vez de registrarla directo. */
    paraAprobar: z.boolean().optional(),
  }),
  outputSchema: z.object({ id: z.string() }),
  execute: async ({ input, context }) => guardarModeracion(quienEs(context), input),
});
