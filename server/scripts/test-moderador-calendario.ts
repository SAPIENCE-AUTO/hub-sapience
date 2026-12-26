// Pruebas de las moderaciones desde el calendario (dic 2026): el plazo para poner al moderador (por etapas), el tipo de dinámica que sale de la
// columna «Dinámica», la hora en que se puso al moderador (al guardar la celda), cómo una sesión que ya pasó se vuelve moderación en la cuenta de
// quien moderó, las puestas tarde que esperan visto bueno, lo que ve quien lidera, el registro a mano y el aviso de «mañana hay sesiones sin
// moderador». Base en memoria (PGlite) con el esquema real. Todos los datos son inventados.
// uso: env -u DATABASE_URL node server/node_modules/.bin/tsx server/scripts/test-moderador-calendario.ts
process.env.STRICT_OUTPUT = 'true';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { ZiteError } from '../compat/errors';
import { DATE_OID, NUMERIC_OID, TIMESTAMPTZ_OID, parseDate, parseNumeric, parseTimestamptz } from '../compat/datetimeParsers';
import { _fijarSoloParaPruebas } from '../../src/lib/cuentas/reglas';
import { aTiempo, limiteParaModerador, reglaDelDia, sinPago, tipoDeDinamica, yaPaso } from '../../src/lib/cuentas/calendario';
import { _fijarHoy } from '../../src/serverUtils/cuentas/servicio';
import { _fijarAhora, avisarSinModerador, sincronizarCalendario } from '../../src/serverUtils/cuentas/calendario';
import { DDL_MODERADOR_CALENDARIO, anotarLosDeHoy, renombrarColumnas } from './add-moderador-calendario';
import { DDL_CUENTAS_APROBACIONES } from './add-cuentas-aprobaciones';
import getMisPagos from '../../src/api/getMisPagos';
import getPagosEquipo from '../../src/api/getPagosEquipo';
import saveCellValue from '../../src/api/saveCellValue';
import saveModeracion from '../../src/api/saveModeracion';
import deleteModeracion from '../../src/api/deleteModeracion';
import resolvePorAprobarCuenta from '../../src/api/resolvePorAprobarCuenta';
import saveTarifasModeracion from '../../src/api/saveTarifasModeracion';
import savePersonaCuenta from '../../src/api/savePersonaCuenta';

let n = 0;
let fallas = 0;
async function prueba(nombre: string, fn: () => void | Promise<void>) {
  n++;
  try {
    await fn();
    console.log(`ok   ${nombre}`);
  } catch (e) {
    fallas++;
    console.log(`FALLA ${nombre}: ${process.env.VERBOSO ? (e as Error).stack : (e as Error).message.split('\n')[0]}`);
  }
}
const rechazadoPor = (codigo: string, texto?: RegExp) => (e: unknown) => e instanceof ZiteError && e.code === codigo && (!texto || texto.test(e.message));
const mx = (s: string) => new Date(`${s}-06:00`);

// ── reglas puras ─────────────────────────────────────────────────
await prueba('el tipo de dinámica sale de lo que dice la columna «Dinámica»', () => {
  assert.equal(tipoDeDinamica('Sesión online'), 'Sesión de grupo');
  assert.equal(tipoDeDinamica('MICRO SESIONES ONLINE'), 'Sesión de grupo');
  assert.equal(tipoDeDinamica('Mini grupos online'), 'Sesión de grupo');
  assert.equal(tipoDeDinamica('Entrevista presencial'), 'Entrevista');
  assert.equal(tipoDeDinamica('Sesión de entrevista'), 'Entrevista');
  assert.equal(tipoDeDinamica('Triada online'), 'Tríada o díada');
  assert.equal(tipoDeDinamica('Dupla online'), 'Tríada o díada');
  assert.equal(tipoDeDinamica('In-home visit + shop along'), 'Etnografía o acompañamiento');
  assert.equal(tipoDeDinamica('Interacciones on premise'), 'Etnografía o acompañamiento');
  assert.equal(tipoDeDinamica('Salida con amigos'), 'Etnografía o acompañamiento');
  assert.equal(tipoDeDinamica('Prueba participante'), null);
  assert.equal(tipoDeDinamica(''), null);
  assert.equal(tipoDeDinamica(undefined), null);
});
await prueba('el plazo se aprieta por etapas: viernes de la semana en enero, día siguiente en febrero, antes de la sesión desde marzo', () => {
  assert.equal(reglaDelDia('2026-12-30'), 'viernes');
  assert.equal(reglaDelDia('2027-01-31'), 'viernes');
  assert.equal(reglaDelDia('2027-02-01'), 'dia-siguiente');
  assert.equal(reglaDelDia('2027-03-01'), 'antes');
  // Martes 12 de enero: hasta el viernes 15 a medianoche, hora de México.
  assert.equal(limiteParaModerador(mx('2027-01-12T10:00:00')).toISOString(), mx('2027-01-15T23:59:59.999').toISOString());
  // Viernes: ese mismo viernes. Sábado o domingo: el viernes siguiente.
  assert.equal(limiteParaModerador(mx('2027-01-15T18:00:00')).toISOString(), mx('2027-01-15T23:59:59.999').toISOString());
  assert.equal(limiteParaModerador(mx('2027-01-16T11:00:00')).toISOString(), mx('2027-01-22T23:59:59.999').toISOString());
  assert.equal(limiteParaModerador(mx('2027-01-17T11:00:00')).toISOString(), mx('2027-01-22T23:59:59.999').toISOString());
  // Una sesión a las 11 de la noche del día 12 sigue siendo del día 12 en México.
  assert.equal(limiteParaModerador(mx('2027-02-10T23:00:00')).toISOString(), mx('2027-02-11T23:59:59.999').toISOString());
  const marzo = mx('2027-03-03T10:00:00');
  assert.equal(limiteParaModerador(marzo).toISOString(), marzo.toISOString());
  assert.equal(aTiempo(mx('2027-03-03T09:59:00'), marzo), true);
  assert.equal(aTiempo(mx('2027-03-03T10:01:00'), marzo), false);
  assert.equal(aTiempo(mx('2027-02-11T20:00:00'), mx('2027-02-10T10:00:00')), true);
  assert.equal(aTiempo(mx('2027-02-12T00:00:01'), mx('2027-02-10T10:00:00')), false);
});
await prueba('cuándo ya pasó una sesión, y cuáles no se pagan', () => {
  assert.equal(yaPaso(mx('2027-01-12T10:00:00'), 2, mx('2027-01-12T11:59:00')), false);
  assert.equal(yaPaso(mx('2027-01-12T10:00:00'), 2, mx('2027-01-12T12:00:00')), true);
  assert.equal(yaPaso(mx('2027-01-12T10:00:00'), null, mx('2027-01-12T11:00:00')), true);
  assert.equal(sinPago('Cancelada'), true);
  assert.equal(sinPago(' Caída '), true);
  assert.equal(sinPago('Reprogramada'), true);
  assert.equal(sinPago('Realizada'), false);
  assert.equal(sinPago('Por realizar'), false);
  assert.equal(sinPago(null), false);
});

// ── de punta a punta, contra PGlite ──────────────────────────────
_fijarSoloParaPruebas(null);
const pg = await PGlite.create({ parsers: { [DATE_OID]: parseDate, [TIMESTAMPTZ_OID]: parseTimestamptz, [NUMERIC_OID]: parseNumeric } });
const q = async (sql: string, params?: unknown[]) => {
  const r = await pg.query(sql, params as any);
  return { ...r, rowCount: r.affectedRows ?? r.rows.length };
};
(pool as any).query = q;
(pool as any).connect = async () => ({ query: q, release: () => {} });
await pg.exec(
  fs.readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8')
    .replace(/create extension if not exists pg_trgm;.*/g, '')
    .replace(/create index on recruitment_rows using gin \(participant_name gin_trgm_ops\);/, ''),
);
const ddlDe = (archivo: string) => fs.readFileSync(new URL(archivo, import.meta.url), 'utf8').match(/pool\.query\(`([\s\S]*?)`\)/)?.[1];
for (const archivo of ['./add-pagos-management-tables.ts', './add-cuentas-tables.ts', './add-cuentas-pagos.ts']) {
  const ddl = ddlDe(archivo);
  assert.ok(ddl, archivo);
  await pg.exec(ddl!);
}
await pg.exec(DDL_CUENTAS_APROBACIONES);

const id = async (sql: string, params: unknown[]) => (await pg.query<{ id: string }>(`${sql} returning id`, params as any)).rows[0].id;
const usuario = (email: string, nombre: string) => id(`insert into users (email, first_name, last_name, "role") values ($1, $2, 'Prueba', 'Analista')`, [email, nombre]);
const ana = await usuario('ana@ejemplo.test', 'Ana');
const beto = await usuario('beto@ejemplo.test', 'Beto');
const carla = await usuario('carla@ejemplo.test', 'Carla');
const sergio = await usuario('sergio@sapience.com.mx', 'Sergio');
const como = (userId: string, email: string) => ({ user: { id: userId, email } });
const comoAna = como(ana, 'ana@ejemplo.test');
const comoBeto = como(beto, 'beto@ejemplo.test');
const comoCarla = como(carla, 'carla@ejemplo.test');
const comoSergio = como(sergio, 'sergio@sapience.com.mx');
await pg.query(`insert into projects (project_code, full_name, status, lider_id) values ('ALFA', 'ALFA completo', 'En curso', $1)`, [beto]);

// Un calendario de ALFA (con su «Responsable», como los de hoy) y un timeline con su propio «Responsable», que no se toca.
const cal = await id(`insert into boards (board_name, project_code, board_type) values ('Calendario', 'ALFA', 'calendar')`, []);
const tl = await id(`insert into boards (board_name, project_code, board_type) values ('Timeline', 'ALFA', 'pm')`, []);
const columna = (board: string, nombre: string, tipo: string) =>
  id(`insert into board_columns (board_id, column_name, column_type, column_order) values ($1, $2, $3, 1)`, [board, nombre, tipo]);
const colModerador = await columna(cal, 'Responsable', 'Persona');
const colDinamica = await columna(cal, 'Dinámica', 'Texto');
const colStatus = await columna(cal, 'Status', 'Select');
const colTimeline = await columna(tl, 'Responsable', 'Persona');
const sesion = async (nombre: string, inicio: string, dinamica: string | null, horas = 2) => {
  const ev = await id(`insert into calendar_events (event_name, project_code, calendar_name, event_date, duration_hours, board_id) values ($1, 'ALFA', 'Calendario', $2, $3, $4)`,
    [nombre, mx(inicio), horas, cal]);
  if (dinamica) await pg.query(`insert into cell_values (board_id, row_id, column_id, text_value) values ($1, $2, $3, $4)`, [cal, ev, colDinamica, dinamica]);
  return ev;
};
const estado = async (ev: string, valor: string) => {
  await pg.query(`delete from cell_values where row_id = $1 and column_id = $2`, [ev, colStatus]);
  await pg.query(`insert into cell_values (board_id, row_id, column_id, text_value) values ($1, $2, $3, $4)`, [cal, ev, colStatus, valor]);
};
/** Pone (o quita) al moderador como lo hace la pantalla: guardando la celda, a la hora `cuando`. */
const ponerModerador = async (ev: string, userId: string | null, cuando: string) => {
  _fijarAhora(mx(cuando));
  await saveCellValue.run({ boardId: cal, rowId: ev, columnId: colModerador, projectCode: 'ALFA', ...(userId ? { textValue: userId } : {}) } as any, comoBeto);
};
const asignacion = async (ev: string) => {
  const f = (await pg.query<{ user_id: string; asignado_at: Date | string }>(`select user_id, asignado_at from moderador_asignaciones where event_id = $1`, [ev])).rows[0];
  return f && { user_id: f.user_id, asignado_at: new Date(f.asignado_at) };
};
const moderacionDe = async (ev: string) => (await pg.query<any>(`select * from moderaciones where event_id = $1`, [ev])).rows[0];

// Una sesión de antes, con el moderador ya puesto (como las 81 de hoy).
const vieja = await sesion('Sesión vieja', '2026-12-10T10:00:00', 'Sesión online');
await pg.query(`insert into cell_values (board_id, row_id, column_id, text_value, updated_at) values ($1, $2, $3, $4, $5)`, [cal, vieja, colModerador, ana, mx('2026-12-01T09:00:00')]);

await prueba('preparar el calendario: tablas dos veces sin romper nada, «Responsable» pasa a «Moderador» solo en calendarios y se anotan los ya puestos', async () => {
  await pg.exec(DDL_MODERADOR_CALENDARIO);
  await pg.exec(DDL_MODERADOR_CALENDARIO);
  assert.equal(await renombrarColumnas(), 1);
  assert.equal(await renombrarColumnas(), 0);
  const nombres = (await pg.query<{ id: string; column_name: string }>(`select id, column_name from board_columns where id in ($1, $2)`, [colModerador, colTimeline])).rows;
  assert.equal(nombres.find((c) => c.id === colModerador)!.column_name, 'Moderador');
  assert.equal(nombres.find((c) => c.id === colTimeline)!.column_name, 'Responsable');
  assert.equal(await anotarLosDeHoy(), 1);
  assert.equal(await anotarLosDeHoy(), 0);
  const a = await asignacion(vieja);
  assert.equal(a.user_id, ana);
  assert.equal(a.asignado_at.toISOString(), mx('2026-12-01T09:00:00').toISOString());
});

// Tarifas: Ana nivel Base (sesión 2800, entrevista 1500); Carla nivel Junior (sesión 2000, entrevista 1200, sin tríadas).
await saveTarifasModeracion.run({ niveles: [
  { nombre: 'Base', precios: { 'Sesión de grupo': 2800, Entrevista: 1500, 'Tríada o díada': 2200 } },
  { nombre: 'Junior', precios: { 'Sesión de grupo': 2000, Entrevista: 1200 } },
] }, comoSergio);
const niveles: any[] = ((await getPagosEquipo.run({}, comoSergio)) as any).niveles;
const nivel = (nombre: string) => niveles.find((x) => x.nombre === nombre).id;
await savePersonaCuenta.run({ userId: ana, nivelId: nivel('Base'), saldoInicial: 0, fijoMensual: 0, fijoDesde: '2027-01-01' }, comoSergio);
await savePersonaCuenta.run({ userId: carla, nivelId: nivel('Junior'), saldoInicial: 0, fijoMensual: 0, fijoDesde: '2027-01-01' }, comoSergio);

const a = await sesion('Sesión 1, mamás', '2027-01-12T10:00:00', 'Sesión online');
const b = await sesion('Entrevista 1', '2027-01-13T10:00:00', 'Entrevista online', 1);
const c = await sesion('Sesión 2, papás', '2027-01-14T10:00:00', 'Sesión online');
const d = await sesion('Prueba de plataforma', '2027-01-12T18:00:00', 'Prueba participante');
const e = await sesion('Sesión cancelada', '2027-01-12T12:00:00', 'Sesión online');
const f = await sesion('Tríada 1', '2027-01-13T17:00:00', 'Triada online');
const futura = await sesion('Sesión 3, jóvenes', '2027-01-25T10:00:00', 'Sesión online');

await prueba('al guardar la celda se anota quién y cuándo puso al moderador: misma persona, misma hora; otra persona, hora nueva; vacía, se borra', async () => {
  await ponerModerador(a, ana, '2027-01-08T09:00:00');
  assert.equal((await asignacion(a)).asignado_at.toISOString(), mx('2027-01-08T09:00:00').toISOString());
  await ponerModerador(a, ana, '2027-01-11T09:00:00');
  assert.equal((await asignacion(a)).asignado_at.toISOString(), mx('2027-01-08T09:00:00').toISOString());
  await ponerModerador(a, carla, '2027-01-11T10:00:00');
  assert.deepEqual([(await asignacion(a)).user_id, (await asignacion(a)).asignado_at.toISOString()], [carla, mx('2027-01-11T10:00:00').toISOString()]);
  await ponerModerador(a, null, '2027-01-11T11:00:00');
  assert.equal(await asignacion(a), undefined);
  await ponerModerador(a, ana, '2027-01-11T12:00:00');
  assert.equal((await asignacion(a)).user_id, ana);
  // Un «Responsable» de un timeline no es moderador.
  _fijarAhora(mx('2027-01-11T12:00:00'));
  const tarea = await id(`insert into tasks (task_name, project_code) values ('Tarea', 'ALFA')`, []);
  await saveCellValue.run({ boardId: tl, rowId: tarea, columnId: colTimeline, projectCode: 'ALFA', textValue: ana } as any, comoBeto);
  assert.equal(await asignacion(tarea), undefined);
  // El nombre de quien modera llega a la sesión (es lo que lleva la columna «moderador» del Excel del calendario).
  assert.equal((await pg.query<{ attendees: string }>(`select attendees from calendar_events where id = $1`, [a])).rows[0].attendees, 'Ana Prueba');
});

await ponerModerador(b, carla, '2027-01-18T09:00:00'); // tarde: el plazo era el viernes 15
await ponerModerador(e, ana, '2027-01-10T09:00:00');
await estado(e, 'Cancelada');
await ponerModerador(d, ana, '2027-01-10T09:00:00');
await ponerModerador(f, carla, '2027-01-10T09:00:00'); // Carla no tiene precio de tríada
await ponerModerador(futura, ana, '2027-01-19T09:00:00');

_fijarHoy('2027-01-20');
_fijarAhora(mx('2027-01-20T12:00:00'));
await prueba('la sesión que ya pasó cuenta sola para quien moderó, con el precio de su nivel; la de antes del arranque, no', async () => {
  const r: any = await getMisPagos.run({}, comoAna);
  assert.equal(r.cuenta.cuenta.acumulado, 2800);
  const m = r.cuenta.cuenta.movimientos.find((x: any) => x.tipo === 'moderacion');
  assert.equal(m.titulo, '1 sesión de grupo');
  assert.match(m.detalle, /del calendario/);
  assert.equal(m.moderacion.eventId, a);
  assert.equal(await moderacionDe(vieja), undefined);
  // La próxima que va a moderar, con lo que contaría.
  assert.deepEqual(r.cuenta.proximas.map((x: any) => [x.eventId, x.tipo, x.monto]), [[futura, 'Sesión de grupo', 2800]]);
});
await prueba('cancelada, sin dinámica reconocida o sin precio: no cuenta', async () => {
  assert.equal(await moderacionDe(e), undefined);
  assert.equal(await moderacionDe(d), undefined);
  assert.equal(await moderacionDe(f), undefined);
});
await prueba('moderador puesto tarde: queda en espera, no cuenta y quien moderó lo ve', async () => {
  const m = await moderacionDe(b);
  assert.equal(m.estado, 'Por validar');
  assert.equal(m.user_id, carla);
  const r: any = await getMisPagos.run({}, comoCarla);
  assert.equal(r.cuenta.cuenta.acumulado, 0);
  assert.deepEqual(r.cuenta.enEspera.map((x: any) => [x.eventId, x.monto, x.motivo]), [[b, 1200, 'tarde']]);
});
await prueba('quien lidera ve lo que falta en sus sesiones: sin moderador, sin dinámica, sin precio y puestas tarde', async () => {
  const r: any = await getMisPagos.run({}, comoBeto);
  const por = Object.fromEntries(r.registro.pendientes.map((p: any) => [p.eventId, p.motivo]));
  assert.deepEqual(por, { [b]: 'tarde', [c]: 'sin-moderador', [d]: 'sin-tipo', [f]: 'sin-precio' });
  assert.equal(r.registro.pendientes.find((p: any) => p.eventId === b).monto, 1200);
  assert.equal(r.plazo.hoy, 'a más tardar el viernes de la semana de la sesión');
  assert.equal(r.plazo.etapas.length, 3);
  // Las del calendario no se corrigen a mano.
  const delCal = r.registro.recientes.find((x: any) => x.eventId === a);
  assert.equal(delCal.puedo, false);
  await assert.rejects(() => deleteModeracion.run({ id: delCal.id } as any, comoBeto), rechazadoPor('BAD_REQUEST', /calendario/));
  await assert.rejects(() => saveModeracion.run({ id: delCal.id, userId: ana, projectId: delCal.projectId, fecha: '2027-01-12', tipo: 'Sesión de grupo', cantidad: 1 } as any, comoSergio),
    rechazadoPor('BAD_REQUEST', /calendario/));
});
await prueba('Ricardo, Luis o Sergio aprueban (o no) las puestas tarde; nadie más', async () => {
  const eq: any = await getPagosEquipo.run({}, comoSergio);
  assert.deepEqual(eq.porAprobar.map((x: any) => [x.persona, x.codigo, x.monto, x.nombre]), [['Carla Prueba', 'ALFA', 1200, 'Entrevista 1']]);
  const pa = eq.porAprobar[0];
  assert.equal(pa.puestoAt, mx('2027-01-18T09:00:00').toISOString());
  assert.equal(pa.limite, mx('2027-01-15T23:59:59.999').toISOString());
  assert.equal(pa.fijo, true);
  await assert.rejects(() => resolvePorAprobarCuenta.run({ origen: 'moderacion', id: pa.id, aprobar: true }, comoBeto), rechazadoPor('FORBIDDEN'));
  // El precio de las del calendario no se cambia al aprobar.
  await resolvePorAprobarCuenta.run({ origen: 'moderacion', id: pa.id, aprobar: true, precio: 99999 }, comoSergio);
  await assert.rejects(() => resolvePorAprobarCuenta.run({ origen: 'moderacion', id: pa.id, aprobar: false }, comoSergio), rechazadoPor('NOT_FOUND'));
  const r: any = await getMisPagos.run({}, comoCarla);
  assert.equal(r.cuenta.cuenta.acumulado, 1200);
  assert.deepEqual(r.cuenta.enEspera, []);
  // Ya aprobada, la sincronización no la vuelve a poner en espera.
  await sincronizarCalendario();
  assert.equal((await moderacionDe(b)).estado, 'Validada');
});
await prueba('nadie aprueba su propia moderación puesta tarde, ni siendo Ricardo, Luis o Sergio', async () => {
  const g = await sesion('Sesión 5, abuelas', '2027-01-13T12:00:00', 'Sesión online');
  await saveTarifasModeracion.run({ niveles: [
    { id: nivel('Base'), nombre: 'Base', precios: { 'Sesión de grupo': 2800, Entrevista: 1500, 'Tríada o díada': 2200 } },
    { id: nivel('Junior'), nombre: 'Junior', precios: { 'Sesión de grupo': 2000, Entrevista: 1200 } },
  ] } as any, comoSergio);
  await savePersonaCuenta.run({ userId: sergio, nivelId: nivel('Base'), saldoInicial: 0, fijoMensual: 0, fijoDesde: '2027-01-01' }, comoSergio);
  await ponerModerador(g, sergio, '2027-01-19T09:00:00');
  _fijarAhora(mx('2027-01-20T12:00:00'));
  await sincronizarCalendario();
  const m = await moderacionDe(g);
  assert.equal(m.estado, 'Por validar');
  await assert.rejects(() => resolvePorAprobarCuenta.run({ origen: 'moderacion', id: m.id, aprobar: true }, comoSergio), rechazadoPor('FORBIDDEN', /tuyo/));
  assert.equal((await moderacionDe(g)).estado, 'Por validar');
  await pg.query(`delete from moderaciones where event_id = $1`, [g]);
  await pg.query(`delete from calendar_events where id = $1`, [g]);
});
await prueba('si la sesión se cancela después, se quita; si vuelve, regresa; el precio queda fijo aunque cambie la tarifa', async () => {
  await estado(a, 'Cancelada');
  assert.equal(((await getMisPagos.run({}, comoAna)) as any).cuenta.cuenta.acumulado, 0);
  await saveTarifasModeracion.run({ niveles: [
    { id: nivel('Base'), nombre: 'Base', precios: { 'Sesión de grupo': 3000, Entrevista: 1500, 'Tríada o díada': 2200 } },
    { id: nivel('Junior'), nombre: 'Junior', precios: { 'Sesión de grupo': 2000, Entrevista: 1200 } },
  ] } as any, comoSergio);
  await estado(a, 'Realizada');
  assert.equal(((await getMisPagos.run({}, comoAna)) as any).cuenta.cuenta.acumulado, 3000);
  await saveTarifasModeracion.run({ niveles: [
    { id: nivel('Base'), nombre: 'Base', precios: { 'Sesión de grupo': 3500, Entrevista: 1500, 'Tríada o díada': 2200 } },
    { id: nivel('Junior'), nombre: 'Junior', precios: { 'Sesión de grupo': 2000, Entrevista: 1200 } },
  ] } as any, comoSergio);
  assert.equal(((await getMisPagos.run({}, comoAna)) as any).cuenta.cuenta.acumulado, 3000);
});
await prueba('si se cambia al moderador después del plazo, la moderación pasa a la otra persona y espera visto bueno', async () => {
  await ponerModerador(a, carla, '2027-01-19T09:00:00');
  _fijarAhora(mx('2027-01-20T12:00:00'));
  await sincronizarCalendario();
  const m = await moderacionDe(a);
  assert.deepEqual([m.user_id, m.estado, Number(m.precio)], [carla, 'Por validar', 2000]);
  assert.equal(((await getMisPagos.run({}, comoAna)) as any).cuenta.cuenta.acumulado, 0);
  // Correr la sincronización otra vez no cambia nada.
  assert.deepEqual(await sincronizarCalendario(), { creadas: 0, cambiadas: 0, borradas: 0 });
});
await prueba('a mano: las dinámicas del calendario no se registran si ese día el proyecto tiene sesiones; lo demás sí; Ricardo, Luis o Sergio pueden', async () => {
  const projectId = (await pg.query<{ id: string }>(`select id from projects where project_code = 'ALFA'`)).rows[0].id;
  const registrar = (ctx: ReturnType<typeof como>, extra: Record<string, unknown>) =>
    saveModeracion.run({ userId: ana, projectId, fecha: '2027-01-12', tipo: 'Sesión de grupo', cantidad: 1, ...extra } as any, ctx);
  await assert.rejects(() => registrar(comoBeto, {}), rechazadoPor('BAD_REQUEST', /calendario/));
  // Lo que no vive en el calendario sí se manda, aunque no tenga precio: el precio lo ponen al aprobar.
  const seg: any = await registrar(comoBeto, { tipo: 'Seguimiento', precio: null, nota: 'Llamadas de seguimiento' });
  const fila = (await pg.query<any>(`select estado, precio from moderaciones where id = $1`, [seg.id])).rows[0];
  assert.equal(fila.estado, 'Por validar');
  await registrar(comoBeto, { fecha: '2027-01-11' });
  await registrar(comoSergio, {});
  await pg.query(`delete from moderaciones where event_id is null`);
});
await prueba('aviso a quien lidera: mañana hay sesiones sin moderador (una vez por líder, con la liga a su calendario)', async () => {
  assert.equal(await avisarSinModerador(mx('2027-01-13T10:00:00')), 1);
  assert.equal(await avisarSinModerador(mx('2027-01-14T10:00:00')), 0);
  assert.equal(await avisarSinModerador(mx('2026-12-20T10:00:00')), 0);
});
await prueba('sin las tablas nuevas, guardar la celda del moderador sigue funcionando', async () => {
  await pg.exec(`drop table moderador_asignaciones`);
  _fijarAhora(mx('2027-01-20T12:00:00'));
  await ponerModerador(c, ana, '2027-01-20T12:00:00');
  const celda = (await pg.query(`select text_value from cell_values where row_id = $1 and column_id = $2`, [c, colModerador])).rows[0] as any;
  assert.equal(celda.text_value, ana);
  assert.equal(((await getMisPagos.run({}, comoAna)) as any).sinTablas, true);
});

console.log(`\n${n - fallas}/${n} pruebas pasan`);
process.exit(fallas ? 1 : 0);
