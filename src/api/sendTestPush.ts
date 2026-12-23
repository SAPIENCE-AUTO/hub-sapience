import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { avisarA, contarAparatos, obtenerConfiguracionAvisos } from '../../server/avisos/push';

// «Probar»: manda un aviso de prueba a todos los aparatos de quien tiene la sesión (docs/avisos.md). Se muestra aunque el Hub
// esté a la vista, para que la persona vea cómo le van a llegar.
export default createEndpoint({
  authenticated: true,
  description: 'Manda un aviso de prueba a mis aparatos con los avisos activados',
  inputSchema: z.object({}),
  outputSchema: z.object({
    enviados: z.number(),
    aparatos: z.number(),
    sinConfigurar: z.boolean(),
  }),
  execute: async ({ context }) => {
    if (!(await obtenerConfiguracionAvisos())) return { enviados: 0, aparatos: 0, sinConfigurar: true };
    const correo = context.user!.email;
    const r = await avisarA([correo], {
      titulo: 'Así te van a llegar los avisos del Hub',
      cuerpo: 'Cuando alguien te mencione en el chat te llegará uno como este.',
      etiqueta: 'prueba',
      canalDelChat: undefined,
      siempre: true,
    });
    return { enviados: r.enviados, aparatos: await contarAparatos(correo), sinConfigurar: false };
  },
});
