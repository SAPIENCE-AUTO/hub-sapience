import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { EstimuloZ, PasoZ } from '../lib/prework/tipos';
import { EstadoMisionZ, misionesDelEstudio } from '../serverUtils/prework/misiones';

export const misionPanelSchema = z.object({
  id: z.string(),
  estudioId: z.string(),
  titulo: z.string(),
  instruccion: z.string(),
  estimulo: EstimuloZ.optional(),
  /** Liga firmada (10 min) de la imagen del estímulo, para verla en el editor. */
  estimuloUrl: z.string().optional(),
  pasos: z.array(PasoZ),
  permiteVarias: z.boolean(),
  visibilidad: z.enum(['privada', 'social']),
  modoProgramacion: z.enum(['fecha_fija', 'relativo_inicio']),
  fechaLanzamiento: z.string().optional(),
  diaRelativo: z.number().optional(),
  /** «Día 2» dentro del estudio (el relativo, o el lugar de su fecha entre las fechas fijas). */
  dia: z.number(),
  orden: z.number(),
  estado: EstadoMisionZ,
  /** Entregas en total y personas distintas que entregaron. */
  entregas: z.number(),
  personas: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

/** El plan del equipo: todas las misiones de un estudio (cualquier estado), con sus pasos y cuántos entregaron. */
export default createEndpoint({
  authenticated: true,
  description: 'Lista las misiones de un estudio de Prework con sus pasos, para el panel del equipo',
  inputSchema: z.object({ estudioId: z.string() }),
  outputSchema: z.object({ misiones: z.array(misionPanelSchema) }),
  execute: async ({ input }) => {
    const misiones = await misionesDelEstudio(input.estudioId);
    return {
      misiones: misiones.map((m) => ({
        id: m.id,
        estudioId: m.estudioId,
        titulo: m.titulo,
        instruccion: m.instruccion,
        estimulo: m.estimulo,
        estimuloUrl: m.estimuloUrl,
        pasos: m.pasos,
        permiteVarias: m.permiteVarias,
        visibilidad: m.visibilidad,
        modoProgramacion: m.modoProgramacion,
        fechaLanzamiento: m.fechaLanzamiento ?? undefined,
        diaRelativo: m.diaRelativo ?? undefined,
        dia: m.dia,
        orden: m.orden,
        estado: m.estado,
        entregas: m.entregas,
        personas: m.personas,
        createdAt: m.createdAt,
        updatedAt: m.updatedAt,
      })),
    };
  },
});
