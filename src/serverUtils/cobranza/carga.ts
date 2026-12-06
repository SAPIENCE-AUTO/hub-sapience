// Carga única de las facturas del seguimiento comercial (Excel del 1 de diciembre de 2026, cruzado con Alegra y con el banco) a Cobranza. Recibe un archivo ya armado con las
// respuestas de Sergio aplicadas factura por factura (ver ArchivoCarga; trae folios, montos y clientes reales y NO se guarda en el repositorio) y deja, en este orden:
//   1. las razones sociales seguras (client_entities),
//   2. cada factura como UN proceso de cobranza colgado de su deal (cobradas con su fecha de cobro, por cobrar como «Factura enviada» con su fecha de pago prevista),
//   3. y, solo si se pide, borra los procesos heredados de la época de Zite (con respaldo antes).
//
// Tres pasos separados, como la carga del histórico de pagos de management: `planearCarga` (solo lee: resuelve deals, clientes, empresas operadoras y razones sociales, y dice qué se
// cargaría, qué se salta y qué está mal), `aplicarRazonesSociales` / `aplicarFacturas` / `borrarHeredados` (escriben, cada uno en UNA transacción: si algo falla no se guarda nada de ese
// paso) y `verificarCarga` (vuelve a leer la base y compara con el plan). El que corre todo es server/scripts/cargar-cobranza-seguimiento.ts; sin `--aplicar` no escribe nada.
//
// Se puede volver a correr sin duplicar: una factura que ya está (mismo folio fiscal, o mismo folio y empresa operadora, o la marca [ref] que deja en su bitácora) se salta.
//
// Para DESHACER lo que cargó (solo lo de este script; lo que se haya capturado desde la pantalla no se toca):
//   delete from collection_processes where id in (select collection_process_id from collection_audit_log where user_name = 'Carga del seguimiento comercial (1 dic 2026)' and action = 'Creado');
//   delete from collection_audit_log where user_name = 'Carga del seguimiento comercial (1 dic 2026)';
// Las razones sociales que creó se borran con los ids que deja el archivo de resultado (--resultado) del script.
import { pool } from '../../../server/compat';
import { fasesQueAplican } from '../../lib/clientes/fases';

/** Cómo se anota en la bitácora quién hizo la carga; con eso se reconoce (y se deshace) lo que cargó este script. */
export const QUIEN_CARGA = 'Carga del seguimiento comercial (1 dic 2026)';

export type GrupoCarga = 'cobradas' | 'por-cobrar' | 'A1' | 'deal-indicado' | 'sin-deal' | 'sin-monto' | 'historicas' | 'fuera' | 'espera';
/**
 * Los grupos que se pueden cargar; los demás se saltan a propósito (el archivo dice por qué).
 * `deal-indicado`: facturas que no venían en el Excel y que Sergio mandó a un deal concreto. `historicas`: facturas ya cobradas, anteriores a la lista del Excel, que Sergio
 * mandó cargar en el deal que se les encontró. `espera`: las que se retienen hasta que él decida.
 */
export const GRUPOS_CARGABLES: readonly GrupoCarga[] = ['cobradas', 'por-cobrar', 'A1', 'deal-indicado', 'historicas'];

const MONEDAS = ['MXN', 'USD', 'EUR'];
const UUID_CFDI = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export interface RazonSocialCarga {
  clave: string;
  legalName: string;
  rfc: string;
  taxRegime?: string | null;
  paymentMethod?: string | null;
  paymentForm?: string | null;
  creditDays?: number | null;
  /** Nombre del cliente en el catálogo del Hub (`clients.name`). */
  clienteHub: string;
}
export interface FacturaCarga {
  /** Identificador estable de la factura dentro del archivo (queda en su bitácora como [ref]: así se reconoce lo ya cargado). */
  ref: string;
  grupo: GrupoCarga;
  /** Por qué se salta (para los grupos que no se cargan). */
  motivo?: string;
  dealId: string | null;
  /** Nombre del cliente para cuando el deal no trae cliente (el de la factura); si el deal sí lo trae, manda el del deal. */
  clienteTexto?: string | null;
  operadora: string;
  folio: string | null;
  uuid: string | null;
  moneda: string;
  /** Monto sin IVA. */
  subtotal: number | null;
  /** Monto con IVA. */
  total: number | null;
  oc: string | null;
  /** AAAA-MM-DD */
  fechaFactura: string;
  fechaPrevista: string | null;
  fechaPago: string | null;
  diasCredito: number | null;
  /** `clave` de una razón social del archivo. */
  razonSocial: string | null;
  cobrada: boolean;
  notas: string;
}
export interface ArchivoCarga {
  /**
   * El RFC de cada empresa operadora, por la clave que usan las facturas del archivo en `operadora` (por ejemplo `{ "UNO": "<RFC>" }`): así se encuentra la empresa en `billing_entities`
   * sin depender de su nombre. Van en el archivo y no en el código para que el repositorio no lleve datos reales.
   */
  operadoras?: Record<string, string>;
  razonesSociales: RazonSocialCarga[];
  facturas: FacturaCarga[];
  /** Procesos heredados que se borrarían (solo su id). */
  borrar: Array<{ id: string }>;
}

export interface RazonSocialPlaneada {
  clave: string;
  legalName: string;
  rfc: string;
  clienteId: string | null;
  clienteNombre: string;
  entidadId: string | null;
  accion: 'crear' | 'existe' | 'error';
  motivo?: string;
}
/** Lo que se guarda en `collection_processes` por factura. */
export interface FilaFactura {
  deal_id: string;
  client: string | null;
  client_id: string | null;
  billing_entity_id: string | null;
  currency: string;
  quoted_amount: number | null;
  subtotal: number | null;
  collection_amount: number;
  client_po: string | null;
  cfdi_uuid: string | null;
  phase: 'Pagada' | 'Factura enviada';
  status: 'Pagado' | 'Al día';
  invoice_number: string | null;
  invoice_date: string;
  scheduled_payment_date: string | null;
  paid_at: string | null;
  credit_days: number | null;
  notes: string | null;
}
export interface FacturaPlaneada {
  ref: string;
  grupo: GrupoCarga;
  accion: 'cargar' | 'saltar' | 'error';
  /** Por qué se salta o por qué está mal. */
  motivo?: string;
  folio: string | null;
  dealNombre: string | null;
  clienteNombre: string | null;
  razonSocialClave: string | null;
  /** RFC de la razón social (con el cliente identifica la fila de `client_entities`). */
  rfc: string | null;
  fila?: FilaFactura;
  moneda: string;
  subtotal: number | null;
  total: number | null;
  cobrada: boolean;
}
export interface HeredadoPlaneado {
  id: string;
  accion: 'borrar' | 'saltar' | 'error';
  motivo?: string;
  cliente?: string | null;
  moneda?: string | null;
  monto?: number | null;
  fase?: string | null;
}
export interface PlanCarga {
  razonesSociales: RazonSocialPlaneada[];
  facturas: FacturaPlaneada[];
  heredados: HeredadoPlaneado[];
}

const num = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(v));
const marcaDe = (ref: string) => `[${ref}] `;
const redondear = (n: number) => Math.round(n * 100) / 100;

/** Solo lee: resuelve todo lo que el archivo necesita y dice qué se cargaría, qué se salta y qué está mal. */
export async function planearCarga(archivo: ArchivoCarga): Promise<PlanCarga> {
  const clientes = (await pool.query(`select id, name from clients`)).rows as Array<{ id: string; name: string }>;
  const empresas = (await pool.query(`select id, rfc from billing_entities`)).rows as Array<{ id: string; rfc: string | null }>;
  const entidades = (await pool.query(`select id, client_id, upper(rfc) as rfc from client_entities where rfc is not null`)).rows as Array<{ id: string; client_id: string | null; rfc: string }>;
  const dealIds = [...new Set(archivo.facturas.map(f => f.dealId).filter((x): x is string => !!x))];
  const deals = (await pool.query(
    `select id, deal_name, client, client_id, client_price from deals where id::text in (select jsonb_array_elements_text($1::jsonb))`,
    [JSON.stringify(dealIds)],
  )).rows as Array<{ id: string; deal_name: string | null; client: string | null; client_id: string | null; client_price: number | string | null }>;
  const existentes = (await pool.query(
    `select lower(cfdi_uuid) as uuid, lower(trim(invoice_number)) as folio, billing_entity_id, cancelled_at from collection_processes`,
  )).rows as Array<{ uuid: string | null; folio: string | null; billing_entity_id: string | null; cancelled_at: unknown }>;
  const marcas = (await pool.query(`select comments from collection_audit_log where user_name = $1 and action = 'Creado'`, [QUIEN_CARGA])).rows as Array<{ comments: string | null }>;

  const clientePorNombre = new Map(clientes.map(c => [c.name.trim().toLowerCase(), c]));
  const clientePorId = new Map(clientes.map(c => [c.id, c]));
  const dealPorId = new Map(deals.map(d => [d.id, d]));
  const empresaPorOperadora = new Map<string, string>();
  for (const [op, rfc] of Object.entries(archivo.operadoras ?? {})) {
    const e = empresas.find(x => (x.rfc ?? '').trim().toUpperCase() === rfc.trim().toUpperCase());
    if (e) empresaPorOperadora.set(op, e.id);
  }
  const yaMarcadas = new Set(marcas.map(m => /^\[([^\]]+)\] /.exec(m.comments ?? '')?.[1]).filter((x): x is string => !!x));

  // ── Razones sociales ──
  const razones: RazonSocialPlaneada[] = archivo.razonesSociales.map(r => {
    const base = { clave: r.clave, legalName: r.legalName, rfc: r.rfc.toUpperCase(), clienteNombre: r.clienteHub };
    const cliente = clientePorNombre.get(r.clienteHub.trim().toLowerCase());
    if (!cliente) return { ...base, clienteId: null, entidadId: null, accion: 'error' as const, motivo: `No existe el cliente «${r.clienteHub}» en el catálogo.` };
    if (r.paymentMethod && !['PUE', 'PPD'].includes(r.paymentMethod)) return { ...base, clienteId: cliente.id, entidadId: null, accion: 'error' as const, motivo: 'El método de pago debe ser PUE o PPD.' };
    if (r.creditDays != null && (!Number.isInteger(r.creditDays) || r.creditDays < 0)) return { ...base, clienteId: cliente.id, entidadId: null, accion: 'error' as const, motivo: 'Los días de crédito no son válidos.' };
    const ya = entidades.find(e => e.client_id === cliente.id && e.rfc === base.rfc);
    return { ...base, clienteId: cliente.id, entidadId: ya?.id ?? null, accion: ya ? ('existe' as const) : ('crear' as const) };
  });
  const clavesRepetidas = new Set<string>();
  const vistas = new Set<string>();
  for (const r of razones) {
    const k = `${r.clienteId}|${r.rfc}`;
    if (vistas.has(k)) clavesRepetidas.add(k);
    vistas.add(k);
  }
  for (const r of razones) {
    if (r.accion !== 'error' && clavesRepetidas.has(`${r.clienteId}|${r.rfc}`)) { r.accion = 'error'; r.motivo = 'El archivo trae dos razones sociales con el mismo RFC para ese cliente.'; }
  }
  const razonPorClave = new Map(razones.map(r => [r.clave, r]));

  // ── Facturas ──
  const uuidsDelArchivo = new Map<string, string>();
  const foliosDelArchivo = new Map<string, string>();
  const facturas: FacturaPlaneada[] = archivo.facturas.map(f => {
    const deal = f.dealId ? dealPorId.get(f.dealId) : undefined;
    const rs = f.razonSocial ? razonPorClave.get(f.razonSocial) : undefined;
    const base = {
      ref: f.ref, grupo: f.grupo, folio: f.folio?.trim() || null, dealNombre: deal?.deal_name ?? null, clienteNombre: deal?.client ?? null,
      razonSocialClave: f.razonSocial, rfc: rs?.rfc ?? null, moneda: f.moneda, subtotal: f.subtotal, total: f.total, cobrada: f.cobrada,
    };
    if (!GRUPOS_CARGABLES.includes(f.grupo)) return { ...base, accion: 'saltar' as const, motivo: f.motivo || `Grupo «${f.grupo}»: no se carga.` };
    const err = (motivo: string): FacturaPlaneada => ({ ...base, accion: 'error', motivo });

    if (!f.dealId) return err('Falta el deal: una factura siempre cuelga de un deal.');
    if (!deal) return err('El deal ya no existe en el Hub.');
    if (!MONEDAS.includes(f.moneda)) return err(`Moneda no válida: ${f.moneda}.`);
    if (f.total == null || !(f.total > 0)) return err('El monto con IVA debe ser mayor a cero.');
    if (f.subtotal != null && (f.subtotal < 0 || f.subtotal > f.total + 0.01)) return err('El monto sin IVA no es válido.');
    if (!FECHA.test(f.fechaFactura)) return err('Falta la fecha de la factura.');
    if (f.fechaPrevista && !FECHA.test(f.fechaPrevista)) return err('La fecha de pago prevista no es válida.');
    if (f.cobrada && !(f.fechaPago && FECHA.test(f.fechaPago))) return err('Una factura cobrada necesita su fecha de cobro.');
    if (!f.cobrada && f.fechaPago) return err('Una factura por cobrar no puede traer fecha de cobro.');
    if (f.diasCredito != null && (!Number.isInteger(f.diasCredito) || f.diasCredito < 0)) return err('Los días de crédito no son válidos.');
    const uuid = f.uuid ? f.uuid.trim().toUpperCase() : null;
    if (uuid && !UUID_CFDI.test(uuid)) return err('El folio fiscal no tiene formato de UUID.');
    const empresaId = f.operadora ? empresaPorOperadora.get(f.operadora) : undefined;
    if (f.operadora && !empresaId) return err(`No se encontró la empresa operadora «${f.operadora}» en el Hub (revisa «operadoras» en el archivo de carga).`);
    if (f.razonSocial && !rs) return err(`La razón social «${f.razonSocial}» no viene en el archivo.`);
    if (rs && rs.accion === 'error') return err(`La razón social «${rs.legalName}» tiene un problema: ${rs.motivo}`);

    // El cliente de la factura: el del deal (client_id) o, si el deal no lo trae, el del catálogo por su nombre.
    const cliente = (deal.client_id ? clientePorId.get(deal.client_id) : undefined) ?? (deal.client ? clientePorNombre.get(deal.client.trim().toLowerCase()) : undefined);
    if (rs && cliente && rs.clienteId !== cliente.id) return err(`La razón social «${rs.legalName}» es de otro cliente (${rs.clienteNombre}), no de ${cliente.name}.`);
    if (rs && !cliente) return err('El deal no tiene cliente en el catálogo, y la factura trae razón social.');

    // Repetidos dentro del archivo y contra lo que ya hay en la base.
    if (uuid) {
      const otra = uuidsDelArchivo.get(uuid);
      if (otra) return err(`El folio fiscal está repetido en el archivo (también en ${otra}).`);
      uuidsDelArchivo.set(uuid, f.ref);
    }
    const folio = base.folio?.toLowerCase() ?? null;
    if (folio) {
      const k = `${empresaId ?? ''}|${folio}`;
      const otra = foliosDelArchivo.get(k);
      if (otra) return err(`El folio ${base.folio} está repetido en el archivo para esa empresa operadora (también en ${otra}).`);
      foliosDelArchivo.set(k, f.ref);
    }
    if (yaMarcadas.has(f.ref)) return { ...base, accion: 'saltar', motivo: 'Ya está cargada (marca en su bitácora).' };
    if (uuid) {
      const ex = existentes.find(e => e.uuid === uuid.toLowerCase());
      if (ex) return { ...base, accion: 'saltar', motivo: 'Ya hay una factura con ese folio fiscal.' };
    }
    if (folio) {
      const ex = existentes.find(e => e.folio === folio && !e.cancelled_at && (e.billing_entity_id ?? null) === (empresaId ?? null));
      if (ex) return { ...base, accion: 'saltar', motivo: 'Ya hay una factura vigente con ese folio y esa empresa operadora.' };
    }

    const fila: FilaFactura = {
      deal_id: deal.id,
      client: deal.client ?? (f.clienteTexto?.trim() || null),
      client_id: cliente?.id ?? null,
      billing_entity_id: empresaId ?? null,
      currency: f.moneda,
      quoted_amount: num(deal.client_price),
      subtotal: f.subtotal == null ? null : redondear(f.subtotal),
      collection_amount: redondear(f.total),
      client_po: f.oc?.trim() || null,
      cfdi_uuid: uuid,
      phase: f.cobrada ? 'Pagada' : 'Factura enviada',
      status: f.cobrada ? 'Pagado' : 'Al día',
      invoice_number: base.folio,
      invoice_date: f.fechaFactura,
      scheduled_payment_date: f.fechaPrevista || null,
      paid_at: f.cobrada ? f.fechaPago : null,
      credit_days: f.diasCredito,
      notes: f.notas?.trim() || null,
    };
    return { ...base, accion: 'cargar', fila };
  });

  // ── Procesos heredados que se borrarían ──
  const heredados: HeredadoPlaneado[] = [];
  if (archivo.borrar.length) {
    const ids = archivo.borrar.map(b => b.id);
    const filas = (await pool.query(
      `select c.id, c.client, c.currency, coalesce(c.collection_amount, c.quoted_amount) as monto, c.phase, c.invoice_number, c.cfdi_uuid, c.paid_at, c.cancelled_at,
              (select count(*) from collection_audit_log a where a.collection_process_id = c.id) as bitacora,
              (select count(*) from collection_attachments d where d.collection_process_id = c.id) as adjuntos
       from collection_processes c where c.id::text in (select jsonb_array_elements_text($1::jsonb))`,
      [JSON.stringify(ids)],
    )).rows as Array<Record<string, any>>;
    const porId = new Map(filas.map(r => [r.id as string, r]));
    for (const id of ids) {
      const r = porId.get(id);
      if (!r) { heredados.push({ id, accion: 'saltar', motivo: 'Ya no existe.' }); continue; }
      const base = { id, cliente: r.client as string | null, moneda: r.currency as string | null, monto: num(r.monto), fase: r.phase as string | null };
      const lleno = (v: unknown) => String(v ?? '').trim() !== '';   // los de Zite traen el folio como texto vacío, no como nulo
      if (r.phase !== 'Por iniciar' || lleno(r.invoice_number) || lleno(r.cfdi_uuid) || r.paid_at) heredados.push({ ...base, accion: 'error', motivo: 'Ya trae factura, folio fiscal o pago: no es un proceso vacío.' });
      else if (Number(r.bitacora) > 0 || Number(r.adjuntos) > 0) heredados.push({ ...base, accion: 'error', motivo: 'Tiene historial o documentos: no es un proceso vacío.' });
      else heredados.push({ ...base, accion: 'borrar' });
    }
  }
  return { razonesSociales: razones, facturas, heredados };
}

/** Crea las razones sociales que faltan (una transacción). Devuelve los ids que creó, para poder deshacerlas. */
export async function aplicarRazonesSociales(plan: PlanCarga, archivo: ArchivoCarga): Promise<Array<{ clave: string; id: string }>> {
  const porClave = new Map(archivo.razonesSociales.map(r => [r.clave, r]));
  const creadas: Array<{ clave: string; id: string }> = [];
  const cn = await pool.connect();
  try {
    await cn.query('begin');
    for (const p of plan.razonesSociales) {
      if (p.accion !== 'crear') continue;
      const r = porClave.get(p.clave)!;
      const { rows } = await cn.query(
        `insert into client_entities (client_id, legal_name, rfc, tax_regime, payment_method, payment_form, credit_days, requires_po, requires_portal, requires_gr, requires_proforma)
         values ($1, $2, $3, $4, $5, $6, $7, false, false, false, false) returning id`,
        [p.clienteId, r.legalName.trim(), p.rfc, r.taxRegime || null, r.paymentMethod || null, r.paymentForm || null, r.creditDays ?? null],
      );
      creadas.push({ clave: p.clave, id: (rows[0] as { id: string }).id });
    }
    await cn.query('commit');
    return creadas;
  } catch (e) {
    await cn.query('rollback').catch(() => {});
    throw e;
  } finally {
    cn.release();
  }
}

/** Carga las facturas planeadas de los grupos pedidos (una transacción: si una falla, no se guarda ninguna). Devuelve los ids que creó. */
export async function aplicarFacturas(plan: PlanCarga, grupos: readonly GrupoCarga[]): Promise<Array<{ ref: string; id: string }>> {
  for (const g of grupos) if (!GRUPOS_CARGABLES.includes(g)) throw new Error(`El grupo «${g}» no se puede cargar.`);
  const aCargar = plan.facturas.filter(f => f.accion === 'cargar' && grupos.includes(f.grupo));
  if (plan.facturas.some(f => f.accion === 'error' && grupos.includes(f.grupo))) throw new Error('Hay facturas con problemas en esos grupos: no se carga nada.');
  const creadas: Array<{ ref: string; id: string }> = [];
  const cn = await pool.connect();
  try {
    await cn.query('begin');
    for (const f of aCargar) {
      const fila = f.fila!;
      let entidad: { id: string; requires_proforma: boolean | null; requires_portal: boolean | null; requires_gr: boolean | null } | undefined;
      if (f.razonSocialClave) {
        const { rows } = await cn.query(
          `select id, requires_proforma, requires_portal, requires_gr from client_entities where client_id = $1 and upper(rfc) = $2 and deactivated_at is null`,
          [fila.client_id, f.rfc],
        );
        entidad = rows[0] as typeof entidad;
        if (!entidad) throw new Error(`Falta la razón social de ${f.ref}: carga primero las razones sociales.`);
      }
      const fases = entidad ? JSON.stringify(fasesQueAplican({ requiresProforma: entidad.requires_proforma, requiresPortal: entidad.requires_portal, requiresGr: entidad.requires_gr })) : null;
      const { rows } = await cn.query(
        `insert into collection_processes
           (deal_id, client, client_id, client_entity_id, billing_entity_id, applicable_phases, currency, quoted_amount, subtotal, collection_amount, client_po, cfdi_uuid,
            phase, status, invoice_number, invoice_created_at, scheduled_payment_date, paid_at, credit_days, notes)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, ($16::date)::timestamp at time zone 'UTC', $17::date, $18::date, $19, $20)
         returning id`,
        [fila.deal_id, fila.client, fila.client_id, entidad?.id ?? null, fila.billing_entity_id, fases, fila.currency, fila.quoted_amount, fila.subtotal, fila.collection_amount, fila.client_po,
          fila.cfdi_uuid, fila.phase, fila.status, fila.invoice_number, fila.invoice_date, fila.scheduled_payment_date, fila.paid_at, fila.credit_days, fila.notes],
      );
      const id = (rows[0] as { id: string }).id;
      await cn.query(
        `insert into collection_audit_log (collection_process_id, action, user_email, user_name, comments, project_code) values ($1, 'Creado', null, $2, $3, null)`,
        [id, QUIEN_CARGA, `${marcaDe(f.ref)}Factura ${fila.invoice_number ?? 'sin folio'} cargada del seguimiento comercial del 1 dic 2026 (Excel, Alegra y banco).`],
      );
      creadas.push({ ref: f.ref, id });
    }
    await cn.query('commit');
    return creadas;
  } catch (e) {
    await cn.query('rollback').catch(() => {});
    throw e;
  } finally {
    cn.release();
  }
}

/** Las filas completas de los heredados que se van a borrar, para guardarlas en un archivo ANTES de borrar. */
export async function respaldarHeredados(plan: PlanCarga): Promise<unknown[]> {
  const ids = plan.heredados.filter(h => h.accion === 'borrar').map(h => h.id);
  if (!ids.length) return [];
  const { rows } = await pool.query(`select to_jsonb(c) as fila from collection_processes c where c.id::text in (select jsonb_array_elements_text($1::jsonb)) order by c.created_at`, [JSON.stringify(ids)]);
  return rows.map((r: { fila: unknown }) => r.fila);
}

/** Borra los heredados planeados (una transacción). Vuelve a comprobar en el mismo borrado que sigan vacíos; si no, no borra ninguno. */
export async function borrarHeredados(plan: PlanCarga): Promise<number> {
  if (plan.heredados.some(h => h.accion === 'error')) throw new Error('Hay procesos heredados con problemas: no se borra nada.');
  const ids = plan.heredados.filter(h => h.accion === 'borrar').map(h => h.id);
  if (!ids.length) return 0;
  const cn = await pool.connect();
  try {
    await cn.query('begin');
    const { rows } = await cn.query(
      `delete from collection_processes c
       where c.id::text in (select jsonb_array_elements_text($1::jsonb))
         and c.phase = 'Por iniciar' and coalesce(trim(c.invoice_number), '') = '' and coalesce(trim(c.cfdi_uuid), '') = '' and c.paid_at is null
         and not exists (select 1 from collection_audit_log a where a.collection_process_id = c.id)
         and not exists (select 1 from collection_attachments d where d.collection_process_id = c.id)
       returning c.id`,
      [JSON.stringify(ids)],
    );
    if (rows.length !== ids.length) throw new Error(`Se esperaba borrar ${ids.length} procesos y solo ${rows.length} siguen vacíos: no se borró ninguno.`);
    await cn.query('commit');
    return rows.length;
  } catch (e) {
    await cn.query('rollback').catch(() => {});
    throw e;
  } finally {
    cn.release();
  }
}

/** Vuelve a leer la base y compara con el plan: devuelve las diferencias (vacío = todo quedó igual). */
export async function verificarCarga(plan: PlanCarga, grupos: readonly GrupoCarga[]): Promise<string[]> {
  const difs: string[] = [];
  const { rows } = await pool.query(
    `select p.id, p.invoice_number, p.cfdi_uuid, p.currency, p.subtotal, p.collection_amount, p.phase, p.status, p.paid_at::text as paid_at,
            p.scheduled_payment_date::text as scheduled, (p.invoice_created_at at time zone 'UTC')::date::text as invoice_date, p.deal_id, p.client_id, p.client_entity_id,
            p.billing_entity_id, p.credit_days, p.client_po, p.notes, p.cancelled_at, a.comments
     from collection_audit_log a join collection_processes p on p.id = a.collection_process_id
     where a.user_name = $1 and a.action = 'Creado'`,
    [QUIEN_CARGA],
  );
  const porRef = new Map<string, Record<string, any>>();
  for (const r of rows as Array<Record<string, any>>) {
    const ref = /^\[([^\]]+)\] /.exec(r.comments ?? '')?.[1];
    if (ref) porRef.set(ref, r);
  }
  const entidades = (await pool.query(`select id, client_id, upper(rfc) as rfc from client_entities where rfc is not null`)).rows as Array<{ id: string; client_id: string | null; rfc: string }>;
  const esperadas = plan.facturas.filter(f => grupos.includes(f.grupo) && (f.accion === 'cargar' || (f.accion === 'saltar' && f.motivo?.startsWith('Ya está cargada'))));
  for (const f of esperadas) {
    const r = porRef.get(f.ref);
    if (!r) { difs.push(`${f.ref}: no quedó cargada.`); continue; }
    if (!f.fila) continue;   // ya estaba cargada de antes: basta con que exista
    const e = f.fila;
    const cmp = (campo: string, hay: unknown, debe: unknown) => {
      const a = hay === undefined ? null : hay;
      const b = debe === undefined ? null : debe;
      const igual = typeof b === 'number' || typeof a === 'number' ? (a === null || b === null ? a === b : Math.abs(Number(a) - Number(b)) < 0.005) : a === b;
      if (!igual) difs.push(`${f.ref}: ${campo} quedó en «${a}» y el plan decía «${b}».`);
    };
    cmp('folio', r.invoice_number, e.invoice_number);
    cmp('folio fiscal', r.cfdi_uuid, e.cfdi_uuid);
    cmp('moneda', r.currency, e.currency);
    cmp('monto sin IVA', num(r.subtotal), e.subtotal);
    cmp('monto con IVA', num(r.collection_amount), e.collection_amount);
    cmp('fase', r.phase, e.phase);
    cmp('estatus', r.status, e.status);
    cmp('fecha de cobro', r.paid_at, e.paid_at);
    cmp('fecha de pago prevista', r.scheduled, e.scheduled_payment_date);
    cmp('fecha de la factura', r.invoice_date, e.invoice_date);
    cmp('deal', r.deal_id, e.deal_id);
    cmp('cliente', r.client_id, e.client_id);
    cmp('empresa operadora', r.billing_entity_id, e.billing_entity_id);
    cmp('días de crédito', r.credit_days, e.credit_days);
    cmp('OC del cliente', r.client_po, e.client_po);
    cmp('observaciones', r.notes, e.notes);
    if (r.cancelled_at) difs.push(`${f.ref}: quedó cancelada.`);
    const esperadaEntidad = f.razonSocialClave ? entidades.find(x => x.client_id === e.client_id && x.rfc === f.rfc)?.id ?? null : null;
    cmp('razón social', r.client_entity_id, esperadaEntidad);
  }
  return difs;
}

export interface ResumenGrupo { grupo: GrupoCarga; facturas: number; porMoneda: Array<{ moneda: string; subtotal: number; total: number }> }
/** Cuántas facturas y cuánto dinero hay por grupo y acción (solo para mostrar). */
export function resumirPlan(plan: PlanCarga, accion?: FacturaPlaneada['accion']): ResumenGrupo[] {
  const grupos = new Map<GrupoCarga, Map<string, { n: number; subtotal: number; total: number }>>();
  for (const f of plan.facturas) {
    if (accion && f.accion !== accion) continue;
    const m = grupos.get(f.grupo) ?? new Map();
    const x = m.get(f.moneda) ?? { n: 0, subtotal: 0, total: 0 };
    x.n += 1;
    x.subtotal += f.subtotal ?? 0;
    x.total += f.total ?? 0;
    m.set(f.moneda, x);
    grupos.set(f.grupo, m);
  }
  return [...grupos].map(([grupo, m]) => ({
    grupo,
    facturas: [...m.values()].reduce((s, x) => s + x.n, 0),
    porMoneda: [...m].map(([moneda, x]) => ({ moneda, subtotal: redondear(x.subtotal), total: redondear(x.total) })),
  }));
}
