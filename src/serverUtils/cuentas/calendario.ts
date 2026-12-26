// Moderaciones desde el calendario (dic 2026): el SQL. Cada sesión del calendario de un proyecto lleva su moderador (columna «Moderador»).
// Cuando la sesión ya pasó y no está Cancelada, Caída ni Reprogramada, se vuelve una moderación en la cuenta de quien moderó (tabla
// `moderaciones`, con `event_id`), con el precio de su nivel fijo desde ese momento. Si el moderador se puso a tiempo cuenta sola; si no, queda
// «Por validar» hasta que Ricardo, Luis o Sergio la aprueben. Las reglas puras están en src/lib/cuentas/calendario.ts. Ver docs/mis-pagos.md.
import { pool, ZiteError } from '../../../server/compat';
import { INICIO_CUENTAS, cuantasDe, redondear, soloQuienPuedeEntrar, type Tarifa } from '../../lib/cuentas/reglas';
import {
  COLUMNA_MODERADOR, aTiempo, diaEnMexico, limiteParaModerador, sinPago, tipoDeDinamica, yaPaso, type MotivoPendiente,
} from '../../lib/cuentas/calendario';
import { avisarA } from '../../../server/avisos/push';
import { avisarAlDueno, leerPersonas, pesos, tarifasPorNivel, type Consulta, type PersonaCuenta } from './servicio';

let ahoraFijo: Date | null = null;
/** Solo para pruebas: fija «ahora». */
export function _fijarAhora(d: Date | null) { ahoraFijo = d; }
export const ahora = (): Date => ahoraFijo ?? new Date();

const UUID = '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
const esUuid = (s: string | null | undefined) => !!s && new RegExp(UUID, 'i').test(s.trim());
const NOMBRE = (t: string) => `nullif(trim(coalesce(${t}.first_name, '') || ' ' || coalesce(${t}.last_name, '')), '')`;
const DIA = 24 * 3600_000;
const inicioDeCuentas = () => new Date(`${INICIO_CUENTAS}T00:00:00-06:00`);

export async function hayTablasCalendario(db: Consulta = pool): Promise<boolean> {
  const r = await db.query(`select (to_regclass('public.moderador_asignaciones') is not null and exists (
      select 1 from information_schema.columns where table_schema = 'public' and table_name = 'moderaciones' and column_name = 'event_id')) as ok`);
  return !!r.rows[0]?.ok;
}

/**
 * Anota quién y cuándo puso al moderador de una sesión (lo llama saveCellValue después de guardar la celda). La hora de la celda no sirve para
 * esto: cambia también cuando se renombra o se mueve el tablero. Si se vuelve a poner a la misma persona se queda la hora de la primera vez; si
 * se cambia, cuenta la hora del cambio; si se borra, se borra. Nunca truena: si algo falla, la celda ya quedó guardada igual.
 */
export async function anotarModerador(a: { eventId: string; columnId: string; userId: string | null; quien: string | null }, db: Consulta = pool): Promise<void> {
  try {
    const col = await db.query(
      `select 1 from board_columns where id::text = $1 and column_name = $2 and column_type = 'Persona' and coalesce(deleted_at, '') = ''`,
      [a.columnId, COLUMNA_MODERADOR],
    );
    if (col.rows.length === 0 || !(await hayTablasCalendario(db))) return;
    if (!esUuid(a.userId)) {
      await db.query(`delete from moderador_asignaciones where event_id = $1`, [a.eventId]);
      return;
    }
    await db.query(
      `insert into moderador_asignaciones (event_id, user_id, asignado_at, asignado_por)
       select $1, $2::uuid, $3, $4::uuid
        where exists (select 1 from calendar_events where id::text = $1) and exists (select 1 from users where id = $2::uuid)
       on conflict (event_id) do update set user_id = excluded.user_id, asignado_at = excluded.asignado_at, asignado_por = excluded.asignado_por
        where moderador_asignaciones.user_id is distinct from excluded.user_id`,
      [a.eventId, a.userId!.trim().toLowerCase(), ahora(), esUuid(a.quien) ? a.quien : null],
    );
  } catch (e) {
    console.warn('[cuentas] no se pudo anotar al moderador de una sesión:', (e as Error).message);
  }
}

// ── las sesiones del calendario ─────────────────────────────────────────────
export interface SesionDelCalendario {
  eventId: string;
  codigo: string;
  nombre?: string;
  inicio: Date;
  duracion: number | null;
  projectId: string | null;
  proyecto?: string;
  liderId: string | null;
  moderadorId: string | null;
  moderador?: string;
  asignadoAt: Date | null;
  dinamica?: string;
  estado?: string;
}

const ultimaCelda = (columna: string, alias: string) => `
  left join lateral (
    select cv.text_value as v from cell_values cv
      join board_columns bc on bc.id::text = cv.column_id and bc.column_name = '${columna}' and coalesce(bc.deleted_at, '') = ''
     where cv.row_id = e.id::text and coalesce(cv.deleted_at, '') = '' and coalesce(trim(cv.text_value), '') <> ''
     order by cv.updated_at desc limit 1
  ) ${alias} on true`;

/** Las sesiones entre dos instantes. Filtros opcionales: solo las de los proyectos que lidera alguien, o solo las que modera alguien. */
async function leerSesiones(db: Consulta, f: { desde: Date; hasta: Date; liderId?: string | null; moderadorId?: string | null }): Promise<SesionDelCalendario[]> {
  const r = await db.query(
    `select e.id::text as event_id, trim(e.project_code) as codigo, e.event_name, e.event_date, e.duration_hours,
            p.id as project_id, p.full_name as proyecto, p.lider_id,
            mu.id as moderador_id, ${NOMBRE('mu')} as moderador,
            case when ma.user_id = mu.id then ma.asignado_at else mc.updated_at end as asignado_at,
            di.v as dinamica, st.v as estado
       from calendar_events e
       left join lateral (
         select id, full_name, lider_id from projects where trim(project_code) = trim(e.project_code) order by created_at desc nulls last limit 1
       ) p on true
       left join lateral (
         select cv.text_value as v, cv.updated_at from cell_values cv
           join board_columns bc on bc.id::text = cv.column_id and bc.column_name = '${COLUMNA_MODERADOR}' and bc.column_type = 'Persona'
                                and coalesce(bc.deleted_at, '') = ''
          where cv.row_id = e.id::text and coalesce(cv.deleted_at, '') = ''
          order by cv.updated_at desc limit 1
       ) mc on true
       left join users mu on mu.id::text = lower(trim(mc.v))
       left join moderador_asignaciones ma on ma.event_id = e.id::text
       ${ultimaCelda('Dinámica', 'di')}
       ${ultimaCelda('Status', 'st')}
      where e.event_date >= $1 and e.event_date < $2 and coalesce(trim(e.project_code), '') <> ''
        and not exists (select 1 from boards b where b.id::text = e.board_id and b.deleted_at is not null)
        and ($3::uuid is null or p.lider_id = $3::uuid)
        and ($4::uuid is null or mu.id = $4::uuid)
      order by e.event_date
      limit 3000`,
    [f.desde, f.hasta, f.liderId ?? null, f.moderadorId ?? null],
  );
  return r.rows.map((x) => ({
    eventId: x.event_id, codigo: x.codigo, ...(x.event_name?.trim() ? { nombre: x.event_name.trim() } : {}),
    inicio: new Date(x.event_date), duracion: x.duration_hours == null ? null : Number(x.duration_hours),
    projectId: x.project_id ?? null, ...(x.proyecto ? { proyecto: x.proyecto } : {}), liderId: x.lider_id ?? null,
    moderadorId: x.moderador_id ?? null, ...(x.moderador ? { moderador: x.moderador } : {}),
    asignadoAt: x.moderador_id && x.asignado_at ? new Date(x.asignado_at) : null,
    ...(x.dinamica?.trim() ? { dinamica: x.dinamica.trim() } : {}), ...(x.estado?.trim() ? { estado: x.estado.trim() } : {}),
  }));
}

async function tarifasDe(db: Consulta, ids: string[]): Promise<Map<string, { persona: PersonaCuenta; tarifa: Tarifa }>> {
  if (ids.length === 0) return new Map();
  const [tarifas, personas] = await Promise.all([tarifasPorNivel(db), leerPersonas(db, ids)]);
  return new Map(personas.map((p) => [p.id, { persona: p, tarifa: (p.nivelId && tarifas.get(p.nivelId)) || {} }]));
}

// ── de sesión a moderación ──────────────────────────────────────────────────
export interface ResultadoSincronizar { creadas: number; cambiadas: number; borradas: number }

/**
 * Pone al día las moderaciones que salen del calendario: una por cada sesión que ya pasó, con moderador, con dinámica reconocida y sin estar
 * Cancelada, Caída o Reprogramada. Nueva: con el precio del nivel de quien moderó, «Validada» si el moderador se puso a tiempo y «Por validar»
 * si no. Si ya existe con la misma persona y dinámica se deja como está (precio y visto bueno incluidos); si cambió la persona o la dinámica,
 * se rehace; si la sesión ya no cuenta, se borra. Se puede correr las veces que sea: el resultado es el mismo.
 */
export async function sincronizarCalendario(db: Consulta = pool, ahoraMx: Date = ahora()): Promise<ResultadoSincronizar> {
  const r: ResultadoSincronizar = { creadas: 0, cambiadas: 0, borradas: 0 };
  if (!(await hayTablasCalendario(db))) return r;
  const sesiones = (await leerSesiones(db, { desde: inicioDeCuentas(), hasta: ahoraMx })).filter((s) => yaPaso(s.inicio, s.duracion, ahoraMx));
  const existentes = new Map<string, any>((await db.query(
    `select id, event_id, user_id, tipo, fecha, project_id, project_codigo, nota from moderaciones where event_id is not null`,
  )).rows.map((f) => [f.event_id, f]));
  const precios = await tarifasDe(db, [...new Set(sesiones.map((s) => s.moderadorId).filter(Boolean) as string[])]);
  const vigentes = new Set<string>();

  for (const s of sesiones) {
    const tipo = tipoDeDinamica(s.dinamica);
    if (!s.moderadorId || sinPago(s.estado) || !tipo) continue;
    const ya = existentes.get(s.eventId);
    const fecha = diaEnMexico(s.inicio);
    const nota = s.nombre?.slice(0, 200) ?? null;
    if (ya && ya.user_id === s.moderadorId && ya.tipo === tipo) {
      vigentes.add(s.eventId);
      const fechaYa = ya.fecha instanceof Date ? ya.fecha.toISOString().slice(0, 10) : String(ya.fecha).slice(0, 10);
      if (fechaYa !== fecha || (ya.project_id ?? null) !== s.projectId || ya.project_codigo !== s.codigo || (ya.nota ?? null) !== nota) {
        await db.query(`update moderaciones set fecha = $2, project_id = $3, project_codigo = $4, nota = $5, updated_at = now() where id = $1`,
          [ya.id, fecha, s.projectId, s.codigo, nota]);
        r.cambiadas++;
      }
      continue;
    }
    const precio = precios.get(s.moderadorId)?.tarifa[tipo];
    if (precio == null) continue; // sin precio no cuenta todavía; la pantalla lo avisa
    vigentes.add(s.eventId);
    const atiempo = !!s.asignadoAt && aTiempo(s.asignadoAt, s.inicio);
    const estado = atiempo ? 'Validada' : 'Por validar';
    const motivo = atiempo ? null : 'Moderador puesto tarde';
    if (ya) {
      await db.query(
        `update moderaciones set user_id = $2, project_id = $3, project_codigo = $4, fecha = $5, tipo = $6, cantidad = 1, precio = $7, nota = $8,
                estado = $9, validada_por = null, validada_at = case when $9 = 'Validada' then now() end, motivo = $10, updated_at = now()
          where id = $1`,
        [ya.id, s.moderadorId, s.projectId, s.codigo, fecha, tipo, precio, nota, estado, motivo],
      );
      r.cambiadas++;
    } else {
      const ins = await db.query(
        `insert into moderaciones (user_id, project_id, project_codigo, fecha, tipo, cantidad, precio, nota, estado, validada_at, motivo, event_id)
         values ($1, $2, $3, $4, $5, 1, $6, $7, $8, case when $8 = 'Validada' then now() end, $9, $10)
         on conflict (event_id) where event_id is not null do nothing returning id`,
        [s.moderadorId, s.projectId, s.codigo, fecha, tipo, precio, nota, estado, motivo, s.eventId],
      );
      r.creadas += ins.rows.length;
    }
  }
  const sobran = [...existentes.keys()].filter((k) => !vigentes.has(k));
  if (sobran.length > 0) {
    const d = await db.query(`delete from moderaciones where event_id = any($1::text[])`, [sobran]);
    r.borradas = d.rowCount ?? sobran.length;
  }
  return r;
}

/** Corre la sincronización sin tumbar la pantalla si algo falla (se ve en el registro del servidor). */
export async function sincronizarSinTronar(db: Consulta = pool): Promise<void> {
  try {
    await sincronizarCalendario(db);
  } catch (e) {
    console.error('[cuentas] no se pudieron poner al día las moderaciones del calendario:', (e as Error).message);
  }
}

// ── lo que falta, para quien lidera ─────────────────────────────────────────
export interface SesionPendiente {
  eventId: string;
  codigo: string;
  proyecto?: string;
  nombre?: string;
  inicio: string;
  limite: string;
  dinamica?: string;
  moderador?: string;
  motivo: MotivoPendiente;
  monto?: number;
  moderacionId?: string;
}

/**
 * Las sesiones que necesitan algo, de los proyectos que lidera esta persona (a Ricardo, Luis y Sergio, de todos): sin moderador (de los últimos
 * 60 días y de la semana que viene), con una dinámica que no se reconoce, sin precio para quien moderó, o con el moderador puesto tarde (esperan
 * visto bueno). Las Canceladas, Caídas o Reprogramadas no cuentan.
 */
export async function pendientesDelCalendario(quien: { id: string; esAdmin: boolean }, db: Consulta = pool, ahoraMx: Date = ahora()): Promise<SesionPendiente[]> {
  if (!(await hayTablasCalendario(db))) return [];
  const desde = new Date(Math.max(inicioDeCuentas().getTime(), ahoraMx.getTime() - 60 * DIA));
  const sesiones = await leerSesiones(db, { desde, hasta: new Date(ahoraMx.getTime() + 7 * DIA), liderId: quien.esAdmin ? null : quien.id });
  if (sesiones.length === 0) return [];
  const precios = await tarifasDe(db, [...new Set(sesiones.map((s) => s.moderadorId).filter(Boolean) as string[])]);
  const filas = (await db.query(
    `select id, event_id, estado, precio, cantidad from moderaciones where event_id = any($1::text[])`, [sesiones.map((s) => s.eventId)],
  )).rows;
  const deEvento = new Map<string, any>(filas.map((f) => [f.event_id, f]));
  const lista: SesionPendiente[] = [];
  for (const s of sesiones) {
    if (sinPago(s.estado)) continue;
    let motivo: MotivoPendiente | null = null;
    const ya = deEvento.get(s.eventId);
    const tipo = tipoDeDinamica(s.dinamica);
    if (!s.moderadorId) motivo = 'sin-moderador';
    else if (!tipo) motivo = 'sin-tipo';
    else if (ya?.estado === 'Por validar') motivo = 'tarde';
    else if (!ya && precios.get(s.moderadorId)?.tarifa[tipo] == null) motivo = 'sin-precio';
    if (!motivo) continue;
    lista.push({
      eventId: s.eventId, codigo: s.codigo, ...(s.proyecto ? { proyecto: s.proyecto } : {}), ...(s.nombre ? { nombre: s.nombre } : {}),
      inicio: s.inicio.toISOString(), limite: limiteParaModerador(s.inicio).toISOString(),
      ...(s.dinamica ? { dinamica: s.dinamica } : {}), ...(s.moderador ? { moderador: s.moderador } : {}), motivo,
      ...(ya && motivo === 'tarde' ? { moderacionId: ya.id, monto: redondear(Number(ya.precio) * Number(ya.cantidad)) } : {}),
    });
  }
  return lista;
}

/** Las próximas sesiones que va a moderar una persona (30 días), con lo que contarían si se hacen. */
export async function proximasDe(userId: string, db: Consulta = pool, ahoraMx: Date = ahora()): Promise<{
  eventId: string; codigo: string; proyecto?: string; nombre?: string; inicio: string; tipo?: string; monto?: number;
}[]> {
  if (!(await hayTablasCalendario(db))) return [];
  const sesiones = (await leerSesiones(db, { desde: new Date(Math.max(inicioDeCuentas().getTime(), ahoraMx.getTime() - DIA)), hasta: new Date(ahoraMx.getTime() + 30 * DIA), moderadorId: userId }))
    .filter((s) => !sinPago(s.estado) && !yaPaso(s.inicio, s.duracion, ahoraMx));
  const tarifa = (await tarifasDe(db, [userId])).get(userId)?.tarifa ?? {};
  return sesiones.map((s) => {
    const tipo = tipoDeDinamica(s.dinamica);
    const precio = tipo ? tarifa[tipo] : undefined;
    return {
      eventId: s.eventId, codigo: s.codigo, ...(s.proyecto ? { proyecto: s.proyecto } : {}), ...(s.nombre ? { nombre: s.nombre } : {}),
      inicio: s.inicio.toISOString(), ...(tipo ? { tipo } : {}), ...(precio != null ? { monto: precio } : {}),
    };
  });
}

// ── las puestas tarde: Ricardo, Luis o Sergio deciden ───────────────────────
export interface PorAprobar {
  id: string; userId: string; persona: string; codigo: string; proyecto?: string; nombre?: string; tipo: string; monto: number;
  inicio: string; limite: string; puestoAt?: string;
}
export async function moderacionesPorAprobar(db: Consulta = pool): Promise<PorAprobar[]> {
  if (!(await hayTablasCalendario(db))) return [];
  const r = await db.query(
    `select m.id, m.user_id, coalesce(${NOMBRE('u')}, u.email) as persona, m.project_codigo, p.full_name as proyecto, m.nota, m.tipo, m.precio, m.cantidad,
            e.event_date, ma.asignado_at
       from moderaciones m
       join users u on u.id = m.user_id
       left join projects p on p.id = m.project_id
       left join calendar_events e on e.id::text = m.event_id
       left join moderador_asignaciones ma on ma.event_id = m.event_id and ma.user_id = m.user_id
      where m.event_id is not null and m.estado = 'Por validar'
      order by e.event_date nulls last limit 500`,
  );
  return r.rows.map((f) => {
    const inicio = f.event_date ? new Date(f.event_date) : new Date(`${INICIO_CUENTAS}T12:00:00Z`);
    return {
      id: f.id, userId: f.user_id, persona: f.persona ?? '', codigo: f.project_codigo, ...(f.proyecto ? { proyecto: f.proyecto } : {}),
      ...(f.nota ? { nombre: f.nota } : {}), tipo: f.tipo, monto: redondear(Number(f.precio) * Number(f.cantidad)),
      inicio: inicio.toISOString(), limite: limiteParaModerador(inicio).toISOString(), ...(f.asignado_at ? { puestoAt: new Date(f.asignado_at).toISOString() } : {}),
    };
  });
}

/** Aprueba (cuenta) o no (no se paga) una moderación del calendario cuyo moderador se puso tarde. A quien moderó le llega un aviso. */
export async function resolverPuestaTarde(quien: { id: string }, id: string, aprobar: boolean, db: Consulta = pool): Promise<void> {
  const r = await db.query(
    `update moderaciones set estado = $2, validada_por = $3, validada_at = now(), updated_at = now()
      where id = $1 and event_id is not null and estado = 'Por validar' and user_id <> $3
      returning user_id, project_codigo, fecha, tipo, cantidad, precio`,
    [id, aprobar ? 'Validada' : 'Rechazada', quien.id],
  );
  const m = r.rows[0];
  if (!m) {
    const mia = await db.query(`select 1 from moderaciones where id = $1 and user_id = $2 and estado = 'Por validar'`, [id, quien.id]);
    if (mia.rows.length) throw new ZiteError({ code: 'FORBIDDEN', message: 'Esa moderación es tuya: la aprueba alguien más de Ricardo, Luis o Sergio.' });
  }
  if (!m) throw new ZiteError({ code: 'NOT_FOUND', message: 'Esa moderación ya no está en espera: alguien más la resolvió o cambió en el calendario.' });
  const que = `${cuantasDe(m.tipo, Number(m.cantidad))} de ${m.project_codigo}`;
  void avisarAlDueno(db, m.user_id,
    aprobar ? 'Moderación aprobada' : 'Moderación sin pago',
    aprobar ? `${que}, ${pesos(redondear(Number(m.precio) * Number(m.cantidad)))}. Ya cuenta en tu cuenta.` : `${que}: el moderador se puso tarde y no se va a pagar.`,
    `moderacion-${id}`);
}

/** Si ese día el proyecto tiene sesiones en su calendario. */
export async function haySesionesEseDia(codigo: string, dia: string, db: Consulta = pool): Promise<boolean> {
  const r = await db.query(
    `select 1 from calendar_events e
      where trim(e.project_code) = $1 and e.event_date >= $2 and e.event_date <= $3
        and not exists (select 1 from boards b where b.id::text = e.board_id and b.deleted_at is not null)
      limit 1`,
    [codigo.trim(), new Date(`${dia}T00:00:00-06:00`), new Date(`${dia}T23:59:59.999-06:00`)],
  );
  return r.rows.length > 0;
}

// ── aviso a quien lidera: mañana hay sesiones sin moderador ─────────────────
/**
 * Las sesiones de mañana (día de México) sin moderador, juntas por líder del proyecto; a cada líder le llega un solo aviso al celular. La etiqueta
 * es por líder y día, así que si el servidor lo manda dos veces el celular muestra uno. Solo a quien ya puede abrir «Mis pagos».
 */
export async function avisarSinModerador(ahoraMx: Date = ahora(), db: Consulta = pool): Promise<number> {
  if (!(await hayTablasCalendario(db))) return 0;
  const manana = diaEnMexico(new Date(ahoraMx.getTime() + DIA));
  if (manana < INICIO_CUENTAS) return 0;
  const sesiones = (await leerSesiones(db, { desde: new Date(`${manana}T00:00:00-06:00`), hasta: new Date(`${manana}T23:59:59.999-06:00`) }))
    .filter((s) => !s.moderadorId && !sinPago(s.estado) && s.liderId);
  const porLider = new Map<string, SesionDelCalendario[]>();
  for (const s of sesiones) porLider.set(s.liderId!, [...(porLider.get(s.liderId!) ?? []), s]);
  if (porLider.size === 0) return 0;
  const correos = new Map<string, string>((await db.query(`select id, lower(email) as email from users where id = any($1::uuid[])`, [[...porLider.keys()]]))
    .rows.map((f) => [f.id, f.email]));
  let mandados = 0;
  for (const [liderId, lista] of porLider) {
    const correo = correos.get(liderId);
    if (!correo || soloQuienPuedeEntrar([correo]).length === 0) continue;
    const codigos = [...new Set(lista.map((s) => s.codigo))];
    const n = lista.length;
    const titulo = `Mañana hay ${n} ${n === 1 ? 'sesión' : 'sesiones'}${codigos.length === 1 ? ` de ${codigos[0]}` : ''} sin moderador`;
    const hora = (d: Date) => d.toLocaleTimeString('es-MX', { timeZone: 'America/Mexico_City', hour: 'numeric', minute: '2-digit' });
    const cuerpo = `${lista.slice(0, 3).map((s) => `${codigos.length > 1 ? `${s.codigo}, ` : ''}${s.nombre ?? 'Sesión'}, ${hora(s.inicio)}`).join('; ')}${n > 3 ? ` y ${n - 3} más` : ''}. `
      + 'Si se pone después del plazo, el pago espera visto bueno.';
    try {
      await avisarA([correo], { titulo, cuerpo, etiqueta: `sin-moderador-${manana}`, ruta: codigos.length === 1 ? `/operacion/proyectos/${codigos[0]}?tab=calendar` : '/mis-pagos' });
      mandados++;
    } catch (e) {
      console.warn('[cuentas] no se pudo avisar de sesiones sin moderador:', (e as Error).message);
    }
  }
  return mandados;
}
