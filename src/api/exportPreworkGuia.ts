import { z } from 'zod';
import { createEndpoint, Projects, ZiteError } from '../../server/compat';
import { guiaDePlan, nombreDeGuia } from '../lib/prework/guia';
import { pdfDeGuia, wordDeGuia } from '../serverUtils/prework/guia';
import { estudioConProyecto } from '../serverUtils/prework/insumos';
import { EntradaMisionZ, misionesDelEstudio } from '../serverUtils/prework/misiones';

// La guía del prework en papel (Plan → «Bajar la guía ▾»; y desde «Armar con IA», la propuesta antes de guardarla): las
// misiones por día con cada paso en palabras, en Word (sobre la plantilla de Sapience, como la guía de tópicos) o en PDF
// (Chrome, como las fichas). Sin `misiones` van las del estudio, borradores y publicadas (las archivadas no); con `misiones`
// va esa lista tal cual y no se guarda nada. Las imágenes de estímulo no se incrustan: solo su pie. El archivo llega en base64
// (unas decenas de KB) y el navegador lo baja; es el mismo patrón que getGuiaWord.
export default createEndpoint({
  authenticated: true,
  description: 'Baja la guía del plan de un Prework (las misiones por día, con sus pasos en palabras) en Word o en PDF',
  inputSchema: z.object({
    estudioId: z.string(),
    formato: z.enum(['word', 'pdf']),
    /** La propuesta de «Armar con IA» que todavía no se guarda; sin esto, las misiones del estudio. */
    misiones: z.array(EntradaMisionZ).optional(),
  }),
  outputSchema: z.object({ nombre: z.string(), base64: z.string() }),
  execute: async ({ input }) => {
    const estudio = await estudioConProyecto(input.estudioId);
    const proyecto = await Projects.findOne({ id: estudio.proyectoId, fields: ['fullName', 'projectCode', 'client'] });
    const misiones = input.misiones ?? (await misionesDelEstudio(estudio.id)).filter((m) => m.estado !== 'archivada');
    if (misiones.length === 0) throw new ZiteError({ code: 'BAD_REQUEST', message: 'Todavía no hay misiones que bajar: crea o elige al menos una.' });
    const guia = guiaDePlan({
      estudio: estudio.nombre,
      proyecto: proyecto?.fullName || proyecto?.projectCode || undefined,
      cliente: proyecto?.client || undefined,
      idioma: estudio.idioma,
      misiones,
      generadaAt: new Date().toISOString(),
    });
    const archivo = input.formato === 'word' ? await wordDeGuia(guia) : await pdfDeGuia(guia);
    return { nombre: nombreDeGuia(estudio.nombre, input.formato === 'word' ? 'docx' : 'pdf'), base64: archivo.toString('base64') };
  },
});
