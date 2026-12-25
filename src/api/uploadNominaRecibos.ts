import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { exigirAdminNomina, subirRecibos } from '../serverUtils/nomina/servicio';

/**
 * Pagos del equipo, apartado Nómina (dic 2026): sube una tanda de XML y PDF de recibos de nómina timbrados. La pantalla manda los archivos en
 * tandas chicas; un PDF se pega a su recibo aunque llegue en otra tanda. Solo Ricardo, Luis, Administración y Sergio.
 */
export default createEndpoint({
  authenticated: true,
  description: 'Pagos del equipo: subir recibos de nómina (XML y PDF)',
  inputSchema: z.object({
    archivos: z.array(z.object({ nombre: z.string().min(1).max(250), base64: z.string().min(1).max(14_000_000) })).min(1).max(20),
  }),
  outputSchema: z.object({
    resultados: z.array(z.object({
      nombre: z.string(),
      estado: z.enum(['nuevo', 'ya estaba', 'pdf agregado', 'problema']),
      mensaje: z.string().optional(),
      persona: z.string().nullable().optional(),
    })),
  }),
  execute: async ({ input, context }) => {
    const quien = exigirAdminNomina(context);
    const archivos = input.archivos.map((a) => ({ nombre: a.nombre, datos: Buffer.from(a.base64, 'base64') }));
    return { resultados: await subirRecibos(quien, archivos) };
  },
});
