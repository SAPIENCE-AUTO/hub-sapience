// La papelera de las órdenes de compra (E8 del documento «Órdenes de compra: cambios propuestos»; Sergio, 24-dic-2026:
// «Vamos con papelera y etapa 3» y, con la propuesta, «Sí»).
//
// Borrar una ODC la guarda completa en odc_papelera: la orden tal cual, sus líneas, y qué renglones de la bitácora y qué
// adjuntos eran suyos (esas dos tablas apuntan a la ODC con «on delete set null», así que al borrarla se quedan sin dueño).
// Después la quita de las tablas vivas. Regresarla la vuelve a poner igual, con el mismo id, y le devuelve su bitácora y sus
// adjuntos. Si mientras tanto otra ODC tomó su número, regresa con el siguiente número libre de su serie.
//
// Qué se puede borrar no cambia (src/lib/compras/odcReglas.ts, motivoNoSePuedeBorrar): nada con factura, con pago o ya
// mandado al proveedor; eso se cancela. Nada se borra solo de la papelera.
// La tabla la creó server/scripts/add-odc-aprobaciones.ts (corrido en producción el 2026-12-24).
import { patronSqlNumeroOdc, siguienteNumeroOdc } from '../poNumbering';
import { tieneLibertadTotal } from '../../lib/compras/topes';

export interface Bd { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }> }
export interface Quien { email: string; nombre: string }

/** Quién ve toda la papelera y regresa cualquier ODC: Socios, Finanzas y quien tiene libertad total. Los demás, lo que ellos borraron. */
export function veTodaLaPapelera(nivel: unknown, email?: string | null): boolean {
  return nivel === 'Socios' || nivel === 'Finanzas' || tieneLibertadTotal(email);
}

/** Guarda la ODC completa en la papelera y la quita de las tablas vivas. Va dentro de una transacción. */
export async function mandarAPapelera(db: Bd, poId: string, quien: Quien): Promise<{ papeleraId: string; poNumber: string }> {
  const { rows: [po] } = await db.query(
    `select row_to_json(o)::jsonb as datos, o.po_number from purchase_orders o where o.id = $1 for update`, [poId]);
  if (!po) throw new Error('No se encontró la ODC.');
  // Primero el renglón «Eliminada» de la bitácora, para que regrese con lo demás.
  await db.query(
    `insert into po_audit_logs ("timestamp", purchase_order_id, action, user_email, user_name, comments, po_number)
     values (now(), $1, 'Eliminada', $2, $3, 'Se mandó a la papelera', $4)`,
    [poId, quien.email, quien.nombre, po.po_number]);
  const { rows: [l] } = await db.query(
    `select coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) as lineas from po_line_items x where x.po_id = $1`, [poId]);
  const { rows: [b] } = await db.query(
    `select coalesce(jsonb_agg(id), '[]'::jsonb) as ids from po_audit_logs where purchase_order_id = $1`, [poId]);
  const { rows: [a] } = await db.query(
    `select coalesce(jsonb_agg(id), '[]'::jsonb) as ids from po_attachments where purchase_order_id = $1`, [poId]);
  const datos = { ...po.datos, _bitacora: b.ids, _adjuntos: a.ids };
  const { rows: [p] } = await db.query(
    `insert into odc_papelera (po_id, po_number, datos, lineas, borrada_por) values ($1, $2, $3::jsonb, $4::jsonb, $5) returning id`,
    [poId, po.po_number, JSON.stringify(datos), JSON.stringify(l.lineas), quien.email]);
  await db.query(`delete from po_line_items where po_id = $1`, [poId]);
  await db.query(`delete from purchase_orders where id = $1`, [poId]);
  return { papeleraId: p.id, poNumber: String(po.po_number ?? '') };
}

export interface EnPapelera {
  id: string;
  poId: string;
  poNumber: string;
  supplierName?: string;
  projectCode?: string;
  category?: string;
  serviceDescription?: string;
  totalAmount?: number;
  currency?: string;
  /** Cómo estaba cuando se borró. */
  status?: string;
  borradaPor: string;
  borradaPorNombre?: string;
  borradaEn: string;
}

/** Lo que está en la papelera y esta persona puede ver, lo más reciente primero. */
export async function listarPapelera(db: Bd, quien: { email: string; todo: boolean }): Promise<EnPapelera[]> {
  const { rows } = await db.query(
    `select p.id, p.po_id, p.po_number, p.borrada_por, p.borrada_en,
            p.datos->>'supplier_name' as supplier_name, p.datos->>'project_code' as project_code,
            p.datos->>'category' as category, p.datos->>'service_description' as service_description,
            (p.datos->>'total_amount')::numeric as total_amount, p.datos->>'currency' as currency, p.datos->>'status' as status,
            (select trim(concat_ws(' ', u.first_name, u.last_name)) from users u where lower(u.email) = lower(p.borrada_por) limit 1) as nombre
       from odc_papelera p
      where p.restaurada_en is null and ($1::boolean or lower(p.borrada_por) = lower($2))
      order by p.borrada_en desc
      limit 300`,
    [quien.todo, quien.email]);
  return rows.map((r) => ({
    id: String(r.id),
    poId: String(r.po_id ?? ''),
    poNumber: String(r.po_number ?? ''),
    supplierName: r.supplier_name ?? undefined,
    projectCode: r.project_code ?? undefined,
    category: r.category ?? undefined,
    serviceDescription: r.service_description ?? undefined,
    totalAmount: r.total_amount == null ? undefined : Number(r.total_amount),
    currency: r.currency ?? undefined,
    status: r.status ?? undefined,
    borradaPor: String(r.borrada_por ?? ''),
    borradaPorNombre: r.nombre || undefined,
    borradaEn: new Date(r.borrada_en).toISOString(),
  }));
}

/** Cuántas hay en la papelera para esta persona (0 si la tabla no existe todavía). */
export async function contarPapelera(db: Bd, quien: { email: string; todo: boolean }): Promise<number> {
  try {
    const { rows: [r] } = await db.query(
      `select count(*)::int as n from odc_papelera where restaurada_en is null and ($1::boolean or lower(borrada_por) = lower($2))`,
      [quien.todo, quien.email]);
    return Number(r?.n ?? 0);
  } catch {
    return 0;
  }
}

/** Quién borró una ODC que sigue en la papelera (null si ya no está), para revisar el permiso antes de regresarla. */
export async function quienLaBorro(db: Bd, papeleraId: string): Promise<string | null> {
  const { rows: [r] } = await db.query(`select borrada_por from odc_papelera where id = $1 and restaurada_en is null`, [papeleraId]);
  return r ? String(r.borrada_por ?? '') : null;
}

/** Regresa la ODC a las tablas vivas, igual que estaba. Va dentro de una transacción. */
export async function regresarDePapelera(db: Bd, papeleraId: string, quien: Quien): Promise<{ poId: string; poNumber: string; numeroAnterior: string | null }> {
  const { rows: [p] } = await db.query(`select * from odc_papelera where id = $1 and restaurada_en is null for update`, [papeleraId]);
  if (!p) throw new Error('Esa ODC ya no está en la papelera.');
  const { _bitacora, _adjuntos, ...datos } = (p.datos ?? {}) as Record<string, unknown> & { _bitacora?: string[]; _adjuntos?: string[] };
  const { rows: ya } = await db.query(`select 1 from purchase_orders where id = $1`, [p.po_id]);
  if (ya.length) throw new Error('Esa ODC ya está de vuelta en la lista.');

  // Si otra ODC tomó su número mientras estaba en la papelera, regresa con el siguiente libre (mismo candado que savePurchaseOrder).
  let numero = String(datos.po_number ?? '');
  let numeroAnterior: string | null = null;
  const prefijo = /^([A-Z]+)-/.exec(numero)?.[1];
  if (prefijo) {
    await db.query('select pg_advisory_xact_lock(hashtext($1))', [`odc-numero:${prefijo}`]);
    const { rows: ocupado } = await db.query(`select 1 from purchase_orders where po_number = $1 limit 1`, [numero]);
    if (ocupado.length) {
      const { rows } = await db.query('select po_number, origen from purchase_orders where po_number ~ $1', [patronSqlNumeroOdc(prefijo)]);
      numeroAnterior = numero;
      numero = siguienteNumeroOdc(prefijo, rows.map((r: { po_number: string; origen: string | null }) => ({ poNumber: String(r.po_number), origen: r.origen })));
    }
  }
  const fila = { ...datos, po_number: numero, updated_at: new Date().toISOString() };
  await db.query(`insert into purchase_orders select * from jsonb_populate_record(null::purchase_orders, $1::jsonb)`, [JSON.stringify(fila)]);
  if (Array.isArray(p.lineas) && p.lineas.length) {
    await db.query(`insert into po_line_items select * from jsonb_populate_recordset(null::po_line_items, $1::jsonb)`, [JSON.stringify(p.lineas)]);
  }
  if (_bitacora?.length) {
    await db.query(`update po_audit_logs set purchase_order_id = $1 where id = any($2::uuid[]) and purchase_order_id is null`, [p.po_id, _bitacora]);
  }
  if (_adjuntos?.length) {
    await db.query(`update po_attachments set purchase_order_id = $1 where id = any($2::uuid[]) and purchase_order_id is null`, [p.po_id, _adjuntos]);
  }
  await db.query(
    `insert into po_audit_logs ("timestamp", purchase_order_id, action, user_email, user_name, comments, po_number)
     values (now(), $1, 'Editada', $2, $3, $4, $5)`,
    [p.po_id, quien.email, quien.nombre,
      numeroAnterior
        ? `La regresó de la papelera. Su número ${numeroAnterior} ya lo tenía otra ODC, así que regresó como ${numero}.`
        : 'La regresó de la papelera.',
      numero]);
  await db.query(`update odc_papelera set restaurada_en = now(), updated_at = now() where id = $1`, [papeleraId]);
  return { poId: String(p.po_id), poNumber: numero, numeroAnterior };
}

/** Corre `fn` en una transacción con una conexión propia del pool. */
export async function enTransaccion<T>(pool: { connect: () => Promise<Bd & { release: () => void }> }, fn: (db: Bd) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const r = await fn(client);
    await client.query('commit');
    return r;
  } catch (e) {
    try { await client.query('rollback'); } catch { /* la conexión ya murió */ }
    throw e;
  } finally {
    client.release();
  }
}
