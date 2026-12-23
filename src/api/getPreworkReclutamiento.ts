import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { fechaHoyMexico } from '../../server/preworkDate';
import { esquemaEstudioPrework, esquemaFilaPrework, preworkDeReclutamientoSiHay } from '../serverUtils/prework/reclutamiento';

// Lo que pinta la columna «Prework» de la tabla de Reclutamiento (docs/prework.md, «En la tabla de Reclutamiento»): los preworks
// lanzados del proyecto y cómo va cada fila ligada, con la misma cuenta que Seguimiento. La ven todos los que ven Reclutamiento:
// solo lleva el avance (días, misiones que faltan, última entrega, recordatorios), nunca fotos, notas de voz ni respuestas.
// Si las tablas del Prework todavía no existen devuelve vacío y la tabla sigue como siempre.
export default createEndpoint({
  authenticated: true,
  description: 'Cómo va el prework de cada persona de Reclutamiento de un proyecto (columna «Prework» de la tabla)',
  inputSchema: z.object({ projectCode: z.string().min(1) }),
  outputSchema: z.object({
    estudios: z.array(esquemaEstudioPrework),
    filas: z.array(esquemaFilaPrework),
  }),
  execute: async ({ input }) => preworkDeReclutamientoSiHay(input.projectCode, fechaHoyMexico()),
});
