import { z } from 'zod';
import { createEndpoint, ZiteError } from '../../server/compat';
import { TOPE_FOTOS_EXPORTE, nombreDeArchivo } from '../lib/prework/exportes';
import { fotosDeEntregas } from '../lib/prework/panel';
import { cargarEstudioParaExportar, guardarExporte, zipDeFotos } from '../serverUtils/prework/exportes';

/**
 * El zip con las fotos de un estudio (todas, o solo las de las entregas que se pasan: lo que está filtrado en Material), en
 * carpetas por día y misión con el nombre de la persona, convertidas a JPEG rotado, y fotos.csv con el índice. Se guarda en el
 * bucket privado y se devuelve una liga de descarga de 1 hora. En streaming porque bajar y convertir cien fotos tarda.
 */
export default createEndpoint({
  authenticated: true,
  streaming: true,
  description: 'Arma un zip con las fotos de un estudio de Prework y devuelve la liga para bajarlo',
  inputSchema: z.object({ estudioId: z.string(), respuestaIds: z.array(z.string().uuid()).max(2000).optional() }),
  outputSchema: z.object({ url: z.string(), nombre: z.string(), fotos: z.number(), bytes: z.number(), sinConvertir: z.number(), faltantes: z.number() }),
  execute: async ({ input, stream }) => {
    stream?.write({ paso: 'Leyendo las entregas…' });
    const e = await cargarEstudioParaExportar(input.estudioId, input.respuestaIds);
    const fotos = fotosDeEntregas(e.entregas, e.diaDe);
    if (fotos.length === 0) throw new ZiteError({ code: 'BAD_REQUEST', message: 'No hay fotos que bajar con esos filtros.' });
    if (fotos.length > TOPE_FOTOS_EXPORTE) throw new ZiteError({ code: 'BAD_REQUEST', message: `Son ${fotos.length} fotos y el zip admite ${TOPE_FOTOS_EXPORTE}: filtra por misión, día o persona y baja por partes.` });
    stream?.write({ paso: `Preparando ${fotos.length} foto${fotos.length === 1 ? '' : 's'}…` });
    const { zip, incluidas, sinConvertir, faltantes } = await zipDeFotos(fotos, (hechas) => { if (hechas % 10 === 0) stream?.write({ paso: `Preparando las fotos… ${hechas} de ${fotos.length}` }); });
    if (incluidas === 0) throw new ZiteError({ code: 'BAD_REQUEST', message: 'No se pudo leer ninguna foto del bucket.' });
    stream?.write({ paso: 'Guardando el zip…' });
    const g = await guardarExporte(input.estudioId, nombreDeArchivo(e.nombre, 'fotos'), zip, 'application/zip');
    return { url: g.url, nombre: g.nombre, fotos: incluidas, bytes: g.bytes, sinConvertir, faltantes };
  },
});
