// Sincronización de Cobranza con Alegra: lee Alegra y la base, arma el plan (src/lib/cobranza/alegra.ts) y lo aplica. Ver docs/cobranza.md, «Alegra».
// La usan el botón «Traer de Alegra» (syncCobranzaAlegra), la lectura de cada mañana (server/cobranzaAlegraProgramada.ts) y el script
// server/scripts/sincronizar-cobranza-alegra.ts (con --simular dice qué haría sin escribir nada).
//
// Reglas de la escritura:
//   - Cada cambio va en su propia transacción, con su línea en la bitácora de la factura: si uno falla, los demás siguen y el error cuenta en el resumen.
//   - Nunca se pisa un dato que ya tenía la factura; nunca se borra nada (anular = cancelar, que se puede reactivar).
//   - Dos lecturas a la vez no se cruzan: la segunda ve que hay otra corriendo y no hace nada (candado de la base, pg_try_advisory_lock).
//   - En Alegra solo se lee.
import { ZiteError, pool } from '../../../../server/compat';
import { fasesQueAplican } from '../../../lib/clientes/fases';
import {
  accionesDe, diasEntreFechas, fechaCorta, fechaDeCobro, normalizarFacturaAlegra, planearAlegra, textoDelResumen, RFC_GENERICOS,
  type AccionRevision, type Candidato, type EstadoAlegra, type FacturaAlegra, type MotivoRevision, type PendienteAlegra, type PlanAlegra,
  type ResumenSincronizacion,
} from '../../../lib/cobranza/alegra';
import { AlegraError, crearClienteAlegra, hayLlavesDeAlegra, TEXTO_SIN_LLAVES, type ClienteAlegra } from './cliente';

/** Quién mueve las cosas, como queda en la bitácora de cada factura. */
export interface Quien {
  email: string | null;
  nombre: string;
}

export const QUIEN_AUTOMATICA: Quien = { email: null, nombre: 'Sincronización de facturas de AGC (cada mañana)' };
export const QUIEN_SCRIPT: Quien = { email: null, nombre: 'Sincronización de facturas de AGC (script)' };

export type Origen = 'boton' | 'automatica' | 'script';

export interface ResultadoSincronizacion {
  resumen: ResumenSincronizacion;
  texto: string;
  /** Ya había otra lectura corriendo: esta no hizo nada. */
  ocupado?: boolean;
  /** Con `simular`: lo que se haría, sin haber escrito nada. */
  plan?: PlanAlegra;
  /** Facturas que no se pudieron aplicar, con su folio y el porqué (se reintentan la siguiente vez). */
  fallas: { folio: string; error: string }[];
}

/** Lo que guarda cada pendiente de «Para revisar» (cobranza_alegra_revisiones.datos). */
export interface DatosRevision {
  factura: FacturaAlegra;
  detalle: string;
  candidatos: Candidato[];
  /** El cliente se conoce por el RFC (catálogo de clientes). */
  clienteConocido: boolean;
  /** Si Alegra ya la tiene pagada: la fecha del pago. */
  fechaCobro?: string | null;
  /** La empresa operadora de la cuenta de Alegra (la que emite la factura). */
  empresaId?: string | null;
}

const CANDADO = 7_404_212_612;
type Q = (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>;

/** Si el error es porque faltan las tablas de esta sincronización (falta correr server/scripts/add-cobranza-alegra.ts). */
export function faltaTablaDeAlegra(e: unknown): boolean {
  const m = String((e as Error)?.message ?? '');
  return (e as { code?: string })?.code === '42P01' && /cobranza_alegra_/.test(m) || /relation "cobranza_alegra_\w+" does not exist/.test(m);
}

export const TEXTO_FALTA_TABLA = 'Falta preparar la base para sincronizar las facturas de AGC (server/scripts/add-cobranza-alegra.ts).';

/** La fecha de hoy en México (YYYY-MM-DD). */
export const hoyEnMexico = (ahora = new Date()) => ahora.toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });

async function enTransaccion<T>(fn: (q: Q) => Promise<T>): Promise<T> {
  const cn = await pool.connect();
  try {
    await cn.query('begin');
    const r = await fn((sql, params) => cn.query(sql, params as any[]));
    await cn.query('commit');
    return r;
  } catch (e) {
    await cn.query('rollback').catch(() => {});
    throw e;
  } finally {
    cn.release();
  }
}

const num = (v: unknown): number | undefined => (v === null || v === undefined || v === '' ? undefined : Number(v));
const txt = (v: unknown): string | undefined => (v === null || v === undefined || v === '' ? undefined : String(v));

async function bitacora(q: Q, procesoId: string, accion: string, quien: Quien, comentario: string, projectCode?: string | null) {
  await q(
    `insert into collection_audit_log (collection_process_id, action, user_email, user_name, comments, project_code) values ($1, $2, $3, $4, $5, $6)`,
    [procesoId, accion, quien.email, quien.nombre, comentario, projectCode ?? null],
  );
}

// ── Leer la base ────────────────────────────────────────────────────────────

async function leerBase() {
  const [procesos, deals, entidades, empresas, revisadas] = await Promise.all([
    pool.query(`select id, deal_id, invoice_number, cfdi_uuid, billing_entity_id, currency, subtotal, deal_subtotal, collection_amount, phase, status,
                       paid_at::text as paid_at, cancelled_at::text as cancelled_at, client_po, project_code, scheduled_payment_date::text as scheduled_payment_date,
                       invoice_created_at::text as invoice_created_at
                from collection_processes`),
    pool.query(`select id, deal_name, client, client_id, currency, client_price, phase, approval_date::text as approval_date from deals`),
    pool.query(`select e.id, upper(e.rfc) as rfc, e.client_id, c.name as cliente
                from client_entities e left join clients c on c.id = e.client_id
                where e.rfc is not null and e.rfc <> '' and e.deactivated_at is null`),
    pool.query(`select id, upper(rfc) as rfc from billing_entities where rfc is not null and rfc <> ''`),
    // Sin la tabla (antes de correr el script de la base) el simulacro igual funciona: nada se ha revisado todavía.
    pool.query(`select alegra_id from cobranza_alegra_revisiones where estado in ('resuelta', 'ignorada')`)
      .catch((e: unknown) => { if (faltaTablaDeAlegra(e)) return { rows: [] as any[] }; throw e; }),
  ]);
  return {
    procesos: procesos.rows.map((r: any) => ({
      id: r.id as string,
      dealId: txt(r.deal_id),
      folio: r.invoice_number as string | null,
      uuid: r.cfdi_uuid as string | null,
      empresaId: r.billing_entity_id as string | null,
      currency: txt(r.currency),
      subtotal: num(r.subtotal),
      dealSubtotal: num(r.deal_subtotal),
      collectionAmount: num(r.collection_amount),
      phase: txt(r.phase),
      status: txt(r.status),
      paidAt: txt(r.paid_at),
      cancelledAt: txt(r.cancelled_at),
      clientPo: r.client_po as string | null,
      projectCode: txt(r.project_code),
      scheduledPaymentDate: txt(r.scheduled_payment_date),
      invoiceCreatedAt: txt(r.invoice_created_at),
    })),
    deals: deals.rows.map((r: any) => ({
      id: r.id as string,
      nombre: r.deal_name as string | null,
      cliente: r.client as string | null,
      clientId: r.client_id as string | null,
      moneda: r.currency as string | null,
      precio: num(r.client_price) ?? null,
      fase: r.phase as string | null,
      aprobado: r.approval_date ? String(r.approval_date).slice(0, 10) : null,
    })),
    entidades: entidades.rows.map((r: any) => ({ id: r.id as string, rfc: r.rfc as string, clientId: r.client_id as string | null, clienteNombre: r.cliente as string | null })),
    empresas: empresas.rows as { id: string; rfc: string }[],
    revisadas: revisadas.rows.map((r: any) => r.alegra_id as string),
  };
}

// ── Escribir ────────────────────────────────────────────────────────────────

interface DealParaCrear { id: string; deal_name: string | null; client: string | null; client_id: string | null; currency: string | null; client_price: unknown }

/** Agrega a Cobranza una factura de Alegra, colgada de un deal. Devuelve el id, o el de la que ya estaba con ese folio fiscal. */
async function crearDesdeAlegra(q: Q, op: {
  factura: FacturaAlegra;
  dealId: string;
  empresaId: string | null;
  fechaCobro: string | null;
  quien: Quien;
  comentario: string;
  projectCode?: string | null;
  /** Deal en otra moneda que la factura: su valor sin IVA en la del deal (lo confirma la persona). */
  valorEnDeal?: number;
  /** Si el RFC no está en el catálogo, agregar la razón social al cliente del deal (cuando una persona eligió el deal). */
  agregarRazonSocial?: boolean;
}): Promise<{ id: string; yaEstaba: boolean; razonSocialNueva?: string }> {
  const f = op.factura;
  if (f.uuid) {
    const ya = (await q(`select id from collection_processes where lower(cfdi_uuid) = lower($1) limit 1`, [f.uuid])).rows[0];
    if (ya) return { id: ya.id, yaEstaba: true };
  }
  const choca = (await q(
    `select id from collection_processes where lower(trim(invoice_number)) = lower(trim($1)) and cancelled_at is null and billing_entity_id is not distinct from $2::uuid limit 1`,
    [f.folio, op.empresaId],
  )).rows[0];
  if (choca) throw new ZiteError({ code: 'BAD_REQUEST', message: `Ya hay una factura vigente ${f.folio} en Cobranza` });

  const deal = (await q(`select id, deal_name, client, client_id, currency, client_price from deals where id = $1`, [op.dealId])).rows[0] as DealParaCrear | undefined;
  if (!deal) throw new ZiteError({ code: 'NOT_FOUND', message: 'Ese deal ya no existe' });
  const monedaDeal = (deal.currency ?? 'MXN').trim().split(/\s+/)[0].toUpperCase() || 'MXN';
  const otraMoneda = monedaDeal !== f.moneda;
  const valorEnDeal = otraMoneda && op.valorEnDeal && op.valorEnDeal > 0 ? Math.round(op.valorEnDeal * 100) / 100 : null;
  if (otraMoneda && valorEnDeal === null) throw new ZiteError({ code: 'BAD_REQUEST', message: `La factura es en ${f.moneda} y el deal ${deal.deal_name ?? ''} en ${monedaDeal}: falta su valor en ${monedaDeal}` });

  // La razón social sale del RFC (si es del cliente del deal); con ella, los días de crédito y los pasos de cobro de ese cliente.
  const rfc = f.rfc && !RFC_GENERICOS.includes(f.rfc) ? f.rfc : null;
  let entidad = rfc
    ? (await q(
        `select id, client_id, legal_name, credit_days, requires_proforma, requires_portal, requires_gr from client_entities
         where upper(rfc) = $1 and deactivated_at is null order by (client_id is not distinct from $2::uuid) desc limit 1`,
        [rfc, deal.client_id],
      )).rows[0]
    : undefined;
  if (entidad && deal.client_id && entidad.client_id && entidad.client_id !== deal.client_id) entidad = undefined;
  let razonSocialNueva: string | undefined;
  if (!entidad && rfc && op.agregarRazonSocial && deal.client_id) {
    const ya = (await q(`select id from client_entities where client_id = $1 and upper(rfc) = $2 limit 1`, [deal.client_id, rfc])).rows[0];
    if (!ya) {
      entidad = (await q(
        `insert into client_entities (client_id, legal_name, rfc) values ($1, $2, $3)
         returning id, client_id, legal_name, credit_days, requires_proforma, requires_portal, requires_gr`,
        [deal.client_id, f.clienteNombre || rfc, rfc],
      )).rows[0];
      razonSocialNueva = f.clienteNombre || rfc;
    }
  }

  // Días de crédito: los de la razón social; si no, los que trae la factura en Alegra (vencimiento − fecha).
  const plazoAlegra = f.vence && f.fecha ? diasEntreFechas(f.fecha, f.vence) : null;
  const creditDays: number | null = entidad?.credit_days ?? (plazoAlegra !== null && plazoAlegra >= 0 ? plazoAlegra : null);
  const programada = creditDays !== null ? sumarDias(f.fecha, creditDays) : f.vence;
  const cobrada = !!op.fechaCobro;

  const id = (await q(
    `insert into collection_processes
       (deal_id, project_code, client, client_id, client_entity_id, billing_entity_id, applicable_phases, currency, quoted_amount, subtotal, collection_amount,
        client_po, cfdi_uuid, phase, status, invoice_number, invoice_created_at, scheduled_payment_date, paid_at, credit_days, deal_subtotal)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, ($17::date)::timestamp at time zone 'UTC', $18::date, $19::date, $20, $21)
     returning id`,
    [
      deal.id, op.projectCode ?? null, deal.client, deal.client_id ?? entidad?.client_id ?? null, entidad?.id ?? null, op.empresaId,
      entidad ? JSON.stringify(fasesQueAplican({ requiresProforma: entidad.requires_proforma, requiresPortal: entidad.requires_portal, requiresGr: entidad.requires_gr })) : null,
      f.moneda, otraMoneda ? null : (num(deal.client_price) ?? null), f.subtotal, f.total, f.oc, f.uuid,
      cobrada ? 'Pagada' : 'Factura creada', cobrada ? 'Pagado' : 'Al día', f.folio, f.fecha, programada, op.fechaCobro, creditDays, valorEnDeal,
    ],
  )).rows[0].id as string;
  const extra = [razonSocialNueva ? `razón social ${razonSocialNueva} agregada al catálogo` : '', cobrada ? `ya pagada en la facturación de AGC el ${fechaCorta(op.fechaCobro)}` : ''].filter(Boolean).join('; ');
  await bitacora(q, id, 'Creado', op.quien, `${op.comentario}${extra ? ` (${extra})` : ''}`, op.projectCode);
  return { id, yaEstaba: false, razonSocialNueva };
}

function sumarDias(iso: string, dias: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

const porQue: Record<string, string> = {
  nombre: 'el nombre del deal viene en la descripción',
  oc: 'su OC ya está en otra factura de ese deal',
  monto: 'es justo lo que le faltaba por facturar a ese deal',
};

async function marcarCobrada(procesoId: string, fecha: string, quien: Quien): Promise<boolean> {
  return enTransaccion(async (q) => {
    const antes = (await q(`select phase, project_code from collection_processes where id = $1 and cancelled_at is null and paid_at is null and status is distinct from 'Pagado' for update`, [procesoId])).rows[0];
    if (!antes) return false;
    await q(`update collection_processes set phase = 'Pagada', status = 'Pagado', paid_at = $2::date, updated_at = now() where id = $1`, [procesoId, fecha]);
    await bitacora(q, procesoId, 'Marcado como pagado', quien, `${antes.phase ?? '(sin fase)'} → Pagada · según la facturación de AGC, pagada el ${fechaCorta(fecha)}`, antes.project_code);
    return true;
  });
}

async function cancelar(q: Q, procesoId: string, quien: Quien, comentario: string): Promise<boolean> {
  const antes = (await q(`select project_code from collection_processes where id = $1 and cancelled_at is null for update`, [procesoId])).rows[0];
  if (!antes) return false;
  await q(`update collection_processes set cancelled_at = now(), updated_at = now() where id = $1`, [procesoId]);
  await bitacora(q, procesoId, 'Cancelada', quien, comentario, antes.project_code);
  return true;
}

// ── La sincronización ───────────────────────────────────────────────────────

export async function sincronizarConAlegra(op: { origen: Origen; quien?: Quien; simular?: boolean; cliente?: ClienteAlegra; hoy?: string }): Promise<ResultadoSincronizacion> {
  if (!op.cliente && !hayLlavesDeAlegra()) throw new ZiteError({ code: 'BAD_REQUEST', message: TEXTO_SIN_LLAVES });
  const quien = op.quien ?? (op.origen === 'automatica' ? QUIEN_AUTOMATICA : QUIEN_SCRIPT);
  const resumen: ResumenSincronizacion = { nuevas: 0, cobradas: 0, anuladas: 0, completadas: 0, revisar: 0, delGrupo: 0, errores: 0 };
  const fallas: { folio: string; error: string }[] = [];

  const candado = await pool.connect();
  let corridaId: string | null = null;
  try {
    const ok = (await candado.query(`select pg_try_advisory_lock($1::bigint) as ok`, [CANDADO])).rows[0]?.ok;
    if (!ok) return { resumen, texto: 'Ya se están sincronizando las facturas de AGC; espera un momento.', ocupado: true, fallas };
    try {
      if (!op.simular) {
        try {
          corridaId = (await pool.query(`insert into cobranza_alegra_corridas (origen, quien) values ($1, $2) returning id`, [op.origen, quien.nombre])).rows[0].id;
        } catch (e) {
          if (faltaTablaDeAlegra(e)) throw new ZiteError({ code: 'BAD_REQUEST', message: TEXTO_FALTA_TABLA });
          throw e;
        }
      }
      const alegra = op.cliente ?? crearClienteAlegra();
      const [empresa, crudas, base] = await Promise.all([alegra.empresa(), alegra.facturas(), leerBase()]);
      const empresaId = (empresa.rfc && base.empresas.find((x) => x.rfc === empresa.rfc)?.id) ?? null;
      const hoy = op.hoy ?? hoyEnMexico();
      const plan = planearAlegra({
        facturas: crudas.map(normalizarFacturaAlegra),
        procesos: base.procesos,
        deals: base.deals,
        entidades: base.entidades,
        rfcsDelGrupo: base.empresas.map((x) => x.rfc),
        empresaId,
        yaRevisadas: base.revisadas,
        hoy,
      });

      // La fecha del pago de lo que Alegra ya tiene pagado (una consulta por factura). Sin pago registrado → a revisar.
      const fechas = new Map<string, string | null>();
      const necesitan = [
        ...plan.cobradas.map((c) => c.factura),
        ...plan.nuevas.filter((n) => n.factura.estado === 'cobrada').map((n) => n.factura),
        ...plan.revisar.filter((r) => r.factura.estado === 'cobrada' && r.motivo !== 'anulada_cobrada').map((r) => r.factura),
      ];
      for (const f of necesitan) if (!fechas.has(f.id)) fechas.set(f.id, fechaDeCobro(await alegra.factura(f.id)));
      const revisadas = new Set(base.revisadas);
      plan.cobradas = plan.cobradas.filter((c) => {
        if (fechas.get(c.factura.id)) return true;
        if (!revisadas.has(c.factura.id)) {
          plan.revisar.push({ factura: c.factura, motivo: 'cerrada_sin_pago', procesoId: c.procesoId, candidatos: [], detalle: 'La facturación de AGC la da por pagada, pero no trae el pago (puede ser una nota de crédito).' });
        }
        return false;
      });
      plan.nuevas = plan.nuevas.filter((n) => {
        if (n.factura.estado !== 'cobrada' || fechas.get(n.factura.id)) return true;
        plan.revisar.push({ factura: n.factura, motivo: 'cerrada_sin_pago', candidatos: [], detalle: 'La facturación de AGC la da por pagada, pero no trae el pago (puede ser una nota de crédito).' });
        return false;
      });

      if (op.simular) {
        const r: ResumenSincronizacion = {
          nuevas: plan.nuevas.length, cobradas: plan.cobradas.length, anuladas: plan.anuladas.length, completadas: plan.completar.length,
          revisar: plan.revisar.length, delGrupo: plan.delGrupo.length, errores: 0,
        };
        return { resumen: r, texto: textoDelResumen(r), plan, fallas };
      }

      const fallo = (folio: string, e: unknown) => {
        resumen.errores++;
        const error = e instanceof ZiteError || e instanceof AlegraError ? e.message : 'Error al guardar';
        fallas.push({ folio, error });
        console.error(`[cobranza] Alegra: no se pudo aplicar ${folio}:`, (e as Error)?.message);
      };

      // 1. Anuladas (y su reemplazo, en la misma transacción).
      for (const a of plan.anuladas) {
        try {
          const nueva = a.reemplazo ? plan.nuevas.find((n) => n.factura.id === a.reemplazo!.id) : undefined;
          await enTransaccion(async (q) => {
            if (await cancelar(q, a.procesoId, quien, `Anulada en la facturación de AGC${a.reemplazo ? `; la reemplaza ${a.reemplazo.folio}` : ''}`)) resumen.anuladas++;
            if (nueva) {
              const r = await crearDesdeAlegra(q, {
                factura: nueva.factura, dealId: nueva.dealId, empresaId, fechaCobro: fechas.get(nueva.factura.id) ?? null, quien, projectCode: nueva.projectCode,
                comentario: `Factura ${nueva.factura.folio} traída de la facturación de AGC — ${nueva.dealNombre}; reemplaza a ${a.factura.folio}, anulada en la facturación de AGC`,
              });
              if (!r.yaEstaba) resumen.nuevas++;
            }
          });
        } catch (e) { fallo(a.factura.folio, e); }
      }
      // 2. Nuevas.
      for (const n of plan.nuevas.filter((x) => x.por !== 'reemplazo')) {
        try {
          await enTransaccion(async (q) => {
            const r = await crearDesdeAlegra(q, {
              factura: n.factura, dealId: n.dealId, empresaId, fechaCobro: fechas.get(n.factura.id) ?? null, quien,
              comentario: `Factura ${n.factura.folio} traída de la facturación de AGC — ${n.dealNombre} (${porQue[n.por] ?? ''})`,
            });
            if (!r.yaEstaba) resumen.nuevas++;
          });
        } catch (e) { fallo(n.factura.folio, e); }
      }
      // 3. Cobradas.
      for (const c of plan.cobradas) {
        try { if (await marcarCobrada(c.procesoId, fechas.get(c.factura.id)!, quien)) resumen.cobradas++; } catch (e) { fallo(c.factura.folio, e); }
      }
      // 4. Datos que faltaban (folio fiscal y OC; nunca se pisa lo que ya tenía).
      for (const c of plan.completar) {
        try {
          await enTransaccion(async (q) => {
            const p = (await q(`select cfdi_uuid, client_po, project_code from collection_processes where id = $1 for update`, [c.procesoId])).rows[0];
            if (!p) return;
            const puestos: string[] = [];
            if (c.campos.cfdiUuid && !(p.cfdi_uuid ?? '').trim()) {
              const otra = (await q(`select id from collection_processes where lower(cfdi_uuid) = lower($1) and id <> $2 limit 1`, [c.campos.cfdiUuid, c.procesoId])).rows[0];
              if (!otra) { await q(`update collection_processes set cfdi_uuid = $2, updated_at = now() where id = $1`, [c.procesoId, c.campos.cfdiUuid]); puestos.push('folio fiscal'); }
            }
            if (c.campos.clientPo && !(p.client_po ?? '').trim()) {
              await q(`update collection_processes set client_po = $2, updated_at = now() where id = $1`, [c.procesoId, c.campos.clientPo]);
              puestos.push(`OC ${c.campos.clientPo}`);
            }
            if (puestos.length) {
              await bitacora(q, c.procesoId, 'Editado', quien, `Completado desde la facturación de AGC: ${puestos.join(' y ')}`, p.project_code);
              resumen.completadas++;
            }
          });
        } catch (e) { fallo(c.factura.folio, e); }
      }
      // 5. «Para revisar»: se guarda lo nuevo, se actualiza lo pendiente y se cierra lo que ya no hace falta.
      const conocido = new Set(base.entidades.map((x) => x.rfc));
      for (const r of plan.revisar) {
        const datos: DatosRevision = {
          factura: r.factura, detalle: r.detalle, candidatos: r.candidatos,
          clienteConocido: !!r.factura.rfc && conocido.has(r.factura.rfc) && !RFC_GENERICOS.includes(r.factura.rfc),
          fechaCobro: fechas.get(r.factura.id) ?? null,
          empresaId,
        };
        await pool.query(
          `insert into cobranza_alegra_revisiones (alegra_id, folio, motivo, datos, collection_process_id) values ($1, $2, $3, $4::jsonb, $5)
           on conflict (alegra_id) do update set folio = excluded.folio, motivo = excluded.motivo, datos = excluded.datos,
             collection_process_id = excluded.collection_process_id, estado = 'pendiente', resuelta_por = null, resuelta_at = null, updated_at = now()
           where cobranza_alegra_revisiones.estado in ('pendiente', 'cerrada')`,
          [r.factura.id, r.factura.folio, r.motivo, JSON.stringify(datos), r.procesoId ?? null],
        );
      }
      // Lo que ya no hace falta revisar (se registró a mano, se timbró, se anuló…) se cierra solo; si vuelve a hacer falta, se reabre.
      // Solo lo que decidió una persona («resuelta» o «ignorada») deja de salir para siempre.
      await pool.query(
        `update cobranza_alegra_revisiones set estado = 'cerrada', resuelta_at = now(), updated_at = now()
         where estado = 'pendiente' and not (alegra_id = any($1::text[]))`,
        [plan.revisar.map((r) => r.factura.id)],
      );
      resumen.revisar = plan.revisar.length;
      resumen.delGrupo = plan.delGrupo.length;

      const texto = textoDelResumen(resumen);
      await pool.query(`update cobranza_alegra_corridas set fin = now(), resumen = $2::jsonb, error = $3 where id = $1`, [corridaId, JSON.stringify({ ...resumen, fallas }), null]);
      return { resumen, texto, fallas };
    } catch (e) {
      if (corridaId) {
        const error = e instanceof AlegraError || e instanceof ZiteError ? e.message : 'Error interno al sincronizar las facturas de AGC';
        await pool.query(`update cobranza_alegra_corridas set fin = now(), error = $2 where id = $1`, [corridaId, error]).catch(() => {});
      }
      if (e instanceof AlegraError) throw new ZiteError({ code: 'BAD_REQUEST', message: e.message });
      throw e;
    } finally {
      await candado.query(`select pg_advisory_unlock($1::bigint)`, [CANDADO]).catch(() => {});
    }
  } finally {
    candado.release();
  }
}

// ── Lo que ve la pantalla ───────────────────────────────────────────────────

export async function estadoDeAlegra(): Promise<EstadoAlegra> {
  const conectado = hayLlavesDeAlegra();
  try {
    const [ultima, buena, corriendo, pendientes] = await Promise.all([
      pool.query(`select inicio, fin, origen, quien, resumen, error from cobranza_alegra_corridas where fin is not null order by inicio desc limit 1`),
      pool.query(`select fin from cobranza_alegra_corridas where fin is not null and error is null order by inicio desc limit 1`),
      pool.query(`select 1 from cobranza_alegra_corridas where fin is null and inicio > now() - interval '10 minutes' limit 1`),
      pool.query(`select alegra_id, folio, motivo, datos, collection_process_id from cobranza_alegra_revisiones where estado = 'pendiente'`),
    ]);
    const u = ultima.rows[0];
    const resumenDe = (v: any): ResumenSincronizacion | null => (v && typeof v === 'object' ? v : typeof v === 'string' ? JSON.parse(v) : null);
    const lista: PendienteAlegra[] = pendientes.rows.map((r: any) => {
      const d: DatosRevision = typeof r.datos === 'string' ? JSON.parse(r.datos) : r.datos;
      return {
        alegraId: r.alegra_id, folio: r.folio ?? d.factura.folio, motivo: r.motivo, detalle: d.detalle, fecha: d.factura.fecha,
        clienteNombre: d.factura.clienteNombre, subtotal: d.factura.subtotal, total: d.factura.total, moneda: d.factura.moneda, tipoDeCambio: d.factura.tipoDeCambio ?? null,
        descripcion: d.factura.descripcion, oc: d.factura.oc, candidatos: d.candidatos ?? [], clienteConocido: !!d.clienteConocido,
        procesoId: r.collection_process_id ?? null, fechaCobro: d.fechaCobro ?? null,
      };
    }).sort((a: PendienteAlegra, b: PendienteAlegra) => b.fecha.localeCompare(a.fecha) || a.folio.localeCompare(b.folio));
    const res = u ? resumenDe(u.resumen) : null;
    return {
      conectado,
      faltaTabla: false,
      corriendo: corriendo.rows.length > 0,
      ultima: u ? { inicio: u.inicio, fin: u.fin, origen: u.origen, quien: u.quien, resumen: res, texto: res && !u.error ? textoDelResumen(res) : null, error: u.error } : null,
      ultimaBuena: buena.rows[0]?.fin ?? null,
      pendientes: lista,
    };
  } catch (e) {
    if (faltaTablaDeAlegra(e)) return { conectado, faltaTabla: true, corriendo: false, ultima: null, ultimaBuena: null, pendientes: [] };
    throw e;
  }
}

// ── Resolver un pendiente ───────────────────────────────────────────────────


export async function resolverRevisionAlegra(input: { alegraId: string; accion: AccionRevision; dealId?: string; valorEnDeal?: number }, quien: Quien): Promise<{ texto: string; collectionProcessId?: string }> {
  try {
    return await enTransaccion(async (q) => {
      const fila = (await q(`select alegra_id, folio, motivo, datos, estado, collection_process_id from cobranza_alegra_revisiones where alegra_id = $1 for update`, [input.alegraId])).rows[0];
      if (!fila) throw new ZiteError({ code: 'NOT_FOUND', message: 'Esa factura ya no está por revisar' });
      if (fila.estado !== 'pendiente') throw new ZiteError({ code: 'BAD_REQUEST', message: 'Esa factura ya se revisó' });
      const motivo = fila.motivo as MotivoRevision;
      const d: DatosRevision = typeof fila.datos === 'string' ? JSON.parse(fila.datos) : fila.datos;
      const f = d.factura;
      if (!accionesDe(motivo, !!fila.collection_process_id).includes(input.accion)) {
        throw new ZiteError({ code: 'BAD_REQUEST', message: motivo === 'moneda' ? 'Cobranza todavía no suma euros: márcala como «No va en Cobranza».' : 'Esa acción no aplica a esta factura' });
      }
      const cerrar = async (estado: 'resuelta' | 'ignorada', procesoId?: string | null) => {
        await q(
          `update cobranza_alegra_revisiones set estado = $2, resuelta_por = $3, resuelta_at = now(), updated_at = now(), collection_process_id = coalesce($4::uuid, collection_process_id) where alegra_id = $1`,
          [input.alegraId, estado, quien.nombre, procesoId ?? null],
        );
      };

      if (input.accion === 'ignorar') {
        await cerrar('ignorada');
        return { texto: `${f.folio} no va en Cobranza; ya no volverá a salir aquí.` };
      }
      if (input.accion === 'dejar') {
        await cerrar('resuelta');
        return { texto: `${f.folio} se queda como está.` };
      }
      if (input.accion === 'cancelar') {
        if (!fila.collection_process_id) throw new ZiteError({ code: 'BAD_REQUEST', message: 'No encontré la factura de Cobranza' });
        await cancelar(q, fila.collection_process_id, quien, 'Anulada en la facturación de AGC (revisada en «Por revisar»)');
        await cerrar('resuelta');
        return { texto: `${f.folio} quedó cancelada en Cobranza.` };
      }
      // asignar
      if (!input.dealId) throw new ZiteError({ code: 'BAD_REQUEST', message: 'Falta elegir el deal' });
      const r = await crearDesdeAlegra(q, {
        factura: f, dealId: input.dealId, valorEnDeal: input.valorEnDeal, empresaId: d.empresaId ?? null, fechaCobro: d.fechaCobro ?? null, quien, agregarRazonSocial: true,
        comentario: `Factura ${f.folio} traída de la facturación de AGC; el deal lo eligió ${quien.nombre}`,
      });
      await cerrar('resuelta', r.id);
      const deal = (await q(`select deal_name from deals where id = $1`, [input.dealId])).rows[0];
      return {
        texto: r.yaEstaba
          ? `${f.folio} ya estaba en Cobranza.`
          : `${f.folio} quedó en el deal ${deal?.deal_name ?? ''}${r.razonSocialNueva ? `; su razón social se agregó al catálogo del cliente` : ''}.`,
        collectionProcessId: r.id,
      };
    });
  } catch (e) {
    if (faltaTablaDeAlegra(e)) throw new ZiteError({ code: 'BAD_REQUEST', message: TEXTO_FALTA_TABLA });
    throw e;
  }
}

export { accionesDe };
