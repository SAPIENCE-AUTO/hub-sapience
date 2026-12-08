import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { MONEDAS, RUBROS } from '../lib/pagosManagement/reparto';
import { exigirAccesoPagosManagement } from '../serverUtils/pagosManagement/acceso';
import { listarPagosManagement } from '../serverUtils/pagosManagement/servicio';

const Moneda = z.enum(MONEDAS);
/** Una línea de la cotización con la que se arma el monto de un rubro: `cantidad` a `precio` cada una, que suman `costo`. */
const LineaCotizada = z.object({ nombre: z.string(), cantidad: z.number(), precio: z.number(), costo: z.number() });
/** Lo que el deal dice de cada rubro: solo vienen los rubros que traen monto, y sus líneas de cotización solo cuando son 2 o más. */
const RubrosDeal = z.record(z.string(), z.object({ costo: z.number(), conMarkup: z.number(), lineas: z.array(LineaCotizada).optional() }));

/** Pagos de análisis / management: los proyectos con lo que su deal dice de cada rubro y el reparto entre personas — solo Sergio. */
export default createEndpoint({
  authenticated: true,
  description: 'Pagos de análisis/management: proyectos con sus rubros de presupuesto y el reparto entre personas, y los deals que se fragmentan en proyectos — solo Sergio',
  inputSchema: z.object({}),
  outputSchema: z.object({
    proyectos: z.array(z.object({
      repartoId: z.string().nullable(),
      projectId: z.string().nullable(),
      codigo: z.string(),
      nombre: z.string().optional(),
      cliente: z.string().optional(),
      estado: z.string().optional(),
      inicio: z.string().optional(),
      dealNombre: z.string().optional(),
      rubrosDeal: RubrosDeal,
      monedaDeal: Moneda,
      rubros: z.array(z.object({ rubro: z.enum(RUBROS), monto: z.number().nullable() })),
      moneda: Moneda,
      personas: z.array(z.object({ id: z.string().optional(), userId: z.string().nullable(), nombre: z.string(), externo: z.boolean(), porcentaje: z.number() })),
      eliminado: z.boolean(),
      dealId: z.string().nullable().optional(),
      dealVinculadoId: z.string().nullable().optional(),
      dealVinculadoNombre: z.string().optional(),
      dealAsignadoId: z.string().nullable().optional(),
      dealFragmentado: z.boolean().optional(),
      dealSinCotizacionIncluida: z.boolean().optional(),
    })),
    disponibles: z.array(z.object({
      projectId: z.string(),
      codigo: z.string(),
      nombre: z.string().optional(),
      cliente: z.string().optional(),
      estado: z.string().optional(),
      inicio: z.string().optional(),
      dealNombre: z.string().optional(),
      monedaDeal: Moneda,
      rubrosDeal: RubrosDeal,
      dealId: z.string().nullable().optional(),
      dealVinculadoId: z.string().nullable().optional(),
      dealVinculadoNombre: z.string().optional(),
      dealAsignadoId: z.string().nullable().optional(),
      dealFragmentado: z.boolean().optional(),
      dealSinCotizacionIncluida: z.boolean().optional(),
    })),
    /** Los deals con Management cotizado a los que se les asignan proyectos (los ganados y los que ya tienen alguno), con lo que cotizaron y cómo. */
    deals: z.array(z.object({
      dealId: z.string(),
      nombre: z.string(),
      cliente: z.string().optional(),
      moneda: Moneda,
      cotizado: z.number(),
      unidades: z.array(z.object({ precio: z.number(), cantidad: z.number() })),
      inicio: z.string().optional(),
    })),
    usuarios: z.array(z.object({ id: z.string(), nombre: z.string(), departamento: z.string().optional() })),
    externos: z.array(z.string()),
    sinTablas: z.boolean(),
  }),
  execute: async ({ context }) => {
    exigirAccesoPagosManagement(context);
    return listarPagosManagement();
  },
});
