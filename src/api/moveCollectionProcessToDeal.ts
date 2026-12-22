import { z } from 'zod';
import { createEndpoint, ZiteError, CollectionProcesses, Deals, pool } from '../../server/compat';
import { planearMovimiento } from '../lib/cobranza/moverDeDeal';
import { resolverCliente } from '../serverUtils/clientes/resolver';
import { exigirAccesoCobranza, proyectosDeDeal } from '../serverUtils/cobranza/facturas';

function firstLinkId(v: unknown): string | undefined {
  if (Array.isArray(v)) return v[0];
  return (v as string | undefined) ?? undefined;
}

export default createEndpoint({
  authenticated: true,
  description: 'Pasa una factura de cobranza a otro deal (sus montos, folio, fechas y avance de cobro no cambian; el cliente, la razón social y la etiqueta de proyecto siguen al deal) — restringido a Owner o Finanzas',
  inputSchema: z.object({
    /** La factura (proceso de cobranza) que se pasa. */
    id: z.string(),
    /** El deal al que pasa. */
    dealId: z.string(),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    dealId: z.string(),
    dealName: z.string().optional(),
    /** Lo que cambió además del deal (etiqueta de proyecto, cliente, razón social, moneda distinta), en frases llanas. */
    avisos: z.array(z.string()),
  }),
  execute: async ({ input, context }) => {
    exigirAccesoCobranza(context, 'No tienes permisos para mover facturas de Cobranza');

    const actual = await CollectionProcesses.findOne({ id: input.id });
    if (!actual) throw new ZiteError({ code: 'NOT_FOUND', message: 'Factura no encontrada' });
    const dealActualId = firstLinkId(actual.deal) ?? null;
    if (dealActualId === input.dealId) throw new ZiteError({ code: 'BAD_REQUEST', message: 'La factura ya está en ese deal' });

    const destino = await Deals.findOne({ id: input.dealId, fields: ['dealName', 'client', 'clientId', 'currency', 'clientPrice'] });
    if (!destino) throw new ZiteError({ code: 'NOT_FOUND', message: 'Deal no encontrado' });

    // Lo que se sabe de cada lado para decidir qué sigue al deal: el cliente (por su id o, si no, por su nombre), la razón social y los proyectos del deal.
    const clienteActual = await resolverCliente({ clientId: firstLinkId(actual.clientId), client: actual.client, projectCode: actual.projectCode });
    const clienteDestino = await resolverCliente({ clientId: firstLinkId(destino.clientId), client: destino.client });
    const razonSocialId = firstLinkId(actual.clientEntityId);
    const razonSocial = razonSocialId
      ? (await pool.query(`select id, legal_name, client_id from client_entities where id = $1`, [razonSocialId])).rows[0] as { id: string; legal_name: string | null; client_id: string | null } | undefined
      : undefined;
    const origen = dealActualId ? await Deals.findOne({ id: dealActualId, fields: ['dealName'] }) : null;
    const proyectosDestino = await proyectosDeDeal(destino.id);

    const plan = planearMovimiento(
      {
        invoiceNumber: actual.invoiceNumber ?? undefined,
        currency: actual.currency ?? undefined,
        dealSubtotal: actual.dealSubtotal ?? undefined,
        projectCode: actual.projectCode ?? undefined,
        dealId: dealActualId ?? undefined,
        dealName: origen?.dealName ?? undefined,
        clientId: clienteActual?.id,
        client: actual.client ?? undefined,
        razonSocial: razonSocial ? { id: razonSocial.id, name: razonSocial.legal_name ?? undefined, clientId: razonSocial.client_id ?? undefined } : undefined,
      },
      { id: destino.id, name: destino.dealName ?? undefined, client: destino.client ?? undefined, clientId: clienteDestino?.id, currency: destino.currency ?? undefined, projects: proyectosDestino },
    );

    // Se escribe solo lo que sigue al deal. Los montos, el folio, el folio fiscal, las fechas, la fase, la moneda y la empresa operadora no se tocan.
    // El precio de referencia (el del deal cuando se registró la factura) pasa a ser el del deal nuevo; si está en otra moneda que la factura, se deja vacío para no mezclar monedas.
    const sets: string[] = ['deal_id = $2', 'quoted_amount = $3'];
    const params: unknown[] = [input.id, destino.id, plan.monedaDistinta ? null : (destino.clientPrice ?? null), dealActualId];
    const poner = (columna: string, valor: unknown) => { params.push(valor); sets.push(`${columna} = $${params.length}`); };
    if (plan.quitaProyecto) poner('project_code', null);
    const clienteDelDeal = destino.client ?? clienteDestino?.name;
    if (plan.cambiaCliente) {
      // El deal es de otro cliente: la factura pasa a ser de él (si el cliente del deal no está en el catálogo, queda sin id).
      poner('client', clienteDelDeal ?? null);
      poner('client_id', clienteDestino?.id ?? null);
    } else {
      // Mismo cliente, o a la factura le faltaba saberlo: se completa lo que no tenía, sin tocar lo que ya trae. Si el deal no tiene cliente, la factura conserva el suyo.
      if (!actual.client?.trim() && clienteDelDeal) poner('client', clienteDelDeal);
      if (!firstLinkId(actual.clientId) && clienteDestino) poner('client_id', clienteDestino.id);
    }
    if (plan.quitaRazonSocial) {
      poner('client_entity_id', null);
      poner('applicable_phases', null);
    }

    const userName = [context.user!.firstName, context.user!.lastName].filter(Boolean).join(' ') || context.user!.email;
    const comentario = [`De «${origen?.dealName ?? 'sin deal'}» a «${destino.dealName ?? 'deal sin nombre'}»`, ...plan.avisos].join('. ');

    // Una sola transacción: o se mueve y queda en la bitácora, o no pasa nada. La condición sobre el deal de origen evita pisar un movimiento que otra persona hizo hace un instante.
    const cn = await pool.connect();
    try {
      await cn.query('begin');
      const res = await cn.query(`update collection_processes set ${sets.join(', ')} where id = $1 and deal_id is not distinct from $4::uuid`, params);
      if ((res.rowCount ?? 0) === 0) throw new ZiteError({ code: 'CONFLICT', message: 'La factura cambió de deal mientras se movía: ábrela otra vez y revisa dónde quedó' });
      await cn.query(
        `insert into collection_audit_log (collection_process_id, action, user_email, user_name, comments, project_code)
         values ($1, 'Movida de deal', $2, $3, $4, $5)`,
        [input.id, context.user!.email, userName, comentario, actual.projectCode ?? null],
      );
      await cn.query('commit');
    } catch (e) {
      await cn.query('rollback').catch(() => {});
      throw e;
    } finally {
      cn.release();
    }

    return { success: true, dealId: destino.id, dealName: destino.dealName ?? undefined, avisos: plan.avisos };
  },
});
