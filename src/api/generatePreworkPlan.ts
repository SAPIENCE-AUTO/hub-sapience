import { z } from 'zod';
import { createEndpoint, Projects, ZiteError } from '../../server/compat';
import { cuotaIA } from '../serverUtils/guias/acceso';
import { conLatido } from '../serverUtils/formularios/claude';
import { hayInsumos } from '../serverUtils/formularios/insumos';
import { EntradaMisionZ } from '../serverUtils/prework/misiones';
import { MAX_DIAS, armarPlanConIA } from '../serverUtils/prework/ia';
import { estudioConProyecto, insumosDelEstudio } from '../serverUtils/prework/insumos';

// «Armar con IA» del plan de Prework: con los insumos guardados del estudio (notas o brief, archivos y reuniones de Notetaker;
// savePreworkInsumos), los días y una nota del equipo, la IA propone las misiones por día con pasos del catálogo. Solo propone:
// el panel crea como borrador las que el equipo elige (createPreworkMision). Con streaming para que la pantalla muestre avance
// y «Detener» corte la llamada. Las misiones salen en el idioma del estudio (prework_estudios.idioma).
export default createEndpoint({
  authenticated: true,
  streaming: true,
  description: 'Propone con IA el plan de misiones de un Prework a partir de sus insumos; no crea nada',
  inputSchema: z.object({
    estudioId: z.string(),
    dias: z.number().int().min(1).max(MAX_DIAS).default(3),
    nota: z.string().trim().max(2000).optional(),
  }),
  outputSchema: z.object({ misiones: z.array(EntradaMisionZ), supuestos: z.array(z.string()), descartadas: z.number().int() }),
  execute: async ({ input, context, stream }) => {
    const estudio = await estudioConProyecto(input.estudioId);
    const [insumos, proyecto] = await Promise.all([
      insumosDelEstudio(estudio.id),
      Projects.findOne({ id: estudio.proyectoId, fields: ['fullName', 'projectCode', 'client'] }),
    ]);
    if (!hayInsumos(insumos)) {
      throw new ZiteError({ code: 'BAD_REQUEST', message: 'Agrega algo que leer: pega el brief en las notas, sube un archivo o elige una reunión.' });
    }
    const nombre = [proyecto?.fullName || proyecto?.projectCode, proyecto?.client ? `cliente: ${proyecto.client}` : '', `estudio: ${estudio.nombre}`].filter(Boolean).join(' · ');
    cuotaIA(context);
    return conLatido(stream, 'Leyendo los insumos y armando las misiones…', () =>
      armarPlanConIA({ insumos, dias: input.dias, nota: input.nota, proyecto: nombre, idioma: estudio.idioma, signal: stream?.signal }));
  },
});
