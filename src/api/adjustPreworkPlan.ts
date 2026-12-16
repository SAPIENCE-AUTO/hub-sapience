import { z } from 'zod';
import { createEndpoint, Projects } from '../../server/compat';
import { cuotaIA } from '../serverUtils/guias/acceso';
import { conLatido } from '../serverUtils/formularios/claude';
import { hayInsumos } from '../serverUtils/formularios/insumos';
import { EntradaMisionZ } from '../serverUtils/prework/misiones';
import { MAX_DIAS, ajustarPlanConIA } from '../serverUtils/prework/ia';
import { estudioConProyecto, insumosDelEstudio } from '../serverUtils/prework/insumos';

// «Pedir un ajuste» de la propuesta de «Armar con IA» (docs/prework.md), como en Guías: el panel manda el plan tal como lo tiene
// (con lo que el equipo ya corrigió a mano y sin las misiones que quitó) y lo que quiere cambiar en una frase; la IA devuelve el
// plan completo con ese cambio y lo demás intacto. No crea nada: el panel sigue decidiendo qué se crea como borrador. Los insumos
// guardados del estudio van primero (si los hay) para que el ajuste no pierda el brief. Con streaming para el avance y «Detener».
export default createEndpoint({
  authenticated: true,
  streaming: true,
  description: 'Ajusta con IA la propuesta del plan de un Prework según lo que pide el equipo; no crea nada',
  inputSchema: z.object({
    estudioId: z.string(),
    dias: z.number().int().min(1).max(MAX_DIAS).default(3),
    pedido: z.string().trim().min(3).max(2000),
    plan: z.object({ misiones: z.array(EntradaMisionZ).min(1).max(40), supuestos: z.array(z.string().max(300)).max(12).default([]) }),
  }),
  outputSchema: z.object({ misiones: z.array(EntradaMisionZ), supuestos: z.array(z.string()), descartadas: z.number().int() }),
  execute: async ({ input, context, stream }) => {
    const estudio = await estudioConProyecto(input.estudioId);
    const [insumos, proyecto] = await Promise.all([
      insumosDelEstudio(estudio.id),
      Projects.findOne({ id: estudio.proyectoId, fields: ['fullName', 'projectCode', 'client'] }),
    ]);
    const nombre = [proyecto?.fullName || proyecto?.projectCode, proyecto?.client ? `cliente: ${proyecto.client}` : '', `estudio: ${estudio.nombre}`].filter(Boolean).join(' · ');
    cuotaIA(context);
    return conLatido(stream, 'Ajustando el plan…', () =>
      ajustarPlanConIA({
        insumos: hayInsumos(insumos) ? insumos : null,
        plan: input.plan,
        pedido: input.pedido,
        dias: input.dias,
        proyecto: nombre,
        idioma: estudio.idioma,
        signal: stream?.signal,
      }));
  },
});
