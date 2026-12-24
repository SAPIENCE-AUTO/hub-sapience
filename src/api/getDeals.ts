import { z } from 'zod';
import { createEndpoint, Deals, pool } from '../../server/compat';
import { bolsasPorDeal } from '../serverUtils/bolsas/servicio';

const DealOut = z.object({
  id: z.string(),
  dealName: z.string().optional(),
  phase: z.string().optional(),
  client: z.string().optional(),
  projectType: z.string().optional(),
  tematica: z.string().optional(),
  owner: z.array(z.string()).optional(),
  proposalDate: z.string().optional(),
  approvalDate: z.string().optional(),
  currency: z.string().optional(),
  clientPrice: z.number().optional(),
  taxesPct: z.number().optional(),
  retencionesPct: z.number().optional(),
  quotedCost: z.number().optional(),
  notes: z.string().optional(),
  empresaOperadora: z.string().optional(),
  exchangeRate: z.number().optional(),
  // Fechas y datos de la cotización que usa el tablero comercial (src/lib/tablero).
  fechaDeBrief: z.string().optional(),
  fechaPerdida: z.string().optional(),
  statusPropuesta: z.string().optional(),
  hechaPor: z.string().optional(),
  rowIndex: z.number().optional(),
  // Cuántas cotizaciones tiene el deal y cuántas están marcadas «Incluida» (filtro «Cotización» del CRM,
  // src/lib/comercial/cotizacionDelDeal.ts). Si la consulta falla no se mandan y el filtro no excluye nada.
  cotizaciones: z.number().optional(),
  cotizacionesIncluidas: z.number().optional(),
  // Bolsa de dinero del deal (src/lib/bolsas.ts): 'llena' = una compra del cliente que lleva las facturas; 'usa' = un proyecto que se paga con
  // ella. Si las tablas de bolsas faltan, no se mandan y todo sigue como antes.
  bolsaId: z.string().optional(),
  bolsaNombre: z.string().optional(),
  bolsaRol: z.enum(['llena', 'usa']).optional(),
});

async function conteoDeCotizaciones(): Promise<Map<string, { n: number; incluidas: number }> | null> {
  try {
    const r = await pool.query<{ deal_id: string; n: number; incluidas: number }>(
      `select deal_id::text as deal_id, count(*)::int as n, (count(*) filter (where included))::int as incluidas
         from cotizaciones where deal_id is not null group by deal_id`,
    );
    return new Map(r.rows.map(x => [x.deal_id, { n: x.n, incluidas: x.incluidas }]));
  } catch (err) {
    console.error('getDeals: no se pudieron contar las cotizaciones por deal; la lista sale sin ese dato.', err);
    return null;
  }
}

export default createEndpoint({
  authenticated: true,
  description: 'Get all deals',
  inputSchema: z.object({}),
  outputSchema: z.object({ deals: z.array(DealOut) }),
  execute: async () => {
    // limit + sorts explícitos por el mismo motivo que ya se corrigió en
    // getSupplierInvoices.ts/getProjects.ts: sin sorts, findAll no manda
    // ORDER BY (ver model.ts) y Postgres puede recortar cualquier subconjunto
    // una vez que la tabla supera el límite — hoy Deals tiene ~431 filas
    // (bien debajo del default de 1000), así que todavía no muerde, pero es
    // el mismo patrón exacto que sí causó un bug real en Facturas de
    // proveedor esta sesión. Se corrige preventivamente antes de que Deals
    // crezca lo suficiente para que sí importe.
    const [result, conteo, bolsas] = await Promise.all([
      Deals.findAll({ limit: 10_000, sorts: [{ field: 'createdAt', direction: 'desc' }] }),
      conteoDeCotizaciones(),
      bolsasPorDeal('getDeals'),
    ]);
    return {
      deals: result.records.map((d, i) => ({
        rowIndex: i,
        id: d.id,
        dealName: d.dealName,
        phase: d.phase,
        client: d.client,
        projectType: d.projectType,
        tematica: d.tematica,
        owner: Array.isArray(d.owner) ? d.owner : d.owner ? [d.owner] : undefined,
        proposalDate: d.proposalDate,
        approvalDate: d.approvalDate,
        currency: d.currency,
        clientPrice: d.clientPrice,
        taxesPct: d.taxesPct,
        retencionesPct: d.retenciones,
        quotedCost: d.quotedCost,
        notes: d.notes,
        empresaOperadora: d.empresaOperadora,
        exchangeRate: d.exchangeRate,
        fechaDeBrief: d.fechaDeBrief,
        fechaPerdida: d.fechaPerdida,
        statusPropuesta: d.statusPropuesta,
        hechaPor: d.hechaPor,
        ...(conteo ? { cotizaciones: conteo.get(d.id)?.n ?? 0, cotizacionesIncluidas: conteo.get(d.id)?.incluidas ?? 0 } : {}),
        ...(bolsas?.get(d.id) ?? {}),
      })),
    };
  },
});
