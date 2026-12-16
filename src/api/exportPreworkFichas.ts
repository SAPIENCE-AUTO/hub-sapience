import { z } from 'zod';
import { createEndpoint, ZiteError } from '../../server/compat';
import { nombreDeArchivo, nombreSeguro } from '../lib/prework/exportes';
import { cargarEstudioParaExportar, guardarExporte } from '../serverUtils/prework/exportes';
import { pdfDeFichas } from '../serverUtils/prework/fichas';

/**
 * Las fichas por persona en PDF (una hoja por persona: sus fotos y lo que dijo, día por día), de todo el estudio o de una sola
 * persona. Se imprime con Chrome en el servidor, se guarda en el bucket privado y se devuelve una liga de descarga de 1 hora.
 */
export default createEndpoint({
  authenticated: true,
  streaming: true,
  description: 'Arma el PDF con la ficha de cada persona de un estudio de Prework (o de una sola) y devuelve la liga para bajarlo',
  inputSchema: z.object({ estudioId: z.string(), participanteId: z.string().optional() }),
  outputSchema: z.object({ url: z.string(), nombre: z.string(), personas: z.number(), fotos: z.number(), bytes: z.number() }),
  execute: async ({ input, stream }) => {
    stream?.write({ paso: 'Leyendo las entregas…' });
    const e = await cargarEstudioParaExportar(input.estudioId);
    let r: Awaited<ReturnType<typeof pdfDeFichas>>;
    try {
      r = await pdfDeFichas(input.estudioId, input.participanteId, (paso) => stream?.write({ paso }));
    } catch (err) {
      throw new ZiteError({ code: 'BAD_REQUEST', message: (err as Error).message || 'No se pudo armar el PDF' });
    }
    const persona = input.participanteId ? e.personas.find((p) => p.participanteId === input.participanteId)?.nombre : undefined;
    const nombre = persona ? `Ficha - ${nombreSeguro(persona, 40)} - ${nombreDeArchivo(e.nombre, 'fichas')}` : nombreDeArchivo(e.nombre, 'fichas');
    stream?.write({ paso: 'Guardando el PDF…' });
    const g = await guardarExporte(input.estudioId, nombre, r.pdf, 'application/pdf');
    return { url: g.url, nombre: g.nombre, personas: r.personas, fotos: r.fotos, bytes: g.bytes };
  },
});
