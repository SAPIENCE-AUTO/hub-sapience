// Reglas compartidas por los endpoints de facturas de Cobranza (registrar, editar, listar): acceso, folio fiscal (UUID del CFDI), folio repetido y proyectos de un deal.
import { ZiteError, pool, type EndpointContext } from '../../../server/compat';

/** Cobranza es de Owner o de nivel de compra Finanzas (el menú, la pantalla y cada endpoint). */
export function exigirAccesoCobranza(context: EndpointContext, mensaje: string): void {
  const role = context.user?.role as string | undefined;
  const level = (context.user?.purchaseLevel as string | undefined) ?? 'Creador';
  if (role !== 'Owner' && level !== 'Finanzas') throw new ZiteError({ code: 'FORBIDDEN', message: mensaje });
}

const UUID_CFDI = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** El folio fiscal como lo escribe el SAT (mayúsculas), o null si no se capturó. Rechaza lo que no tenga forma de UUID. */
export function normalizarFolioFiscal(v?: string | null): string | null {
  const s = (v ?? '').trim();
  if (!s) return null;
  if (!UUID_CFDI.test(s)) throw new ZiteError({ code: 'BAD_REQUEST', message: 'El folio fiscal no tiene el formato de un UUID (8-4-4-4-12 letras y números)' });
  return s.toUpperCase();
}

/** Un folio fiscal identifica UNA factura: no se registra dos veces (aunque la otra esté cancelada). */
export async function exigirFolioFiscalLibre(uuid: string, exceptoId?: string): Promise<void> {
  const { rows } = await pool.query(
    `select id from collection_processes where lower(cfdi_uuid) = lower($1) and ($2::uuid is null or id <> $2::uuid) limit 1`,
    [uuid, exceptoId ?? null],
  );
  if (rows.length > 0) throw new ZiteError({ code: 'BAD_REQUEST', message: 'Ya hay una factura con ese folio fiscal' });
}

/** Un folio no se repite entre las facturas vigentes de la misma empresa operadora (con eso se ataja el doble clic al registrar). */
export async function exigirFolioLibre(folio: string, billingEntityId: string | null, exceptoId?: string): Promise<void> {
  const { rows } = await pool.query(
    `select id from collection_processes
     where lower(trim(invoice_number)) = lower(trim($1)) and cancelled_at is null
       and billing_entity_id is not distinct from $2::uuid
       and ($3::uuid is null or id <> $3::uuid)
     limit 1`,
    [folio, billingEntityId, exceptoId ?? null],
  );
  if (rows.length > 0) throw new ZiteError({ code: 'BAD_REQUEST', message: 'Ya hay una factura vigente con ese folio' });
}

export interface ProyectoDeDeal { projectCode: string; status?: string; endDate?: string }

/** Los proyectos que cuelgan de un deal: los que lo tienen vinculado y los que lo tienen asignado (un deal que se parte en varios proyectos). */
export async function proyectosDeDeal(dealId: string): Promise<ProyectoDeDeal[]> {
  const { rows } = await pool.query(
    `select trim(project_code) as project_code, status, end_date
     from projects where deal_vinculado_id = $1 or deal_asignado_id = $1
     order by project_code`,
    [dealId],
  );
  return rows.map((r: Record<string, any>) => ({
    projectCode: r.project_code as string,
    status: (r.status ?? undefined) as string | undefined,
    endDate: r.end_date ? String(r.end_date).split('T')[0] : undefined,
  }));
}

/** La empresa operadora (la que emite la factura) tiene que existir. */
export async function exigirEmpresaOperadora(id: string): Promise<void> {
  const { rows } = await pool.query(`select id from billing_entities where id = $1`, [id]);
  if (rows.length === 0) throw new ZiteError({ code: 'BAD_REQUEST', message: 'Esa empresa operadora no existe' });
}

/** Un monto de factura: número finito y no negativo, redondeado a centavos. */
export function exigirMonto(valor: number, nombre: string): number {
  if (!Number.isFinite(valor) || valor < 0) throw new ZiteError({ code: 'BAD_REQUEST', message: `${nombre} no es un monto válido` });
  return Math.round(valor * 100) / 100;
}
