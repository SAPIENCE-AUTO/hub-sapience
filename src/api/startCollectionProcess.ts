import { z } from 'zod';
import { createEndpoint, ZiteError, Deals, CollectionProcesses, pool } from '../../server/compat';
import { fasesQueAplican } from '../lib/clientes/fases';
import { resolverCliente } from '../serverUtils/clientes/resolver';
import {
  exigirAccesoCobranza, exigirEmpresaOperadora, exigirFolioFiscalLibre, exigirFolioLibre, exigirMonto, normalizarFolioFiscal,
} from '../serverUtils/cobranza/facturas';

function firstLinkId(v: unknown): string | undefined {
  if (Array.isArray(v)) return v[0];
  return (v as string | undefined) ?? undefined;
}

function addDays(iso: string, days: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().split('T')[0];
}

export default createEndpoint({
  authenticated: true,
  description: 'Registra una factura de un deal (un proceso de cobranza por factura; un deal puede tener varias, y el proyecto es una etiqueta opcional) — restringido a Owner o Finanzas',
  inputSchema: z.object({
    /** Deal al que pertenece la factura. Si no viene, se toma el del proyecto (el asignado y, si no, el vinculado). */
    dealId: z.string().optional(),
    /** Proyecto del deal con el que se etiqueta la factura (opcional). */
    projectCode: z.string().optional(),
    invoiceNumber: z.string(),
    invoiceDate: z.string(),
    creditDays: z.number(),
    /** Monto de la factura sin IVA (se compara contra el precio del deal). */
    subtotal: z.number(),
    /** Monto de la factura con IVA, lo que paga el cliente antes de retenciones. */
    total: z.number(),
    /** Orden de compra del cliente. */
    clientPo: z.string().optional(),
    /** Folio fiscal (UUID) del CFDI. */
    cfdiUuid: z.string().optional(),
    /** Empresa operadora que emitió la factura. */
    billingEntityId: z.string().optional(),
    fileUrl: z.string().optional(),
    fileName: z.string().optional(),
    /** Razón social del catálogo de clientes a la que se le factura; de ahí salen los pasos e instrucciones de cobro. */
    clientEntityId: z.string().optional(),
  }),
  outputSchema: z.object({ success: z.boolean(), collectionProcessId: z.string() }),
  execute: async ({ input, context }) => {
    exigirAccesoCobranza(context, 'No tienes permisos para registrar facturas de Cobranza');

    // El deal: el que se manda o, si no, el del proyecto. Un proyecto etiquetado tiene que colgar de ese deal (vinculado o asignado).
    const codigo = input.projectCode?.trim() || undefined;
    let proyecto: { client: string | null; deal_vinculado_id: string | null; deal_asignado_id: string | null } | undefined;
    if (codigo) {
      const { rows } = await pool.query(`select client, deal_vinculado_id, deal_asignado_id from projects where trim(project_code) = $1 limit 1`, [codigo]);
      proyecto = rows[0];
      if (!proyecto) throw new ZiteError({ code: 'NOT_FOUND', message: 'Proyecto no encontrado' });
    }
    let dealId = input.dealId;
    if (!dealId) {
      if (!proyecto) throw new ZiteError({ code: 'BAD_REQUEST', message: 'Falta el deal de la factura' });
      dealId = proyecto.deal_asignado_id ?? proyecto.deal_vinculado_id ?? undefined;
      if (!dealId) throw new ZiteError({ code: 'BAD_REQUEST', message: 'Este proyecto no está ligado a un deal: liga el proyecto a su deal antes de registrar la factura' });
    } else if (proyecto && proyecto.deal_vinculado_id !== dealId && proyecto.deal_asignado_id !== dealId) {
      throw new ZiteError({ code: 'BAD_REQUEST', message: 'Ese proyecto no es de este deal' });
    }

    const deal = await Deals.findOne({ id: dealId, fields: ['dealName', 'client', 'clientId', 'currency', 'clientPrice'] });
    if (!deal) throw new ZiteError({ code: 'NOT_FOUND', message: 'Deal no encontrado' });

    const subtotal = exigirMonto(input.subtotal, 'El monto sin IVA');
    const total = exigirMonto(input.total, 'El monto con IVA');
    if (subtotal <= 0) throw new ZiteError({ code: 'BAD_REQUEST', message: 'El monto de la factura debe ser mayor a cero' });
    const folio = input.invoiceNumber.trim();
    if (!folio) throw new ZiteError({ code: 'BAD_REQUEST', message: 'Falta el folio de la factura' });
    const uuid = normalizarFolioFiscal(input.cfdiUuid);
    if (uuid) await exigirFolioFiscalLibre(uuid);
    const empresaId = input.billingEntityId || null;
    if (empresaId) await exigirEmpresaOperadora(empresaId);
    await exigirFolioLibre(folio, empresaId);

    // Catálogo de clientes: el cliente sale del client_id del deal (o del proyecto, o de su nombre) y la razón social, si se elige, tiene que ser de ese cliente.
    const cliente = await resolverCliente({ clientId: firstLinkId(deal.clientId), projectCode: codigo, client: deal.client });
    let entidad: { id: string; client_id: string | null; legal_name: string | null; requires_proforma: boolean | null; requires_portal: boolean | null; requires_gr: boolean | null } | undefined;
    if (input.clientEntityId) {
      const { rows } = await pool.query(
        `select id, client_id, legal_name, requires_proforma, requires_portal, requires_gr from client_entities where id = $1 and deactivated_at is null`,
        [input.clientEntityId],
      );
      entidad = rows[0];
      if (!entidad) throw new ZiteError({ code: 'BAD_REQUEST', message: 'Esa razón social ya no está disponible' });
      if (cliente && entidad.client_id !== cliente.id) throw new ZiteError({ code: 'BAD_REQUEST', message: 'Esa razón social no es de este cliente' });
    }
    const clientId = cliente?.id ?? entidad?.client_id ?? undefined;

    // La moneda es la del deal (con la bandera quitada): una factura no cambia de moneda a media cuenta.
    const moneda = ((deal.currency ?? 'MXN') as string).replace(/ 🇲🇽| 🇺🇸| 🇪🇺/g, '').trim();
    const scheduledPaymentDate = addDays(input.invoiceDate, input.creditDays);

    const record = await CollectionProcesses.create({
      record: {
        projectCode: codigo,
        deal: [dealId],
        client: deal.client ?? proyecto?.client ?? undefined,
        clientId: clientId ? [clientId] : undefined,
        clientEntityId: entidad ? [entidad.id] : undefined,
        billingEntityId: empresaId ? [empresaId] : undefined,
        // Los pasos que aplican a ese cliente (portal, GR/Migo, proforma); sin razón social queda vacío y el proceso muestra todos, como antes.
        applicablePhases: entidad
          ? JSON.stringify(fasesQueAplican({ requiresProforma: entidad.requires_proforma, requiresPortal: entidad.requires_portal, requiresGr: entidad.requires_gr }))
          : undefined,
        currency: moneda as never,
        quotedAmount: deal.clientPrice ?? undefined,
        subtotal,
        collectionAmount: total,
        clientPo: input.clientPo?.trim() || undefined,
        cfdiUuid: uuid ?? undefined,
        // El flujo real que describe el negocio no usa proforma — arranca
        // directo en factura, ya con folio y fecha capturados.
        phase: 'Factura creada',
        status: 'Al día',
        invoiceNumber: folio,
        invoiceCreatedAt: input.invoiceDate,
        creditDays: input.creditDays,
        scheduledPaymentDate,
      } as never,
    });

    const userName = [context.user!.firstName, context.user!.lastName].filter(Boolean).join(' ') || context.user!.email;

    if (input.fileUrl && input.fileName) {
      await pool.query(
        `insert into collection_attachments
           (collection_process_id, doc_type, name, file_url, uploaded_by_email, uploaded_by_name, uploaded_at)
         values ($1, 'Factura', $2, $3, $4, $5, now())`,
        [record.id, input.fileName, input.fileUrl, context.user!.email, userName],
      );
    }

    await pool.query(
      `insert into collection_audit_log (collection_process_id, action, user_email, user_name, comments, project_code)
       values ($1, 'Creado', $2, $3, $4, $5)`,
      [record.id, context.user!.email, userName, `Factura ${folio} registrada${entidad?.legal_name ? ` — ${entidad.legal_name}` : ''}${deal.dealName ? ` — ${deal.dealName}` : ''}`, codigo ?? null],
    );

    return { success: true, collectionProcessId: record.id };
  },
});
