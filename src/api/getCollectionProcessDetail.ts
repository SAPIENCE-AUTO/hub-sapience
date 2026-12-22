import { z } from 'zod';
import { createEndpoint, ZiteError, CollectionProcesses, Deals, Users, pool } from '../../server/compat';
import { leerFasesGuardadas } from '../lib/clientes/fases';
import { COLUMNAS_CONTACTO, COLUMNAS_ENTIDAD, ContactoOut, EntidadOut, contactoDeFila, entidadDeFila } from '../serverUtils/clientes/esquemas';
import { resolverCliente } from '../serverUtils/clientes/resolver';
import { proyectosDeDeal } from '../serverUtils/cobranza/facturas';

function firstLinkId(v: unknown): string | undefined {
  if (Array.isArray(v)) return v[0];
  return (v as string | undefined) ?? undefined;
}

// Ver comentario gemelo en getCollectionProcesses.ts.
function computeEffectiveStatus(status: string | undefined, scheduledPaymentDate: string | undefined): string {
  if (status === 'Pagado') return 'Pagado';
  if (scheduledPaymentDate) {
    const today = new Date().toISOString().split('T')[0];
    if (scheduledPaymentDate.split('T')[0] < today) return 'Atrasado';
  }
  return status ?? 'Al día';
}

const attachmentSchema = z.object({
  id: z.string(),
  docType: z.string(),
  name: z.string().optional(),
  fileUrl: z.string().optional(),
  description: z.string().optional(),
  uploadedByEmail: z.string().optional(),
  uploadedByName: z.string().optional(),
  uploadedAt: z.string().optional(),
});

const auditEntrySchema = z.object({
  id: z.string(),
  timestamp: z.string().optional(),
  action: z.string(),
  userEmail: z.string().optional(),
  userName: z.string().optional(),
  comments: z.string().optional(),
});

export default createEndpoint({
  authenticated: true,
  description: 'Detalle de un proceso de cobranza: el registro, sus adjuntos y su bitácora — restringido a Owner o Finanzas',
  inputSchema: z.object({ id: z.string() }),
  outputSchema: z.object({
    found: z.boolean(),
    id: z.string().optional(),
    projectCode: z.string().optional(),
    dealId: z.string().optional(),
    dealName: z.string().optional(),
    client: z.string().optional(),
    currency: z.string().optional(),
    quotedAmount: z.number().optional(),
    /** Lo que paga el cliente por esta factura (con IVA, antes de retenciones). */
    collectionAmount: z.number().optional(),
    /** Monto de la factura sin IVA; las heredadas de Zite no lo traen. */
    subtotal: z.number().optional(),
    dealSubtotal: z.number().optional(),
    /** Moneda del deal de la factura (MXN, USD). */
    dealCurrency: z.string().optional(),
    clientPo: z.string().optional(),
    /** Folio fiscal (UUID) del CFDI. */
    cfdiUuid: z.string().optional(),
    billingEntityId: z.string().optional(),
    /** Si viene, la factura está cancelada. */
    cancelledAt: z.string().optional(),
    /** Los proyectos del deal de la factura, para etiquetarla con uno. */
    dealProjects: z.array(z.object({ projectCode: z.string(), status: z.string().optional(), endDate: z.string().optional() })),
    /** Las empresas operadoras que pueden emitir facturas. */
    billingEntities: z.array(z.object({ id: z.string(), name: z.string() })),
    phase: z.string().optional(),
    scheduledPaymentDate: z.string().optional(),
    paidAt: z.string().optional(),
    invoiceNumber: z.string().optional(),
    creditDays: z.number().optional(),
    status: z.string().optional(),
    effectiveStatus: z.string().optional(),
    notes: z.string().optional(),
    responsibleUserId: z.string().optional(),
    responsibleUserName: z.string().optional(),
    proformaCreatedAt: z.string().optional(),
    proformaSentAt: z.string().optional(),
    invoiceCreatedAt: z.string().optional(),
    invoiceSentAt: z.string().optional(),
    portalUploadedAt: z.string().optional(),
    grMigoAt: z.string().optional(),
    /** Razón social del catálogo de clientes asignada a este proceso. */
    clientEntityId: z.string().optional(),
    /** Los pasos que aplican a este proceso según su razón social; vacío = todos. */
    applicablePhases: z.array(z.string()).optional(),
    /** El cliente en el catálogo, con sus razones sociales activas (y la asignada aunque ya esté desactivada) y sus contactos. */
    clientCatalog: z.object({
      clientId: z.string(),
      clientName: z.string(),
      entities: z.array(EntidadOut),
      contacts: z.array(ContactoOut),
    }).optional(),
    attachments: z.array(attachmentSchema),
    auditLog: z.array(auditEntrySchema),
  }),
  execute: async ({ input, context }) => {
    const role = context.user!.role;
    const level = context.user!.purchaseLevel ?? 'Creador';
    if (role !== 'Owner' && level !== 'Finanzas') {
      throw new ZiteError({ code: 'FORBIDDEN', message: 'No tienes permisos para ver Cobranza' });
    }

    const record = await CollectionProcesses.findOne({ id: input.id });
    if (!record) return { found: false, attachments: [], auditLog: [], dealProjects: [], billingEntities: [] };

    const dealId = firstLinkId(record.deal);
    const responsibleUserId = firstLinkId(record.responsibleUser);
    const clientEntityId = firstLinkId(record.clientEntityId);
    const cliente = await resolverCliente({ clientId: firstLinkId(record.clientId), client: record.client, projectCode: record.projectCode });

    const [deal, responsibleUser, attachmentsRes, auditLogRes, entidadesRes, contactosRes, dealProjects, empresasRes] = await Promise.all([
      dealId ? Deals.findOne({ id: dealId, fields: ['dealName', 'currency'] }) : Promise.resolve(null),
      responsibleUserId ? Users.findOne({ id: responsibleUserId, fields: ['firstName', 'lastName'] }) : Promise.resolve(null),
      pool.query(
        `select id, doc_type, name, file_url, description, uploaded_by_email, uploaded_by_name, uploaded_at
         from collection_attachments
         where collection_process_id = $1
         order by uploaded_at desc nulls last, created_at desc`,
        [input.id],
      ),
      pool.query(
        `select id, "timestamp", action, user_email, user_name, comments
         from collection_audit_log
         where collection_process_id = $1
         order by "timestamp" desc nulls last`,
        [input.id],
      ),
      cliente
        ? pool.query(
            `select ${COLUMNAS_ENTIDAD} from client_entities e where e.client_id = $1 and (e.deactivated_at is null or e.id = $2::uuid) order by lower(coalesce(e.legal_name, '')), e.created_at`,
            [cliente.id, clientEntityId ?? null],
          )
        : Promise.resolve({ rows: [] as Record<string, any>[] }),
      cliente
        ? pool.query(`select ${COLUMNAS_CONTACTO} from client_contacts k where k.client_id = $1 order by k.created_at`, [cliente.id])
        : Promise.resolve({ rows: [] as Record<string, any>[] }),
      dealId ? proyectosDeDeal(dealId) : Promise.resolve([]),
      pool.query(`select id, company_name from billing_entities where company_name is not null order by company_name`),
    ]);

    return {
      found: true,
      id: record.id,
      projectCode: record.projectCode,
      dealId,
      dealName: deal?.dealName ?? undefined,
      client: record.client,
      currency: record.currency,
      quotedAmount: record.quotedAmount,
      collectionAmount: record.collectionAmount,
      subtotal: record.subtotal,
      dealSubtotal: record.dealSubtotal,
      dealCurrency: deal?.currency ? String(deal.currency).split(' ')[0] : undefined,
      clientPo: record.clientPo,
      cfdiUuid: record.cfdiUuid,
      billingEntityId: firstLinkId(record.billingEntityId),
      cancelledAt: record.cancelledAt,
      dealProjects,
      billingEntities: empresasRes.rows.map(e => ({ id: e.id as string, name: e.company_name as string })),
      phase: record.phase,
      scheduledPaymentDate: record.scheduledPaymentDate,
      paidAt: record.paidAt,
      invoiceNumber: record.invoiceNumber,
      creditDays: record.creditDays,
      status: record.status,
      effectiveStatus: computeEffectiveStatus(record.status, record.scheduledPaymentDate),
      notes: record.notes,
      responsibleUserId,
      responsibleUserName: responsibleUser ? [responsibleUser.firstName, responsibleUser.lastName].filter(Boolean).join(' ') : undefined,
      proformaCreatedAt: record.proformaCreatedAt,
      proformaSentAt: record.proformaSentAt,
      invoiceCreatedAt: record.invoiceCreatedAt,
      invoiceSentAt: record.invoiceSentAt,
      portalUploadedAt: record.portalUploadedAt,
      grMigoAt: record.grMigoAt,
      clientEntityId,
      applicablePhases: leerFasesGuardadas(record.applicablePhases),
      clientCatalog: cliente
        ? { clientId: cliente.id, clientName: cliente.name, entities: entidadesRes.rows.map(entidadDeFila), contacts: contactosRes.rows.map(contactoDeFila) }
        : undefined,
      attachments: attachmentsRes.rows.map(row => ({
        id: row.id as string,
        docType: row.doc_type as string,
        name: (row.name ?? undefined) as string | undefined,
        fileUrl: (row.file_url ?? undefined) as string | undefined,
        description: (row.description ?? undefined) as string | undefined,
        uploadedByEmail: (row.uploaded_by_email ?? undefined) as string | undefined,
        uploadedByName: (row.uploaded_by_name ?? undefined) as string | undefined,
        uploadedAt: (row.uploaded_at ?? undefined) as string | undefined,
      })),
      auditLog: auditLogRes.rows.map(row => ({
        id: row.id as string,
        timestamp: (row.timestamp ?? undefined) as string | undefined,
        action: row.action as string,
        userEmail: (row.user_email ?? undefined) as string | undefined,
        userName: (row.user_name ?? undefined) as string | undefined,
        comments: (row.comments ?? undefined) as string | undefined,
      })),
    };
  },
});
