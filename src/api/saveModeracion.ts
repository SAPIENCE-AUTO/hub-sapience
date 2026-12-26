import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { MAX_NOTA } from '../lib/cuentas/reglas';
import { guardarModeracion, quienEs } from '../serverUtils/cuentas/servicio';

/**
 * «Mis pagos» (dic 2026): el líder de un proyecto manda a aprobación (o corrige mientras espera) la moderación de alguien de su equipo que no
 * vive en el calendario, sin monto; cuenta cuando Ricardo, Luis o Sergio la aprueban y ponen el precio (viene sugerido el del nivel de quien
 * moderó). Ellos también mandan así las del propio líder o de un proyecto sin líder, y pueden corregir lo ya resuelto, que vuelve a
 * aprobación. Nadie manda las suyas. Ver docs/mis-pagos.md.
 */
export default createEndpoint({
  authenticated: true,
  description: 'Mandar a aprobación la moderación de alguien del equipo, sin monto; Ricardo, Luis o Sergio ponen el precio al aprobar',
  inputSchema: z.object({
    id: z.string().uuid().nullable().optional(),
    userId: z.string().uuid(),
    projectId: z.string().uuid(),
    fecha: z.string(),
    tipo: z.string().max(60),
    cantidad: z.number(),
    nota: z.string().max(MAX_NOTA + 50).nullable().optional(),
  }),
  outputSchema: z.object({ id: z.string() }),
  execute: async ({ input, context }) => guardarModeracion(quienEs(context), input),
});
