import { z } from 'zod';
import { createEndpoint, ZiteError, CollectionProcesses, Deals, Projects, Users, pool } from '../../server/compat';
import { leerFasesGuardadas } from '../lib/clientes/fases';
import { puedeVerCobranza } from '../lib/cobranza/acceso';

const processSchema = z.object({
  id: z.string(),
  projectCode: z.string().optional(),
  dealId: z.string().optional(),
  dealName: z.string().optional(),
  projectId: z.string().optional(),
  client: z.string().optional(),
  currency: z.string().optional(),
  quotedAmount: z.number().optional(),
  /** Lo que paga el cliente por esta factura (con IVA, antes de retenciones). */
  collectionAmount: z.number().optional(),
  /** Monto de la factura sin IVA; las heredadas de Zite no lo traen. */
  subtotal: z.number().optional(),
  /** En otra moneda que su deal: valor sin IVA en la del deal. */
  dealSubtotal: z.number().optional(),
  clientPo: z.string().optional(),
  /** Folio fiscal (UUID) del CFDI. */
  cfdiUuid: z.string().optional(),
  billingEntityId: z.string().optional(),
  /** Empresa operadora que emitió la factura. */
  billingEntityName: z.string().optional(),
  /** Razón social a la que se facturó. */
  legalName: z.string().optional(),
  /** Si viene, la factura está cancelada y no suma en ningún total. */
  cancelledAt: z.string().optional(),
  phase: z.string().optional(),
  /** Los pasos que aplican a este proceso según la razón social de su cliente; vacío = todos. */
  applicablePhases: z.array(z.string()).optional(),
  scheduledPaymentDate: z.string().optional(),
  paidAt: z.string().optional(),
  /** Fecha de la factura. */
  invoiceCreatedAt: z.string().optional(),
  invoiceNumber: z.string().optional(),
  status: z.string().optional(),
  effectiveStatus: z.string().optional(),
  responsibleUserId: z.string().optional(),
  responsibleUserName: z.string().optional(),
  createdAt: z.string().optional(),
});

// Un solo link (kind: 'link') se guarda/regresa como arreglo de un elemento
// — mismo patrón defensivo que ya usa approveDeal.ts para Cotizaciones.deal.
function firstLinkId(v: unknown): string | undefined {
  if (Array.isArray(v)) return v[0];
  return (v as string | undefined) ?? undefined;
}

// "status" es 100% manual y por default siempre "Al día" — confirmado en
// vivo que los 20 procesos reales seguían diciendo "Al día" aunque llevan
// meses sin moverse. effectiveStatus lo corrige SOLO cuando hay dato real
// para hacerlo (scheduledPaymentDate ya calculada y vencida) — si no hay
// fecha todavía (procesos legacy sin completar), no se inventa un atraso.
function computeEffectiveStatus(status: string | undefined, scheduledPaymentDate: string | undefined): string {
  if (status === 'Pagado') return 'Pagado';
  if (scheduledPaymentDate) {
    const today = new Date().toISOString().split('T')[0];
    if (scheduledPaymentDate.split('T')[0] < today) return 'Atrasado';
  }
  return status ?? 'Al día';
}

export default createEndpoint({
  authenticated: true,
  description: 'Lista los procesos de cobranza, con nombre de deal/proyecto para mostrar — restringido a Owner o Finanzas',
  inputSchema: z.object({
    projectCode: z.string().optional(),
    /** Solo las facturas de este deal. */
    dealId: z.string().optional(),
    phase: z.string().optional(),
    status: z.string().optional(),
    /** Por omisión las canceladas no salen; la pestaña de Facturación del deal las pide para poder reactivarlas. */
    includeCancelled: z.boolean().optional(),
  }),
  outputSchema: z.object({
    processes: z.array(processSchema),
    userRole: z.string().optional(),
    userLevel: z.string().optional(),
  }),
  execute: async ({ input, context }) => {
    const role = context.user!.role as string | undefined;
    const level = (context.user!.purchaseLevel as string | undefined) ?? 'Creador';
    if (!puedeVerCobranza(context.user as any)) {
      throw new ZiteError({ code: 'FORBIDDEN', message: 'No tienes permisos para ver Cobranza' });
    }

    const filters: Record<string, unknown> = {};
    if (input.projectCode) filters.projectCode = input.projectCode;
    if (input.phase) filters.phase = input.phase;
    if (input.status) filters.status = input.status;

    const todos = (await CollectionProcesses.findAll({ filters: filters as never, limit: 2000 })).records;
    const records = todos.filter(r => (input.includeCancelled || !r.cancelledAt) && (!input.dealId || firstLinkId(r.deal) === input.dealId));

    const dealIds = [...new Set(records.map(r => firstLinkId(r.deal)).filter((v): v is string => !!v))];
    const projectCodes = [...new Set(records.map(r => r.projectCode).filter((v): v is string => !!v))];
    const responsibleIds = [...new Set(records.map(r => firstLinkId(r.responsibleUser)).filter((v): v is string => !!v))];

    const entityIds = [...new Set(records.map(r => firstLinkId(r.clientEntityId)).filter((v): v is string => !!v))];
    const billingIds = [...new Set(records.map(r => firstLinkId(r.billingEntityId)).filter((v): v is string => !!v))];

    const [dealsRes, projectsRes, usersRes, entitiesRes, billingRes] = await Promise.all([
      dealIds.length > 0
        ? Deals.findAll({ filters: { id: { in: dealIds } } as never, fields: ['dealName'], limit: dealIds.length })
        : Promise.resolve({ records: [] as { id: string; dealName?: string }[], hasMore: false }),
      projectCodes.length > 0
        ? Projects.findAll({ filters: { projectCode: { in: projectCodes } } as never, fields: ['projectCode'], limit: projectCodes.length })
        : Promise.resolve({ records: [] as { id: string; projectCode?: string }[], hasMore: false }),
      responsibleIds.length > 0
        ? Users.findAll({ filters: { id: { in: responsibleIds } } as never, fields: ['firstName', 'lastName'], limit: responsibleIds.length })
        : Promise.resolve({ records: [] as { id: string; firstName?: string; lastName?: string }[], hasMore: false }),
      entityIds.length > 0
        ? pool.query(`select id, legal_name from client_entities where id = any($1::uuid[])`, [entityIds])
        : Promise.resolve({ rows: [] as Record<string, any>[] }),
      billingIds.length > 0
        ? pool.query(`select id, company_name from billing_entities where id = any($1::uuid[])`, [billingIds])
        : Promise.resolve({ rows: [] as Record<string, any>[] }),
    ]);

    const dealNameById = new Map<string, string>(dealsRes.records.map(d => [d.id as string, (d.dealName as string) ?? ''] as [string, string]));
    const projectIdByCode = new Map<string, string>(projectsRes.records.map(p => [(p.projectCode as string) ?? '', p.id as string] as [string, string]));
    const userNameById = new Map<string, string>(usersRes.records.map(u => [u.id as string, [u.firstName, u.lastName].filter(Boolean).join(' ')] as [string, string]));
    const legalNameById = new Map<string, string>(entitiesRes.rows.filter(e => e.legal_name).map(e => [e.id as string, e.legal_name as string] as [string, string]));
    const billingNameById = new Map<string, string>(billingRes.rows.filter(b => b.company_name).map(b => [b.id as string, b.company_name as string] as [string, string]));

    return {
      processes: records.map(r => {
        const dealId = firstLinkId(r.deal);
        const responsibleUserId = firstLinkId(r.responsibleUser);
        const entityId = firstLinkId(r.clientEntityId);
        const billingEntityId = firstLinkId(r.billingEntityId);
        return {
          id: r.id,
          projectCode: r.projectCode,
          dealId,
          dealName: dealId ? dealNameById.get(dealId) : undefined,
          projectId: r.projectCode ? projectIdByCode.get(r.projectCode) : undefined,
          client: r.client,
          currency: r.currency,
          quotedAmount: r.quotedAmount,
          collectionAmount: r.collectionAmount,
          subtotal: r.subtotal,
          dealSubtotal: r.dealSubtotal,
          clientPo: r.clientPo,
          cfdiUuid: r.cfdiUuid,
          billingEntityId,
          billingEntityName: billingEntityId ? billingNameById.get(billingEntityId) : undefined,
          legalName: entityId ? legalNameById.get(entityId) : undefined,
          cancelledAt: r.cancelledAt,
          phase: r.phase,
          applicablePhases: leerFasesGuardadas(r.applicablePhases),
          scheduledPaymentDate: r.scheduledPaymentDate,
          paidAt: r.paidAt,
          invoiceCreatedAt: r.invoiceCreatedAt,
          invoiceNumber: r.invoiceNumber,
          status: r.status,
          effectiveStatus: computeEffectiveStatus(r.status, r.scheduledPaymentDate),
          responsibleUserId,
          responsibleUserName: responsibleUserId ? userNameById.get(responsibleUserId) : undefined,
          createdAt: r.createdAt,
        };
      }),
      userRole: role,
      userLevel: level,
    };
  },
});
