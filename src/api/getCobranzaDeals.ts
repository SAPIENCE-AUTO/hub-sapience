import { z } from 'zod';
import { createEndpoint, pool } from '../../server/compat';
import { APROBADOS_DESDE } from '../lib/cobranza/porDeal';
import { exigirAccesoCobranza } from '../serverUtils/cobranza/facturas';
import { bolsasPorDeal } from '../serverUtils/bolsas/servicio';

const DealOut = z.object({
  id: z.string(),
  name: z.string().optional(),
  client: z.string().optional(),
  clientId: z.string().optional(),
  currency: z.string(),
  /** Precio al cliente, sin IVA. */
  price: z.number().optional(),
  phase: z.string().optional(),
  approvalDate: z.string().optional(),
  projects: z.array(z.object({ projectCode: z.string(), status: z.string().optional(), endDate: z.string().optional() })),
  /** Si es un proyecto que se paga con una bolsa de dinero, el nombre de la bolsa: no lleva factura propia, así que nunca «falta facturarlo». */
  pagadoConBolsa: z.string().optional(),
});

export default createEndpoint({
  authenticated: true,
  description: `Los deals que se facturan en Cobranza, con precio y proyectos: los ganados desde ${APROBADOS_DESDE} y cualquiera que ya tenga facturas; con \`dealId\` o \`projectCode\` solo ese deal; con \`todos\` cualquier deal, sin importar fase ni fecha (para pasarle una factura) — restringido a Owner o Finanzas`,
  inputSchema: z.object({
    dealId: z.string().optional(),
    /** El deal del proyecto: el asignado y, si no, el vinculado. */
    projectCode: z.string().optional(),
    /** Todos los deals (cualquier fase y fecha): para elegir a cuál pasar una factura. Si viene `dealId` o `projectCode`, manda ese. */
    todos: z.boolean().optional(),
  }),
  outputSchema: z.object({
    deals: z.array(DealOut),
    /** Las empresas operadoras que pueden emitir facturas. */
    billingEntities: z.array(z.object({ id: z.string(), name: z.string() })),
    /** Desde cuándo cuentan los deals ganados que aún no tienen facturas. */
    desde: z.string(),
  }),
  execute: async ({ input, context }) => {
    exigirAccesoCobranza(context, 'No tienes permisos para ver Cobranza');

    const params: unknown[] = [];
    let donde: string;
    if (input.dealId) {
      params.push(input.dealId);
      donde = `d.id = $1`;
    } else if (input.projectCode) {
      params.push(input.projectCode.trim());
      donde = `d.id = (select coalesce(p.deal_asignado_id, p.deal_vinculado_id) from projects p where trim(p.project_code) = $1 limit 1)`;
    } else if (input.todos) {
      donde = `true`;
    } else {
      params.push(APROBADOS_DESDE);
      donde = `((d.phase = 'Ganado' and d.approval_date >= $1::date)
                or exists (select 1 from collection_processes c where c.deal_id = d.id and c.cancelled_at is null))`;
    }

    const [dealsRes, empresasRes, bolsas] = await Promise.all([
      pool.query(
        `select d.id, d.deal_name, d.client, d.client_id, split_part(coalesce(nullif(trim(d.currency), ''), 'MXN'), ' ', 1) as currency,
                d.client_price, d.phase, d.approval_date,
                exists (select 1 from collection_processes c where c.deal_id = d.id and c.cancelled_at is null) as tiene_facturas,
                coalesce((select json_agg(json_build_object('projectCode', trim(p.project_code), 'status', p.status, 'endDate', p.end_date) order by p.project_code)
                          from projects p where p.deal_vinculado_id = d.id or p.deal_asignado_id = d.id), '[]'::json) as projects
         from deals d
         where ${donde}
         order by lower(coalesce(d.deal_name, ''))`,
        params,
      ),
      pool.query(`select id, company_name from billing_entities where company_name is not null order by company_name`),
      bolsasPorDeal('getCobranzaDeals'),
    ]);
    const pagadoConBolsa = (id: string) => {
      const b = bolsas?.get(id);
      return b?.bolsaRol === 'usa' ? b.bolsaNombre : undefined;
    };
    // En la lista general, un proyecto que se paga con una bolsa y no tiene facturas no es algo por facturar: no entra. Si se pide ese deal
    // en particular (su pestaña de Facturación o la de Cobranza de su proyecto), sí viene, marcado, para decir de qué bolsa se pagó.
    const enLista = (r: Record<string, any>) => {
      if (input.dealId || input.projectCode || input.todos) return true;
      return !(pagadoConBolsa(r.id) && !r.tiene_facturas);
    };

    return {
      deals: dealsRes.rows.filter(enLista).map((r: Record<string, any>) => ({
        id: r.id as string,
        name: (r.deal_name ?? undefined) as string | undefined,
        client: (r.client ?? undefined) as string | undefined,
        clientId: (r.client_id ?? undefined) as string | undefined,
        currency: r.currency as string,
        price: r.client_price == null ? undefined : Number(r.client_price),
        phase: (r.phase ?? undefined) as string | undefined,
        approvalDate: r.approval_date ? String(r.approval_date).split('T')[0] : undefined,
        projects: ((r.projects ?? []) as { projectCode: string; status?: string | null; endDate?: string | null }[]).map(p => ({
          projectCode: p.projectCode,
          status: p.status ?? undefined,
          endDate: p.endDate ?? undefined,
        })),
        ...(pagadoConBolsa(r.id) ? { pagadoConBolsa: pagadoConBolsa(r.id) } : {}),
      })),
      billingEntities: empresasRes.rows.map((e: Record<string, any>) => ({ id: e.id as string, name: e.company_name as string })),
      desde: APROBADOS_DESDE,
    };
  },
});
