import { z } from 'zod';
import { createEndpoint, ZiteError, CollectionProcesses, pool } from '../../server/compat';
import { fasesQueAplican } from '../lib/clientes/fases';
import {
  exigirAccesoCobranza, exigirEmpresaOperadora, exigirFolioFiscalLibre, exigirFolioLibre, exigirMonto, normalizarFolioFiscal,
} from '../serverUtils/cobranza/facturas';

// Solo 6 de las 10 fases tienen su propio timestamp en Collection Processes
// (ver schema-map.ts) — 'Pagada' sella "paidAt" en vez de un campo "*At", y
// 'Por iniciar'/'Cobranza programada'/'Atrasada' no tienen timestamp propio.
const PHASE_TIMESTAMP_FIELD: Record<string, string> = {
  'Proforma creada': 'proformaCreatedAt',
  'Proforma enviada': 'proformaSentAt',
  'Factura creada': 'invoiceCreatedAt',
  'Factura enviada': 'invoiceSentAt',
  'Subida al portal': 'portalUploadedAt',
  'GR / Migo': 'grMigoAt',
};

function firstLinkId(v: unknown): string | undefined {
  if (Array.isArray(v)) return v[0];
  return (v as string | undefined) ?? undefined;
}

function addDays(iso: string, days: number): string {
  const d = new Date(iso.split('T')[0] + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().split('T')[0];
}

const dia = (v?: string | null) => (v ? String(v).split('T')[0] : undefined);

/** Hoy en la Ciudad de México ('YYYY-MM-DD'): el servidor corre en UTC, y desde las 6 de la tarde en México la fecha UTC ya es la de mañana. */
function hoyEnMexico(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
}

function esDiaValido(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** «19 dic 2026», para la bitácora. */
function fechaLegible(d: string): string {
  return `${Number(d.slice(8, 10))} ${MESES[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
}

async function logAudit(params: { collectionProcessId: string; action: string; userEmail: string; userName: string; comments?: string; projectCode?: string }) {
  await pool.query(
    `insert into collection_audit_log (collection_process_id, action, user_email, user_name, comments, project_code)
     values ($1, $2, $3, $4, $5, $6)`,
    [params.collectionProcessId, params.action, params.userEmail, params.userName, params.comments ?? null, params.projectCode ?? null],
  );
}

export default createEndpoint({
  authenticated: true,
  description: 'Actualiza una factura de cobranza (fase, estatus, fecha programada, fecha de cobro, folio, montos, OC, folio fiscal, empresa operadora, proyecto, notas, responsable; cancelarla o reactivarla) — restringido a Owner o Finanzas',
  inputSchema: z.object({
    id: z.string(),
    phase: z.string().optional(),
    status: z.string().optional(),
    scheduledPaymentDate: z.string().optional(),
    invoiceNumber: z.string().optional(),
    invoiceCreatedAt: z.string().optional(),
    creditDays: z.number().optional(),
    notes: z.string().optional(),
    responsibleUser: z.string().optional(),
    /** Razón social del catálogo de clientes; un proceso sin días de crédito (los heredados) toma los de la razón social. */
    clientEntityId: z.string().optional(),
    /** Monto de la factura sin IVA. */
    subtotal: z.number().optional(),
    /** Factura en otra moneda que su deal: su valor sin IVA en la moneda del deal; 0 lo borra. */
    dealSubtotal: z.number().optional(),
    /** Monto de la factura con IVA (lo que paga el cliente, antes de retenciones). */
    collectionAmount: z.number().optional(),
    /** Orden de compra del cliente; vacío la borra. */
    clientPo: z.string().optional(),
    /** Folio fiscal (UUID) del CFDI; vacío lo borra. */
    cfdiUuid: z.string().optional(),
    /** Empresa operadora que emitió la factura; vacío la quita. */
    billingEntityId: z.string().optional(),
    /** Proyecto del deal con el que se etiqueta la factura; vacío le quita la etiqueta. */
    projectCode: z.string().optional(),
    /** true cancela la factura (no suma en ningún total); false la reactiva. */
    cancelled: z.boolean().optional(),
    /**
     * Día en que llegó el depósito ('YYYY-MM-DD', no posterior a hoy en México). Al pasar a «Pagada» se usa esta fecha (sin ella, la de hoy, como antes);
     * en una factura ya pagada, la corrige. Solo va con una factura pagada o que pasa a «Pagada».
     */
    paidAt: z.string().optional(),
  }),
  outputSchema: z.object({ success: z.boolean() }),
  execute: async ({ input, context }) => {
    exigirAccesoCobranza(context, 'No tienes permisos para editar Cobranza');

    const current = await CollectionProcesses.findOne({ id: input.id });
    if (!current) throw new ZiteError({ code: 'NOT_FOUND', message: 'Proceso de cobranza no encontrado' });

    const userName = [context.user!.firstName, context.user!.lastName].filter(Boolean).join(' ') || context.user!.email;
    const record: Record<string, unknown> = {};

    // Fecha de cobro: la pone la persona (el día del depósito), no el reloj del servidor. Se revisa antes de escribir nada.
    let fechaDeCobro: string | undefined;
    if (input.paidAt !== undefined) {
      const v = input.paidAt.trim();
      if (!v) throw new ZiteError({ code: 'BAD_REQUEST', message: 'Falta la fecha de cobro: pon el día en que llegó el depósito' });
      if (!esDiaValido(v)) throw new ZiteError({ code: 'BAD_REQUEST', message: 'La fecha de cobro no es una fecha válida (debe ir como AAAA-MM-DD)' });
      if (v > hoyEnMexico()) throw new ZiteError({ code: 'BAD_REQUEST', message: 'La fecha de cobro no puede ser después de hoy: pon el día en que llegó el depósito' });
      const pasaAPagada = input.phase === 'Pagada';
      const cambiaAOtroPaso = input.phase !== undefined && input.phase !== 'Pagada' && input.phase !== current.phase;
      const yaPagada = current.phase === 'Pagada' || current.status === 'Pagado' || !!current.paidAt;
      if (cambiaAOtroPaso || (!pasaAPagada && !yaPagada)) {
        throw new ZiteError({ code: 'BAD_REQUEST', message: 'La fecha de cobro solo va en una factura pagada: márcala como pagada para ponérsela' });
      }
      fechaDeCobro = v;
    }

    // Una fecha explícita manda; vacía («») pide que se calcule sola con factura + días de crédito.
    const pideRecalculo = input.scheduledPaymentDate === '';
    if (input.scheduledPaymentDate !== undefined && !pideRecalculo) record.scheduledPaymentDate = input.scheduledPaymentDate;
    if (input.invoiceNumber !== undefined) record.invoiceNumber = input.invoiceNumber;
    if (input.invoiceCreatedAt !== undefined) record.invoiceCreatedAt = input.invoiceCreatedAt;

    // Solo se escribe (y se anota en la bitácora) lo que de verdad cambia. Los datos que la persona manda y que cambian quedan en «Cambió: …».
    const cambios: string[] = [];
    if (input.invoiceNumber !== undefined && input.invoiceNumber.trim() !== (current.invoiceNumber ?? '').trim()) cambios.push('folio');
    if (input.invoiceCreatedAt !== undefined && dia(input.invoiceCreatedAt) !== dia(current.invoiceCreatedAt)) cambios.push('fecha de factura');
    if (input.creditDays !== undefined && input.creditDays !== (current.creditDays ?? null)) cambios.push('días de crédito');
    if (input.scheduledPaymentDate && dia(input.scheduledPaymentDate) !== dia(current.scheduledPaymentDate)) cambios.push('fecha programada de pago');
    if (input.notes !== undefined && input.notes !== (current.notes ?? '')) cambios.push('notas');
    if (input.subtotal !== undefined) {
      const v = exigirMonto(input.subtotal, 'El monto sin IVA');
      if (v !== (current.subtotal ?? null)) { record.subtotal = v; cambios.push('monto sin IVA'); }
    }
    if (input.dealSubtotal !== undefined) {
      const v = exigirMonto(input.dealSubtotal, 'El valor en la moneda del deal') || null;
      if (v !== (current.dealSubtotal ?? null)) { record.dealSubtotal = v; cambios.push('valor en la moneda del deal'); }
    }
    if (input.collectionAmount !== undefined) {
      const v = exigirMonto(input.collectionAmount, 'El monto con IVA');
      if (v !== (current.collectionAmount ?? null)) { record.collectionAmount = v; cambios.push('monto con IVA'); }
    }
    if (input.clientPo !== undefined) {
      const v = input.clientPo.trim() || null;
      if (v !== (current.clientPo ?? null)) { record.clientPo = v; cambios.push('OC del cliente'); }
    }
    if (input.cfdiUuid !== undefined) {
      const v = normalizarFolioFiscal(input.cfdiUuid);
      if (v !== (current.cfdiUuid ? current.cfdiUuid.toUpperCase() : null)) {
        if (v) await exigirFolioFiscalLibre(v, input.id);
        record.cfdiUuid = v;
        cambios.push('folio fiscal');
      }
    }
    const empresaActual = firstLinkId(current.billingEntityId) ?? null;
    let empresaFinal = empresaActual;
    if (input.billingEntityId !== undefined) {
      const nueva = input.billingEntityId || null;
      if (nueva !== empresaActual) {
        if (nueva) await exigirEmpresaOperadora(nueva);
        record.billingEntityId = nueva ? [nueva] : null;
        empresaFinal = nueva;
        cambios.push('empresa operadora');
      }
    }
    if (input.projectCode !== undefined) {
      const nuevo = input.projectCode.trim() || null;
      if (nuevo !== (current.projectCode?.trim() || null)) {
        if (nuevo) {
          const { rows } = await pool.query(`select deal_vinculado_id, deal_asignado_id from projects where trim(project_code) = $1 limit 1`, [nuevo]);
          if (!rows[0]) throw new ZiteError({ code: 'NOT_FOUND', message: 'Proyecto no encontrado' });
          const dealActual = firstLinkId(current.deal);
          if (dealActual && rows[0].deal_vinculado_id !== dealActual && rows[0].deal_asignado_id !== dealActual) {
            throw new ZiteError({ code: 'BAD_REQUEST', message: 'Ese proyecto no es de este deal' });
          }
        }
        record.projectCode = nuevo;
        cambios.push('proyecto');
      }
    }
    // Un folio no se repite entre las facturas vigentes de la misma empresa operadora: se revisa si cambia el folio o la empresa.
    if (!current.cancelledAt && (empresaFinal !== empresaActual || (input.invoiceNumber !== undefined && input.invoiceNumber.trim() !== (current.invoiceNumber ?? '').trim()))) {
      const folio = (input.invoiceNumber ?? current.invoiceNumber ?? '').trim();
      if (folio) await exigirFolioLibre(folio, empresaFinal, input.id);
    }
    let cancelacion: 'Cancelada' | 'Reactivada' | undefined;
    if (input.cancelled !== undefined) {
      if (input.cancelled && !current.cancelledAt) {
        record.cancelledAt = new Date().toISOString();
        cancelacion = 'Cancelada';
      } else if (!input.cancelled && current.cancelledAt) {
        // Al reactivarla, su folio no puede chocar con otra factura vigente.
        const folio = (input.invoiceNumber ?? current.invoiceNumber ?? '').trim();
        if (folio) await exigirFolioLibre(folio, empresaFinal, input.id);
        record.cancelledAt = null;
        cancelacion = 'Reactivada';
      }
    }
    // Catálogo de clientes: asignar la razón social a un proceso. Si el proceso aún no tiene días de crédito (los 20 heredados), los toma de ella;
    // si ya los tiene (o vienen en este mismo request), no se pisan.
    let creditDays = input.creditDays;
    let razonSocialNueva: string | undefined;
    if (input.clientEntityId !== undefined) {
      const { rows } = await pool.query(`select id, client_id, legal_name, credit_days, requires_proforma, requires_portal, requires_gr from client_entities where id = $1`, [input.clientEntityId]);
      const entidad = rows[0];
      if (!entidad) throw new ZiteError({ code: 'NOT_FOUND', message: 'Razón social no encontrada' });
      const clienteDelProceso = firstLinkId(current.clientId);
      if (clienteDelProceso && entidad.client_id !== clienteDelProceso) throw new ZiteError({ code: 'BAD_REQUEST', message: 'Esa razón social no es de este cliente' });
      if (firstLinkId(current.clientEntityId) !== entidad.id) {
        record.clientEntityId = [entidad.id];
        record.applicablePhases = JSON.stringify(fasesQueAplican({ requiresProforma: entidad.requires_proforma, requiresPortal: entidad.requires_portal, requiresGr: entidad.requires_gr }));
        if (!clienteDelProceso && entidad.client_id) record.clientId = [entidad.client_id];
        razonSocialNueva = entidad.legal_name ?? undefined;
      }
      if (creditDays === undefined && current.creditDays == null && entidad.credit_days != null) creditDays = entidad.credit_days;
    }

    if (creditDays !== undefined) record.creditDays = creditDays;
    if (input.notes !== undefined) record.notes = input.notes;
    if (input.responsibleUser !== undefined) record.responsibleUser = [input.responsibleUser];

    // Los 20 procesos legacy (creados antes de que Cobranza pidiera folio/
    // fecha/días de crédito al arrancar) se completan a mano desde la
    // pestaña — en cuanto quedan invoiceCreatedAt + creditDays completos
    // (los que se acaban de mandar, o los que ya estaban guardados), la
    // fecha tentativa se calcula sola, igual que hace startCollectionProcess.ts.
    // Solo se calcula cuando hace falta: si todavía no hay fecha, si cambió la
    // fecha de factura o los días de crédito, o si se pidió con «». Cualquier
    // otro guardado (una nota, el responsable, el monto) deja la fecha como
    // esté: así no se pisa un ajuste manual intencional ni una fecha de pago
    // que vino de la carga del seguimiento comercial.
    if (input.scheduledPaymentDate === undefined || pideRecalculo) {
      const invoiceDate = input.invoiceCreatedAt ?? current.invoiceCreatedAt;
      const dias = creditDays ?? current.creditDays;
      const cambiaronInsumos = (input.invoiceCreatedAt !== undefined && dia(input.invoiceCreatedAt) !== dia(current.invoiceCreatedAt))
        || (creditDays !== undefined && creditDays !== current.creditDays);
      if (invoiceDate && dias != null && (pideRecalculo || cambiaronInsumos || !current.scheduledPaymentDate)) {
        record.scheduledPaymentDate = addDays(invoiceDate, dias);
      }
    }

    const phaseChanged = input.phase !== undefined && input.phase !== current.phase;
    if (phaseChanged) {
      record.phase = input.phase;
      if (input.phase === 'Pagada') {
        // La fecha del depósito que puso la persona; sin ella, la de hoy (fecha UTC del servidor, como siempre) si todavía no tenía.
        if (fechaDeCobro) record.paidAt = fechaDeCobro;
        else if (!current.paidAt) record.paidAt = new Date().toISOString().split('T')[0];
        // Fase «Pagada» y estatus «Pagado» van juntos: con la fase en Pagada y el estatus en «Al día», una fecha de pago ya vencida la haría ver «Atrasada» estando cobrada.
        if (input.status === undefined && current.status !== 'Pagado') record.status = 'Pagado';
      } else {
        const field = PHASE_TIMESTAMP_FIELD[input.phase!];
        if (field && !(current as Record<string, unknown>)[field]) {
          record[field] = new Date().toISOString();
        }
        // Reabrir un proceso que estaba pagado lo devuelve a «Al día» y le quita la fecha de pago.
        if (current.phase === 'Pagada' && input.status === undefined && current.status === 'Pagado') {
          record.status = 'Al día';
          record.paidAt = null;
        }
      }
    }

    // Corregir la fecha de cobro de una factura que ya estaba pagada (sin cambiar de paso): queda en la bitácora como cualquier otro dato.
    if (fechaDeCobro && !phaseChanged) {
      const antes = dia(current.paidAt);
      if (fechaDeCobro !== antes) {
        record.paidAt = fechaDeCobro;
        cambios.push(antes ? `fecha de cobro (era ${fechaLegible(antes)}, ahora ${fechaLegible(fechaDeCobro)})` : `fecha de cobro (${fechaLegible(fechaDeCobro)})`);
      }
    }

    const statusChanged = input.status !== undefined && input.status !== current.status;
    if (statusChanged) record.status = input.status;

    if (Object.keys(record).length > 0) {
      await CollectionProcesses.update({ id: input.id, record: record as never });
    }

    if (phaseChanged) {
      const cobro = input.phase === 'Pagada' && fechaDeCobro ? `, cobrada el ${fechaLegible(fechaDeCobro)}` : '';
      await logAudit({
        collectionProcessId: input.id,
        action: input.phase === 'Pagada' ? 'Marcado como pagado' : 'Fase actualizada',
        userEmail: context.user!.email,
        userName,
        comments: `${current.phase ?? '(sin fase)'} → ${input.phase}${cobro}`,
        projectCode: current.projectCode,
      });
    }
    if (statusChanged) {
      await logAudit({
        collectionProcessId: input.id,
        action: 'Estatus actualizado',
        userEmail: context.user!.email,
        userName,
        comments: `${current.status ?? '(sin estatus)'} → ${input.status}`,
        projectCode: current.projectCode,
      });
    }
    if (cancelacion) {
      await logAudit({ collectionProcessId: input.id, action: cancelacion, userEmail: context.user!.email, userName, projectCode: current.projectCode });
    }
    // «Editado» con lo que cambió. Si en el mismo guardado también cambió el paso o el estatus, esos ya tienen su renglón, pero lo demás que cambió
    // (folio, montos, notas…) se anota aparte para que no se pierda.
    const notas = [razonSocialNueva ? `Razón social: ${razonSocialNueva}` : null, cambios.length > 0 ? `Cambió: ${cambios.join(', ')}` : null].filter(Boolean).join('. ');
    if ((!phaseChanged && !statusChanged && Object.keys(record).some(k => k !== 'cancelledAt')) || ((phaseChanged || statusChanged) && notas)) {
      await logAudit({
        collectionProcessId: input.id,
        action: 'Editado',
        userEmail: context.user!.email,
        userName,
        comments: notas || undefined,
        projectCode: current.projectCode,
      });
    }

    return { success: true };
  },
});
