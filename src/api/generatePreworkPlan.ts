import { z } from 'zod';
import { createEndpoint, ZiteError, pool, Projects } from '../../server/compat';
import { cuotaIA } from '../serverUtils/guias/acceso';
import { conLatido } from '../serverUtils/guias/claude';
import { EntradaMisionZ } from '../serverUtils/prework/misiones';
import { MAX_BRIEF, MAX_DIAS, armarPlanConIA } from '../serverUtils/prework/ia';

// «Armar con IA» del plan de Prework: con el brief (pegado o leído de un Word con leerArchivoPreworkBrief), los días y una nota del
// equipo, la IA propone las misiones por día con pasos del catálogo. Solo propone: el panel crea como borrador las que el equipo
// elige (createPreworkMision). Con streaming para que la pantalla muestre avance y «Detener» corte la llamada.
export default createEndpoint({
  authenticated: true,
  streaming: true,
  description: 'Propone con IA el plan de misiones de un Prework a partir del brief; no crea nada',
  inputSchema: z.object({
    estudioId: z.string(),
    brief: z.string().trim().min(40, 'El brief es muy corto: pega al menos un párrafo.').max(MAX_BRIEF, 'El brief es muy largo (máximo 60,000 caracteres).'),
    dias: z.number().int().min(1).max(MAX_DIAS).default(3),
    nota: z.string().trim().max(2000).optional(),
  }),
  outputSchema: z.object({ misiones: z.array(EntradaMisionZ), supuestos: z.array(z.string()), descartadas: z.number().int() }),
  execute: async ({ input, context, stream }) => {
    const { rows } = await pool.query<{ proyecto_id: string; nombre: string }>(`select proyecto_id, nombre from prework_estudios where id = $1`, [input.estudioId]);
    if (!rows[0]) throw new ZiteError({ code: 'NOT_FOUND', message: 'Estudio no encontrado' });
    const proyecto = await Projects.findOne({ id: rows[0].proyecto_id, fields: ['fullName', 'projectCode', 'client'] });
    const nombre = [proyecto?.fullName || proyecto?.projectCode, proyecto?.client ? `cliente: ${proyecto.client}` : '', `estudio: ${rows[0].nombre}`].filter(Boolean).join(' · ');
    cuotaIA(context);
    return conLatido(stream, 'Leyendo el brief y armando las misiones…', () =>
      armarPlanConIA({ brief: input.brief, dias: input.dias, nota: input.nota, proyecto: nombre, signal: stream?.signal }));
  },
});
