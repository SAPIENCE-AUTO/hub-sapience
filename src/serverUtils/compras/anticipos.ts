// Anticipos que se descuentan, del lado del servidor (D6, dic 2026): qué anticipos se pueden descontar en una orden,
// revisarlos, ligarlos y lo que se muestra en la ventana de cada ODC. El anticipo guarda en qué orden se descuenta
// (`purchase_orders.descuenta_en`). Regla pura en src/lib/compras/anticipo.ts.
import { comoVeLaOdc } from './lista';
import { saldoDeOdc, type SaldoOdc } from '../../lib/compras/saldoOdc';
import { motivoNoSeLiga, puedeDescontarAnticipos } from '../../lib/compras/anticipo';

interface Bd { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null; affectedRows?: number }> }
interface Persona { nivel: string; areas: string[]; correo: string }

export function personaParaVer(usuario: Record<string, unknown>): Persona {
  return {
    nivel: String(usuario.purchaseLevel ?? 'Creador'),
    areas: Array.isArray(usuario.costCenters) ? (usuario.costCenters as string[]) : [],
    correo: String(usuario.email ?? '').trim().toLowerCase(),
  };
}

const num = (v: unknown) => (v == null ? null : Number(v));

// Para reconocer un anticipo: su descripción o, si no tiene, sus líneas (en 2026 el 57 % de los anticipos no tiene
// descripción, pero todos tienen líneas). Con el concepto, la fecha y el monto se distinguen 219 de los 220 casos de un
// proveedor con varios anticipos en el mismo proyecto (revisado en producción el 25-dic-2026).
const CONCEPTO = (t: string) => `left(coalesce(nullif(trim(${t}.service_description), ''),
  (select string_agg(trim(l.description), ', ' order by l.created_at) from po_line_items l
    where l.po_id = ${t}.id::text and coalesce(trim(l.description), '') <> '')), 140)`;

// El nombre del proyecto de la ODC (por su código).
const PROYECTO = (t: string) => `(select nullif(trim(p.full_name), '') from projects p
  where lower(trim(p.project_code)) = lower(trim(${t}.project_code)) and coalesce(trim(p.full_name), '') <> '' limit 1)`;

// Un anticipo está libre si no se descuenta en ninguna orden, si se descuenta en ESTA, o si la orden donde se descontaba
// ya no existe (se fue a la papelera) o está cancelada. `orden` es el parámetro con el id de la orden ('' si es nueva).
const LIBRE = (orden: string) => `(a.descuenta_en is null or a.descuenta_en::text = ${orden}
  or not exists (select 1 from purchase_orders d where d.id = a.descuenta_en and coalesce(d.status, '') <> 'Cancelada'))`;

/** El saldo de varias ODC a la vez (lo que se debe, pagado y falta; ver saldoOdc.ts). */
export async function saldosDe(db: Bd, ids: string[]): Promise<Map<string, SaldoOdc>> {
  const out = new Map<string, SaldoOdc>();
  if (ids.length === 0) return out;
  const [{ rows: odcs }, { rows: fac }, { rows: pag }] = await Promise.all([
    db.query(`select id::text as id, total_amount from purchase_orders where id::text = any($1::text[])`, [ids]),
    db.query(`select po_id, status, amount, subtotal, iva_amount, retencion_isr, retencion_iva from supplier_invoices where po_id = any($1::text[])`, [ids]),
    db.query(`select po_id, status, amount from payments where type = 'Pago a proveedor' and po_id = any($1::text[])`, [ids]),
  ]);
  for (const o of odcs) {
    out.set(o.id, saldoDeOdc({
      totalOdc: num(o.total_amount),
      facturas: fac.filter((f) => f.po_id === o.id).map((f) => ({ status: f.status, amount: num(f.amount), subtotal: num(f.subtotal), ivaAmount: num(f.iva_amount), retencionIsr: num(f.retencion_isr), retencionIva: num(f.retencion_iva) })),
      pagos: pag.filter((p) => p.po_id === o.id).map((p) => ({ status: p.status, amount: num(p.amount) })),
    }));
  }
  return out;
}

export interface AnticipoCandidato {
  id: string;
  poNumber: string;
  projectCode?: string;
  total: number;
  moneda: string;
  status?: string;
  seDebe: number;
  pagado: number;
  falta: number;
  /** Ya se descuenta en la orden que se está editando. */
  ligado: boolean;
  /** Para reconocerlo: el nombre de su proyecto, su descripción o sus líneas, y su fecha (AAAA-MM-DD). */
  proyectoNombre?: string;
  concepto?: string;
  fecha?: string;
}

/**
 * Anticipos de ese proveedor que se pueden descontar en la orden: no cancelados, que la persona ve y libres. Primero los
 * que ya descuenta, luego los del mismo proyecto y luego los más nuevos.
 */
export async function anticiposParaOrden(
  db: Bd,
  o: { persona: Persona; supplierName: string; projectCode?: string; ordenId?: string },
): Promise<AnticipoCandidato[]> {
  const { rows } = await db.query(
    `select a.id::text as id, a.po_number, a.project_code, a.total_amount, a.currency, a.status, a.created_by, a.category,
            (a.descuenta_en is not null and a.descuenta_en::text = $3) as ligado,
            ${CONCEPTO('a')} as concepto, to_char(a.issue_date, 'YYYY-MM-DD') as fecha, ${PROYECTO('a')} as proyecto_nombre
       from purchase_orders a
      where a.tipo_de_oc = 'Anticipo' and coalesce(a.status, '') <> 'Cancelada'
        and lower(trim(a.supplier_name)) = lower(trim($1))
        and a.id::text <> $3
        and ${LIBRE('$3')}
      order by ligado desc, (coalesce(a.project_code, '') = coalesce($2, '')) desc, a.created_at desc
      limit 80`,
    [o.supplierName, o.projectCode ?? '', o.ordenId ?? ''],
  );
  const vistos = rows.filter((r) => r.ligado || comoVeLaOdc(o.persona, { createdBy: r.created_by, category: r.category }) !== 'no');
  const lista = [...vistos.filter((r) => r.ligado), ...vistos.filter((r) => !r.ligado).slice(0, 20)];
  const saldos = await saldosDe(db, lista.map((r) => r.id));
  return lista.map((r) => {
    const s = saldos.get(r.id);
    const total = Number(r.total_amount ?? 0);
    return {
      id: r.id,
      poNumber: String(r.po_number ?? ''),
      projectCode: r.project_code ?? undefined,
      total,
      moneda: r.currency || 'MXN',
      status: r.status ?? undefined,
      seDebe: s?.seDebe ?? total,
      pagado: s?.pagado ?? 0,
      falta: s?.falta ?? total,
      ligado: !!r.ligado,
      proyectoNombre: r.proyecto_nombre ?? undefined,
      concepto: r.concepto ?? undefined,
      fecha: r.fecha ?? undefined,
    };
  });
}

/** Revisa los anticipos elegidos para una orden. Devuelve por qué no se puede (null si todos se pueden). */
export async function revisarAnticipos(
  db: Bd,
  o: { persona: Persona; anticipoIds: string[]; ordenId?: string; tipo?: string | null; supplierName?: string | null },
): Promise<string | null> {
  const ids = [...new Set(o.anticipoIds)];
  if (ids.length === 0) return null;
  if (!puedeDescontarAnticipos(o.tipo)) return 'Una ODC de anticipo no descuenta otros anticipos.';
  if (o.ordenId && ids.includes(o.ordenId)) return 'Una orden no se descuenta a sí misma.';
  const { rows } = await db.query(
    `select a.id::text as id, a.po_number, a.tipo_de_oc, a.status, a.supplier_name, a.created_by, a.category,
            case when ${LIBRE('$2')} then null else (select d.po_number from purchase_orders d where d.id = a.descuenta_en) end as otra
       from purchase_orders a where a.id::text = any($1::text[])`,
    [ids, o.ordenId ?? ''],
  );
  for (const id of ids) {
    const a = rows.find((r) => r.id === id);
    if (a && comoVeLaOdc(o.persona, { createdBy: a.created_by, category: a.category }) === 'no') return 'No tienes acceso a uno de esos anticipos.';
    const motivo = motivoNoSeLiga(
      { existe: !!a, poNumber: a?.po_number, tipo: a?.tipo_de_oc, status: a?.status, supplierName: a?.supplier_name },
      { supplierName: o.supplierName },
      a?.otra != null ? String(a.otra) : null,
    );
    if (motivo) return motivo;
  }
  return null;
}

/**
 * Deja la orden descontando exactamente esos anticipos (ya revisados con revisarAnticipos): suelta los que ya no van y
 * liga los nuevos. Si la orden es un anticipo, suelta todos. Devuelve false si alguien ligó uno de ellos a otra orden
 * en el mismo momento.
 */
export async function ligarAnticipos(db: Bd, o: { ordenId: string; tipo?: string | null; anticipoIds: string[] }): Promise<boolean> {
  const ids = puedeDescontarAnticipos(o.tipo) ? [...new Set(o.anticipoIds)] : [];
  await db.query(`update purchase_orders set descuenta_en = null where descuenta_en::text = $1 and not (id::text = any($2::text[]))`, [o.ordenId, ids]);
  if (ids.length === 0) return true;
  const r = await db.query(
    `update purchase_orders a set descuenta_en = $1::uuid where a.id::text = any($2::text[]) and ${LIBRE('$1')}`, [o.ordenId, ids]);
  return (r.rowCount ?? r.affectedRows ?? ids.length) === ids.length;
}

export interface OdcLigada {
  id: string;
  poNumber: string;
  tipo?: string;
  status?: string;
  total: number;
  moneda: string;
  saldo: SaldoOdc;
  concepto?: string;
  fecha?: string;
}

/** Lo que se ve en la ventana de una ODC: los anticipos que descuenta, o (si es un anticipo) la orden donde se descuenta. */
export async function ligadasDeOdc(db: Bd, poId: string): Promise<{ anticipos?: OdcLigada[]; descuentaEn?: OdcLigada }> {
  const { rows: [yo] } = await db.query(`select tipo_de_oc, descuenta_en::text as descuenta_en from purchase_orders where id::text = $1`, [poId]);
  if (!yo) return {};
  const campos = `id::text as id, po_number, tipo_de_oc, status, total_amount, currency,
    ${CONCEPTO('purchase_orders')} as concepto, to_char(issue_date, 'YYYY-MM-DD') as fecha`;
  const filas = yo.tipo_de_oc === 'Anticipo'
    ? (yo.descuenta_en
      ? (await db.query(`select ${campos} from purchase_orders where id::text = $1 and coalesce(status, '') <> 'Cancelada'`, [yo.descuenta_en])).rows
      : [])
    : (await db.query(`select ${campos} from purchase_orders where descuenta_en::text = $1 and coalesce(status, '') <> 'Cancelada' order by created_at`, [poId])).rows;
  if (filas.length === 0) return {};
  const saldos = await saldosDe(db, filas.map((f) => f.id));
  const ligadas: OdcLigada[] = filas.map((f) => ({
    id: f.id,
    poNumber: String(f.po_number ?? ''),
    tipo: f.tipo_de_oc ?? undefined,
    status: f.status ?? undefined,
    total: Number(f.total_amount ?? 0),
    moneda: f.currency || 'MXN',
    saldo: saldos.get(f.id)!,
    concepto: f.concepto ?? undefined,
    fecha: f.fecha ?? undefined,
  }));
  return yo.tipo_de_oc === 'Anticipo' ? { descuentaEn: ligadas[0] } : { anticipos: ligadas };
}
