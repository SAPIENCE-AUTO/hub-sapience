// Órdenes de compra por pasos (dic 2026): en una sola llamada, el resumen de la pantalla de entrada (cuántas hay en cada paso,
// cuánto suman por moneda y qué te toca) y la lista de un paso, por partes («Ver más»), con filtros, búsqueda y orden.
// Antes la pantalla bajaba las 3,400 ODC con todo y armaba los grupos en el navegador; ahora baja solo lo que se ve.
import { z } from 'zod';
import { createEndpoint, Suppliers, BillingEntities, pool } from '../../server/compat';
import { contarPapelera, veTodaLaPapelera } from '../serverUtils/compras/papelera';
import { cargarOdcVisibles, odcSchema, type OdcDeLista } from '../serverUtils/compras/lista';
import {
  CLAVES_PASO, FILTROS_ENVIADAS, ORDENES, PERIODOS_PAGADAS, coincideBusqueda, pasaFiltroEnviadas, enPeriodo, hoyLocal, ordenDeOmision, ordenarOdc, pasaFiltros,
  queTeToca, resumirPasos, sumarPorMoneda, type ClavePaso, type FiltroEnviadas, type OrdenOdc, type PeriodoPagadas,
} from '../lib/compras/pasos';
import { tieneLibertadTotal, topesDe } from '../lib/compras/topes';

const montoSchema = z.object({ moneda: z.string(), total: z.number() });
const filtrosSchema = z.object({
  proyectos: z.array(z.string()).optional(),
  rubro: z.string().optional(),
  proveedor: z.string().optional(),
  desde: z.string().optional(),
  hasta: z.string().optional(),
});
const PASO_O_TODAS: [string, ...string[]] = ['todas', ...CLAVES_PASO];
const CLAVES_ORDEN = ORDENES.map((o) => o.clave) as [string, ...string[]];
const CLAVES_PERIODO = PERIODOS_PAGADAS.map((p) => p.clave) as [string, ...string[]];

/** Por omisión, la lista llega de 60 en 60. */
const POR_PARTE = 60;

export default createEndpoint({
  authenticated: true,
  description: 'Órdenes de compra por pasos: resumen de la pantalla de entrada y la lista de un paso, con filtros y por partes',
  inputSchema: z.object({
    filtros: filtrosSchema.optional(),
    /** El resumen de la pantalla de entrada: pasos, «Te toca» y las opciones de los filtros. */
    resumen: z.boolean().optional(),
    /** Proveedores y empresas que facturan (ventana de nueva ODC) y las opciones de los filtros: solo la primera vez. */
    catalogos: z.boolean().optional(),
    lista: z.object({
      /** Un paso, o «todas» (para buscar en todos los pasos). */
      paso: z.enum(PASO_O_TODAS).optional(),
      /** Una sola ODC (la liga directa ?abrir=): se ignoran los demás filtros. */
      id: z.string().optional(),
      buscar: z.string().optional(),
      orden: z.enum(CLAVES_ORDEN).optional(),
      /** Solo en «Pagadas»: de qué mes. Por omisión, este. */
      periodo: z.enum(CLAVES_PERIODO).optional(),
      /** Solo en «Enviadas, pendientes de pago»: todas, sin factura o con factura. */
      parte: z.enum(FILTROS_ENVIADAS.map((f) => f.clave) as [string, ...string[]]).optional(),
      agrupar: z.boolean().optional(),
      desde: z.number().int().min(0).optional(),
      limite: z.number().int().min(1).max(10000).optional(),
    }).optional(),
  }),
  outputSchema: z.object({
    hoy: z.string(),
    userLevel: z.string(),
    userCostCenters: z.array(z.string()),
    miAprobacion: z.object({
      libertadTotal: z.boolean(),
      topes: z.record(z.string(), z.object({ monto: z.number().nullable(), fuente: z.string(), motivo: z.string().optional() })),
      tiposDeCambio: z.record(z.string(), z.number()),
      equipo: z.array(z.object({ email: z.string(), nombre: z.string(), proveedores: z.array(z.string()) })),
    }).optional(),
    resumen: z.object({
      pasos: z.array(z.object({
        clave: z.string(), cantidad: z.number(), montos: z.array(montoSchema), atrasadas: z.number(),
        partes: z.array(z.object({ clave: z.string(), cantidad: z.number(), atrasadas: z.number() })).optional(),
      })),
      teToca: z.object({ porAprobar: z.number(), montosPorAprobar: z.array(montoSchema), devueltas: z.number(), borradores: z.number() }),
      /** Cuántas hay en la papelera para esta persona (E8). */
      papelera: z.number(),
    }).optional(),
    /** Lo que se puede escoger en los filtros: solo lo que aparece en tus ODC. */
    opciones: z.object({ proyectos: z.array(z.string()), proveedores: z.array(z.string()), rubros: z.array(z.string()) }).optional(),
    lista: z.object({
      pos: z.array(odcSchema),
      total: z.number(),
      montos: z.array(montoSchema),
      hayMas: z.boolean(),
      /** Con «Agrupar por proyecto»: cuántas y cuánto de cada proyecto, en el orden de la lista. */
      grupos: z.array(z.object({ proyecto: z.string(), cantidad: z.number(), montos: z.array(montoSchema) })).optional(),
    }).optional(),
    suppliers: z.array(z.object({ id: z.string(), supplierName: z.string() })).optional(),
    billingEntities: z.array(z.object({
      id: z.string(), companyName: z.string(), rfc: z.string().optional(),
      address: z.string().optional(), postalCode: z.string().optional(),
      city: z.string().optional(), state: z.string().optional(),
    })).optional(),
  }),
  execute: async ({ input, context }) => {
    const usuario = context.user as unknown as Record<string, unknown>;
    const [{ odcs, ctx, nivel, areas, yo }, catalogos] = await Promise.all([
      cargarOdcVisibles(usuario),
      input.catalogos
        ? Promise.all([
          Suppliers.findAll({ fields: ['supplierName'], limit: 5000 }),
          BillingEntities.findAll({ fields: ['companyName', 'rfc', 'address', 'postalCode', 'city', 'state'], limit: 100 }),
        ])
        : Promise.resolve(null),
    ]);
    const hoy = hoyLocal();
    const filtros = input.filtros;
    const conFiltros = odcs.filter((o) => pasaFiltros(o, filtros));

    const unicos = (valores: (string | undefined)[]) =>
      [...new Set(valores.map((v) => (v ?? '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));

    const resumen = input.resumen ? {
      pasos: resumirPasos(conFiltros, hoy),
      teToca: queTeToca(odcs, yo.email),
      papelera: await contarPapelera(pool, { email: yo.email, todo: veTodaLaPapelera(nivel, yo.email) }),
    } : undefined;

    let lista: { pos: OdcDeLista[]; total: number; montos: ReturnType<typeof sumarPorMoneda>; hayMas: boolean; grupos?: { proyecto: string; cantidad: number; montos: ReturnType<typeof sumarPorMoneda> }[] } | undefined;
    if (input.lista) {
      const l = input.lista;
      if (l.id) {
        const una = odcs.filter((o) => o.id === l.id);
        lista = { pos: una, total: una.length, montos: sumarPorMoneda(una), hayMas: false };
      } else {
        const paso = (l.paso ?? 'todas') as ClavePaso | 'todas';
        let r = conFiltros.filter((o) => coincideBusqueda(o, l.buscar));
        if (paso !== 'todas') r = r.filter((o) => o.paso === paso);
        if (paso === 'pagada') r = r.filter((o) => enPeriodo(o.pagadaAt, (l.periodo ?? 'mes') as PeriodoPagadas, hoy));
        if (paso === 'enviadas') r = r.filter((o) => pasaFiltroEnviadas(o, l.parte as FiltroEnviadas | undefined));
        r = ordenarOdc(r, (l.orden ?? ordenDeOmision(paso)) as OrdenOdc, !!l.agrupar);
        const desde = l.desde ?? 0;
        const limite = l.limite ?? POR_PARTE;
        let grupos: NonNullable<typeof lista>['grupos'];
        if (l.agrupar) {
          const porProyecto = new Map<string, OdcDeLista[]>();
          for (const o of r) {
            const k = o.projectCode ?? '';
            porProyecto.set(k, [...(porProyecto.get(k) ?? []), o]);
          }
          grupos = [...porProyecto.entries()].map(([proyecto, de]) => ({ proyecto, cantidad: de.length, montos: sumarPorMoneda(de) }));
        }
        lista = { pos: r.slice(desde, desde + limite), total: r.length, montos: sumarPorMoneda(r), hayMas: desde + limite < r.length, grupos };
      }
    }

    return {
      hoy,
      userLevel: nivel,
      userCostCenters: areas,
      miAprobacion: ctx ? {
        libertadTotal: tieneLibertadTotal(yo.email),
        topes: Object.fromEntries(Object.entries(topesDe(yo, ctx.tabla)).map(([a, t]) => [a, { monto: t.monto, fuente: t.fuente, ...(t.motivo ? { motivo: t.motivo } : {}) }])),
        tiposDeCambio: ctx.tipos,
        equipo: ctx.equipo,
      } : undefined,
      resumen,
      lista,
      ...(catalogos ? {
        opciones: {
          proyectos: unicos(odcs.map((o) => o.projectCode)),
          proveedores: unicos(odcs.map((o) => o.supplierName)),
          rubros: unicos(odcs.map((o) => o.category)),
        },
        suppliers: catalogos[0].records.map((s) => ({ id: s.id, supplierName: s.supplierName ?? '' })),
        billingEntities: catalogos[1].records.map((b) => ({
          id: b.id, companyName: b.companyName ?? '', rfc: b.rfc,
          address: b.address, postalCode: b.postalCode, city: b.city, state: b.state,
        })),
      } : {}),
    };
  },
});
