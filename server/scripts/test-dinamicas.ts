// Pruebas del módulo «Dinámicas» de Tools (actividades en vivo para sesiones de grupo): la lógica pura (códigos, configuración, validación de respuestas y
// resultados de calificar, ordenar y elegir) y los endpoints de punta a punta contra una base en memoria (PGlite) con las tablas de add-dinamicas-tables.ts:
// armar actividades, abrir y cerrar de una en una, entrar desde el celular, contestar (y cambiar la respuesta), lo que ve cada quien y los resultados.
// Todos los datos son inventados.
// uso: node server/node_modules/.bin/tsx server/scripts/test-dinamicas.ts
process.env.STRICT_OUTPUT = 'true'; // que cualquier salida que no calce con su esquema truene aquí, no en producción
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { ZiteError } from '../compat/errors';
import { armarCodigo, baseDeCodigo } from '../../src/lib/dinamicas/codigo';
import { normalizarConfig, normalizarTitulo, validarRespuesta } from '../../src/lib/dinamicas/validar';
import { resumir } from '../../src/lib/dinamicas/resumen';
import type { ConfigCalificar, ConfigElegir, ConfigOrdenar } from '../../src/lib/dinamicas/tipos';
import createDinamica from '../../src/api/createDinamica';
import deleteDinamica from '../../src/api/deleteDinamica';
import deleteDinamicaActividad from '../../src/api/deleteDinamicaActividad';
import getDinamicaDetalle from '../../src/api/getDinamicaDetalle';
import getDinamicaEstado from '../../src/api/getDinamicaEstado';
import getDinamicaResultados from '../../src/api/getDinamicaResultados';
import getDinamicas from '../../src/api/getDinamicas';
import joinDinamica from '../../src/api/joinDinamica';
import saveDinamicaActividad from '../../src/api/saveDinamicaActividad';
import setDinamicaActividadEstado from '../../src/api/setDinamicaActividadEstado';
import setDinamicaEstado from '../../src/api/setDinamicaEstado';
import submitDinamicaRespuesta from '../../src/api/submitDinamicaRespuesta';

let n = 0;
let fallas = 0;
async function prueba(nombre: string, fn: () => void | Promise<void>) {
  n++;
  try {
    await fn();
    console.log(`ok   ${nombre}`);
  } catch (e) {
    fallas++;
    console.log(`FALLA ${nombre}: ${process.env.VERBOSO ? (e as Error).message : (e as Error).message.split('\n')[0]}`);
  }
}
const configOk = (tipo: Parameters<typeof normalizarConfig>[0], entrada: unknown) => {
  const r = normalizarConfig(tipo, entrada);
  if (r.ok === false) assert.fail(r.motivo);
  return (r as { ok: true; valor: ReturnType<typeof normalizarConfig> extends infer X ? (X extends { ok: true; valor: infer V } ? V : never) : never }).valor;
};
const motivoDe = (tipo: Parameters<typeof normalizarConfig>[0], entrada: unknown): string => {
  const r = normalizarConfig(tipo, entrada);
  assert.equal(r.ok, false, 'debía rechazarse');
  return r.ok ? '' : r.motivo;
};

// ── código de la sesión ──────────────────────────────────────────────────────
await prueba('el código sale del nombre: sin acentos ni signos, en mayúsculas, hasta 20 caracteres y con 4 al azar; sin nombre, «DINAMICA»', () => {
  assert.equal(baseDeCodigo('Sesión de Café #2'), 'SESION-DE-CAFE-2');
  assert.equal(baseDeCodigo('  !!  '), 'DINAMICA');
  assert.equal(baseDeCodigo('Grupo de enfoque con jóvenes y adultos'), 'GRUPO-DE-ENFOQUE-CON');
  assert.equal(baseDeCodigo('Grupo de enfoque con-jóvenes'), 'GRUPO-DE-ENFOQUE-CON');
  assert.equal(armarCodigo('Sabor Mango', 'ab12'.toUpperCase()), 'SABOR-MANGO-AB12');
  assert.match(armarCodigo('Café'), /^CAFE-[A-Z0-9]{4}$/);
});

// ── configuración ────────────────────────────────────────────────────────────
await prueba('título: se limpia, no puede ir vacío ni pasar de 200 caracteres', () => {
  const t = normalizarTitulo('  ¿Cuál  te gustó más? ');
  assert.deepEqual(t, { ok: true, valor: '¿Cuál te gustó más?' });
  assert.equal(normalizarTitulo('   ').ok, false);
  assert.equal(normalizarTitulo(undefined).ok, false);
  assert.equal(normalizarTitulo('x'.repeat(201)).ok, false);
  assert.equal(normalizarTitulo('x'.repeat(200)).ok, true);
});
await prueba('elegir: las opciones se limpian, se numeran o1, o2…, no se aceptan vacías ni repetidas (sin importar acentos) ni menos de 2 ni más de 12', () => {
  const c = configOk('elegir', { opciones: [{ label: '  Mango ' }, 'Piña', { label: '' }, { label: 'Fresa   dulce' }], multiple: false }) as ConfigElegir;
  assert.deepEqual(c.opciones, [{ id: 'o1', label: 'Mango' }, { id: 'o2', label: 'Piña' }, { id: 'o3', label: 'Fresa dulce' }]);
  assert.equal(c.multiple, false);
  assert.equal(c.max, undefined);
  assert.match(motivoDe('elegir', { opciones: ['Piña', 'PIÑA'] }), /dos veces/);
  assert.match(motivoDe('elegir', { opciones: ['Uno'] }), /al menos 2/);
  assert.match(motivoDe('elegir', { opciones: Array.from({ length: 13 }, (_, i) => `Opción ${i}`) }), /Máximo 12/);
  assert.match(motivoDe('elegir', {}), /Faltan opciones/);
  assert.match(motivoDe('elegir', { opciones: ['a'.repeat(121), 'b'] }), /pasa de 120/);
});
await prueba('elegir: «varias» con tope; el tope solo vale si es un entero menor que el número de opciones', () => {
  const base = { opciones: ['a', 'b', 'c', 'd'], multiple: true };
  assert.equal((configOk('elegir', { ...base, max: 2 }) as ConfigElegir).max, 2);
  assert.equal((configOk('elegir', { ...base, max: 4 }) as ConfigElegir).max, undefined);
  assert.equal((configOk('elegir', { ...base, max: 0 }) as ConfigElegir).max, undefined);
  assert.equal((configOk('elegir', { ...base, max: 1.5 }) as ConfigElegir).max, undefined);
  assert.equal((configOk('elegir', { opciones: ['a', 'b', 'c'], multiple: false, max: 2 }) as ConfigElegir).max, undefined);
});
await prueba('ordenar: de 2 a 10 opciones; «top» (solo las primeras) únicamente si es menor que el total', () => {
  const c = configOk('ordenar', { opciones: ['A', 'B', 'C', 'D'], top: 2 }) as ConfigOrdenar;
  assert.equal(c.top, 2);
  assert.equal((configOk('ordenar', { opciones: ['A', 'B', 'C', 'D'], top: 4 }) as ConfigOrdenar).top, undefined);
  assert.match(motivoDe('ordenar', { opciones: Array.from({ length: 11 }, (_, i) => `O${i}`) }), /Máximo 10/);
  assert.match(motivoDe('ordenar', { opciones: ['solo una'] }), /al menos 2/);
});
await prueba('los ids que ya traían las opciones se conservan (las respuestas guardadas apuntan a ellos); si repiten o no son válidos, se numeran de nuevo', () => {
  const c = configOk('elegir', { opciones: [{ id: 'o7', label: 'Uno' }, { id: 'o3', label: 'Dos' }] }) as ConfigElegir;
  assert.deepEqual(c.opciones.map((o) => o.id), ['o7', 'o3']);
  const repetidos = configOk('elegir', { opciones: [{ id: 'o1', label: 'Uno' }, { id: 'o1', label: 'Dos' }] }) as ConfigElegir;
  assert.deepEqual(repetidos.opciones.map((o) => o.id), ['o1', 'o2']);
  const raros = configOk('elegir', { opciones: [{ id: '<script>', label: 'Uno' }, { id: 'o2', label: 'Dos' }] }) as ConfigElegir;
  assert.deepEqual(raros.opciones.map((o) => o.id), ['o1', 'o2']);
});
await prueba('calificar: muestras y atributos con extremos de texto; deslizador de 0 a 10 por omisión; estrellas siempre de 1 a 5', () => {
  const c = configOk('calificar', {
    muestras: ['Muestra A', 'Muestra B'],
    atributos: [{ label: 'Dulzor', izq: ' Nada dulce ', der: 'Muy dulce' }, { label: 'Amargor' }, { label: 'Aroma', izq: 'x'.repeat(60) }],
  }) as ConfigCalificar;
  assert.deepEqual([c.formato, c.min, c.max], ['deslizador', 0, 10]);
  assert.deepEqual(c.muestras.map((m) => m.id), ['m1', 'm2']);
  assert.deepEqual(c.atributos[0], { id: 'a1', label: 'Dulzor', izq: 'Nada dulce', der: 'Muy dulce' });
  assert.deepEqual(c.atributos[1], { id: 'a2', label: 'Amargor' });
  assert.equal(c.atributos[2].izq?.length, 40);
  const e = configOk('calificar', { muestras: ['A'], atributos: [{ label: 'Sabor' }], formato: 'estrellas', min: 0, max: 10 }) as ConfigCalificar;
  assert.deepEqual([e.formato, e.min, e.max], ['estrellas', 1, 5]);
  const s = configOk('calificar', { muestras: ['A'], atributos: [{ label: 'Sabor' }], formato: 'deslizador', min: 1, max: 7 }) as ConfigCalificar;
  assert.deepEqual([s.min, s.max], [1, 7]);
});
await prueba('calificar: rechaza escalas raras, sin muestras o atributos, repetidos y los pasa de los límites', () => {
  const base = { muestras: ['A'], atributos: [{ label: 'Sabor' }] };
  assert.match(motivoDe('calificar', { ...base, min: 5, max: 5 }), /mayor que el mínimo/);
  assert.match(motivoDe('calificar', { ...base, min: 0, max: 2.5 }), /entero/);
  assert.match(motivoDe('calificar', { ...base, min: 0, max: 500 }), /más de 100 pasos/);
  assert.match(motivoDe('calificar', { muestras: [], atributos: [{ label: 'x' }] }), /al menos una de muestras/);
  assert.match(motivoDe('calificar', { muestras: ['A'], atributos: [] }), /al menos una de atributos/);
  assert.match(motivoDe('calificar', { muestras: ['A', 'a'], atributos: [{ label: 'x' }] }), /dos veces/);
  assert.match(motivoDe('calificar', { muestras: Array.from({ length: 9 }, (_, i) => `M${i}`), atributos: [{ label: 'x' }] }), /Máximo 8/);
  assert.match(motivoDe('calificar', { muestras: ['A'], atributos: Array.from({ length: 11 }, (_, i) => ({ label: `A${i}` })) }), /Máximo 10/);
});
await prueba('un tipo desconocido o una configuración que no es un objeto se rechazan', () => {
  assert.equal(normalizarConfig('rankear' as any, {}).ok, false);
  assert.equal(normalizarConfig('elegir', null).ok, false);
  assert.equal(normalizarConfig('elegir', 'texto').ok, false);
  assert.equal(normalizarConfig('elegir', []).ok, false);
});

// ── respuestas ───────────────────────────────────────────────────────────────
const cElegir1 = configOk('elegir', { opciones: ['Mango', 'Piña', 'Fresa'], multiple: false }) as ConfigElegir;
const cElegirN = configOk('elegir', { opciones: ['Mango', 'Piña', 'Fresa', 'Uva'], multiple: true, max: 2 }) as ConfigElegir;
const cOrdenar = configOk('ordenar', { opciones: ['A', 'B', 'C', 'D'] }) as ConfigOrdenar;
const cOrdenarTop = configOk('ordenar', { opciones: ['A', 'B', 'C', 'D'], top: 2 }) as ConfigOrdenar;
const cCalificar = configOk('calificar', { muestras: ['Muestra A', 'Muestra B'], atributos: [{ label: 'Dulzor' }, { label: 'Amargor' }], min: 0, max: 10 }) as ConfigCalificar;
const respuesta = (tipo: any, config: any, valor: unknown) => validarRespuesta(tipo, config, valor);

await prueba('elegir una: exactamente una opción que exista, sin repetir', () => {
  assert.deepEqual(respuesta('elegir', cElegir1, ['o2']), { ok: true, valor: ['o2'] });
  assert.equal(respuesta('elegir', cElegir1, []).ok, false);
  assert.equal(respuesta('elegir', cElegir1, ['o1', 'o2']).ok, false);
  assert.equal(respuesta('elegir', cElegir1, ['o9']).ok, false);
  assert.equal(respuesta('elegir', cElegir1, 'o1').ok, false);
  assert.equal(respuesta('elegir', cElegir1, [1]).ok, false);
});
await prueba('elegir varias: al menos una y hasta el tope, sin repetidas', () => {
  assert.equal(respuesta('elegir', cElegirN, ['o1', 'o3']).ok, true);
  assert.equal(respuesta('elegir', cElegirN, ['o1']).ok, true);
  const demasiadas = respuesta('elegir', cElegirN, ['o1', 'o2', 'o3']);
  assert.equal(demasiadas.ok, false);
  assert.match((demasiadas as any).motivo, /hasta 2/);
  assert.equal(respuesta('elegir', cElegirN, ['o1', 'o1']).ok, false);
  assert.equal(respuesta('elegir', cElegirN, []).ok, false);
});
await prueba('ordenar: todas las opciones en algún orden, o solo las primeras si hay «top»; sin repetir ni inventar', () => {
  assert.deepEqual(respuesta('ordenar', cOrdenar, ['o3', 'o1', 'o4', 'o2']), { ok: true, valor: ['o3', 'o1', 'o4', 'o2'] });
  assert.match((respuesta('ordenar', cOrdenar, ['o3', 'o1']) as any).motivo, /todas/);
  assert.equal(respuesta('ordenar', cOrdenar, ['o1', 'o1', 'o2', 'o3']).ok, false);
  assert.equal(respuesta('ordenar', cOrdenar, ['o1', 'o2', 'o3', 'o9']).ok, false);
  assert.equal(respuesta('ordenar', cOrdenarTop, ['o4', 'o2']).ok, true);
  assert.match((respuesta('ordenar', cOrdenarTop, ['o4']) as any).motivo, /2 primeras/);
  assert.equal(respuesta('ordenar', cOrdenarTop, ['o4', 'o2', 'o1']).ok, false);
});
await prueba('calificar: todas las muestras en todos los atributos, números dentro de la escala (se redondean), y nada de muestras ni atributos que no existan', () => {
  const buena = { m1: { a1: 7, a2: 2.4 }, m2: { a1: 10, a2: 0 } };
  assert.deepEqual(respuesta('calificar', cCalificar, buena), { ok: true, valor: { m1: { a1: 7, a2: 2 }, m2: { a1: 10, a2: 0 } } });
  assert.match((respuesta('calificar', cCalificar, { m1: { a1: 7, a2: 2 } }) as any).motivo, /Falta calificar «Muestra B»/);
  assert.match((respuesta('calificar', cCalificar, { m1: { a1: 7 }, m2: { a1: 1, a2: 1 } }) as any).motivo, /Falta «Amargor» en «Muestra A»/);
  assert.match((respuesta('calificar', cCalificar, { m1: { a1: 11, a2: 1 }, m2: { a1: 1, a2: 1 } }) as any).motivo, /entre 0 y 10/);
  assert.equal(respuesta('calificar', cCalificar, { m1: { a1: -1, a2: 1 }, m2: { a1: 1, a2: 1 } }).ok, false);
  assert.equal(respuesta('calificar', cCalificar, { m1: { a1: '7', a2: 1 }, m2: { a1: 1, a2: 1 } }).ok, false);
  assert.equal(respuesta('calificar', cCalificar, { m1: { a1: Number.NaN, a2: 1 }, m2: { a1: 1, a2: 1 } }).ok, false);
  assert.match((respuesta('calificar', cCalificar, { ...buena, m9: { a1: 1 } }) as any).motivo, /muestra que ya no existe/);
  assert.match((respuesta('calificar', cCalificar, { m1: { a1: 1, a2: 1, a9: 3 }, m2: { a1: 1, a2: 1 } }) as any).motivo, /atributo que ya no existe/);
  assert.equal(respuesta('calificar', cCalificar, ['m1']).ok, false);
  assert.equal(respuesta('calificar', cCalificar, null).ok, false);
});

// ── resultados ───────────────────────────────────────────────────────────────
await prueba('resumen de elegir: cuántas personas marcó cada opción y el porcentaje de quienes contestaron; las opciones mantienen su orden', () => {
  const r = resumir('elegir', cElegir1, [['o1'], ['o2'], ['o1'], ['o1']]);
  assert.equal(r.tipo, 'elegir');
  if (r.tipo !== 'elegir') return;
  assert.equal(r.total, 4);
  assert.deepEqual(r.opciones.map((o) => [o.label, o.votos, o.pct]), [['Mango', 3, 75], ['Piña', 1, 25], ['Fresa', 0, 0]]);
  const vacio = resumir('elegir', cElegir1, []);
  assert.deepEqual(vacio.tipo === 'elegir' && [vacio.total, vacio.opciones.map((o) => o.pct)], [0, [0, 0, 0]]);
});
await prueba('resumen de elegir varias: una persona suma en cada opción que marcó y el porcentaje es sobre quienes contestaron; ignora ids que ya no existen', () => {
  const r = resumir('elegir', cElegirN, [['o1', 'o2'], ['o1'], ['o9'], ['o2', 'o4']]);
  if (r.tipo !== 'elegir') throw new Error('tipo');
  assert.equal(r.total, 3, 'la que solo trae un id inexistente no cuenta');
  assert.deepEqual(r.opciones.map((o) => [o.votos, o.pct]), [[2, 66.7], [2, 66.7], [0, 0], [1, 33.3]]);
});
await prueba('resumen de ordenar: lugar promedio, cuántas veces quedó primera y el reparto por lugar; la mejor primero y las que nadie ordenó al final', () => {
  const r = resumir('ordenar', cOrdenar, [['o1', 'o2', 'o3', 'o4'], ['o2', 'o1', 'o3', 'o4'], ['o1', 'o3', 'o2', 'o4']]);
  if (r.tipo !== 'ordenar') throw new Error('tipo');
  assert.equal(r.total, 3);
  assert.deepEqual(r.opciones.map((o) => [o.label, o.promedio, o.primeros]), [['A', 1.33, 2], ['B', 2, 1], ['C', 2.67, 0], ['D', 4, 0]]);
  assert.deepEqual(r.opciones[0].distribucion, [2, 1, 0, 0]);
  assert.equal(r.opciones[0].pctPrimero, 66.7);
  // top = 2: solo cuentan los dos primeros lugares; las demás quedan sin lugar y van al final
  const t = resumir('ordenar', cOrdenarTop, [['o3', 'o1'], ['o3', 'o2'], ['o1', 'o3']]);
  if (t.tipo !== 'ordenar') throw new Error('tipo');
  assert.equal(t.top, 2);
  assert.deepEqual(t.opciones.map((o) => [o.label, o.promedio, o.n]), [['C', 1.33, 3], ['A', 1.5, 2], ['B', 2, 1], ['D', null, 0]]);
  // a igual promedio gana quien más veces quedó primera; a igual todo, el orden en que se escribieron
  const empate = resumir('ordenar', cOrdenarTop, [['o1', 'o2'], ['o2', 'o1']]);
  if (empate.tipo !== 'ordenar') throw new Error('tipo');
  assert.deepEqual(empate.opciones.slice(0, 2).map((o) => o.label), ['A', 'B']);
});
await prueba('resumen de calificar: promedio, cuántas personas y reparto por valor, por muestra y atributo (sin respuestas, el promedio queda vacío, no cero)', () => {
  const r = resumir('calificar', cCalificar, [
    { m1: { a1: 8, a2: 2 }, m2: { a1: 4, a2: 6 } },
    { m1: { a1: 6, a2: 2 }, m2: { a1: 4, a2: 8 } },
    { m1: { a1: 20, a2: 1 }, m2: { a1: 4, a2: 7 } }, // el 20 está fuera de la escala: ese atributo no cuenta, los demás sí
  ]);
  if (r.tipo !== 'calificar') throw new Error('tipo');
  assert.equal(r.total, 3);
  const m1 = r.muestras[0].atributos;
  assert.deepEqual([m1[0].n, m1[0].promedio], [2, 7]);
  assert.deepEqual([m1[1].n, m1[1].promedio], [3, 1.67]);
  assert.equal(m1[0].distribucion.length, 11);
  assert.equal(m1[0].distribucion[8], 1);
  assert.deepEqual(r.muestras[1].atributos.map((a) => a.promedio), [4, 7]);
  const vacio = resumir('calificar', cCalificar, []);
  if (vacio.tipo !== 'calificar') throw new Error('tipo');
  assert.equal(vacio.total, 0);
  assert.equal(vacio.muestras[0].atributos[0].promedio, null);
});

// ── endpoints contra una base en memoria ─────────────────────────────────────
const pg = await PGlite.create();
(pool as any).query = async (sql: string, params?: unknown[]) => {
  const r = await pg.query(sql, params as any);
  return { ...r, rowCount: r.affectedRows ?? r.rows.length };
};
// Las dos tablas a las que apuntan las llaves, mínimas; las de Dinámicas, con el SQL del propio script (no una copia que se pueda desviar).
await pg.exec(`create table users (id uuid primary key default gen_random_uuid()); create table projects (id uuid primary key default gen_random_uuid());`);
const script = fs.readFileSync(new URL('./add-dinamicas-tables.ts', import.meta.url), 'utf8');
const ddl = script.match(/pool\.query\(`([\s\S]*?)`\)/)?.[1];
assert.ok(ddl, 'no se encontró el SQL en add-dinamicas-tables.ts');
await pg.exec(ddl);
await pg.exec(ddl); // idempotente: correrlo otra vez no truena

const idDe = async (sql: string) => (await pg.query<{ id: string }>(sql)).rows[0].id;
const usuarioId = await idDe(`insert into users default values returning id`);
const proyectoA = await idDe(`insert into projects default values returning id`);
const proyectoB = await idDe(`insert into projects default values returning id`);
const facilitador = { user: { id: usuarioId, email: 'facilitadora@ejemplo.test' } };
const sinSesion = { user: null };
const publico = { user: null };
const rechazadoCon = (codigo: string) => (e: unknown) => e instanceof ZiteError && e.code === codigo;
const rechazadoCon400 = (re: RegExp) => (e: unknown) => e instanceof ZiteError && e.code === 'BAD_REQUEST' && re.test(e.message);

const crear = (nombre: string, extra: Record<string, unknown> = {}): Promise<any> => createDinamica.run({ nombre, ...extra }, facilitador);
const actividad = (sesionId: string, tipo: string, titulo: string, config: unknown, id?: string): Promise<any> => saveDinamicaActividad.run({ sesionId, tipo, titulo, config, id }, facilitador);
const detalle = (id: string): Promise<any> => getDinamicaDetalle.run({ id }, facilitador);
const unirse = (codigo: string, alias: string, deviceToken = `aparato-${alias}-0000`): Promise<any> => joinDinamica.run({ codigo, alias, deviceToken }, publico);
const estadoDe = (codigo: string, participanteId?: string): Promise<any> => getDinamicaEstado.run({ codigo, participanteId }, publico);
const contestar = (participanteId: string, actividadId: string, valor: unknown): Promise<any> => submitDinamicaRespuesta.run({ participanteId, actividadId, valor }, publico);
const abrir = (id: string) => setDinamicaActividadEstado.run({ id, estado: 'abierta' }, facilitador);
const cerrar = (id: string) => setDinamicaActividadEstado.run({ id, estado: 'cerrada' }, facilitador);
const resultados = (actividadId: string): Promise<any> => getDinamicaResultados.run({ actividadId }, facilitador);
const filas = async (tabla: string) => Number((await pg.query<{ n: number }>(`select count(*)::int as n from ${tabla}`)).rows[0].n);

const OPCIONES_MARCAS = { opciones: ['Marca Uno', 'Marca Dos', 'Marca Tres'], multiple: false };
const SENSORIAL = { muestras: ['Muestra A', 'Muestra B'], atributos: [{ label: 'Dulzor', izq: 'Nada dulce', der: 'Muy dulce' }, { label: 'Amargor', izq: 'Nada amargo', der: 'Muy amargo' }], formato: 'deslizador', min: 0, max: 10 };

await prueba('crear una dinámica pide sesión, da su código público y dos con el mismo nombre no chocan', async () => {
  await assert.rejects(() => createDinamica.run({ nombre: 'Sin sesión' }, sinSesion), rechazadoCon('UNAUTHORIZED'));
  const a = await crear('Grupo Café', { cliente: 'Cliente Uno', proyectoId: proyectoA });
  const b = await crear('Grupo Café');
  assert.match(a.codigo, /^GRUPO-CAFE-[A-Z0-9]{4}$/);
  assert.notEqual(a.codigo, b.codigo);
  const d = await detalle(a.id);
  assert.deepEqual([d.found, d.nombre, d.cliente, d.estado, d.participantes, d.actividades], [true, 'Grupo Café', 'Cliente Uno', 'borrador', 0, []]);
  assert.equal((await detalle('00000000-0000-4000-8000-000000000000')).found, false);
});
await prueba('la lista trae las dinámicas con cuántas actividades y personas tienen, y se puede filtrar por proyecto', async () => {
  const delB = await crear('Sesión del proyecto B', { proyectoId: proyectoB });
  await actividad(delB.id, 'elegir', '¿Cuál?', OPCIONES_MARCAS);
  await unirse(delB.codigo, 'Rosa');
  const todas = await getDinamicas.run({}, facilitador) as any;
  assert.ok(todas.sesiones.length >= 3);
  const soloB = await getDinamicas.run({ proyectoId: proyectoB }, facilitador) as any;
  assert.deepEqual(soloB.sesiones.map((s: any) => [s.nombre, s.actividades, s.participantes, s.estado]), [['Sesión del proyecto B', 1, 1, 'borrador']]);
  await assert.rejects(() => getDinamicas.run({}, sinSesion), rechazadoCon('UNAUTHORIZED'));
});

// Una dinámica completa para las pruebas que siguen.
const sesion = await crear('Perfil sensorial');
const act1 = await actividad(sesion.id, 'calificar', 'Califica cada muestra', SENSORIAL);
const act2 = await actividad(sesion.id, 'ordenar', 'Ordena tus preferidas', { opciones: ['Muestra A', 'Muestra B', 'Muestra C'] });
const act3 = await actividad(sesion.id, 'elegir', '¿Cuál comprarías?', { opciones: ['Muestra A', 'Muestra B'], multiple: false });

await prueba('las actividades se numeran en el orden en que se crean y el detalle trae su configuración y cuántas respuestas llevan', async () => {
  const d = await detalle(sesion.id);
  assert.deepEqual(d.actividades.map((a: any) => [a.orden, a.tipo, a.titulo, a.estado, a.respuestas]), [
    [1, 'calificar', 'Califica cada muestra', 'pendiente', 0], [2, 'ordenar', 'Ordena tus preferidas', 'pendiente', 0], [3, 'elegir', '¿Cuál comprarías?', 'pendiente', 0],
  ]);
  assert.deepEqual(d.actividades[0].config.atributos[0], { id: 'a1', label: 'Dulzor', izq: 'Nada dulce', der: 'Muy dulce' });
  assert.deepEqual(d.actividades[0].config.muestras.map((m: any) => m.id), ['m1', 'm2']);
});
await prueba('armar una actividad con algo mal da el motivo en palabras llanas (400), una dinámica que no existe da 404 y sin sesión no se puede', async () => {
  await assert.rejects(() => actividad(sesion.id, 'elegir', '   ', OPCIONES_MARCAS), rechazadoCon400(/qué se les pregunta/));
  await assert.rejects(() => actividad(sesion.id, 'elegir', 'Una sola', { opciones: ['solo una'] }), rechazadoCon400(/al menos 2/));
  await assert.rejects(() => actividad(sesion.id, 'calificar', 'Escala mala', { ...SENSORIAL, min: 5, max: 5 }), rechazadoCon400(/mayor que el mínimo/));
  await assert.rejects(() => actividad('00000000-0000-4000-8000-000000000000', 'elegir', '¿Cuál?', OPCIONES_MARCAS), rechazadoCon('NOT_FOUND'));
  await assert.rejects(() => saveDinamicaActividad.run({ sesionId: sesion.id, tipo: 'elegir', titulo: 'x', config: OPCIONES_MARCAS }, sinSesion), rechazadoCon('UNAUTHORIZED'));
  await assert.rejects(() => saveDinamicaActividad.run({ sesionId: sesion.id, tipo: 'rankear', titulo: 'x', config: {} } as any, facilitador));
  assert.equal((await detalle(sesion.id)).actividades.length, 3, 'nada de lo rechazado se guardó');
});
await prueba('entrar desde el celular: un código que no existe no entra; recargar la página no crea a otra persona; otro aparato sí', async () => {
  assert.deepEqual(await unirse('NO-EXISTE-XXXX', 'Ana'), { found: false });
  const ana = await unirse(sesion.codigo, 'Ana', 'aparato-de-ana-1');
  assert.equal(ana.found, true);
  assert.equal(ana.nombre, 'Perfil sensorial');
  assert.equal(ana.estadoSesion, 'borrador');
  const otraVez = await unirse(sesion.codigo, 'Ana L.', 'aparato-de-ana-1');
  assert.equal(otraVez.participanteId, ana.participanteId);
  assert.equal(((await pg.query(`select alias from dinamicas_participantes where id = $1`, [ana.participanteId])).rows[0] as any).alias, 'Ana L.');
  const beto = await unirse(sesion.codigo, 'Beto', 'aparato-de-beto-1');
  assert.notEqual(beto.participanteId, ana.participanteId);
  assert.equal((await detalle(sesion.id)).participantes, 2);
  await assert.rejects(() => joinDinamica.run({ codigo: sesion.codigo, alias: '   ', deviceToken: 'aparato-x-12345' }, publico));
  await assert.rejects(() => joinDinamica.run({ codigo: sesion.codigo, alias: 'Ana', deviceToken: 'corto' }, publico));
});

const ana = await unirse(sesion.codigo, 'Ana', 'aparato-de-ana-1');
const beto = await unirse(sesion.codigo, 'Beto', 'aparato-de-beto-1');

await prueba('mientras no se abre nada, el celular ve la dinámica sin actividad; no se puede contestar una que no está abierta', async () => {
  const e = await estadoDe(sesion.codigo, ana.participanteId);
  assert.deepEqual([e.found, e.nombre, e.estadoSesion, e.actividad], [true, 'Perfil sensorial', 'borrador', null]);
  assert.equal((await estadoDe('NO-EXISTE-XXXX')).found, false);
  const r = await contestar(ana.participanteId, act3.id, ['o1']);
  assert.deepEqual(r, { ok: false, motivo: 'Esta actividad ya se cerró.' });
  assert.equal(await filas('dinamicas_respuestas'), 0);
});
await prueba('abrir una actividad la pone en el celular con su configuración y deja la dinámica en vivo; abrir otra cierra la anterior sin dejar un hueco', async () => {
  await abrir(act1.id);
  let e = await estadoDe(sesion.codigo, ana.participanteId);
  assert.equal(e.estadoSesion, 'en_vivo');
  assert.deepEqual([e.actividad.id, e.actividad.orden, e.actividad.total, e.actividad.tipo, e.actividad.titulo], [act1.id, 1, 3, 'calificar', 'Califica cada muestra']);
  assert.equal(e.actividad.config.atributos[1].izq, 'Nada amargo');
  assert.equal(e.miRespuesta, undefined);
  await abrir(act2.id);
  const d = await detalle(sesion.id);
  assert.deepEqual(d.actividades.map((a: any) => a.estado), ['cerrada', 'abierta', 'pendiente']);
  e = await estadoDe(sesion.codigo, ana.participanteId);
  assert.equal(e.actividad.id, act2.id);
  await assert.rejects(() => setDinamicaActividadEstado.run({ id: '00000000-0000-4000-8000-000000000000', estado: 'abierta' }, facilitador), rechazadoCon('NOT_FOUND'));
  await assert.rejects(() => setDinamicaActividadEstado.run({ id: act1.id, estado: 'abierta' }, sinSesion), rechazadoCon('UNAUTHORIZED'));
});
await prueba('contestar: la respuesta se revisa y se guarda; si algo no cuadra contesta con el motivo y no guarda nada', async () => {
  await abrir(act1.id);
  const mala = await contestar(ana.participanteId, act1.id, { m1: { a1: 5 } });
  assert.equal(mala.ok, false);
  assert.match(mala.motivo, /Falta/);
  const fuera = await contestar(ana.participanteId, act1.id, { m1: { a1: 5, a2: 99 }, m2: { a1: 1, a2: 1 } });
  assert.equal(fuera.ok, false);
  assert.equal(await filas('dinamicas_respuestas'), 0);
  assert.deepEqual(await contestar(ana.participanteId, act1.id, { m1: { a1: 8, a2: 2.4 }, m2: { a1: 4, a2: 6 } }), { ok: true });
  assert.deepEqual(((await pg.query(`select valor from dinamicas_respuestas`)).rows[0] as any).valor, { m1: { a1: 8, a2: 2 }, m2: { a1: 4, a2: 6 } }, 'se guarda ya redondeada y completa');
  assert.equal((await contestar('00000000-0000-4000-8000-000000000000', act1.id, { m1: { a1: 1, a2: 1 }, m2: { a1: 1, a2: 1 } })).ok, false, 'una persona que no existe no contesta');
  assert.equal((await contestar(ana.participanteId, '00000000-0000-4000-8000-000000000000', ['o1'])).ok, false);
  await assert.rejects(() => submitDinamicaRespuesta.run({ participanteId: 'no-es-un-id', actividadId: act1.id, valor: {} }, publico));
});
await prueba('la respuesta se puede cambiar mientras la actividad siga abierta (sigue siendo una sola) y el celular recibe la suya al recargar, nunca la de otra persona', async () => {
  assert.deepEqual(await contestar(ana.participanteId, act1.id, { m1: { a1: 9, a2: 3 }, m2: { a1: 5, a2: 7 } }), { ok: true });
  assert.equal(await filas('dinamicas_respuestas'), 1);
  const suya = await estadoDe(sesion.codigo, ana.participanteId);
  assert.deepEqual(suya.miRespuesta, { m1: { a1: 9, a2: 3 }, m2: { a1: 5, a2: 7 } });
  const deBeto = await estadoDe(sesion.codigo, beto.participanteId);
  assert.equal(deBeto.miRespuesta, undefined, 'Beto no ve lo de Ana');
  const sinPersona = await estadoDe(sesion.codigo);
  assert.equal(sinPersona.miRespuesta, undefined);
});
await prueba('una persona de OTRA dinámica no puede contestar aquí', async () => {
  const otra = await crear('Otra dinámica');
  const intrusa = await unirse(otra.codigo, 'Intrusa', 'aparato-intrusa-1');
  const r = await contestar(intrusa.participanteId, act1.id, { m1: { a1: 1, a2: 1 }, m2: { a1: 1, a2: 1 } });
  assert.equal(r.ok, false);
  assert.match(r.motivo, /No estás en esta dinámica/);
});
await prueba('los resultados de calificar se arman con lo que contestó cada quien y dicen cuántas personas entraron', async () => {
  await contestar(beto.participanteId, act1.id, { m1: { a1: 5, a2: 1 }, m2: { a1: 3, a2: 9 } });
  const r = await resultados(act1.id);
  assert.deepEqual([r.found, r.actividad.titulo, r.actividad.estado, r.participantes], [true, 'Califica cada muestra', 'abierta', 2]);
  assert.equal(r.resumen.tipo, 'calificar');
  assert.equal(r.resumen.total, 2);
  assert.deepEqual(r.resumen.muestras[0].atributos.map((a: any) => [a.label, a.n, a.promedio]), [['Dulzor', 2, 7], ['Amargor', 2, 2]]);
  assert.deepEqual(r.resumen.muestras[1].atributos.map((a: any) => a.promedio), [4, 8]);
  assert.equal((await resultados('00000000-0000-4000-8000-000000000000')).found, false);
  await assert.rejects(() => getDinamicaResultados.run({ actividadId: act1.id }, sinSesion), rechazadoCon('UNAUTHORIZED'));
});
await prueba('ordenar y elegir: los resultados salen bien y una actividad sin respuestas da ceros, no errores', async () => {
  await abrir(act2.id);
  const vacia = await resultados(act2.id);
  assert.deepEqual([vacia.resumen.total, vacia.resumen.opciones.map((o: any) => o.promedio)], [0, [null, null, null]]);
  const ids = (await detalle(sesion.id)).actividades[1].config.opciones.map((o: any) => o.id);
  assert.deepEqual(await contestar(ana.participanteId, act2.id, [ids[1], ids[0], ids[2]]), { ok: true });
  assert.deepEqual(await contestar(beto.participanteId, act2.id, [ids[1], ids[2], ids[0]]), { ok: true });
  assert.equal((await contestar(beto.participanteId, act2.id, [ids[1], ids[2]])).ok, false, 'faltó una opción');
  const r = await resultados(act2.id);
  assert.deepEqual(r.resumen.opciones.map((o: any) => [o.label, o.promedio, o.primeros]), [['Muestra B', 1, 2], ['Muestra A', 2.5, 0], ['Muestra C', 2.5, 0]]);
  await abrir(act3.id);
  const e = await estadoDe(sesion.codigo, ana.participanteId);
  const [o1, o2] = e.actividad.config.opciones.map((o: any) => o.id);
  assert.deepEqual(await contestar(ana.participanteId, act3.id, [o2]), { ok: true });
  assert.equal((await contestar(beto.participanteId, act3.id, [o1, o2])).ok, false, 'elegir una: solo una');
  assert.deepEqual(await contestar(beto.participanteId, act3.id, [o2]), { ok: true });
  const r3 = await resultados(act3.id);
  assert.deepEqual(r3.resumen.opciones.map((o: any) => [o.label, o.votos, o.pct]), [['Muestra A', 0, 0], ['Muestra B', 2, 100]]);
});
await prueba('una actividad cerrada ya no recibe respuestas pero se puede volver a abrir y se conservan las que tenía', async () => {
  await cerrar(act3.id);
  assert.deepEqual(await contestar(ana.participanteId, act3.id, ['o1']), { ok: false, motivo: 'Esta actividad ya se cerró.' });
  assert.equal((await estadoDe(sesion.codigo, ana.participanteId)).actividad, null);
  assert.equal((await resultados(act3.id)).resumen.total, 2, 'los resultados siguen ahí');
  await abrir(act3.id);
  assert.equal((await estadoDe(sesion.codigo, ana.participanteId)).miRespuesta.length, 1);
  assert.deepEqual(await contestar(ana.participanteId, act3.id, ['o1']), { ok: true });
  assert.equal((await resultados(act3.id)).resumen.total, 2, 'Ana cambió su respuesta, no se duplicó');
});
await prueba('una actividad con respuestas ya no cambia de tipo ni de opciones, solo de título; sin respuestas se puede cambiar todo y se conserva su lugar', async () => {
  const cfg = (await detalle(sesion.id)).actividades[2].config;
  await assert.rejects(() => actividad(sesion.id, 'elegir', '¿Cuál comprarías?', { opciones: ['Muestra A', 'Muestra B', 'Muestra C'] }, act3.id), rechazadoCon400(/solo se puede cambiar el título/));
  await assert.rejects(() => actividad(sesion.id, 'ordenar', '¿Cuál comprarías?', cfg, act3.id), rechazadoCon400(/solo se puede cambiar el título/));
  await actividad(sesion.id, 'elegir', '¿Cuál comprarías primero?', cfg, act3.id);
  assert.equal((await detalle(sesion.id)).actividades[2].titulo, '¿Cuál comprarías primero?');
  const nueva = await actividad(sesion.id, 'elegir', 'Borrador', OPCIONES_MARCAS);
  await actividad(sesion.id, 'elegir', 'Borrador cambiado', { opciones: ['Uno', 'Dos', 'Tres', 'Cuatro'], multiple: true, max: 2 }, nueva.id);
  const d = await detalle(sesion.id);
  assert.deepEqual(d.actividades[3].config, { opciones: [{ id: 'o1', label: 'Uno' }, { id: 'o2', label: 'Dos' }, { id: 'o3', label: 'Tres' }, { id: 'o4', label: 'Cuatro' }], multiple: true, max: 2 });
  assert.equal(d.actividades[3].orden, 4);
  await assert.rejects(async () => actividad((await crear('Otra más')).id, 'elegir', 'x', OPCIONES_MARCAS, nueva.id), rechazadoCon('NOT_FOUND'));
  await deleteDinamicaActividad.run({ id: nueva.id }, facilitador);
});
await prueba('cerrar la dinámica cierra la actividad abierta: el celular ve que terminó y ya no recibe respuestas', async () => {
  assert.equal((await estadoDe(sesion.codigo, ana.participanteId)).actividad.id, act3.id);
  await setDinamicaEstado.run({ id: sesion.id, estado: 'cerrada' }, facilitador);
  const e = await estadoDe(sesion.codigo, ana.participanteId);
  assert.deepEqual([e.estadoSesion, e.actividad], ['cerrada', null]);
  assert.equal((await contestar(ana.participanteId, act3.id, ['o1'])).ok, false);
  await assert.rejects(() => setDinamicaEstado.run({ id: sesion.id, estado: 'cerrada' }, sinSesion), rechazadoCon('UNAUTHORIZED'));
  await setDinamicaEstado.run({ id: sesion.id, estado: 'en_vivo' }, facilitador);
  assert.equal((await estadoDe(sesion.codigo)).estadoSesion, 'en_vivo');
});
await prueba('50 personas contestando a la vez: queda una respuesta por persona y los resultados cuentan las 50', async () => {
  const concurrente = await crear('Muchos a la vez');
  const act = await actividad(concurrente.id, 'elegir', '¿Cuál?', { opciones: ['Sí', 'No'], multiple: false });
  await abrir(act.id);
  const personas = await Promise.all(Array.from({ length: 50 }, (_, i) => unirse(concurrente.codigo, `Persona ${i}`, `aparato-${i}-concurrente`)));
  assert.equal(new Set(personas.map((p) => p.participanteId)).size, 50);
  const resp = await Promise.all(personas.map((p, i) => contestar(p.participanteId, act.id, [i % 5 === 0 ? 'o2' : 'o1'])));
  assert.ok(resp.every((r) => r.ok));
  const r = await resultados(act.id);
  assert.deepEqual([r.resumen.total, r.participantes, r.resumen.opciones.map((o: any) => o.votos)], [50, 50, [40, 10]]);
  assert.equal(await filas('dinamicas_respuestas') >= 50, true);
});
await prueba('borrar una actividad se lleva sus respuestas y borrar la dinámica se lleva todo lo suyo', async () => {
  const antes = await filas('dinamicas_respuestas');
  await deleteDinamicaActividad.run({ id: act1.id }, facilitador);
  assert.equal(await filas('dinamicas_respuestas'), antes - 2);
  assert.equal((await detalle(sesion.id)).actividades.length, 2);
  await deleteDinamica.run({ id: sesion.id }, facilitador);
  assert.equal((await detalle(sesion.id)).found, false);
  assert.equal(((await pg.query(`select count(*)::int as n from dinamicas_actividades where sesion_id = $1`, [sesion.id])).rows[0] as any).n, 0);
  assert.equal(((await pg.query(`select count(*)::int as n from dinamicas_participantes where sesion_id = $1`, [sesion.id])).rows[0] as any).n, 0);
  assert.equal((await estadoDe(sesion.codigo)).found, false);
  await assert.rejects(() => deleteDinamica.run({ id: sesion.id }, sinSesion), rechazadoCon('UNAUTHORIZED'));
});

console.log(fallas ? `\n${fallas} de ${n} pruebas fallaron` : `\nlas ${n} pruebas pasaron`);
process.exit(fallas ? 1 : 0);
