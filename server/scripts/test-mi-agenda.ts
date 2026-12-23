// Pruebas de «Mi agenda» del Inicio (docs/inicio.md): la semana y los días en la hora de México, que una sesión del Hub que también llegó por Outlook
// salga una sola vez, cómo se acomodan las citas en la vista de semana, quién ve qué sesión del Hub (invitado por correo exacto o «Responsable»), lo que
// se lee de Outlook (todas las citas, sin canceladas ni rechazadas; las de todo el día sin correrse de día) y el servicio completo (getMiAgenda) contra
// una base en memoria (PGlite, esquema real) y un Microsoft de mentira. Cualquier llamada a otra dirección hace fallar la prueba. Datos inventados.
// uso: node server/node_modules/.bin/tsx server/scripts/test-mi-agenda.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { DATE_OID, NUMERIC_OID, TIMESTAMPTZ_OID, parseDate, parseNumeric, parseTimestamptz } from '../compat/datetimeParsers';
import getMiAgenda from '../../src/api/getMiAgenda';
import { fetchCalendarEvents, fetchCalendarMeetings } from '../../src/serverUtils/graphMeetings';
import { sesionesDelHub } from '../../src/serverUtils/inicio/agenda';
import {
  acomodarDia, citasPorDia, diaEnMexico, esLaMismaSesion, hora, horaDelDia, horarioDeLaSemana, momentoDe, moverSemana, nombreDelDia,
  semanaDe, textoDeLaSemana, unirAgenda, type CitaDeAgenda, type JuntaDeAgenda, type SesionDelHub,
} from '../../src/lib/agenda';

let n = 0;
let fallas = 0;
async function prueba(nombre: string, fn: () => void | Promise<void>) {
  n++;
  try {
    await fn();
    console.log(`ok   ${nombre}`);
  } catch (e) {
    fallas++;
    console.log(`FALLA ${nombre}: ${(e as Error).message.split('\n')[0]}`);
  }
}
async function falla(f: () => Promise<unknown>): Promise<any> {
  try { await f(); } catch (e) { return e; }
  return assert.fail('debía fallar y no falló');
}

// ═══ La semana y los días (sin base ni red) ═══

await prueba('la semana va de lunes a domingo en la hora de México, aunque en UTC ya sea otro día', () => {
  const s = semanaDe('2026-12-23T18:00:00Z'); // miércoles 23
  assert.deepEqual(s.dias, ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']);
  assert.equal(s.desde.toISOString(), '2026-12-21T06:00:00.000Z');
  assert.equal(s.hasta.toISOString(), '2026-12-28T06:00:00.000Z');
  // Domingo 27 a las 9 pm en México = lunes 28 a las 3 am en UTC: sigue siendo la semana del 21.
  assert.equal(semanaDe('2026-12-28T03:00:00Z').dias[0], '2026-12-21');
  assert.equal(semanaDe('2026-12-28T06:00:00Z').dias[0], '2026-12-28');
});

await prueba('las flechas mueven una semana completa, también al cruzar de año', () => {
  const s = semanaDe('2026-12-23T18:00:00Z');
  assert.equal(moverSemana(s, 1).dias[0], '2026-12-28');
  assert.equal(moverSemana(s, 1).dias[6], '2027-01-03');
  assert.equal(moverSemana(s, -1).dias[0], '2026-12-14');
  assert.equal(textoDeLaSemana(moverSemana(s, 1).dias), '28 dic – 3 ene');
  assert.equal(textoDeLaSemana(s.dias), '21 – 27 dic');
});

await prueba('una junta a las 11:30 pm es de ese día, no del siguiente', () => {
  const tarde = '2026-12-24T05:30:00Z'; // miércoles 23, 11:30 pm en México
  assert.equal(diaEnMexico(tarde), '2026-12-23');
  const mapa = citasPorDia([{ key: 'a', tipo: 'outlook', subject: 'Tarde', start: tarde, end: '2026-12-24T06:00:00Z' }], semanaDe(tarde).dias);
  assert.equal(mapa.get('2026-12-23')!.length, 1);
  assert.equal(mapa.get('2026-12-24')!.length, 0);
  assert.equal(hora(tarde), '11:30 pm');
  assert.equal(horaDelDia(tarde), 23.5);
});

await prueba('«Hoy», «Mañana», «Ayer» y el nombre del día', () => {
  const ahora = Date.parse('2026-12-23T18:00:00Z');
  assert.equal(nombreDelDia('2026-12-23', ahora).titulo, 'Hoy');
  assert.equal(nombreDelDia('2026-12-23', ahora).fecha, 'miércoles 23 dic');
  assert.equal(nombreDelDia('2026-12-24', ahora).titulo, 'Mañana');
  assert.equal(nombreDelDia('2026-12-22', ahora).titulo, 'Ayer');
  assert.deepEqual(nombreDelDia('2026-12-26', ahora), { titulo: 'Sábado', fecha: '26 dic' });
});

await prueba('antes, en curso y después de una cita', () => {
  const c = { start: '2026-12-23T18:00:00Z', end: '2026-12-23T19:00:00Z' };
  assert.equal(momentoDe(c, Date.parse('2026-12-23T17:59:00Z')), 'antes');
  assert.equal(momentoDe(c, Date.parse('2026-12-23T18:30:00Z')), 'en-curso');
  assert.equal(momentoDe(c, Date.parse('2026-12-23T19:01:00Z')), 'despues');
});

// ═══ Juntar Outlook con las sesiones del Hub ═══

const SEMANA = semanaDe('2026-12-23T18:00:00Z');
const junta = (key: string, subject: string, start: string, extra: Partial<JuntaDeAgenda> = {}): JuntaDeAgenda =>
  ({ key, subject, start, end: new Date(Date.parse(start) + 3600_000).toISOString(), ...extra });
const sesionHub = (id: string, nombre: string, inicio: string, extra: Partial<SesionDelHub> = {}): SesionDelHub =>
  ({ id, nombre, inicio, fin: new Date(Date.parse(inicio) + 2 * 3600_000).toISOString(), projectCode: 'PRY-1', proyecto: 'Estudio uno', ...extra });

await prueba('la invitación de Outlook de una sesión del Hub sale una sola vez, con la marca del proyecto', () => {
  const citas = unirAgenda(
    [junta('cal-1', 'Sesión 3 CDMX', '2026-12-24T00:02:00Z', { joinUrl: 'https://teams.ejemplo.test/x', graphEventId: 'g1' })],
    [sesionHub('e1', 'sesión 3  cdmx', '2026-12-24T00:00:00Z', { lugar: 'Sala Gesell 2', perfil: 'Mamás de 25 a 35' })],
    SEMANA.desde, SEMANA.hasta,
  );
  assert.equal(citas.length, 1);
  assert.equal(citas[0].tipo, 'outlook');
  assert.equal(citas[0].joinUrl, 'https://teams.ejemplo.test/x', 'conserva la liga y con ella el Notetaker');
  assert.deepEqual(citas[0].hub, { eventoId: 'e1', projectCode: 'PRY-1', proyecto: 'Estudio uno', perfil: 'Mamás de 25 a 35' });
  assert.equal(citas[0].lugar, 'Sala Gesell 2', 'si Outlook no trae lugar, se toma el del Hub');
});

await prueba('no se juntan si cambia la hora (más de 5 minutos) o el nombre', () => {
  assert.equal(esLaMismaSesion({ subject: 'Sesión 3', start: '2026-12-24T00:06:00Z' }, { nombre: 'Sesión 3', inicio: '2026-12-24T00:00:00Z' }), false);
  assert.equal(esLaMismaSesion({ subject: 'Sesión 4', start: '2026-12-24T00:00:00Z' }, { nombre: 'Sesión 3', inicio: '2026-12-24T00:00:00Z' }), false);
  assert.equal(esLaMismaSesion({ subject: 'PRY-1 Sesión 3', start: '2026-12-24T00:00:00Z' }, { nombre: 'Sesión 3', inicio: '2026-12-24T00:00:00Z' }), true);
  const citas = unirAgenda(
    [junta('cal-1', 'Sesión 4', '2026-12-24T00:00:00Z')],
    [sesionHub('e1', 'Sesión 3', '2026-12-24T00:00:00Z')],
    SEMANA.desde, SEMANA.hasta,
  );
  assert.deepEqual(citas.map((c) => c.tipo).sort(), ['hub', 'outlook']);
});

await prueba('dos invitaciones iguales no se pegan a la misma sesión', () => {
  const citas = unirAgenda(
    [junta('cal-1', 'Sesión 3', '2026-12-24T00:00:00Z'), junta('cal-2', 'Sesión 3', '2026-12-24T00:00:00Z')],
    [sesionHub('e1', 'Sesión 3', '2026-12-24T00:00:00Z')],
    SEMANA.desde, SEMANA.hasta,
  );
  assert.equal(citas.filter((c) => c.hub).length, 1);
  assert.equal(citas.length, 2);
});

await prueba('solo queda lo de la semana; las de todo el día se cruzan por día; las de todo el día van primero', () => {
  const citas = unirAgenda(
    [
      junta('cal-dentro', 'Dentro', '2026-12-22T16:00:00Z'),
      junta('cal-fuera', 'Fuera', '2026-12-29T16:00:00Z'),
      junta('rec-suelta', 'Grabación vieja', '2026-11-02T16:00:00Z', { recording: { id: 'r1', hasTranscript: true } }),
      junta('cal-vacaciones', 'Vacaciones', '2026-12-18T00:00:00Z', { todoElDia: true, dia: '2026-12-18', diaFin: '2026-12-23' }),
      junta('cal-lunes-siguiente', 'Día del lunes que sigue', '2026-12-28T00:00:00Z', { todoElDia: true, dia: '2026-12-28', diaFin: '2026-12-29' }),
    ],
    [], SEMANA.desde, SEMANA.hasta,
  );
  assert.deepEqual(citas.map((c) => c.key), ['cal-vacaciones', 'cal-dentro']);
  const mapa = citasPorDia(citas, SEMANA.dias);
  assert.equal(mapa.get('2026-12-21')!.length, 1, 'las vacaciones salen el lunes');
  assert.equal(mapa.get('2026-12-22')!.length, 2, 'y el martes (el 23 ya no: Outlook guarda el día siguiente al último)');
  assert.equal(mapa.get('2026-12-23')!.length, 0);
});

await prueba('una sesión de tu proyecto que no te asignaron se marca; si te llegó por Outlook, ya es tuya', () => {
  const citas = unirAgenda(
    [junta('cal-1', 'Sesión 3', '2026-12-24T00:00:00Z')],
    [sesionHub('e1', 'Sesión 3', '2026-12-24T00:00:00Z', { delEquipo: true }), sesionHub('e2', 'Sesión 4', '2026-12-24T03:00:00Z', { delEquipo: true, perfil: 'Papás' })],
    SEMANA.desde, SEMANA.hasta,
  );
  assert.equal(citas.find((c) => c.key === 'cal-1')!.hub!.delEquipo, undefined);
  assert.equal(citas.find((c) => c.key === 'hub-e2')!.hub!.delEquipo, true);
  assert.equal(citas.find((c) => c.key === 'hub-e2')!.hub!.perfil, 'Papás');
});

await prueba('las grabaciones sueltas se marcan como tales', () => {
  const [c] = unirAgenda([junta('rec-1', 'Entrevista', '2026-12-22T16:00:00Z', { recording: { id: 'r1', hasTranscript: true } })], [], SEMANA.desde, SEMANA.hasta);
  assert.equal(c.tipo, 'grabacion');
});

// ═══ Vista de semana ═══

const citaH = (key: string, ini: string, fin: string): CitaDeAgenda => ({ key, tipo: 'outlook', subject: key, start: ini, end: fin });

await prueba('las citas que se enciman van lado a lado; las que no, a todo lo ancho', () => {
  const u = acomodarDia([
    citaH('a', '2026-12-23T16:00:00Z', '2026-12-23T17:00:00Z'), // 10 a 11
    citaH('b', '2026-12-23T16:30:00Z', '2026-12-23T17:30:00Z'), // 10:30 a 11:30
    citaH('c', '2026-12-23T19:00:00Z', '2026-12-23T20:00:00Z'), // 1 a 2 pm
  ]);
  const de = (k: string) => u.find((x) => x.cita.key === k)!;
  assert.deepEqual([de('a').columna, de('a').columnas], [0, 2]);
  assert.deepEqual([de('b').columna, de('b').columnas], [1, 2]);
  assert.deepEqual([de('c').columna, de('c').columnas], [0, 1]);
  assert.equal(de('a').desde, 10);
  assert.equal(de('b').hasta, 11.5);
});

await prueba('una cita muy corta se ve (un cuarto de hora mínimo) y una que pasa de medianoche llega al final del día', () => {
  const u = acomodarDia([
    citaH('corta', '2026-12-23T16:00:00Z', '2026-12-23T16:05:00Z'),
    citaH('noche', '2026-12-24T04:00:00Z', '2026-12-24T07:00:00Z'), // 10 pm a 1 am
  ]);
  assert.equal(u.find((x) => x.cita.key === 'corta')!.hasta, 10.25);
  assert.equal(u.find((x) => x.cita.key === 'noche')!.hasta, 24);
  assert.deepEqual(horarioDeLaSemana(u), { desde: 8, hasta: 24 });
  assert.deepEqual(horarioDeLaSemana([]), { desde: 8, hasta: 19 });
});

// ═══ Base en memoria y Microsoft de mentira ═══

const pg = await PGlite.create({ parsers: { [DATE_OID]: parseDate, [TIMESTAMPTZ_OID]: parseTimestamptz, [NUMERIC_OID]: parseNumeric } });
const q = async (sql: string, params?: unknown[]) => {
  const r = params && params.length ? await pg.query(sql, params as any) : await pg.exec(sql).then((rs) => rs[rs.length - 1]);
  return { ...r, rowCount: (r as any).affectedRows ?? r.rows.length };
};
(pool as any).query = q;
(pool as any).connect = async () => ({ query: q, release: () => {} });
await pg.exec(
  fs.readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8')
    .replace(/create extension if not exists pg_trgm;.*/g, '')
    .replace(/create index on recruitment_rows using gin \(participant_name gin_trgm_ops\);/, ''),
);

const ANA = 'ana@ejemplo.test';
const anaId = (await pg.query<{ id: string }>(`insert into users (email, first_name) values ($1, 'Ana') returning id`, [ANA])).rows[0].id;
const betoId = (await pg.query<{ id: string }>(`insert into users (email, first_name) values ('beto@ejemplo.test', 'Beto') returning id`)).rows[0].id;
const pry1 = (await pg.query<{ id: string }>(`insert into projects (project_code, full_name, status) values ('PRY-1', 'Estudio uno', 'En curso') returning id`)).rows[0].id;
await pg.query(`insert into projects (project_code, full_name, status, lider_id) values ('PRY-2', 'Estudio dos', 'En curso', $1)`, [betoId]);
await pg.query(`insert into projects_analistas (project_id, user_id) values ($1, $2)`, [pry1, anaId]); // Ana está en el equipo de PRY-1, no en el de PRY-2
const tablero = (await pg.query<{ id: string }>(`insert into boards (project_code, board_name) values ('PRY-1', 'Calendario') returning id`)).rows[0].id;
const tableroBorrado = (await pg.query<{ id: string }>(`insert into boards (project_code, board_name, deleted_at) values ('PRY-1', 'Viejo', now()) returning id`)).rows[0].id;
const responsable = (await pg.query<{ id: string }>(`insert into board_columns (board_id, column_name, column_type) values ($1, 'Responsable', 'Persona') returning id`, [tablero])).rows[0].id;
const notas = (await pg.query<{ id: string }>(`insert into board_columns (board_id, column_name, column_type) values ($1, 'Notas', 'Texto') returning id`, [tablero])).rows[0].id;
const perfil = (await pg.query<{ id: string }>(`insert into board_columns (board_id, column_name, column_type) values ($1, 'Perfil', 'Texto') returning id`, [tablero])).rows[0].id;

// La semana que sigue a la de hoy, para que todo caiga a futuro (la regla del rango no acepta fechas absurdas).
const SEM = moverSemana(semanaDe(Date.now()), 1);
const enLaSemana = (diaIdx: number, horaMx: number) => new Date(`${SEM.dias[diaIdx]}T${String(horaMx).padStart(2, '0')}:00:00-06:00`);
const evento = async (nombre: string, cuando: Date, o: { invitados?: string; board?: string; horas?: number; lugar?: string; proyecto?: string } = {}) =>
  (await pg.query<{ id: string }>(
    `insert into calendar_events (event_name, project_code, event_date, duration_hours, location, invite_emails, board_id) values ($1, $7, $2, $3, $4, $5, $6) returning id`,
    [nombre, cuando, o.horas ?? null, o.lugar ?? null, o.invitados ?? null, o.board ?? tablero, o.proyecto ?? 'PRY-1'],
  )).rows[0].id;
const celda = (row: string, col: string, valor: string, borrada = false) => pg.query(
  `insert into cell_values (board_id, row_id, column_id, text_value, deleted_at) values ($1, $2, $3, $4, $5)`,
  [tablero, row, col, valor, borrada ? '2026-12-01T00:00:00Z' : null],
);

const eInvitada = await evento('Sesión 1', enLaSemana(0, 18), { invitados: 'beto@ejemplo.test, ANA@ejemplo.test', horas: 2, lugar: 'Sala Gesell 2' });
const eParecida = await evento('Sesión 2', enLaSemana(0, 20), { invitados: 'mariana@ejemplo.test;anaa@ejemplo.test' });
const eResponsable = await evento('Sesión 3', enLaSemana(1, 18));
await celda(eResponsable, responsable, anaId);
await celda(eInvitada, perfil, '  Mamás de 25 a 35, NSE C  ');
await celda(eResponsable, perfil, 'Perfil borrado', true);
const eTexto = await evento('Sesión 4', enLaSemana(1, 19));
await celda(eTexto, notas, anaId); // su id en una columna que no es de persona no cuenta
const eCeldaBorrada = await evento('Sesión 5', enLaSemana(2, 18));
await celda(eCeldaBorrada, responsable, anaId, true);
await evento('Sesión 6 (tablero borrado)', enLaSemana(2, 19), { invitados: ANA, board: tableroBorrado });
await evento('Sesión 7 (otra semana)', new Date(SEM.hasta.getTime() + 3600_000), { invitados: ANA });
const eDeBeto = await evento('Sesión 8', enLaSemana(3, 18));
await celda(eDeBeto, responsable, betoId);
const eConNombre = await evento('Sesión 9', enLaSemana(3, 20), { invitados: 'Beto Ruiz <beto@ejemplo.test>;\n"Ana Pérez" <Ana@Ejemplo.test>' });
const eOtroProyecto = await evento('Sesión 10', enLaSemana(4, 18), { proyecto: 'PRY-2' });

await prueba('sesiones del Hub: le salen las suyas (invitada con su correo exacto, sin importar mayúsculas, o «Responsable»)', async () => {
  const s = await sesionesDelHub(ANA, anaId, SEM.desde, SEM.hasta);
  assert.deepEqual(s.map((x) => x.id), [eInvitada, eResponsable, eConNombre]);
  assert.ok(s.every((x) => !x.delEquipo));
  const [primera] = s;
  assert.equal(primera.nombre, 'Sesión 1');
  assert.equal(primera.projectCode, 'PRY-1');
  assert.equal(primera.proyecto, 'Estudio uno');
  assert.equal(primera.lugar, 'Sala Gesell 2');
  assert.equal(primera.perfil, 'Mamás de 25 a 35, NSE C');
  assert.equal(s[1].perfil, undefined, 'una celda de perfil borrada no cuenta');
  assert.equal(Date.parse(primera.fin) - Date.parse(primera.inicio), 2 * 3600_000);
  assert.equal(Date.parse(s[1].fin) - Date.parse(s[1].inicio), 3600_000, 'sin duración: una hora');
  assert.ok(!s.some((x) => x.id === eParecida), 'mariana@ y anaa@ no son ana@');
  assert.ok(!s.some((x) => x.id === eTexto || x.id === eCeldaBorrada || x.id === eDeBeto));
});

await prueba('sesiones del Hub: a otra persona no le salen las de Ana', async () => {
  const s = await sesionesDelHub('beto@ejemplo.test', betoId, SEM.desde, SEM.hasta);
  assert.deepEqual(s.map((x) => x.id), [eInvitada, eDeBeto, eConNombre]);
});

await prueba('«Ver las de mis proyectos»: salen las demás de sus proyectos marcadas, nunca las de proyectos donde no está', async () => {
  const s = await sesionesDelHub(ANA, anaId, SEM.desde, SEM.hasta, { equipo: true });
  const marca = Object.fromEntries(s.map((x) => [x.id, x.delEquipo === true]));
  assert.deepEqual(marca, {
    [eInvitada]: false, [eParecida]: true, [eResponsable]: false, [eTexto]: true, [eCeldaBorrada]: true, [eDeBeto]: true, [eConNombre]: false,
  });
  assert.ok(!(eOtroProyecto in marca), 'PRY-2 no es de Ana');
  // Beto es líder de PRY-2 y no está en el equipo de PRY-1.
  const b = await sesionesDelHub('beto@ejemplo.test', betoId, SEM.desde, SEM.hasta, { equipo: true });
  assert.deepEqual(b.map((x) => [x.id, x.delEquipo === true]), [[eInvitada, false], [eDeBeto, false], [eConNombre, false], [eOtroProyecto, true]]);
});

process.env.MS_TENANT_ID = 'tenant-de-mentira';
process.env.MS_CLIENT_ID = 'cliente-de-mentira';
process.env.MS_CLIENT_SECRET = 'secreto-de-mentira';
const horaGraph = (d: Date) => d.toISOString().slice(0, -1) + '0000';
const ev = (id: string, subject: string, inicio: Date, extra: Record<string, unknown> = {}) => ({
  id, subject, start: { dateTime: horaGraph(inicio), timeZone: 'UTC' }, end: { dateTime: horaGraph(new Date(inicio.getTime() + 3600_000)), timeZone: 'UTC' }, ...extra,
});
const teams = { isOnlineMeeting: true, onlineMeeting: { joinUrl: 'https://teams.ejemplo.test/l/meetup-join/abc' } };
const CALENDARIO = [
  ev('g-sesion', 'Sesión 1', enLaSemana(0, 18), teams), // la invitación de Outlook de la sesión del Hub
  ev('g-presencial', 'Comida con el equipo', enLaSemana(1, 14), { location: { displayName: 'Restaurante' } }),
  ev('g-privada', 'Dentista', enLaSemana(1, 9), { sensitivity: 'private' }),
  ev('g-cancelada', 'Cancelada', enLaSemana(2, 10), { ...teams, isCancelled: true }),
  ev('g-rechazada', 'Rechazada', enLaSemana(2, 11), { ...teams, responseStatus: { response: 'declined' } }),
  { id: 'g-todo', subject: 'Día inhábil', isAllDay: true, start: { dateTime: `${SEM.dias[4]}T00:00:00.0000000`, timeZone: 'UTC' }, end: { dateTime: `${SEM.dias[5]}T00:00:00.0000000`, timeZone: 'UTC' } },
];
let graphCaido = false;
const pedidos: string[] = [];
globalThis.fetch = (async (input: any) => {
  const url: string = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const json = (obj: unknown, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });
  if (url.startsWith('https://login.microsoftonline.com/')) return json({ access_token: 'token-de-mentira', expires_in: 3600 });
  if (url.startsWith('https://graph.microsoft.com/v1.0/users/') && url.includes('/calendar/calendarView?')) {
    pedidos.push(url);
    if (graphCaido) return json({ error: { code: 'ServiceUnavailable', message: 'Microsoft de mentira caído' } }, 502);
    return json({ value: CALENDARIO });
  }
  throw new Error(`La prueba intentó salir a la red: ${url}`);
}) as typeof fetch;

await prueba('Outlook para la agenda: todas las citas menos canceladas y rechazadas, con lugar, privada y todo el día', async () => {
  const citas = await fetchCalendarEvents(ANA, SEM.desde, SEM.hasta);
  assert.deepEqual(citas.map((c) => c.id).sort(), ['g-presencial', 'g-privada', 'g-sesion', 'g-todo']);
  const de = (id: string) => citas.find((c) => c.id === id)!;
  assert.equal(de('g-sesion').provider, 'teams');
  assert.equal(de('g-presencial').lugar, 'Restaurante');
  assert.equal(de('g-presencial').joinUrl, undefined);
  assert.equal(de('g-privada').privada, true);
  assert.equal(de('g-todo').todoElDia, true);
  assert.equal(de('g-todo').dia, SEM.dias[4], 'el día tal cual, sin pasar por UTC');
  assert.equal(de('g-todo').diaFin, SEM.dias[5]);
  assert.ok(pedidos.at(-1)!.includes('isAllDay,location,sensitivity,responseStatus'));
});

await prueba('el Notetaker sigue igual: solo juntas con liga, y no pide los campos nuevos', async () => {
  const juntas = await fetchCalendarMeetings(ANA, SEM.desde, SEM.hasta);
  assert.deepEqual(juntas.map((j) => j.id).sort(), ['g-rechazada', 'g-sesion']);
  assert.ok(!pedidos.at(-1)!.includes('isAllDay'));
});

const ctx = { user: { id: anaId, email: ANA } } as any;
const consultar = (pedido: any) => getMiAgenda.run(pedido, ctx) as Promise<{ citas: CitaDeAgenda[]; calendarioDisponible: boolean }>;

await prueba('getMiAgenda: junta Outlook y Hub sin repetir la sesión, y deja fuera lo que no es suyo', async () => {
  const r = await consultar({ desde: SEM.desde.toISOString(), hasta: SEM.hasta.toISOString() });
  assert.equal(r.calendarioDisponible, true);
  const sesion1 = r.citas.filter((c) => c.subject === 'Sesión 1');
  assert.equal(sesion1.length, 1, 'la Sesión 1 una sola vez');
  assert.equal(sesion1[0].tipo, 'outlook');
  assert.equal(sesion1[0].hub?.projectCode, 'PRY-1');
  assert.equal(sesion1[0].joinUrl, 'https://teams.ejemplo.test/l/meetup-join/abc');
  assert.equal(sesion1[0].hub?.proyecto, 'Estudio uno');
  assert.equal(sesion1[0].hub?.perfil, 'Mamás de 25 a 35, NSE C');
  const sesion3 = r.citas.find((c) => c.subject === 'Sesión 3')!;
  assert.equal(sesion3.tipo, 'hub');
  assert.deepEqual(
    r.citas.map((c) => c.subject).sort(),
    ['Comida con el equipo', 'Dentista', 'Día inhábil', 'Sesión 1', 'Sesión 3', 'Sesión 9'],
  );
  assert.equal(r.citas[0].subject, 'Día inhábil', 'las de todo el día primero');
  assert.ok(r.citas.every((c) => !c.hub?.delEquipo));
});

await prueba('getMiAgenda con «Ver las de mis proyectos»: suma las de su equipo marcadas, sin repetir la que ya llegó por Outlook', async () => {
  const r = await consultar({ desde: SEM.desde.toISOString(), hasta: SEM.hasta.toISOString(), equipo: true });
  const del = (asunto: string) => r.citas.filter((c) => c.subject === asunto);
  assert.equal(del('Sesión 1').length, 1);
  assert.equal(del('Sesión 1')[0].hub?.delEquipo, undefined);
  assert.equal(del('Sesión 2')[0].hub?.delEquipo, true);
  assert.equal(del('Sesión 8')[0].hub?.delEquipo, true);
  assert.equal(del('Sesión 10').length, 0);
});

await prueba('getMiAgenda: si Microsoft falla se avisa y las sesiones del Hub siguen saliendo', async () => {
  graphCaido = true;
  const consola = console.error;
  console.error = () => {};
  try {
    const r = await consultar({ desde: SEM.desde.toISOString(), hasta: SEM.hasta.toISOString() });
    assert.equal(r.calendarioDisponible, false);
    assert.deepEqual(r.citas.map((c) => c.subject).sort(), ['Sesión 1', 'Sesión 3', 'Sesión 9']);
    assert.ok(r.citas.every((c) => c.tipo === 'hub'));
  } finally { console.error = consola; graphCaido = false; }
});

await prueba('getMiAgenda: sin semana, o con una semana absurda, se rechaza sin llamar a Microsoft', async () => {
  const antes = pedidos.length;
  const e1 = await falla(() => consultar({}));
  assert.match(String(e1?.message ?? e1), /semana|fechas|Required|invalid/i);
  const e2 = await falla(() => consultar({ desde: SEM.hasta.toISOString(), hasta: SEM.desde.toISOString() }));
  assert.match(String(e2?.message ?? e2), /fechas/);
  assert.equal(pedidos.length, antes);
});

await prueba('getMiAgenda: el correo sale de la sesión, no de la petición', async () => {
  const r = await getMiAgenda.run({ desde: SEM.desde.toISOString(), hasta: SEM.hasta.toISOString(), email: 'beto@ejemplo.test' } as any, ctx) as any;
  assert.ok(r.citas.some((c: CitaDeAgenda) => c.subject === 'Sesión 3'), 'siguen saliendo las de Ana');
  assert.ok(!r.citas.some((c: CitaDeAgenda) => c.subject === 'Sesión 8'), 'no las de Beto');
  assert.ok(pedidos.at(-1)!.includes(encodeURIComponent(ANA)) || pedidos.at(-1)!.includes(ANA));
});

console.log(fallas ? `\n${fallas} de ${n} pruebas fallaron` : `\nlas ${n} pruebas pasaron`);
process.exit(fallas ? 1 : 0);
