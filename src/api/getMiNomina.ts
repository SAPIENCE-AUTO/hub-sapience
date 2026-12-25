import { z } from 'zod';
import { createEndpoint, ZiteError } from '../../server/compat';
import { hayTablasNomina, quienNomina, recibosDe } from '../serverUtils/nomina/servicio';
import { ReciboSchema } from '../serverUtils/nomina/esquemas';

/**
 * «Mis pagos», apartado Nómina (dic 2026): los recibos de nómina de quien entra, con su desglose. Quien ve la nómina de todos (Ricardo, Luis,
 * Administración y Sergio) puede pedir los de otra persona con `userId` («Ver como»). Ver docs/mis-pagos.md, «Nómina».
 */
export default createEndpoint({
  authenticated: true,
  description: 'Mis pagos: los recibos de nómina de una persona',
  inputSchema: z.object({ userId: z.string().uuid().optional() }),
  outputSchema: z.object({ sinTablas: z.boolean(), recibos: z.array(ReciboSchema) }),
  execute: async ({ input, context }) => {
    const yo = quienNomina(context);
    const userId = input.userId ?? yo.id;
    if (userId !== yo.id && !yo.esAdmin) throw new ZiteError({ code: 'FORBIDDEN', message: 'Solo puedes ver tus propios recibos.' });
    if (!(await hayTablasNomina())) return { sinTablas: true, recibos: [] };
    return { sinTablas: false, recibos: await recibosDe(userId) };
  },
});
