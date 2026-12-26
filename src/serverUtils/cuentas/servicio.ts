// «Mis pagos» y «Pagos del equipo» (dic 2026): todo el SQL. Las reglas están en src/lib/cuentas/reglas.ts. Ver docs/mis-pagos.md.
import { pool, ZiteError } from '../../../server/compat';
import { avisarA as avisarATodos } from '../../../server/avisos/push';
import { montosDe, presupuestoDe, type ProyectoManagement } from '../../lib/pagosManagement/reparto';
import { listarPagosManagement } from '../pagosManagement/servicio';
import {
  ADMIN_CUENTAS, INICIO_CUENTAS, MONEDAS, TIPOS, TIPO_A_MANO, calcularCuenta, cuantasDe, errorDeModeracion, esAdminCuentas, montoDe, personasDelCierre,
  precioDe, puedeEntrarACuentas, puedeRegistrar, redondear, soloQuienPuedeEntrar, errorDePago, errorDePedido,
  type EntradaModeracion, type EntradaPago, type EntradaPedido, type EstadoPedido, type EstadoModeracion, type PagoCuenta, type TipoPago, type Fijo, type ManagementCerrado, type ManagementEnCamino, type Moneda, type ModeracionCuenta,
  type PersonaDelCierre, type ResumenCuenta, type Tarifa, type TipoModeracion,
} from '../../lib/cuentas/reglas';
import { TIPOS_DEL_CALENDARIO } from '../../lib/cuentas/calendario';

/** Los avisos de este módulo: mientras esté abierto solo para algunos, nadie más recibe uno que lo mande a una página que no puede abrir. */
async function avisarA(correos: string[], aviso: Parameters<typeof avisarATodos>[1]) {
  const a = soloQuienPuedeEntrar(correos);
  if (a.length) await avisarATodos(a, aviso);
}

export interface Consulta { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }> }

/** Varias escrituras juntas: o se hacen todas o ninguna. */
async function enTransaccion<T>(db: Consulta, fn: (c: Consulta) => Promise<T>): Promise<T> {
  const conectable = db as Consulta & { connect?: () => Promise<Consulta & { release: () => void }> };
  if (typeof conectable.connect !== 'function') return fn(db);
  const c = await conectable.connect();
  try {
    await c.query('begin');
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    try { await c.query('rollback'); } catch { /* la conexión ya murió */ }
    throw e;
  } finally {
    c.release();
  }
}

// ── hoy, en México ──────────────────────────────────────────────────────────
let hoyFijo: string | null = null;
/** Solo para pruebas: fija «hoy». */
export function _fijarHoy(h: string | null) { hoyFijo = h; }
export const hoyEnMexico = (): string => hoyFijo ?? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());

// ── acceso y tablas ─────────────────────────────────────────────────────────
export function exigirAdminCuentas(context: { user?: { email?: string } | null }) {
  if (!esAdminCuentas(context.user?.email)) {
    throw new ZiteError({ code: 'FORBIDDEN', message: 'Las cuentas del equipo solo las ven Ricardo, Luis y Sergio.' });
  }
}
export function quienEs(context: { user?: { id?: string; email?: string } | null }): { id: string; email: string; esAdmin: boolean } {
  const id = context.user?.id;
  const email = (context.user?.email ?? '').toLowerCase();
  if (!id) throw new ZiteError({ code: 'UNAUTHORIZED', message: 'Inicia sesión otra vez.' });
  if (!puedeEntrarACuentas(email)) throw new ZiteError({ code: 'FORBIDDEN', message: '«Mis pagos» todavía no está abierto.' });
  return { id, email, esAdmin: esAdminCuentas(email) };
}

export async function hayTablasCuentas(db: Consulta = pool): Promise<boolean> {
  const r = await db.query(`select (to_regclass('public.moderaciones') is not null and to_regclass('public.cuentas_management_personas') is not null
    and to_regclass('public.cuentas_fijos') is not null and to_regclass('public.moderacion_tarifas') is not null
    and to_regclass('public.cuentas_pagos') is not null and to_regclass('public.moderador_asignaciones') is not null
    and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'moderaciones' and column_name = 'event_id')
    and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'cuentas_pagos' and column_name = 'estado')) as ok`);
  return !!r.rows[0]?.ok;
}
const SIN_TABLAS = 'Falta crear las tablas de «Mis pagos» (server/scripts/add-cuentas-tables.ts, add-cuentas-pagos.ts, add-moderador-calendario.ts y add-cuentas-aprobaciones.ts).';
async function exigirTablas(db: Consulta) {
  if (!(await hayTablasCuentas(db))) throw new ZiteError({ code: 'CONFLICT', message: SIN_TABLAS });
}

export const NOMBRE = (t: string) => `nullif(trim(coalesce(${t}.first_name, '') || ' ' || coalesce(${t}.last_name, '')), '')`;
const num = (v: unknown): number => (v == null ? 0 : Number(v));
const fecha = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const instante = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v));

// ── lectura ─────────────────────────────────────────────────────────────────
export interface PersonaCuenta {
  id: string;
  nombre: string;
  email: string;
  nivelId: string | null;
  nivel?: string;
  saldoInicial: number;
  configurada: boolean;
}

/** Tarifas de todos los niveles: nivel → tipo → precio. */
export async function tarifasPorNivel(db: Consulta): Promise<Map<string, Tarifa>> {
  const r = await db.query(`select nivel_id, tipo, precio from moderacion_tarifas`);
  const m = new Map<string, Tarifa>();
  for (const f of r.rows) {
    const t = m.get(f.nivel_id) ?? {};
    t[f.tipo as TipoModeracion] = num(f.precio);
    m.set(f.nivel_id, t);
  }
  return m;
}

export async function leerPersonas(db: Consulta, userIds: string[] | null): Promise<PersonaCuenta[]> {
  const r = await db.query(
    `select u.id, coalesce(${NOMBRE('u')}, u.email) as nombre, lower(u.email) as email, cp.nivel_id, n.nombre as nivel,
            coalesce(cp.saldo_inicial, 0) as saldo_inicial, (cp.user_id is not null) as configurada
       from users u
       left join cuentas_personas cp on cp.user_id = u.id
       left join moderacion_niveles n on n.id = cp.nivel_id
      where ($1::uuid[] is null or u.id = any($1::uuid[]))
      order by 2`,
    [userIds],
  );
  return r.rows.map((f) => ({
    id: f.id, nombre: f.nombre ?? '', email: f.email ?? '', nivelId: f.nivel_id ?? null, ...(f.nivel ? { nivel: f.nivel } : {}),
    saldoInicial: num(f.saldo_inicial), configurada: !!f.configurada,
  }));
}

const MODERACIONES_SQL = `
  select m.id, m.user_id, m.project_id, m.project_codigo, m.fecha, m.tipo, m.cantidad, m.precio, m.nota, m.estado, m.validada_at, m.motivo, m.event_id,
         p.full_name as proyecto, p.lider_id, ${NOMBRE('lu')} as lider, ${NOMBRE('vu')} as validada_por, ${NOMBRE('mu')} as persona,
         ${NOMBRE('ru')} as mandada_por
    from moderaciones m
    left join projects p on p.id = m.project_id
    left join users lu on lu.id = p.lider_id
    left join users vu on vu.id = m.validada_por
    left join users mu on mu.id = m.user_id
    left join users ru on ru.id = m.registrada_por`;

export type ModeracionLeida = ModeracionCuenta & { persona?: string; mandadaPor?: string };
function moderacionDe(f: any): ModeracionLeida {
  return {
    id: f.id, userId: f.user_id, projectId: f.project_id ?? null, codigo: f.project_codigo, fecha: fecha(f.fecha), tipo: f.tipo,
    cantidad: num(f.cantidad), precio: f.precio == null ? null : num(f.precio), estado: f.estado as EstadoModeracion, liderId: f.lider_id ?? null,
    ...(f.event_id ? { eventId: f.event_id } : {}),
    ...(f.proyecto ? { proyecto: f.proyecto } : {}), ...(f.nota ? { nota: f.nota } : {}), ...(f.lider ? { lider: f.lider } : {}),
    ...(f.validada_por ? { validadaPor: f.validada_por } : {}), ...(f.validada_at ? { validadaAt: instante(f.validada_at) } : {}),
    ...(f.motivo ? { motivo: f.motivo } : {}), ...(f.persona ? { persona: f.persona } : {}), ...(f.mandada_por ? { mandadaPor: f.mandada_por } : {}),
  };
}

async function leerPagos(db: Consulta, userIds: string[] | null): Promise<Map<string, PagoCuenta[]>> {
  const r = await db.query(
    `select g.id, g.user_id, g.tipo, g.fecha, g.monto, g.project_id, g.project_codigo, g.nota, p.full_name as proyecto, ${NOMBRE('ru')} as registrado_por
       from cuentas_pagos g left join projects p on p.id = g.project_id left join users ru on ru.id = g.registrado_por
      where g.estado = 'Aprobado' and ($1::uuid[] is null or g.user_id = any($1::uuid[])) order by g.fecha desc, g.created_at desc`,
    [userIds],
  );
  const m = new Map<string, PagoCuenta[]>();
  for (const f of r.rows) {
    const g: PagoCuenta = {
      id: f.id, userId: f.user_id, tipo: f.tipo as TipoPago, fecha: fecha(f.fecha), monto: num(f.monto), projectId: f.project_id ?? null,
      ...(f.project_codigo ? { codigo: f.project_codigo } : {}), ...(f.proyecto ? { proyecto: f.proyecto } : {}),
      ...(f.nota ? { nota: f.nota } : {}), ...(f.registrado_por ? { registradoPor: f.registrado_por } : {}),
    };
    m.set(f.user_id, [...(m.get(f.user_id) ?? []), g]);
  }
  return m;
}

async function leerFijos(db: Consulta, userIds: string[] | null): Promise<Map<string, Fijo[]>> {
  const r = await db.query(`select user_id, monto, desde from cuentas_fijos where ($1::uuid[] is null or user_id = any($1::uuid[])) order by desde`, [userIds]);
  const m = new Map<string, Fijo[]>();
  for (const f of r.rows) m.set(f.user_id, [...(m.get(f.user_id) ?? []), { monto: num(f.monto), desde: fecha(f.desde) }]);
  return m;
}

async function leerManagementCerrado(db: Consulta, userIds: string[] | null): Promise<Map<string, ManagementCerrado[]>> {
  const r = await db.query(
    `select mp.user_id, mp.reparto_id, c.project_codigo, c.cerrado_at, mp.porcentaje, mp.monto, mp.moneda, p.full_name as proyecto
       from cuentas_management_personas mp
       join cuentas_management_cierres c on c.reparto_id = mp.reparto_id and c.cuenta
       left join pagos_management_proyectos r on r.id = c.reparto_id
       left join projects p on p.id = r.project_id
      where mp.cuenta and mp.user_id is not null and ($1::uuid[] is null or mp.user_id = any($1::uuid[]))`,
    [userIds],
  );
  const m = new Map<string, ManagementCerrado[]>();
  for (const f of r.rows) {
    const g: ManagementCerrado = {
      repartoId: f.reparto_id, codigo: f.project_codigo, cerradoAt: instante(f.cerrado_at), porcentaje: num(f.porcentaje), monto: num(f.monto),
      moneda: f.moneda as Moneda, ...(f.proyecto ? { proyecto: f.proyecto } : {}),
    };
    m.set(f.user_id, [...(m.get(f.user_id) ?? []), g]);
  }
  return m;
}

/** Los repartos de management que todavía no se cierran (ni se marcaron «ya pagado antes»). */
async function managementAbierto(db: Consulta): Promise<ProyectoManagement[]> {
  const cerrados = new Set((await db.query(`select reparto_id from cuentas_management_cierres`)).rows.map((f) => f.reparto_id as string));
  const { proyectos } = await listarPagosManagement(db);
  return proyectos.filter((p) => p.repartoId && !cerrados.has(p.repartoId) && p.personas.length > 0);
}

function enCaminoPorPersona(abiertos: ProyectoManagement[]): Map<string, ManagementEnCamino[]> {
  const m = new Map<string, ManagementEnCamino[]>();
  for (const p of abiertos) {
    const montos = montosDe(presupuestoDe(p), p.personas);
    p.personas.forEach((persona, i) => {
      if (!persona.userId || persona.externo) return;
      const g: ManagementEnCamino = {
        repartoId: p.repartoId!, codigo: p.codigo, porcentaje: persona.porcentaje, monto: montos[i] ?? 0, moneda: p.moneda,
        ...(p.nombre ? { proyecto: p.nombre } : {}), ...(p.estado ? { estado: p.estado } : {}),
      };
      m.set(persona.userId, [...(m.get(persona.userId) ?? []), g]);
    });
  }
  return m;
}

export interface CuentaDePersona {
  persona: PersonaCuenta;
  tarifa: Tarifa;
  fijos: Fijo[];
  cuenta: ResumenCuenta;
  enCamino: ManagementEnCamino[];
  /** Lo que espera visto bueno de Ricardo, Luis o Sergio: del calendario puesto tarde, o mandado a mano por quien lidera. */
  enEspera: EnEspera[];
}
export interface EnEspera {
  id: string; origen: 'moderacion' | 'pago'; titulo: string; codigo?: string; fecha: string; monto: number | null; motivo: 'tarde' | 'aprobacion';
  eventId?: string; nota?: string;
}

/** La cuenta de una persona: lo que ve en «Mis pagos» (y Ricardo, Luis y Sergio al abrir a alguien). */
export async function cuentaDe(userId: string, db: Consulta = pool): Promise<CuentaDePersona> {
  await exigirTablas(db);
  const [persona] = await leerPersonas(db, [userId]);
  if (!persona) throw new ZiteError({ code: 'NOT_FOUND', message: 'No encontramos a esa persona.' });
  const tarifas = await tarifasPorNivel(db);
  const tarifa = (persona.nivelId && tarifas.get(persona.nivelId)) || {};
  const moderaciones = (await db.query(`${MODERACIONES_SQL} where m.user_id = $1 order by m.fecha desc, m.created_at desc`, [userId])).rows.map(moderacionDe);
  const fijos = (await leerFijos(db, [userId])).get(userId) ?? [];
  const management = (await leerManagementCerrado(db, [userId])).get(userId) ?? [];
  const pagos = (await leerPagos(db, [userId])).get(userId) ?? [];
  const enCamino = enCaminoPorPersona(await managementAbierto(db)).get(userId) ?? [];
  const cuenta = calcularCuenta({ saldoInicial: persona.saldoInicial, moderaciones, pagos, management, enCamino, fijos, tarifa }, hoyEnMexico());
  const pedidos = (await db.query(`${PEDIDOS_SQL} where g.user_id = $1 and g.estado = 'Por aprobar' order by g.fecha desc`, [userId])).rows.map(pedidoDe);
  const enEspera: EnEspera[] = [
    ...moderaciones.filter((m) => m.estado === 'Por validar').map((m): EnEspera => ({
      id: m.id, origen: 'moderacion', titulo: cuantasDe(m.tipo, m.cantidad), codigo: m.codigo, fecha: m.fecha,
      monto: m.precio == null ? null : redondear(m.precio * m.cantidad), motivo: m.eventId ? 'tarde' : 'aprobacion', ...(m.eventId ? { eventId: m.eventId } : {}),
    })),
    ...pedidos.map((g): EnEspera => ({
      id: g.id, origen: 'pago', titulo: g.tipo, ...(g.codigo ? { codigo: g.codigo } : {}), fecha: g.fecha, monto: null, motivo: 'aprobacion',
      ...(g.nota ? { nota: g.nota } : {}),
    })),
  ].sort((x, y) => y.fecha.localeCompare(x.fecha));
  return { persona, tarifa, fijos, cuenta, enCamino, enEspera };
}

export interface ProyectoParaRegistrar { id: string; codigo: string; nombre?: string; estado?: string; liderId: string | null; lider?: string }

/**
 * Los proyectos en los que esta persona puede registrar moderaciones: los que lidera (a Ricardo, Luis y Sergio, todos). Los en curso primero,
 * luego los del último año.
 */
export async function proyectosParaRegistrar(quien: { id: string; esAdmin: boolean }, db: Consulta = pool): Promise<ProyectoParaRegistrar[]> {
  const r = await db.query(
    `select p.id, p.project_code, p.full_name, p.status, p.lider_id, ${NOMBRE('lu')} as lider
       from projects p left join users lu on lu.id = p.lider_id
      where coalesce(trim(p.project_code), '') <> '' and coalesce(p.status, '') <> 'Cancelado'
        and (p.status in ('En curso', 'Stand by') or p.created_at >= now() - interval '12 months')
        and ($1::boolean or p.lider_id = $2::uuid)
      order by case p.status when 'En curso' then 0 when 'Stand by' then 1 else 2 end, p.created_at desc nulls last
      limit 400`,
    [quien.esAdmin, quien.id],
  );
  return r.rows.map((f) => ({
    id: f.id, codigo: String(f.project_code).trim(), liderId: f.lider_id ?? null,
    ...(f.full_name ? { nombre: f.full_name } : {}), ...(f.status ? { estado: f.status } : {}), ...(f.lider ? { lider: f.lider } : {}),
  }));
}

/** Cuántas sesiones tiene el calendario del Hub por proyecto y día (últimos 60 días), para sugerir la cantidad al registrar. */
export async function sesionesDelCalendario(db: Consulta = pool): Promise<{ codigo: string; fecha: string; cuantas: number }[]> {
  const r = await db.query(
    `select trim(e.project_code) as codigo, (e.event_date at time zone 'America/Mexico_City')::date as fecha, count(*)::int as cuantas
       from calendar_events e
      where e.event_date >= now() - interval '60 days' and e.event_date < now() + interval '1 day' and coalesce(trim(e.project_code), '') <> ''
        and not exists (select 1 from boards b where b.id::text = e.board_id and b.deleted_at is not null)
      group by 1, 2`,
  );
  return r.rows.map((f) => ({ codigo: f.codigo, fecha: fecha(f.fecha), cuantas: num(f.cuantas) }));
}

// ── registrar, corregir y borrar ────────────────────────────────────────────
export async function correosDe(db: Consulta, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const r = await db.query(`select id, lower(email) as email from users where id = any($1::uuid[])`, [ids]);
  return new Map(r.rows.map((f) => [f.id as string, f.email as string]));
}
export const pesos = (n: number) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 2 }).format(n);

/** Avisa al celular a quien le cayó un pago a su cuenta. Nunca truena. */
export async function avisarAlDueno(db: Consulta, userId: string, titulo: string, cuerpo: string, etiqueta: string) {
  try {
    const correo = (await correosDe(db, [userId])).get(userId);
    if (correo) await avisarA([correo], { titulo, cuerpo, etiqueta, ruta: '/mis-pagos?ver=extras' });
  } catch (e) {
    console.warn('[cuentas] no se pudo avisar de un pago adicional:', (e as Error).message);
  }
}

const DEL_CALENDARIO = 'Esa moderación sale de una sesión del calendario: se corrige ahí (moderador, dinámica o estado de la sesión).';
const NO_PUEDES = 'Las moderaciones las registra quien lidera el proyecto; las del líder, o de un proyecto sin líder, Ricardo, Luis o Sergio. Nadie registra las suyas.';

const YA_RESUELTA = 'Eso ya lo aprobaron (o no): si hay que corregirlo, pídeselo a Ricardo, Luis o Sergio.';

/**
 * Registra (o corrige) una moderación a nombre de quien moderó. Si la manda quien lidera el proyecto, queda «Por validar» con el precio del
 * nivel de esa persona ya puesto (en «Otro», sin precio) y cuenta cuando Ricardo, Luis o Sergio la aprueban (pueden cambiar el precio). Si la
 * registran ellos, cuenta en ese momento. Mientras espera, quien la mandó la puede corregir o borrar.
 */
export async function guardarModeracion(quien: { id: string; esAdmin: boolean }, entrada: EntradaModeracion & { id?: string | null; paraAprobar?: boolean }, db: Consulta = pool): Promise<{ id: string }> {
  await exigirTablas(db);
  const nota = entrada.nota?.trim() || null;
  // Quien lidera siempre manda a aprobación; Ricardo, Luis o Sergio registran directo o, si lo eligen, también la mandan (Sergio, 26-dic-2026:
  // «quiero probarlo con mi mail normal»).
  const paraAprobar = !quien.esAdmin || entrada.paraAprobar === true;
  const error = errorDeModeracion({ ...entrada, nota, precio: entrada.precio ?? null }, hoyEnMexico(), paraAprobar);
  if (error) throw new ZiteError({ code: 'BAD_REQUEST', message: error });
  const proyecto = (await db.query(`select id, trim(project_code) as codigo, lider_id from projects where id = $1`, [entrada.projectId])).rows[0];
  if (!proyecto?.codigo) throw new ZiteError({ code: 'BAD_REQUEST', message: 'No encontramos ese proyecto.' });
  if (!puedeRegistrar(quien, { userId: entrada.userId, liderId: proyecto.lider_id ?? null })) throw new ZiteError({ code: 'FORBIDDEN', message: NO_PUEDES });
  // Las sesiones del calendario cuentan solas al poner al moderador ahí; a mano quedan las dinámicas que no viven en el calendario (y las
  // excepciones de Ricardo, Luis o Sergio).
  if (!quien.esAdmin && (TIPOS_DEL_CALENDARIO as readonly string[]).includes(entrada.tipo)) {
    const hay = await db.query(
      `select 1 from calendar_events e
        where trim(e.project_code) = $1 and e.event_date >= $2 and e.event_date <= $3
          and not exists (select 1 from boards b where b.id::text = e.board_id and b.deleted_at is not null) limit 1`,
      [proyecto.codigo, new Date(`${entrada.fecha}T00:00:00-06:00`), new Date(`${entrada.fecha}T23:59:59.999-06:00`)],
    );
    if (hay.rows.length > 0) {
      throw new ZiteError({ code: 'BAD_REQUEST', message: `Ese día ${proyecto.codigo} tiene sesiones en su calendario: pon ahí al moderador de cada una y cuenta sola.` });
    }
  }
  const [persona] = await leerPersonas(db, [entrada.userId]);
  if (!persona) throw new ZiteError({ code: 'NOT_FOUND', message: 'No encontramos a quien moderó.' });
  const tarifa = (persona.nivelId && (await tarifasPorNivel(db)).get(persona.nivelId)) || {};
  const precio = entrada.tipo === TIPO_A_MANO ? (entrada.precio ?? null) : precioDe({ tipo: entrada.tipo, precio: null }, tarifa);
  if (precio == null && !paraAprobar) {
    throw new ZiteError({ code: 'BAD_REQUEST', message: `${persona.nombre} todavía no tiene precio para «${entrada.tipo}». Pídele a Ricardo, Luis o Sergio que le pongan nivel o tarifa.` });
  }
  const estado = paraAprobar ? 'Por validar' : 'Validada';
  const validadaPor = paraAprobar ? null : quien.id;

  if (entrada.id) {
    const actual = (await db.query(`select m.user_id, m.event_id, m.estado, p.lider_id from moderaciones m left join projects p on p.id = m.project_id where m.id = $1`, [entrada.id])).rows[0];
    if (!actual) throw new ZiteError({ code: 'NOT_FOUND', message: 'Esa moderación ya no existe.' });
    if (actual.event_id) throw new ZiteError({ code: 'BAD_REQUEST', message: DEL_CALENDARIO });
    if (!puedeRegistrar(quien, { userId: actual.user_id, liderId: actual.lider_id ?? null })) throw new ZiteError({ code: 'FORBIDDEN', message: NO_PUEDES });
    if (paraAprobar && actual.estado !== 'Por validar') throw new ZiteError({ code: 'FORBIDDEN', message: YA_RESUELTA });
    await db.query(
      `update moderaciones set user_id = $2, project_id = $3, project_codigo = $4, fecha = $5, tipo = $6, cantidad = $7, precio = $8, nota = $9,
              estado = $10, validada_por = $11, validada_at = case when $11::uuid is null then null else now() end, motivo = null,
              registrada_por = $12, updated_at = now()
        where id = $1`,
      [entrada.id, entrada.userId, proyecto.id, proyecto.codigo, entrada.fecha, entrada.tipo, entrada.cantidad, precio, nota, estado, validadaPor, quien.id],
    );
    return { id: entrada.id };
  }
  const r = await db.query(
    `insert into moderaciones (user_id, project_id, project_codigo, fecha, tipo, cantidad, precio, nota, estado, validada_por, validada_at, registrada_por)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, case when $10::uuid is null then null else now() end, $11) returning id`,
    [entrada.userId, proyecto.id, proyecto.codigo, entrada.fecha, entrada.tipo, entrada.cantidad, precio, nota, estado, validadaPor, quien.id],
  );
  const id = r.rows[0].id as string;
  const que = `${cuantasDe(entrada.tipo, entrada.cantidad)} de ${proyecto.codigo}`;
  if (paraAprobar) {
    void avisarAprobadores(db, entrada.userId, quien.id, `Para aprobar: moderación de ${persona.nombre}`,
      `${que}${precio != null ? `, ${pesos(redondear(precio * entrada.cantidad))}` : ', sin precio'}`, `aprobar-moderacion-${id}`);
  } else {
    void avisarAlDueno(db, entrada.userId, 'Moderación a tu cuenta', `${que}, ${pesos(redondear(precio! * entrada.cantidad))}`, `moderacion-${id}`);
  }
  return { id };
}

export async function borrarModeracion(quien: { id: string; esAdmin: boolean }, id: string, db: Consulta = pool): Promise<void> {
  await exigirTablas(db);
  const actual = (await db.query(`select m.user_id, m.event_id, m.estado, p.lider_id from moderaciones m left join projects p on p.id = m.project_id where m.id = $1`, [id])).rows[0];
  if (!actual) return;
  if (actual.event_id) throw new ZiteError({ code: 'BAD_REQUEST', message: DEL_CALENDARIO });
  if (!puedeRegistrar(quien, { userId: actual.user_id, liderId: actual.lider_id ?? null })) throw new ZiteError({ code: 'FORBIDDEN', message: NO_PUEDES });
  if (!quien.esAdmin && actual.estado !== 'Por validar') throw new ZiteError({ code: 'FORBIDDEN', message: YA_RESUELTA });
  await db.query(`delete from moderaciones where id = $1`, [id]);
}

/** Las moderaciones de los proyectos que lidera esta persona (a Ricardo, Luis y Sergio, todas), de los últimos 90 días, para revisarlas o corregirlas. */
export async function moderacionesDeMisProyectos(quien: { id: string; esAdmin: boolean }, db: Consulta = pool): Promise<(ModeracionLeida & { monto: number | null; puedo: boolean })[]> {
  const filas = (await db.query(
    `${MODERACIONES_SQL} where m.fecha >= (now() at time zone 'America/Mexico_City')::date - 90
        and ($1::boolean or p.lider_id = $2::uuid)
      order by m.fecha desc, m.created_at desc limit 300`,
    [quien.esAdmin, quien.id],
  )).rows.map(moderacionDe);
  return filas.map((m) => ({
    ...m, monto: m.precio == null ? null : redondear(m.precio * m.cantidad),
    puedo: !m.eventId && puedeRegistrar(quien, m) && (quien.esAdmin || m.estado === 'Por validar'),
  }));
}

/** A quién se le puede registrar una moderación: todo el equipo, con la tarifa de su nivel para enseñar el precio al registrar. */
export async function equipoParaRegistrar(db: Consulta = pool): Promise<{ id: string; nombre: string; nivel?: string; tarifa: Tarifa }[]> {
  const tarifas = await tarifasPorNivel(db);
  return (await leerPersonas(db, null)).map((p) => ({
    id: p.id, nombre: p.nombre, ...(p.nivel ? { nivel: p.nivel } : {}), tarifa: (p.nivelId && tarifas.get(p.nivelId)) || {},
  }));
}

// ── pagos directos: Producción, Bono, Extra, Otro (Ricardo, Luis o Sergio) ──
const POR_APROBAR = 'Ese pago lo mandaron a aprobación: se resuelve en «Por aprobar».';
export async function guardarPago(quien: { id: string }, e: EntradaPago & { id?: string | null }, db: Consulta = pool): Promise<{ id: string }> {
  await exigirTablas(db);
  const nota = e.nota?.trim() || null;
  const error = errorDePago({ ...e, nota }, hoyEnMexico());
  if (error) throw new ZiteError({ code: 'BAD_REQUEST', message: error });
  if (e.userId === quien.id) throw new ZiteError({ code: 'FORBIDDEN', message: 'Nadie se registra un pago a sí mismo: pídeselo a Ricardo, Luis o Sergio.' });
  if (!(await db.query(`select 1 from users where id = $1`, [e.userId])).rows[0]) throw new ZiteError({ code: 'NOT_FOUND', message: 'No encontramos a esa persona.' });
  let proyecto: { id: string; codigo: string } | null = null;
  if (e.projectId) {
    proyecto = (await db.query(`select id, trim(project_code) as codigo from projects where id = $1`, [e.projectId])).rows[0] ?? null;
    if (!proyecto) throw new ZiteError({ code: 'BAD_REQUEST', message: 'No encontramos ese proyecto.' });
  }
  if (e.id) {
    const actual = (await db.query(`select user_id, estado from cuentas_pagos where id = $1`, [e.id])).rows[0];
    if (!actual) throw new ZiteError({ code: 'NOT_FOUND', message: 'Ese pago ya no existe.' });
    if (actual.estado !== 'Aprobado') throw new ZiteError({ code: 'BAD_REQUEST', message: POR_APROBAR });
    if (actual.user_id === quien.id) throw new ZiteError({ code: 'FORBIDDEN', message: 'Nadie cambia un pago a su nombre.' });
    await db.query(
      `update cuentas_pagos set user_id = $2, tipo = $3, fecha = $4, monto = $5, project_id = $6, project_codigo = $7, nota = $8, registrado_por = $9, updated_at = now() where id = $1`,
      [e.id, e.userId, e.tipo, e.fecha, e.monto, proyecto?.id ?? null, proyecto?.codigo ?? null, nota, quien.id],
    );
    return { id: e.id };
  }
  const r = await db.query(
    `insert into cuentas_pagos (user_id, tipo, fecha, monto, project_id, project_codigo, nota, registrado_por) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
    [e.userId, e.tipo, e.fecha, e.monto, proyecto?.id ?? null, proyecto?.codigo ?? null, nota, quien.id],
  );
  void avisarAlDueno(db, e.userId, `${e.tipo} a tu cuenta`, `${pesos(e.monto)}${proyecto ? ` de ${proyecto.codigo}` : ''}${nota ? `: ${nota}` : ''}`, `pago-${r.rows[0].id}`);
  return { id: r.rows[0].id };
}

export async function borrarPago(quien: { id: string }, id: string, db: Consulta = pool): Promise<void> {
  await exigirTablas(db);
  const actual = (await db.query(`select user_id, estado from cuentas_pagos where id = $1`, [id])).rows[0];
  if (!actual) return;
  if (actual.estado !== 'Aprobado') throw new ZiteError({ code: 'BAD_REQUEST', message: POR_APROBAR });
  if (actual.user_id === quien.id) throw new ZiteError({ code: 'FORBIDDEN', message: 'Nadie borra un pago a su nombre.' });
  await db.query(`delete from cuentas_pagos where id = $1`, [id]);
}

// ── pagos mandados a aprobación por quien lidera (sin monto) ────────────────
export const PEDIDOS_SQL = `
  select g.id, g.user_id, g.tipo, g.fecha, g.monto, g.estado, g.project_id, g.project_codigo, g.nota, g.registrado_por as registrado_por_id,
         p.full_name as proyecto, p.lider_id, ${NOMBRE('u')} as persona, ${NOMBRE('ru')} as mandado_por, ${NOMBRE('au')} as resuelto_por
    from cuentas_pagos g
    join users u on u.id = g.user_id
    left join projects p on p.id = g.project_id
    left join users ru on ru.id = g.registrado_por
    left join users au on au.id = g.resuelto_por`;
export interface PedidoLeido {
  id: string; userId: string; persona?: string; tipo: TipoPago; fecha: string; monto: number | null; estado: EstadoPedido; projectId: string | null;
  codigo?: string; proyecto?: string; nota?: string; liderId: string | null; mandadoPor?: string; resueltoPor?: string;
}
export function pedidoDe(f: any): PedidoLeido {
  return {
    id: f.id, userId: f.user_id, tipo: f.tipo as TipoPago, fecha: fecha(f.fecha), monto: f.monto == null ? null : num(f.monto), estado: f.estado as EstadoPedido,
    projectId: f.project_id ?? null, liderId: f.lider_id ?? null,
    ...(f.persona ? { persona: f.persona } : {}), ...(f.project_codigo ? { codigo: f.project_codigo } : {}), ...(f.proyecto ? { proyecto: f.proyecto } : {}),
    ...(f.nota ? { nota: f.nota } : {}), ...(f.mandado_por ? { mandadoPor: f.mandado_por } : {}), ...(f.resuelto_por ? { resueltoPor: f.resuelto_por } : {}),
  };
}
const NO_PUEDES_PEDIR = 'Los pagos los manda quien lidera el proyecto, para alguien de su equipo. Nadie manda uno para sí mismo.';

/** Avisa a Ricardo, Luis y Sergio (menos a quien le toca el pago y a quien lo mandó) que hay algo por aprobar. Nunca truena. */
async function avisarAprobadores(db: Consulta, paraQuien: string, mandaQuien: string, titulo: string, cuerpo: string, etiqueta: string) {
  try {
    const correos = await correosDe(db, [paraQuien, mandaQuien]);
    const fuera = new Set([correos.get(paraQuien), correos.get(mandaQuien)]);
    await avisarA(ADMIN_CUENTAS.filter((c) => !fuera.has(c)), { titulo, cuerpo, etiqueta, ruta: '/admin/pagos-equipo?ver=aprobar' });
  } catch (e) {
    console.warn('[cuentas] no se pudo avisar de algo por aprobar:', (e as Error).message);
  }
}

/**
 * Quien lidera un proyecto manda a aprobación un pago (Producción, Extra, Bono u Otro) para alguien de su equipo, sin monto: lo ponen Ricardo,
 * Luis o Sergio al aprobarlo. Mientras espera, quien lo mandó lo puede corregir o borrar.
 */
export async function guardarPedido(quien: { id: string; esAdmin: boolean }, e: EntradaPedido & { id?: string | null }, db: Consulta = pool): Promise<{ id: string }> {
  await exigirTablas(db);
  const nota = e.nota?.trim() || null;
  const error = errorDePedido({ ...e, nota }, hoyEnMexico());
  if (error) throw new ZiteError({ code: 'BAD_REQUEST', message: error });
  const proyecto = (await db.query(`select id, trim(project_code) as codigo, lider_id from projects where id = $1`, [e.projectId])).rows[0];
  if (!proyecto?.codigo) throw new ZiteError({ code: 'BAD_REQUEST', message: 'No encontramos ese proyecto.' });
  if (!puedeRegistrar(quien, { userId: e.userId, liderId: proyecto.lider_id ?? null })) throw new ZiteError({ code: 'FORBIDDEN', message: NO_PUEDES_PEDIR });
  const [persona] = await leerPersonas(db, [e.userId]);
  if (!persona) throw new ZiteError({ code: 'NOT_FOUND', message: 'No encontramos a esa persona.' });
  if (e.id) {
    const actual = (await db.query(`select g.user_id, g.estado, p.lider_id from cuentas_pagos g left join projects p on p.id = g.project_id where g.id = $1`, [e.id])).rows[0];
    if (!actual) throw new ZiteError({ code: 'NOT_FOUND', message: 'Eso ya no existe.' });
    if (actual.estado !== 'Por aprobar') throw new ZiteError({ code: 'FORBIDDEN', message: YA_RESUELTA });
    if (!puedeRegistrar(quien, { userId: actual.user_id, liderId: actual.lider_id ?? null })) throw new ZiteError({ code: 'FORBIDDEN', message: NO_PUEDES_PEDIR });
    await db.query(
      `update cuentas_pagos set user_id = $2, tipo = $3, fecha = $4, project_id = $5, project_codigo = $6, nota = $7, registrado_por = $8, updated_at = now() where id = $1`,
      [e.id, e.userId, e.tipo, e.fecha, proyecto.id, proyecto.codigo, nota, quien.id],
    );
    return { id: e.id };
  }
  const r = await db.query(
    `insert into cuentas_pagos (user_id, tipo, fecha, monto, project_id, project_codigo, nota, registrado_por, estado)
     values ($1, $2, $3, null, $4, $5, $6, $7, 'Por aprobar') returning id`,
    [e.userId, e.tipo, e.fecha, proyecto.id, proyecto.codigo, nota, quien.id],
  );
  const id = r.rows[0].id as string;
  void avisarAprobadores(db, e.userId, quien.id, `Para aprobar: ${e.tipo} de ${persona.nombre}`, `${proyecto.codigo}: ${nota}`, `aprobar-pago-${id}`);
  return { id };
}

export async function borrarPedido(quien: { id: string; esAdmin: boolean }, id: string, db: Consulta = pool): Promise<void> {
  await exigirTablas(db);
  const actual = (await db.query(`select g.user_id, g.estado, p.lider_id from cuentas_pagos g left join projects p on p.id = g.project_id where g.id = $1`, [id])).rows[0];
  if (!actual) return;
  if (actual.estado !== 'Por aprobar') throw new ZiteError({ code: 'FORBIDDEN', message: YA_RESUELTA });
  if (!puedeRegistrar(quien, { userId: actual.user_id, liderId: actual.lider_id ?? null })) throw new ZiteError({ code: 'FORBIDDEN', message: NO_PUEDES_PEDIR });
  await db.query(`delete from cuentas_pagos where id = $1`, [id]);
}

/**
 * Los pagos que esta persona mandó a aprobación en los últimos 90 días, con cómo van (a Ricardo, Luis y Sergio, todos los que pasaron por
 * aprobación; los que meten directo se ven en «Otros pagos»).
 */
export async function pedidosDeMisProyectos(quien: { id: string; esAdmin: boolean }, db: Consulta = pool): Promise<(PedidoLeido & { puedo: boolean })[]> {
  const filas = (await db.query(
    `${PEDIDOS_SQL} where g.fecha >= (now() at time zone 'America/Mexico_City')::date - 90
        and (g.estado <> 'Aprobado' or g.resuelto_por is not null)
        and ($1::boolean or g.registrado_por = $2::uuid)
      order by g.fecha desc, g.created_at desc limit 300`,
    [quien.esAdmin, quien.id],
  )).rows.map(pedidoDe);
  return filas.map((g) => ({ ...g, puedo: g.estado === 'Por aprobar' && puedeRegistrar(quien, g) }));
}

// ── el equipo (Ricardo, Luis y Sergio) ──────────────────────────────────────
export interface NivelConTarifa { id: string; nombre: string; orden: number; precios: Tarifa; personas: number }
export interface FilaEquipo { persona: PersonaCuenta; fijoActual: number; fijos: Fijo[]; cuenta: Omit<ResumenCuenta, 'movimientos'> }
export interface ManagementPorCerrar {
  repartoId: string; codigo: string; nombre?: string; estado?: string; moneda: Moneda; presupuesto: number; personas: PersonaDelCierre[];
}
export interface ManagementYaCerrado {
  repartoId: string; codigo: string; nombre?: string; cerradoAt: string; cerradoPor?: string; cuenta: boolean; personas: PersonaDelCierre[]; moneda?: Moneda;
}

export async function leerNiveles(db: Consulta = pool): Promise<NivelConTarifa[]> {
  const tarifas = await tarifasPorNivel(db);
  const r = await db.query(
    `select n.id, n.nombre, n.orden, (select count(*) from cuentas_personas cp where cp.nivel_id = n.id)::int as personas
       from moderacion_niveles n order by n.orden, lower(n.nombre)`,
  );
  return r.rows.map((f) => ({ id: f.id, nombre: f.nombre, orden: num(f.orden), precios: tarifas.get(f.id) ?? {}, personas: num(f.personas) }));
}

/** Para «Ver como»: a quién se puede mirar. Primero quien ya tiene cuenta configurada. */
export async function personasParaVerComo(db: Consulta = pool): Promise<{ id: string; nombre: string; email: string; configurada: boolean }[]> {
  const todas = await leerPersonas(db, null);
  return todas.map((p) => ({ id: p.id, nombre: p.nombre, email: p.email, configurada: p.configurada }))
    .sort((a, b) => Number(b.configurada) - Number(a.configurada) || a.nombre.localeCompare(b.nombre, 'es'));
}

export async function equipo(db: Consulta = pool): Promise<{ filas: FilaEquipo[]; usuarios: { id: string; nombre: string; email: string }[] }> {
  await exigirTablas(db);
  const hoy = hoyEnMexico();
  // Todos pueden recibir pagos adicionales: la lista es todo el equipo.
  const todas = await leerPersonas(db, null);
  const personas = todas;
  const pagos = await leerPagos(db, null);
  const tarifas = await tarifasPorNivel(db);
  const fijos = await leerFijos(db, null);
  const management = await leerManagementCerrado(db, null);
  const moderaciones = new Map<string, ModeracionLeida[]>();
  for (const m of (await db.query(`${MODERACIONES_SQL} order by m.fecha desc`)).rows.map(moderacionDe)) {
    moderaciones.set(m.userId, [...(moderaciones.get(m.userId) ?? []), m]);
  }
  const enCamino = enCaminoPorPersona(await managementAbierto(db));
  const filas = personas.map((persona): FilaEquipo => {
    const { movimientos: _m, ...cuenta } = calcularCuenta({
      saldoInicial: persona.saldoInicial,
      moderaciones: moderaciones.get(persona.id) ?? [],
      pagos: pagos.get(persona.id) ?? [],
      management: management.get(persona.id) ?? [],
      enCamino: enCamino.get(persona.id) ?? [],
      fijos: fijos.get(persona.id) ?? [],
      tarifa: (persona.nivelId && tarifas.get(persona.nivelId)) || {},
    }, hoy);
    return { persona, fijoActual: cuenta.fijoDelMes, fijos: fijos.get(persona.id) ?? [], cuenta };
  });
  return { filas, usuarios: todas.map((p) => ({ id: p.id, nombre: p.nombre, email: p.email })) };
}

/** Los últimos pagos aprobados de todos (directos o que pasaron por aprobación), para «Pagos del equipo». */
export async function pagosRecientes(db: Consulta = pool): Promise<(PagoCuenta & { persona: string })[]> {
  const r = await db.query(`select distinct g.user_id, coalesce(${NOMBRE('u')}, u.email) as persona from cuentas_pagos g join users u on u.id = g.user_id`);
  const nombres = new Map(r.rows.map((f) => [f.user_id as string, f.persona as string]));
  return [...(await leerPagos(db, null)).values()].flat()
    .sort((x, y) => y.fecha.localeCompare(x.fecha))
    .slice(0, 300)
    .map((g) => ({ ...g, persona: nombres.get(g.userId) ?? '' }));
}

export async function managementParaCerrar(db: Consulta = pool): Promise<{ porCerrar: ManagementPorCerrar[]; cerrados: ManagementYaCerrado[] }> {
  await exigirTablas(db);
  const abiertos = await managementAbierto(db);
  const orden = (e?: string) => (e === 'Finalizado' ? 0 : e === 'En curso' ? 1 : 2);
  const porCerrar = abiertos
    .map((p): ManagementPorCerrar => {
      const presupuesto = presupuestoDe(p);
      return {
        repartoId: p.repartoId!, codigo: p.codigo, moneda: p.moneda, presupuesto,
        personas: personasDelCierre(p.personas, montosDe(presupuesto, p.personas)),
        ...(p.nombre ? { nombre: p.nombre } : {}), ...(p.estado ? { estado: p.estado } : {}),
      };
    })
    .sort((a, b) => orden(a.estado) - orden(b.estado) || a.codigo.localeCompare(b.codigo));
  const c = await db.query(
    `select c.reparto_id, c.project_codigo, c.cerrado_at, c.cerrado_por, c.cuenta, p.full_name,
            coalesce((select json_agg(json_build_object('userId', mp.user_id, 'nombre', mp.nombre, 'porcentaje', mp.porcentaje, 'monto', mp.monto,
                      'moneda', mp.moneda, 'cuenta', mp.cuenta) order by mp.monto desc) from cuentas_management_personas mp where mp.reparto_id = c.reparto_id), '[]') as personas
       from cuentas_management_cierres c
       left join pagos_management_proyectos r on r.id = c.reparto_id
       left join projects p on p.id = r.project_id
      where coalesce(c.cerrado_por, '') not like 'Arranque:%'
      order by c.cerrado_at desc limit 100`,
  );
  const cerrados = c.rows.map((f): ManagementYaCerrado => {
    const personas = (typeof f.personas === 'string' ? JSON.parse(f.personas) : f.personas) as any[];
    return {
      repartoId: f.reparto_id, codigo: f.project_codigo, cerradoAt: instante(f.cerrado_at), cuenta: !!f.cuenta,
      ...(f.cerrado_por ? { cerradoPor: f.cerrado_por } : {}), ...(f.full_name ? { nombre: f.full_name } : {}),
      ...(personas[0]?.moneda ? { moneda: personas[0].moneda } : {}),
      personas: personas.map((x) => ({ userId: x.userId ?? null, nombre: x.nombre, porcentaje: num(x.porcentaje), monto: num(x.monto), cuenta: !!x.cuenta })),
    };
  });
  return { porCerrar, cerrados };
}

/** Cerrar un reparto (cuenta para cada quien desde hoy), marcarlo «ya pagado antes» (no cuenta) o reabrirlo. */
export async function cerrarManagement(
  quien: { email: string }, repartoId: string, accion: 'cerrar' | 'yaPagado' | 'reabrir', db: Consulta = pool,
): Promise<{ personas: PersonaDelCierre[] }> {
  await exigirTablas(db);
  if (accion === 'reabrir') {
    await db.query(`delete from cuentas_management_cierres where reparto_id = $1`, [repartoId]);
    return { personas: [] };
  }
  const ya = (await db.query(`select 1 from cuentas_management_cierres where reparto_id = $1`, [repartoId])).rows[0];
  if (ya) throw new ZiteError({ code: 'CONFLICT', message: 'Ese management ya estaba cerrado.' });
  const p = (await listarPagosManagement(db)).proyectos.find((x) => x.repartoId === repartoId);
  if (!p) throw new ZiteError({ code: 'NOT_FOUND', message: 'No encontramos ese reparto.' });
  if (accion === 'yaPagado') {
    await db.query(`insert into cuentas_management_cierres (reparto_id, project_codigo, cuenta, cerrado_por) values ($1, $2, false, $3)`, [repartoId, p.codigo, quien.email]);
    return { personas: [] };
  }
  if (p.personas.length === 0) throw new ZiteError({ code: 'BAD_REQUEST', message: 'Ese proyecto todavía no tiene a quién repartir.' });
  const presupuesto = presupuestoDe(p);
  const personas = personasDelCierre(p.personas, montosDe(presupuesto, p.personas));
  await enTransaccion(db, async (c) => {
    const r = await c.query(
      `insert into cuentas_management_cierres (reparto_id, project_codigo, cuenta, cerrado_por) values ($1, $2, true, $3) on conflict (reparto_id) do nothing returning reparto_id`,
      [repartoId, p.codigo, quien.email],
    );
    if (!r.rows[0]) throw new ZiteError({ code: 'CONFLICT', message: 'Alguien más lo acaba de cerrar.' });
    for (const persona of personas) {
      await c.query(
        `insert into cuentas_management_personas (reparto_id, user_id, nombre, porcentaje, monto, moneda, cuenta) values ($1, $2, $3, $4, $5, $6, $7)`,
        [repartoId, persona.userId, persona.nombre, persona.porcentaje, persona.monto, p.moneda, persona.cuenta],
      );
    }
  });
  void (async () => {
    try {
      const cuentan = personas.filter((x) => x.cuenta && x.userId);
      const correos = await correosDe(db, cuentan.map((x) => x.userId!));
      for (const x of cuentan) {
        const correo = correos.get(x.userId!);
        if (!correo) continue;
        await avisarA([correo], {
          titulo: `Management de ${p.codigo}, a tu cuenta`,
          cuerpo: `${new Intl.NumberFormat('es-MX', { style: 'currency', currency: p.moneda, maximumFractionDigits: 0 }).format(x.monto)} (${redondear(x.porcentaje)} %)`,
          etiqueta: `management-${repartoId}`, ruta: '/mis-pagos?ver=extras',
        });
      }
    } catch (e) {
      console.warn('[cuentas] no se pudo avisar del management cerrado:', (e as Error).message);
    }
  })();
  return { personas };
}

// ── configurar personas y tarifas ───────────────────────────────────────────
export interface EntradaPersona {
  userId: string;
  nivelId: string | null;
  saldoInicial: number;
  fijoMensual: number;
  /** Desde qué mes vale el fijo (AAAA-MM-01). */
  fijoDesde: string;
}

export async function guardarPersona(quien: { email: string }, e: EntradaPersona, db: Consulta = pool): Promise<void> {
  await exigirTablas(db);
  if (!Number.isFinite(e.saldoInicial) || Math.abs(e.saldoInicial) > 10_000_000 || redondear(e.saldoInicial) !== e.saldoInicial) {
    throw new ZiteError({ code: 'BAD_REQUEST', message: 'Revisa el saldo inicial.' });
  }
  if (!Number.isFinite(e.fijoMensual) || e.fijoMensual < 0 || e.fijoMensual > 1_000_000 || redondear(e.fijoMensual) !== e.fijoMensual) {
    throw new ZiteError({ code: 'BAD_REQUEST', message: 'Revisa el fijo mensual.' });
  }
  if (!/^\d{4}-\d{2}-01$/.test(e.fijoDesde) || e.fijoDesde < INICIO_CUENTAS) {
    throw new ZiteError({ code: 'BAD_REQUEST', message: 'El fijo vale desde el primer día de un mes, a partir de enero de 2027.' });
  }
  const existe = (await db.query(`select 1 from users where id = $1`, [e.userId])).rows[0];
  if (!existe) throw new ZiteError({ code: 'NOT_FOUND', message: 'No encontramos a esa persona.' });
  if (e.nivelId) {
    const nivel = (await db.query(`select 1 from moderacion_niveles where id = $1`, [e.nivelId])).rows[0];
    if (!nivel) throw new ZiteError({ code: 'BAD_REQUEST', message: 'Ese nivel ya no existe.' });
  }
  await enTransaccion(db, async (db) => {
  await db.query(
    `insert into cuentas_personas (user_id, nivel_id, saldo_inicial, actualizado_por, updated_at) values ($1, $2, $3, $4, now())
     on conflict (user_id) do update set nivel_id = excluded.nivel_id,
       saldo_inicial = excluded.saldo_inicial, actualizado_por = excluded.actualizado_por, updated_at = now()`,
    [e.userId, e.nivelId, e.saldoInicial, quien.email],
  );
  // El fijo: solo se anota si cambia lo que vale ese mes (un cambio a partir de un mes no toca los meses de antes).
  const fijos = (await leerFijos(db, [e.userId])).get(e.userId) ?? [];
  const vale = fijos.filter((f) => f.desde <= e.fijoDesde).sort((a, b) => b.desde.localeCompare(a.desde))[0]?.monto ?? 0;
  const mismoMes = fijos.find((f) => f.desde === e.fijoDesde);
  if (mismoMes) {
    // Corrige el de ese mes; si queda igual al del mes anterior, sobra.
    const anterior = fijos.filter((f) => f.desde < e.fijoDesde).sort((a, b) => b.desde.localeCompare(a.desde))[0]?.monto ?? 0;
    if (e.fijoMensual === anterior) await db.query(`delete from cuentas_fijos where user_id = $1 and desde = $2`, [e.userId, e.fijoDesde]);
    else await db.query(`update cuentas_fijos set monto = $3, creado_por = $4, created_at = now() where user_id = $1 and desde = $2`, [e.userId, e.fijoDesde, e.fijoMensual, quien.email]);
  } else if (e.fijoMensual !== vale) {
    await db.query(`insert into cuentas_fijos (user_id, monto, desde, creado_por) values ($1, $2, $3, $4)`, [e.userId, e.fijoMensual, e.fijoDesde, quien.email]);
  }
  });
}

export interface EntradaNivel { id?: string | null; nombre: string; precios: Partial<Record<string, number | null>> }

/** Guarda la lista completa de niveles con sus precios: los que no vienen se borran (quien los tenía se queda sin nivel). */
export async function guardarNiveles(niveles: EntradaNivel[], db: Consulta = pool): Promise<void> {
  await exigirTablas(db);
  if (niveles.length > 12) throw new ZiteError({ code: 'BAD_REQUEST', message: 'Son demasiados niveles (máximo 12).' });
  const nombres = new Set<string>();
  for (const n of niveles) {
    const nombre = n.nombre.trim();
    if (!nombre) throw new ZiteError({ code: 'BAD_REQUEST', message: 'Cada nivel lleva nombre.' });
    if (nombre.length > 40) throw new ZiteError({ code: 'BAD_REQUEST', message: `El nombre «${nombre.slice(0, 20)}…» es muy largo.` });
    const clave = nombre.toLowerCase();
    if (nombres.has(clave)) throw new ZiteError({ code: 'BAD_REQUEST', message: `Hay dos niveles que se llaman «${nombre}».` });
    nombres.add(clave);
    for (const [tipo, precio] of Object.entries(n.precios)) {
      if (!(TIPOS as readonly string[]).includes(tipo) || tipo === TIPO_A_MANO) throw new ZiteError({ code: 'BAD_REQUEST', message: `«${tipo}» no es un tipo con tarifa.` });
      if (precio != null && (!Number.isFinite(precio) || precio < 0 || precio > 1_000_000 || redondear(precio) !== precio)) {
        throw new ZiteError({ code: 'BAD_REQUEST', message: `Revisa el precio de «${tipo}» en «${nombre}».` });
      }
    }
  }
  await enTransaccion(db, async (db) => {
  const actuales = (await db.query(`select id from moderacion_niveles`)).rows.map((f) => f.id as string);
  const quedan = new Set(niveles.map((n) => n.id).filter(Boolean) as string[]);
  const borrar = actuales.filter((id) => !quedan.has(id));
  // Primero se liberan los nombres (de los que se borran y de los que se renombran), para que el índice único no estorbe al intercambiarlos.
  if (borrar.length) await db.query(`delete from moderacion_niveles where id = any($1::uuid[])`, [borrar]);
  await db.query(`update moderacion_niveles set nombre = '~' || id::text where id = any($1::uuid[])`, [[...quedan]]);
  for (const [orden, n] of niveles.entries()) {
    let id = n.id ?? null;
    if (id && actuales.includes(id)) {
      await db.query(`update moderacion_niveles set nombre = $2, orden = $3, updated_at = now() where id = $1`, [id, n.nombre.trim(), orden]);
    } else {
      id = (await db.query(`insert into moderacion_niveles (nombre, orden) values ($1, $2) returning id`, [n.nombre.trim(), orden])).rows[0].id;
    }
    await db.query(`delete from moderacion_tarifas where nivel_id = $1`, [id]);
    for (const [tipo, precio] of Object.entries(n.precios)) {
      if (precio == null) continue;
      await db.query(`insert into moderacion_tarifas (nivel_id, tipo, precio) values ($1, $2, $3)`, [id, tipo, precio]);
    }
  }
  });
}

export { MONEDAS };
