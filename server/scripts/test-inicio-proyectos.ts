// Pruebas del home del Hub (docs/inicio.md): qué proyectos salen en las tarjetas de cada persona y en qué orden, su papel,
// la próxima sesión, y los textos de la tarjeta y el buscador. Base en memoria (PGlite) con el esquema real; datos inventados.
// uso: node server/node_modules/.bin/tsx server/scripts/test-inicio-proyectos.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { DATE_OID, NUMERIC_OID, TIMESTAMPTZ_OID, parseDate, parseNumeric, parseTimestamptz } from '../compat/datetimeParsers';
import getInicioProyectos from '../../src/api/getInicioProyectos';
import { PREFIJO_SECCION_PROYECTO, buscarProyectos, textoProximaSesion, textoUltimaVisita, visitaDeHoy } from '../../src/lib/inicio';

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

// ── Gente y proyectos inventados ────────────────────────────────────────────────────────────────────────────────────
const usuario = async (nombre: string) =>
  (await pg.query<{ id: string }>(`insert into users (email, first_name) values ($1, $2) returning id`, [`${nombre.toLowerCase()}@ejemplo.test`, nombre])).rows[0].id;
const ana = await usuario('Ana');
const beto = await usuario('Beto');

const proyecto = async (codigo: string, status: string | null, o: { lider?: string; inicio?: string } = {}) =>
  (await pg.query<{ id: string }>(
    `insert into projects (project_code, full_name, client, status, lider_id, start_date) values ($1, $2, 'Cliente Ejemplo', $3, $4, $5) returning id`,
    [codigo, `Estudio ${codigo}`, status, o.lider ?? null, o.inicio ?? null],
  )).rows[0].id;
const pLider = await proyecto('PRY-LIDER', 'En curso', { lider: ana, inicio: '2026-11-01' });
const pAnalista = await proyecto('PRY-ANALISTA', null, { inicio: '2026-12-01' }); // sin estado cuenta como en curso
await pg.query(`insert into projects_analistas (project_id, user_id) values ($1, $2)`, [pAnalista, ana]);
const pVisitado = await proyecto('PRY VISITADO', 'En curso'); // código con espacio
await proyecto('PRY-TERMINADO', 'Finalizado', { lider: ana });
await proyecto('PRY-AJENO', 'En curso', { lider: beto });
const pDoble = await proyecto('PRY-DOBLE', 'En curso', { lider: ana });
await pg.query(`insert into projects_moderadores (project_id, user_id) values ($1, $2)`, [pDoble, ana]);
await proyecto('PRY-STANDBY', 'Stand by', { lider: ana });

// Visitas (registro de uso): Ana abrió hoy PRY-LIDER, ayer «PRY VISITADO», hace 40 días PRY-ANALISTA (ya no cuenta),
// y hoy PRY-TERMINADO (terminado: no sale). Beto abrió PRY-AJENO (no le cuenta a Ana).
const visita = async (quien: string, codigo: string, diasAtras: number) => pg.query(
  `insert into user_activity (user_id, day, section, seconds, updated_at) values ($1, current_date - $2::int, $3, 60, now() - ($2::int * interval '1 day'))`,
  [quien, diasAtras, `${PREFIJO_SECCION_PROYECTO}${codigo}`],
);
await visita(ana, 'PRY-LIDER', 0);
await visita(ana, 'PRY VISITADO', 1);
await visita(ana, 'PRY-ANALISTA', 40);
await visita(ana, 'PRY-TERMINADO', 0);
await visita(beto, 'PRY-AJENO', 0);

// Sesiones: PRY-LIDER tiene dos en los próximos días (sale la primera) y una pasada; PRY VISITADO, una en 20 días (no sale).
const sesion = async (codigo: string, nombre: string, horas: number) => pg.query(
  `insert into calendar_events (project_code, event_name, event_date) values ($1, $2, now() + ($3::int * interval '1 hour'))`,
  [codigo, nombre, horas],
);
await sesion('PRY-LIDER', 'Sesión 2', 72);
await sesion('PRY-LIDER', 'Sesión 1', 30);
await sesion('PRY-LIDER', 'Sesión 0', -5);
await sesion('PRY VISITADO', 'Sesión lejana', 20 * 24);

const comoAna = { user: { id: ana, email: 'ana@ejemplo.test', firstName: 'Ana' } } as any;
const comoBeto = { user: { id: beto, email: 'beto@ejemplo.test', firstName: 'Beto' } } as any;
const { proyectos } = await getInicioProyectos.run({} as any, comoAna);
const codigos = proyectos.map((p: any) => p.projectCode);

await prueba('salen solo los en curso donde estoy en el equipo o que abrí en el último mes', () => {
  assert.deepEqual([...codigos].sort(), ['PRY VISITADO', 'PRY-ANALISTA', 'PRY-DOBLE', 'PRY-LIDER']);
});

await prueba('no salen los terminados ni en stand by, aunque sea líder o los haya abierto hoy', () => {
  assert.ok(!codigos.includes('PRY-TERMINADO'));
  assert.ok(!codigos.includes('PRY-STANDBY'));
});

await prueba('las visitas de otra persona no cuentan', () => {
  assert.ok(!codigos.includes('PRY-AJENO'));
});

await prueba('orden: el último que abrí primero; luego los que no abrí este mes, el más nuevo primero', () => {
  assert.deepEqual(codigos.slice(0, 2), ['PRY-LIDER', 'PRY VISITADO']);
  // Sin visita en 30 días: PRY-ANALISTA (inicio dic) antes que PRY-DOBLE (sin fecha de inicio).
  assert.deepEqual(codigos.slice(2), ['PRY-ANALISTA', 'PRY-DOBLE']);
  assert.equal(proyectos.find((p: any) => p.projectCode === 'PRY-ANALISTA').ultimaVisita, undefined);
});

await prueba('mi papel en cada proyecto (si tengo dos, el más alto) y ninguno si solo lo abrí', () => {
  const papel = Object.fromEntries(proyectos.map((p: any) => [p.projectCode, p.miPapel]));
  assert.deepEqual(papel, { 'PRY-LIDER': 'Líder', 'PRY VISITADO': undefined, 'PRY-ANALISTA': 'Analista', 'PRY-DOBLE': 'Líder' });
});

await prueba('próxima sesión: la primera de las próximas dos semanas; nada si la única está más lejos', () => {
  const lider = proyectos.find((p: any) => p.projectCode === 'PRY-LIDER');
  assert.equal(lider.proximaSesionNombre, 'Sesión 1');
  const horas = (Date.parse(lider.proximaSesion) - Date.now()) / 3_600_000;
  assert.ok(horas > 29 && horas < 31);
  assert.equal(proyectos.find((p: any) => p.projectCode === 'PRY VISITADO').proximaSesion, undefined);
});

await prueba('quien no tiene proyectos en curso recibe la lista vacía (y no ve los de otros)', async () => {
  const otra = await usuario('Carla');
  const r = await getInicioProyectos.run({} as any, { user: { id: otra, email: 'carla@ejemplo.test' } } as any);
  assert.deepEqual(r.proyectos, []);
  const b = await getInicioProyectos.run({} as any, comoBeto);
  assert.deepEqual(b.proyectos.map((p: any) => p.projectCode), ['PRY-AJENO']);
});

await prueba('el prefijo coincide con el que escribe el registro de uso al abrir un proyecto', () => {
  const rastreador = fs.readFileSync(new URL('../../src/hooks/useActivityTracker.ts', import.meta.url), 'utf8');
  assert.ok(rastreador.includes('`' + PREFIJO_SECCION_PROYECTO + '${'), 'useActivityTracker ya no usa el mismo prefijo');
});

// ── Textos de la tarjeta ────────────────────────────────────────────────────────────────────────────────────────────
// 23 dic 2026, 11:00 am en la Ciudad de México (17:00 UTC).
const AHORA = new Date('2026-12-23T17:00:00Z');

await prueba('«Entraste hoy / ayer / hace N días», contando días de la Ciudad de México', () => {
  assert.equal(textoUltimaVisita('2026-12-23T15:00:00Z', AHORA), 'Entraste hoy');
  assert.equal(textoUltimaVisita('2026-12-23T05:00:00Z', AHORA), 'Entraste ayer'); // 11 pm del 22 en CDMX
  assert.equal(textoUltimaVisita('2026-12-19T18:00:00Z', AHORA), 'Entraste hace 4 días');
  assert.equal(textoUltimaVisita(undefined, AHORA), 'Sin abrir este mes');
  assert.equal(visitaDeHoy('2026-12-23T15:00:00Z', AHORA), true);
  assert.equal(visitaDeHoy('2026-12-23T05:00:00Z', AHORA), false);
});

await prueba('próxima sesión: «Hoy», «Mañana» o día y fecha, con la hora de la Ciudad de México', () => {
  assert.equal(textoProximaSesion('2026-12-24T00:00:00Z', AHORA), 'Hoy, 6:00 pm');
  assert.equal(textoProximaSesion('2026-12-24T16:30:00Z', AHORA), 'Mañana, 10:30 am');
  assert.equal(textoProximaSesion('2027-01-08T00:00:00Z', AHORA), 'jue 7 ene, 6:00 pm');
});

await prueba('buscador: por código, nombre o cliente, sin importar acentos; primero los que empiezan con lo escrito', () => {
  const lista = [
    { projectCode: 'ABC-2', fullName: 'Café en casa', client: 'Marca Uno' },
    { projectCode: 'XABC', fullName: 'Otro', client: 'Otra' },
    { projectCode: 'ZZ-1', fullName: 'Hábitos', client: 'Cliente Árbol' },
    { projectCode: null, fullName: 'Sin código', client: '' },
  ];
  assert.deepEqual(buscarProyectos(lista, 'abc').map((p) => p.projectCode), ['ABC-2', 'XABC']);
  assert.deepEqual(buscarProyectos(lista, 'cafe').map((p) => p.projectCode), ['ABC-2']);
  assert.deepEqual(buscarProyectos(lista, 'arbol').map((p) => p.projectCode), ['ZZ-1']);
  assert.deepEqual(buscarProyectos(lista, '   '), []);
  assert.equal(buscarProyectos(lista, 'sin código').length, 0);
});

console.log(`\n${n - fallas}/${n} pruebas pasan`);
process.exit(fallas ? 1 : 0);
