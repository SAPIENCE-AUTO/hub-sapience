import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { exigirAccesoCobranza } from '../serverUtils/cobranza/facturas';
import { sincronizarConAlegra } from '../serverUtils/cobranza/alegra/sincronizar';

// «Traer de Alegra»: lee ahora el Alegra de AGC (sin esperar a la lectura de cada mañana) y pone al día Cobranza: facturas nuevas en su deal, cobros con su fecha,
// anuladas y lo que hay que revisar. En Alegra solo lee. Ver docs/cobranza.md, «Alegra».
export default createEndpoint({
  authenticated: true,
  description: 'Cobranza: lee ahora el Alegra de AGC y pone al día las facturas (nuevas, cobradas, anuladas y por revisar); en Alegra solo lee',
  inputSchema: z.object({}),
  outputSchema: z.object({
    /** «2 facturas nuevas, 1 cobrada y 3 para revisar», o «Nada nuevo en Alegra». */
    texto: z.string(),
    /** Ya había otra lectura en curso: esta no hizo nada. */
    ocupado: z.boolean(),
    resumen: z.object({
      nuevas: z.number(), cobradas: z.number(), anuladas: z.number(), completadas: z.number(), revisar: z.number(), delGrupo: z.number(), errores: z.number(),
    }),
    /** Las facturas que no se pudieron guardar (se reintentan la siguiente vez). */
    fallas: z.array(z.object({ folio: z.string(), error: z.string() })),
  }),
  execute: async ({ context }) => {
    exigirAccesoCobranza(context, 'No tienes permisos para sincronizar las facturas de AGC');
    const nombre = [context.user!.firstName, context.user!.lastName].filter(Boolean).join(' ') || context.user!.email;
    const r = await sincronizarConAlegra({ origen: 'boton', quien: { email: context.user!.email, nombre: `${nombre} (Sincronizar facturas de AGC)` } });
    return { texto: r.texto, ocupado: !!r.ocupado, resumen: r.resumen, fallas: r.fallas };
  },
});
