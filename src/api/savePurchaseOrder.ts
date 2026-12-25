import { z } from 'zod';
import { createEndpoint, PurchaseOrders, PoLineItems, PoAuditLog, ZiteError, pool } from '../../server/compat';
import { publishEvent } from '../lib/ably';
import { patronSqlNumeroOdc, siguienteNumeroOdc } from '../serverUtils/poNumbering';
import { ligarAnticipos, personaParaVer, revisarAnticipos } from '../serverUtils/compras/anticipos';

const lineItemInput = z.object({
  id: z.string().optional(),
  description: z.string().optional(),
  category: z.string().optional(),
  quantity: z.number().optional(),
  unitPrice: z.number().optional(),
  total: z.number().optional(),
});

export default createEndpoint({
  authenticated: true,
  description: 'Create or update a purchase order with its line items',
  inputSchema: z.object({
    id: z.string().optional(),
    projectCode: z.string().optional(),
    supplierName: z.string().optional(),
    issueDate: z.string().optional(),
    totalAmount: z.number().optional(),
    notes: z.string().optional(),
    category: z.string().optional(),
    paymentTerms: z.string().optional(),
    currency: z.string().optional(),
    serviceDescription: z.string().optional(),
    billingEntity: z.string().optional(),
    orderType: z.string().optional(),
    lineItems: z.array(lineItemInput).optional(),
    deletedLineItemIds: z.array(z.string()).optional(),
    /** D5: número de la ODC de la que se copió, solo para dejarlo en el historial de la nueva. */
    copiaDe: z.string().max(40).optional(),
    /**
     * D6: los anticipos que descuenta esta orden (cualquier tipo menos anticipo). Sin este campo no se tocan los que ya
     * tenía; con una lista vacía se sueltan todos. Si la orden se vuelve anticipo, se sueltan solos.
     */
    anticipoIds: z.array(z.string()).max(30).optional(),
  }),
  outputSchema: z.object({ success: z.boolean(), id: z.string() }),
  execute: async ({ input, context }) => {
    const level = context.user!.purchaseLevel ?? 'Creador';
    const { id, lineItems, deletedLineItemIds, orderType, copiaDe, anticipoIds, ...rest } = input;
    const fields = { ...rest, ...(orderType !== undefined ? { tipoDeOc: orderType } : {}) };
    const userName = [context.user!.firstName, context.user!.lastName].filter(Boolean).join(' ') || context.user!.email;

    let poId: string;
    // D6: el tipo y el proveedor con los que queda la orden, para revisar sus anticipos antes de guardar nada.
    let tipoFinal: string | null | undefined = orderType;
    async function revisarSusAnticipos(o: { id?: string; tipo?: string | null; proveedor?: string | null }) {
      tipoFinal = o.tipo;
      if (!anticipoIds?.length) return;
      const motivo = await revisarAnticipos(pool, {
        persona: personaParaVer(context.user as unknown as Record<string, unknown>), anticipoIds, ordenId: o.id, tipo: o.tipo, supplierName: o.proveedor,
      });
      if (motivo) throw new ZiteError({ code: 'BAD_REQUEST', message: motivo });
    }

    if (id) {
      // Editing existing PO — validate permissions
      const po = await PurchaseOrders.findOne({ id, fields: ['status', 'createdBy', 'poNumber', 'supplierName', 'tipoDeOc'] });
      if (!po) throw new ZiteError({ code: 'NOT_FOUND', message: 'Orden de compra no encontrada' });
      await revisarSusAnticipos({ id, tipo: orderType ?? po.tipoDeOc, proveedor: rest.supplierName ?? po.supplierName });

      if (po.status !== 'Borrador') {
        if (level !== 'Socios') {
          throw new ZiteError({ code: 'FORBIDDEN', message: 'Solo se pueden editar OCs en estatus Borrador' });
        }
      } else {
        // Status is Borrador: creator can edit, Aprobador/Finanzas/Socios can also edit
        const isCreator = po.createdBy === context.user!.email;
        if (!isCreator && (level === 'Creador' || level === 'Visor')) {
          throw new ZiteError({ code: 'FORBIDDEN', message: 'Solo puedes editar tus propias órdenes de compra' });
        }
      }

      await PurchaseOrders.update({ id, record: fields });
      poId = id;

      await PoAuditLog.create({
        record: {
          timestamp: new Date().toISOString(),
          purchaseOrder: id,
          action: 'Editada',
          userEmail: context.user!.email,
          userName,
          poNumber: String(po.poNumber ?? ''),
        },
      });
    } else {
      // Creating new PO — Visor cannot create
      if (level === 'Visor') {
        throw new ZiteError({ code: 'FORBIDDEN', message: 'No tienes permisos para crear órdenes de compra' });
      }
      const categoryPrefixes: Record<string, string> = {
        'Reclutamiento e Incentivos': 'RI',
        'Logística': 'LG',
        'Moderaciones': 'MD',
        'Management': 'MG',
        'Otros': 'TR',
      };
      const prefix = rest.category ? (categoryPrefixes[rest.category] ?? 'OC') : 'OC';
      await revisarSusAnticipos({ tipo: orderType, proveedor: rest.supplierName });

      // El número sale del mayor que ya existe de este prefijo, preguntándole a la base (no de una lista de las primeras
      // 4,000 ODC) y sin tope: ver serverUtils/poNumbering.ts. Escoger el número y guardar la ODC van en una sola
      // transacción con un candado por prefijo: dos personas que crean una ODC del mismo tipo al mismo tiempo esperan su
      // turno en vez de leer el mismo último número y repetirlo.
      const client = await pool.connect();
      let poNumber: string;
      let record: Record<string, any>;
      try {
        await client.query('begin');
        await client.query('select pg_advisory_xact_lock(hashtext($1))', [`odc-numero:${prefix}`]);
        const { rows } = await client.query('select po_number, origen from purchase_orders where po_number ~ $1', [patronSqlNumeroOdc(prefix)]);
        poNumber = siguienteNumeroOdc(prefix, rows.map((r: { po_number: string; origen: string | null }) => ({ poNumber: String(r.po_number), origen: r.origen })));
        record = await PurchaseOrders.create({
          record: { ...fields, poNumber, createdBy: context.user!.email, status: 'Borrador', origen: 'Sistema' },
        }, client);
        await client.query('commit');
      } catch (e) {
        try { await client.query('rollback'); } catch { /* la conexión ya murió */ }
        throw e;
      } finally {
        client.release();
      }
      poId = record.id;

      await PoAuditLog.create({
        record: {
          timestamp: new Date().toISOString(),
          purchaseOrder: poId,
          action: 'Creada',
          userEmail: context.user!.email,
          userName,
          poNumber,
          ...(copiaDe?.trim() ? { comments: `Se hizo copiando la ODC ${copiaDe.trim()}.` } : {}),
        },
      });
    }

    // D6: los anticipos que descuenta. Una orden que se vuelve anticipo suelta los que tenía.
    if (anticipoIds !== undefined || (id && tipoFinal === 'Anticipo')) {
      const ok = await ligarAnticipos(pool, { ordenId: poId, tipo: tipoFinal, anticipoIds: anticipoIds ?? [] });
      if (!ok) throw new ZiteError({ code: 'CONFLICT', message: 'La orden se guardó, pero uno de esos anticipos se acaba de ligar a otra orden. Ábrela y vuelve a elegir.' });
    }

    if (deletedLineItemIds && deletedLineItemIds.length > 0) {
      for (const itemId of deletedLineItemIds) {
        await PoLineItems.delete({ id: itemId });
      }
    }

    if (lineItems && lineItems.length > 0) {
      const toCreate = lineItems.filter(i => !i.id).map(({ id: _id, ...item }) => ({ ...item, poId }));
      const toUpdate = lineItems.filter(i => !!i.id);
      if (toCreate.length > 0) await PoLineItems.bulkCreate({ records: toCreate });
      for (const item of toUpdate) {
        const { id: itemId, ...itemFields } = item;
        await PoLineItems.update({ id: itemId!, record: { ...itemFields, poId } });
      }
    }

    try { await publishEvent('purchases:global', 'po.changed', { id: poId, action: id ? 'updated' : 'created', senderEmail: context.user!.email, timestamp: new Date().toISOString() }); } catch { /* silent */ }
    return { success: true, id: poId };
  },
});
