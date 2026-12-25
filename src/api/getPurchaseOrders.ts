import { z } from 'zod';
import { createEndpoint, Suppliers, BillingEntities } from '../../server/compat';
import { cargarOdcVisibles } from '../serverUtils/compras/lista';
import { tieneLibertadTotal, topesDe } from '../lib/compras/topes';

// La lista completa, de una vez. La pantalla de órdenes ya usa getOdcPasos (por pasos y por partes); este se queda para quien
// necesite todas. Quién ve qué, la factura y el pago salen de src/serverUtils/compras/lista.ts, lo mismo que getOdcPasos.

const poSchema = z.object({
  id: z.string(),
  poNumber: z.string(),
  projectCode: z.string().optional(),
  supplierName: z.string().optional(),
  issueDate: z.string().optional(),
  totalAmount: z.number().optional(),
  status: z.string().optional(),
  enrichedStatus: z.string().optional(),
  invoiceStatus: z.string().optional(),
  paymentStatus: z.string().optional(),
  notes: z.string().optional(),
  category: z.string().optional(),
  paymentTerms: z.string().optional(),
  currency: z.string().optional(),
  createdBy: z.string().optional(),
  approvedBy: z.string().optional(),
  serviceDescription: z.string().optional(),
  billingEntity: z.string().optional(),
  pdfUrl: z.string().optional(),
  hasPdf: z.boolean().optional(),
  supplierInDb: z.boolean().optional(),
  emailSentAt: z.string().optional(),
  emailSentTo: z.string().optional(),
  orderType: z.string().optional(),
  readOnly: z.boolean().optional(),
  rejectionReason: z.string().optional(),
  origen: z.string().optional(),
  /** P4: el nombre de la persona del equipo que recibe el dinero, si es para alguien del equipo. */
  paraEquipo: z.string().optional(),
  /** Solo en las que esperan aprobación: si tú la puedes aprobar, por qué no, y quién sí. */
  aprobacion: z.object({
    puedo: z.boolean(),
    motivo: z.string().optional(),
    aprueban: z.array(z.string()),
  }).optional(),
});

export default createEndpoint({
  authenticated: true,
  description: 'Get purchase orders filtered by user permission level, enriched with invoice and payment status',
  inputSchema: z.object({
    projectCode: z.string().optional(),
    category: z.string().optional(),
    status: z.string().optional(),
  }),
  outputSchema: z.object({
    pos: z.array(poSchema),
    suppliers: z.array(z.object({ id: z.string(), supplierName: z.string() })),
    billingEntities: z.array(z.object({
      id: z.string(), companyName: z.string(), rfc: z.string().optional(),
      address: z.string().optional(), postalCode: z.string().optional(),
      city: z.string().optional(), state: z.string().optional(),
    })),
    userLevel: z.string(),
    userCostCenters: z.array(z.string()),
    /** Tus topes (A1, A2, A5), los tipos de cambio del día (A8) y quiénes del equipo reciben dinero (P1), para que la pantalla decida el botón. */
    miAprobacion: z.object({
      libertadTotal: z.boolean(),
      topes: z.record(z.string(), z.object({ monto: z.number().nullable(), fuente: z.string(), motivo: z.string().optional() })),
      tiposDeCambio: z.record(z.string(), z.number()),
      equipo: z.array(z.object({ email: z.string(), nombre: z.string(), proveedores: z.array(z.string()) })),
    }).optional(),
  }),
  execute: async ({ input, context }) => {
    const [{ odcs, ctx, nivel, areas, yo }, { records: suppliers }, { records: billingEntitiesRecs }] = await Promise.all([
      cargarOdcVisibles(context.user as unknown as Record<string, unknown>),
      Suppliers.findAll({ fields: ['supplierName'], limit: 5000 }),
      BillingEntities.findAll({ fields: ['companyName', 'rfc', 'address', 'postalCode', 'city', 'state'], limit: 100 }),
    ]);
    let pos = odcs;
    if (input.projectCode) pos = pos.filter(p => p.projectCode === input.projectCode);
    if (input.status) pos = pos.filter(p => p.status === input.status);
    if (input.category) pos = pos.filter(p => p.category === input.category);

    return {
      miAprobacion: ctx ? {
        libertadTotal: tieneLibertadTotal(yo.email),
        topes: Object.fromEntries(Object.entries(topesDe(yo, ctx.tabla)).map(([a, t]) => [a, { monto: t.monto, fuente: t.fuente, ...(t.motivo ? { motivo: t.motivo } : {}) }])),
        tiposDeCambio: ctx.tipos,
        equipo: ctx.equipo,
      } : undefined,
      pos,
      suppliers: suppliers.map(s => ({ id: s.id, supplierName: s.supplierName ?? '' })),
      billingEntities: billingEntitiesRecs.map(b => ({
        id: b.id, companyName: b.companyName ?? '', rfc: b.rfc,
        address: b.address, postalCode: b.postalCode, city: b.city, state: b.state,
      })),
      userLevel: nivel,
      userCostCenters: areas,
    };
  },
});
