// «Mis pagos» y «Pagos del equipo» (dic 2026): todo el SQL. Las reglas están en src/lib/cuentas/reglas.ts. Ver docs/mis-pagos.md.
import { pool, ZiteError } from '../../../server/compat';
import { avisarA as avisarATodos } from '../../../server/avisos/push';
import { montosDe, presupuestoDe, type ProyectoManagement } from '../../lib/pagosManagement/reparto';
import { listarPagosManagement } from '../pagosManagement/servicio';
import {
  ADMIN_CUENTAS, INICIO_CUENTAS, MONEDAS, TIPOS, TIPO_A_MANO, calcularCuenta, cuantasDe, errorDeModeracion, esAdminCuentas, montoDe, personasDelCierre,
  precioDe, puedeCambiar, puedeEntrarACuentas, puedeValidar, redondear, soloQuienPuedeEntrar, validaElLider,
  type EntradaModeracion, type EstadoModeracion, type Fijo, type ManagementCerrado, type ManagementEnCamino, type Moneda, type ModeracionCuenta,
  type PersonaDelCierre, type ResumenCuenta, type Tarifa, type TipoModeracion,
} from '../../lib/cuentas/reglas';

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
    and to_regclass('public.cuentas_fijos') is not null and to_regclass('public.moderacion_tarifas') is not null) as ok`);
  return !!r.rows[0]?.ok;
}
const SIN_TABLAS = 'Falta crear las tablas de «Mis pagos» (server/scripts/add-cuentas-tables.ts).';
async function exigirTablas(db: Consulta) {
  if (!(await hayTablasCuentas(db))) throw new ZiteError({ code: 'CONFLICT', message: SIN_TABLAS });
}

const NOMBRE = (t: string) => `nullif(trim(coalesce(${t}.first_name, '') || ' ' || coalesce(${t}.last_name, '')), '')`;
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
  recibeManagement: boolean;
  saldoInicial: number;
  configurada: boolean;
}

/** Tarifas de todos los niveles: nivel → tipo → precio. */
async function tarifasPorNivel(db: Consulta): Promise<Map<string, Tarifa>> {
  const r = await db.query(`select nivel_id, tipo, precio from moderacion_tarifas`);
  const m = new Map<string, Tarifa>();
  for (const f of r.rows) {
    const t = m.get(f.nivel_id) ?? {};
    t[f.tipo as TipoModeracion] = num(f.precio);
    m.set(f.nivel_id, t);
  }
  return m;
}

async function leerPersonas(db: Consulta, userIds: string[] | null): Promise<PersonaCuenta[]> {
  const r = await db.query(
    `select u.id, coalesce(${NOMBRE('u')}, u.email) as nombre, lower(u.email) as email, cp.nivel_id, n.nombre as nivel,
            coalesce(cp.recibe_management, false) as recibe_management, coalesce(cp.saldo_inicial, 0) as saldo_inicial, (cp.user_id is not null) as configurada
       from users u
       left join cuentas_personas cp on cp.user_id = u.id
       left join moderacion_niveles n on n.id = cp.nivel_id
      where ($1::uuid[] is null or u.id = any($1::uuid[]))
      order by 2`,
    [userIds],
  );
  return r.rows.map((f) => ({
    id: f.id, nombre: f.nombre ?? '', email: f.email ?? '', nivelId: f.nivel_id ?? null, ...(f.nivel ? { nivel: f.nivel } : {}),
    recibeManagement: !!f.recibe_management, saldoInicial: num(f.saldo_inicial), configurada: !!f.configurada,
  }));
}

const MODERACIONES_SQL = `
  select m.id, m.user_id, m.project_id, m.project_codigo, m.fecha, m.tipo, m.cantidad, m.precio, m.nota, m.estado, m.validada_at, m.motivo,
         p.full_name as proyecto, p.lider_id, ${NOMBRE('lu')} as lider, ${NOMBRE('vu')} as validada_por, ${NOMBRE('mu')} as persona
    from moderaciones m
    left join projects p on p.id = m.project_id
    left join users lu on lu.id = p.lider_id
    left join users vu on vu.id = m.validada_por
    left join users mu on mu.id = m.user_id`;

export type ModeracionLeida = ModeracionCuenta & { persona?: string };
function moderacionDe(f: any): ModeracionLeida {
  return {
    id: f.id, userId: f.user_id, projectId: f.project_id ?? null, codigo: f.project_codigo, fecha: fecha(f.fecha), tipo: f.tipo,
    cantidad: num(f.cantidad), precio: f.precio == null ? null : num(f.precio), estado: f.estado as EstadoModeracion, liderId: f.lider_id ?? null,
    ...(f.proyecto ? { proyecto: f.proyecto } : {}), ...(f.nota ? { nota: f.nota } : {}), ...(f.lider ? { lider: f.lider } : {}),
    ...(f.validada_por ? { validadaPor: f.validada_por } : {}), ...(f.validada_at ? { validadaAt: instante(f.validada_at) } : {}),
    ...(f.motivo ? { motivo: f.motivo } : {}), ...(f.persona ? { persona: f.persona } : {}),
  };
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
  // El management sin cerrar solo se calcula para quien lo recibe (leer los repartos cuesta).
  const enCamino = persona.recibeManagement ? (enCaminoPorPersona(await managementAbierto(db)).get(userId) ?? []) : [];
  const cuenta = calcularCuenta({ saldoInicial: persona.saldoInicial, moderaciones, management, enCamino, fijos, tarifa }, hoyEnMexico());
  return { persona, tarifa, fijos, cuenta, enCamino };
}

export interface PorValidar extends ModeracionLeida { monto: number | null; precioVigente: number | null; puedo: boolean }

/** Las moderaciones por validar que le tocan a esta persona (a Ricardo, Luis y Sergio, todas; las suyas salen sin poder validarlas). */
export async function porValidarDe(quien: { id: string; esAdmin: boolean }, db: Consulta = pool): Promise<PorValidar[]> {
  const filas = (await db.query(
    `${MODERACIONES_SQL} where m.estado = 'Por validar' and ($1::boolean or p.lider_id = $2::uuid) order by m.fecha, m.created_at`,
    [quien.esAdmin, quien.id],
  )).rows.map(moderacionDe);
  if (filas.length === 0) return [];
  const tarifas = await tarifasPorNivel(db);
  const niveles = new Map((await db.query(`select user_id, nivel_id from cuentas_personas where user_id = any($1::uuid[])`, [[...new Set(filas.map((m) => m.userId))]]))
    .rows.map((f) => [f.user_id as string, f.nivel_id as string | null]));
  return filas
    .map((m) => {
      const tarifa = tarifas.get(niveles.get(m.userId) ?? '') ?? {};
      return { ...m, precioVigente: precioDe(m, tarifa), monto: montoDe(m, tarifa), puedo: puedeValidar(quien, m) };
    })
    .filter((m) => quien.esAdmin || m.puedo);
}

export interface ProyectoParaRegistrar { id: string; codigo: string; nombre?: string; estado?: string; liderId: string | null; lider?: string }

/** Los proyectos en los que se puede registrar una moderación: los en curso primero, luego los del último año. */
export async function proyectosParaRegistrar(db: Consulta = pool): Promise<ProyectoParaRegistrar[]> {
  const r = await db.query(
    `select p.id, p.project_code, p.full_name, p.status, p.lider_id, ${NOMBRE('lu')} as lider
       from projects p left join users lu on lu.id = p.lider_id
      where coalesce(trim(p.project_code), '') <> '' and coalesce(p.status, '') <> 'Cancelado'
        and (p.status in ('En curso', 'Stand by') or p.created_at >= now() - interval '12 months')
      order by case p.status when 'En curso' then 0 when 'Stand by' then 1 else 2 end, p.created_at desc nulls last
      limit 400`,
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

// ── registrar, cambiar y borrar ─────────────────────────────────────────────
async function correosDe(db: Consulta, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const r = await db.query(`select id, lower(email) as email from users where id = any($1::uuid[])`, [ids]);
  return new Map(r.rows.map((f) => [f.id as string, f.email as string]));
}
async function nombreDe(db: Consulta, id: string): Promise<string> {
  const r = await db.query(`select coalesce(${NOMBRE('u')}, u.email) as nombre from users u where u.id = $1`, [id]);
  return r.rows[0]?.nombre ?? 'Alguien';
}

/** Avisa al celular a quien le toca validar. Nunca truena. */
async function avisarPorValidar(db: Consulta, moderadorId: string, liderId: string | null, texto: string) {
  try {
    let correos: string[];
    if (validaElLider({ userId: moderadorId, liderId })) correos = [...(await correosDe(db, [liderId!])).values()];
    else {
      const mio = (await correosDe(db, [moderadorId])).get(moderadorId);
      correos = ADMIN_CUENTAS.filter((c) => c !== mio);
    }
    await avisarA(correos, { titulo: 'Moderación por validar', cuerpo: texto, etiqueta: 'moderaciones-por-validar', ruta: '/mis-pagos?validar=1' });
  } catch (e) {
    console.warn('[cuentas] no se pudo avisar de una moderación por validar:', (e as Error).message);
  }
}

export async function guardarModeracion(quien: { id: string; esAdmin: boolean }, entrada: EntradaModeracion & { id?: string | null }, db: Consulta = pool): Promise<{ id: string }> {
  await exigirTablas(db);
  const nota = entrada.nota?.trim() || null;
  const precio = entrada.tipo === TIPO_A_MANO ? (entrada.precio ?? null) : null;
  const error = errorDeModeracion({ ...entrada, nota, precio: entrada.tipo === TIPO_A_MANO ? precio : (entrada.precio ?? null) }, hoyEnMexico());
  if (error) throw new ZiteError({ code: 'BAD_REQUEST', message: error });
  const proyecto = (await db.query(`select id, trim(project_code) as codigo, lider_id from projects where id = $1`, [entrada.projectId])).rows[0];
  if (!proyecto?.codigo) throw new ZiteError({ code: 'BAD_REQUEST', message: 'No encontramos ese proyecto.' });

  let id: string;
  if (entrada.id) {
    const actual = (await db.query(`select user_id, estado from moderaciones where id = $1`, [entrada.id])).rows[0];
    if (!actual) throw new ZiteError({ code: 'NOT_FOUND', message: 'Esa moderación ya no existe.' });
    if (!puedeCambiar({ userId: actual.user_id, estado: actual.estado }, quien.id)) {
      throw new ZiteError({ code: 'FORBIDDEN', message: actual.user_id === quien.id ? 'Ya está validada: si algo está mal, pídele a quien la validó que lo revise.' : 'Solo quien moderó puede cambiarla.' });
    }
    // Al cambiarla vuelve a «Por validar» (si la habían regresado, se manda otra vez).
    const r = await db.query(
      `update moderaciones set project_id = $2, project_codigo = $3, fecha = $4, tipo = $5, cantidad = $6, precio = $7, nota = $8,
              estado = 'Por validar', validada_por = null, validada_at = null, motivo = null, updated_at = now()
        where id = $1 and user_id = $9 and estado <> 'Validada' returning id`,
      [entrada.id, proyecto.id, proyecto.codigo, entrada.fecha, entrada.tipo, entrada.cantidad, precio, nota, quien.id],
    );
    if (!r.rows[0]) throw new ZiteError({ code: 'CONFLICT', message: 'La acaban de validar: ya no se puede cambiar.' });
    id = r.rows[0].id;
  } else {
    const r = await db.query(
      `insert into moderaciones (user_id, project_id, project_codigo, fecha, tipo, cantidad, precio, nota) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
      [quien.id, proyecto.id, proyecto.codigo, entrada.fecha, entrada.tipo, entrada.cantidad, precio, nota],
    );
    id = r.rows[0].id;
  }
  const nombre = await nombreDe(db, quien.id);
  void avisarPorValidar(db, quien.id, proyecto.lider_id ?? null, `${nombre}: ${cuantasDe(entrada.tipo, entrada.cantidad)} de ${proyecto.codigo}`);
  return { id };
}

export async function borrarModeracion(quien: { id: string }, id: string, db: Consulta = pool): Promise<void> {
  await exigirTablas(db);
  const actual = (await db.query(`select user_id, estado from moderaciones where id = $1`, [id])).rows[0];
  if (!actual) return;
  if (!puedeCambiar({ userId: actual.user_id, estado: actual.estado }, quien.id)) {
    throw new ZiteError({ code: 'FORBIDDEN', message: actual.user_id === quien.id ? 'Ya está validada: no se puede borrar.' : 'Solo quien moderó puede borrarla.' });
  }
  await db.query(`delete from moderaciones where id = $1 and user_id = $2 and estado <> 'Validada'`, [id, quien.id]);
}

// ── validar ─────────────────────────────────────────────────────────────────
export interface ResultadoValidacion { hechas: number; saltadas: { id: string; motivo: string }[] }

export async function validarModeraciones(
  quien: { id: string; esAdmin: boolean }, ids: string[], accion: 'validar' | 'rechazar', motivo: string | null, db: Consulta = pool,
): Promise<ResultadoValidacion> {
  await exigirTablas(db);
  const razon = motivo?.trim() || null;
  if (accion === 'rechazar' && !razon) throw new ZiteError({ code: 'BAD_REQUEST', message: 'Escribe por qué la regresas, para que la persona sepa qué corregir.' });
  if (razon && razon.length > 300) throw new ZiteError({ code: 'BAD_REQUEST', message: 'El motivo es muy largo (máximo 300 letras).' });
  const unicos = [...new Set(ids)].slice(0, 200);
  const filas = (await db.query(`${MODERACIONES_SQL} where m.id = any($1::uuid[])`, [unicos])).rows.map(moderacionDe);
  const tarifas = await tarifasPorNivel(db);
  const niveles = new Map((await db.query(`select user_id, nivel_id from cuentas_personas`)).rows.map((f) => [f.user_id as string, f.nivel_id as string | null]));
  const resultado: ResultadoValidacion = { hechas: 0, saltadas: [] };
  const porPersona = new Map<string, { hechas: ModeracionLeida[]; regresadas: ModeracionLeida[] }>();
  for (const id of unicos) {
    const m = filas.find((f) => f.id === id);
    if (!m) { resultado.saltadas.push({ id, motivo: 'Ya no existe.' }); continue; }
    if (m.estado !== 'Por validar') { resultado.saltadas.push({ id, motivo: `Ya estaba ${m.estado === 'Validada' ? 'validada' : 'regresada'}.` }); continue; }
    if (!puedeValidar(quien, m)) {
      resultado.saltadas.push({ id, motivo: m.userId === quien.id ? 'Es tuya: la valida otra persona.' : 'La valida el líder del proyecto.' });
      continue;
    }
    let r;
    if (accion === 'validar') {
      const precio = precioDe(m, tarifas.get(niveles.get(m.userId) ?? '') ?? {});
      if (precio == null) {
        resultado.saltadas.push({ id, motivo: 'No tiene precio: a la persona le falta su nivel o al nivel le falta el precio de ese tipo.' });
        continue;
      }
      r = await db.query(
        `update moderaciones set estado = 'Validada', precio = $2, validada_por = $3, validada_at = now(), motivo = null, updated_at = now()
          where id = $1 and estado = 'Por validar' returning id`,
        [id, precio, quien.id],
      );
    } else {
      r = await db.query(
        `update moderaciones set estado = 'Rechazada', validada_por = $2, validada_at = now(), motivo = $3, updated_at = now()
          where id = $1 and estado = 'Por validar' returning id`,
        [id, quien.id, razon],
      );
    }
    if (!r.rows[0]) { resultado.saltadas.push({ id, motivo: 'Alguien más la acaba de revisar.' }); continue; }
    resultado.hechas++;
    const grupo = porPersona.get(m.userId) ?? { hechas: [], regresadas: [] };
    (accion === 'validar' ? grupo.hechas : grupo.regresadas).push(m);
    porPersona.set(m.userId, grupo);
  }
  // Aviso a cada quien que moderó. Nunca truena.
  void (async () => {
    try {
      const correos = await correosDe(db, [...porPersona.keys()]);
      for (const [userId, g] of porPersona) {
        const correo = correos.get(userId);
        if (!correo) continue;
        if (g.hechas.length) {
          await avisarA([correo], {
            titulo: g.hechas.length === 1 ? 'Te validaron una moderación' : `Te validaron ${g.hechas.length} moderaciones`,
            cuerpo: g.hechas.map((m) => `${cuantasDe(m.tipo, m.cantidad)} de ${m.codigo}`).slice(0, 3).join('; '),
            etiqueta: 'moderaciones-validadas', ruta: '/mis-pagos',
          });
        }
        if (g.regresadas.length) {
          await avisarA([correo], {
            titulo: g.regresadas.length === 1 ? 'Te regresaron una moderación' : `Te regresaron ${g.regresadas.length} moderaciones`,
            cuerpo: razon ?? '', etiqueta: 'moderaciones-regresadas', ruta: '/mis-pagos',
          });
        }
      }
    } catch (e) {
      console.warn('[cuentas] no se pudo avisar de la validación:', (e as Error).message);
    }
  })();
  return resultado;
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
  const conAlgo = (await db.query(
    `select user_id from cuentas_personas union select user_id from moderaciones union select user_id from cuentas_fijos
     union select user_id from cuentas_management_personas where user_id is not null and cuenta`,
  )).rows.map((f) => f.user_id as string);
  const todas = await leerPersonas(db, null);
  const ids = new Set(conAlgo);
  const personas = todas.filter((p) => ids.has(p.id));
  const tarifas = await tarifasPorNivel(db);
  const fijos = await leerFijos(db, null);
  const management = await leerManagementCerrado(db, null);
  const moderaciones = new Map<string, ModeracionLeida[]>();
  for (const m of (await db.query(`${MODERACIONES_SQL} order by m.fecha desc`)).rows.map(moderacionDe)) {
    moderaciones.set(m.userId, [...(moderaciones.get(m.userId) ?? []), m]);
  }
  const hayManagement = personas.some((p) => p.recibeManagement);
  const enCamino = hayManagement ? enCaminoPorPersona(await managementAbierto(db)) : new Map<string, ManagementEnCamino[]>();
  const filas = personas.map((persona): FilaEquipo => {
    const { movimientos: _m, ...cuenta } = calcularCuenta({
      saldoInicial: persona.saldoInicial,
      moderaciones: moderaciones.get(persona.id) ?? [],
      management: management.get(persona.id) ?? [],
      enCamino: persona.recibeManagement ? (enCamino.get(persona.id) ?? []) : [],
      fijos: fijos.get(persona.id) ?? [],
      tarifa: (persona.nivelId && tarifas.get(persona.nivelId)) || {},
    }, hoy);
    return { persona, fijoActual: cuenta.fijoDelMes, fijos: fijos.get(persona.id) ?? [], cuenta };
  });
  return { filas, usuarios: todas.map((p) => ({ id: p.id, nombre: p.nombre, email: p.email })) };
}

export async function managementParaCerrar(db: Consulta = pool): Promise<{ porCerrar: ManagementPorCerrar[]; cerrados: ManagementYaCerrado[] }> {
  await exigirTablas(db);
  const elegibles = new Set((await db.query(`select user_id from cuentas_personas where recibe_management`)).rows.map((f) => f.user_id as string));
  const abiertos = await managementAbierto(db);
  const orden = (e?: string) => (e === 'Finalizado' ? 0 : e === 'En curso' ? 1 : 2);
  const porCerrar = abiertos
    .map((p): ManagementPorCerrar => {
      const presupuesto = presupuestoDe(p);
      return {
        repartoId: p.repartoId!, codigo: p.codigo, moneda: p.moneda, presupuesto,
        personas: personasDelCierre(p.personas, montosDe(presupuesto, p.personas), elegibles),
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
  const elegibles = new Set((await db.query(`select user_id from cuentas_personas where recibe_management`)).rows.map((f) => f.user_id as string));
  const presupuesto = presupuestoDe(p);
  const personas = personasDelCierre(p.personas, montosDe(presupuesto, p.personas), elegibles);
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
          etiqueta: `management-${repartoId}`, ruta: '/mis-pagos',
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
  recibeManagement: boolean;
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
    `insert into cuentas_personas (user_id, nivel_id, recibe_management, saldo_inicial, actualizado_por, updated_at) values ($1, $2, $3, $4, $5, now())
     on conflict (user_id) do update set nivel_id = excluded.nivel_id, recibe_management = excluded.recibe_management,
       saldo_inicial = excluded.saldo_inicial, actualizado_por = excluded.actualizado_por, updated_at = now()`,
    [e.userId, e.nivelId, e.recibeManagement, e.saldoInicial, quien.email],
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
