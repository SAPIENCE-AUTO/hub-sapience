// Pruebas de la carga del histórico de pagos de management (src/serverUtils/pagosManagement/historico.ts) contra una base en memoria (PGlite) con el esquema real:
// que el plan solo lea, que proyectos y personas se encuentren sin importar mayúsculas ni acentos, que los montos del Excel vuelvan a dar al centavo con el porcentaje
// que se guarda, que nunca se pise un reparto que ya existe, que se detenga al primer fallo diciendo cuántos quedaron y que la verificación detecte lo que no coincide.
// Todos los datos son inventados.
// uso: node server/node_modules/.bin/tsx server/scripts/test-historico-management.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { DATE_OID, NUMERIC_OID, TIMESTAMPTZ_OID, parseDate, parseNumeric, parseTimestamptz } from '../compat/datetimeParsers';
import { MAX_PERSONAS, estadoReparto, montosDe, presupuestoDe, sumaPorcentajes } from '../../src/lib/pagosManagement/reparto';
import { listarPagosManagement } from '../../src/serverUtils/pagosManagement/servicio';
import {
  QUIEN_HISTORICO, aplicarCarga, planearCarga, verificarCarga, type ArchivoHistorico, type RepartoHistorico, type RepartoPlaneado,
} from '../../src/serverUtils/pagosManagement/historico';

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

// ── base en memoria con el esquema real ──────────────────────────────────────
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
const script = fs.readFileSync(new URL('./add-pagos-management-tables.ts', import.meta.url), 'utf8');
const ddl = script.match(/pool\.query\(`([\s\S]*?)`\)/)?.[1];
assert.ok(ddl, 'no se encontró el SQL en add-pagos-management-tables.ts');

const id = async (sql: string, params: unknown[]) => (await pg.query<{ id: string }>(`${sql} returning id`, params as any)).rows[0].id;
const usuario = (email: string, nombre: string, apellido: string) => id(`insert into users (email, first_name, last_name, "role") values ($1, $2, $3, 'Analista')`, [email, nombre, apellido]);
const ana = await usuario('ana@ejemplo.test', 'Ana', 'Prueba');
const beto = await usuario('beto@ejemplo.test', 'Beto', 'Prueba');
const carla = await usuario('carla@ejemplo.test', 'Carla', 'Prueba');
await usuario('doble1@ejemplo.test', 'Doble', 'Nombre');
await usuario('doble2@ejemplo.test', 'Doble', 'Nombre');
const proyectoBD = (codigo: string, cliente: string, inicio: string | null, dealId: string | null = null) =>
  id(`insert into projects (project_code, full_name, client, status, start_date, deal_vinculado_id) values ($1, $2, $3, 'En curso', $4, $5)`, [codigo, `${codigo} completo`, cliente, inicio, dealId]);
const dealUSD = await id(`insert into deals (deal_name, client, currency) values ('Deal en dólares', 'Cliente Dos', 'USD 🇺🇸')`, []);
const alfa = await proyectoBD('ALFA', 'Cliente Uno', '2025-03-01');
const beta = await proyectoBD('BETA', 'Cliente Dos', '2024-05-10', dealUSD);
const gama = await proyectoBD('GAMA', 'Cliente Tres', '2024-08-20');
const delta = await proyectoBD('DELTA', 'Cliente Cuatro', null);
const epsilon = await proyectoBD('ÉPSILON', 'Cliente Cinco', '2025-01-15');
const zeta = await proyectoBD('ZETA', 'Cliente Seis', '2025-06-01');
// La base no deja dos proyectos con el mismo código (sin importar mayúsculas ni espacios), pero sí dos que solo se distinguen por un acento: sin acentos serían el mismo.
await proyectoBD('REPE', 'Cliente Siete', '2025-02-01');
await proyectoBD('RÉPE', 'Cliente Siete', '2025-02-02');
await proyectoBD('LIMITE', 'Cliente Ocho', '2025-02-03');
await proyectoBD('FALLA UNO', 'Cliente Nueve', '2025-04-01');
const fallaDos = await proyectoBD('FALLA DOS', 'Cliente Nueve', '2025-04-02');
await proyectoBD('FALLA TRES', 'Cliente Nueve', '2025-04-03');

const r = (proyectoHub: string, presupuesto: number, personas: Array<[string, number, boolean?]>, origen: string[] = [`2025 ${proyectoHub}`]): RepartoHistorico => ({
  proyectoHub, origen, presupuesto, personas: personas.map(([nombre, monto, externo]) => ({ nombre, monto, externo: externo ?? false })),
});
const archivo = (...repartos: RepartoHistorico[]): ArchivoHistorico => ({ repartos });
const unico = async (rep: RepartoHistorico): Promise<RepartoPlaneado> => (await planearCarga(archivo(rep)))[0];
const filasEnBD = async (tabla: string) => Number((await pg.query<{ n: number }>(`select count(*)::int as n from ${tabla}`)).rows[0].n);

// ── sin las tablas ───────────────────────────────────────────────────────────
await prueba('sin las tablas del módulo: el plan dice qué falta en vez de tronar con un error de la base', async () => {
  await assert.rejects(() => planearCarga(archivo(r('ALFA', 25000, [['Ana Prueba', 12500]]))), (e: unknown) => e instanceof Error && /add-pagos-management-tables/.test(e.message));
});
await pg.exec(ddl);

// ── el plan: solo lee ────────────────────────────────────────────────────────
await prueba('un reparto al 85 % (50 % y 35 %): se carga, los porcentajes salen del monto y el Hub mostraría los mismos montos', async () => {
  const p = await unico(r('ALFA', 25000, [['Ana Prueba', 12500], ['Beto Prueba', 8750]]));
  assert.equal(p.accion, 'cargar');
  assert.equal(p.projectId, alfa);
  assert.equal(p.cliente, 'Cliente Uno');
  assert.equal(p.inicio, '2025-03-01');
  assert.deepEqual(p.personas.map((x) => x.porcentaje), [50, 35]);
  assert.deepEqual(p.personas.map((x) => x.userId), [ana, beto]);
  assert.deepEqual(p.personas.map((x) => [x.montoExcel, x.montoHub]), [[12500, 12500], [8750, 8750]]);
  assert.equal(p.sumaPorcentaje, 85);
  assert.equal(p.estado, 'incompleto');
});
await prueba('planear no escribe nada: las tablas siguen vacías', async () => {
  await planearCarga(archivo(r('ALFA', 25000, [['Ana Prueba', 12500]]), r('GAMA', 10000, [['Beto Prueba', 10000]])));
  assert.equal(await filasEnBD('pagos_management_proyectos'), 0);
  assert.equal(await filasEnBD('pagos_management_rubros'), 0);
  assert.equal(await filasEnBD('pagos_management_personas'), 0);
});
await prueba('proyectos y personas se encuentran sin importar mayúsculas, acentos ni espacios de más', async () => {
  const p = await unico(r('  epsilon ', 10000, [['  ANA   prueba ', 10000]]));
  assert.equal(p.accion, 'cargar');
  assert.equal(p.projectId, epsilon);
  assert.equal(p.personas[0].userId, ana);
  assert.equal(p.personas[0].nombre, 'ANA   prueba', 'solo se recorta; al guardar, el Hub pone el nombre de hoy del usuario');
});
await prueba('una persona externa no necesita ser usuario: se guarda por nombre, sin usuario', async () => {
  const p = await unico(r('ZETA', 10000, [['Rosa Externa', 2000, true], ['Ana Prueba', 3000]]));
  assert.equal(p.accion, 'cargar');
  assert.deepEqual(p.personas.map((x) => [x.nombre, x.externo, x.userId]), [['Rosa Externa', true, null], ['Ana Prueba', false, ana]]);
});
await prueba('partes que no dividen justo (tercios): con 6 decimales el Hub vuelve a mostrar los montos del Excel al centavo', async () => {
  const p = await unico(r('GAMA', 10000, [['Ana Prueba', 3333.33], ['Beto Prueba', 3333.33], ['Carla Prueba', 3333.34]]));
  assert.equal(p.accion, 'cargar', p.motivo);
  assert.deepEqual(p.personas.map((x) => x.montoHub), [3333.33, 3333.33, 3333.34]);
  assert.equal(p.estado, 'completo');
});
await prueba('dos proyectos del Excel que son uno solo en el Hub llegan ya sumados: el presupuesto y los montos se reparten sobre la suma', async () => {
  const p = await unico(r('BETA', 33000, [['Ana Prueba', 16500], ['Beto Prueba', 11550]], ['2025 UNO', '2025 DOS']));
  assert.equal(p.accion, 'cargar');
  assert.deepEqual(p.personas.map((x) => x.porcentaje), [50, 35]);
  assert.deepEqual(p.origen, ['2025 UNO', '2025 DOS']);
});
await prueba('un presupuesto sin personas (no se sabe a quién se le pagó) se puede cargar: queda sin repartir', async () => {
  const p = await unico(r('DELTA', 96250, []));
  assert.equal(p.accion, 'cargar');
  assert.equal(p.estado, 'sinRepartir');
  assert.equal(p.sumaPorcentaje, 0);
  assert.equal(p.inicio, undefined, 'un proyecto sin fecha de inicio se carga igual');
});
await prueba('repartir de más (105 %) se carga y queda marcado como que se pasa', async () => {
  const p = await unico(r('ÉPSILON', 10000, [['Ana Prueba', 5000], ['Beto Prueba', 5500]]));
  assert.equal(p.accion, 'cargar');
  assert.equal(p.estado, 'excedido');
  assert.equal(p.sumaPorcentaje, 105);
});

await prueba('lo que está mal se marca como error con su motivo y no se carga', async () => {
  const caso = async (rep: RepartoHistorico, motivo: RegExp) => {
    const p = await unico(rep);
    assert.equal(p.accion, 'error', rep.proyectoHub);
    assert.match(p.motivo ?? '', motivo, rep.proyectoHub);
  };
  await caso(r('NO EXISTE', 1000, [['Ana Prueba', 1000]]), /No hay un proyecto con ese nombre/);
  await caso(r('', 1000, [['Ana Prueba', 1000]]), /Falta el proyecto/);
  await caso(r('REPE', 1000, [['Ana Prueba', 1000]]), /más de un proyecto/);
  await caso(r('ALFA', 1000, [['Nadie Conocido', 1000]]), /no es usuario del Hub/);
  await caso(r('ALFA', 1000, [['Doble Nombre', 1000]]), /más de un usuario/);
  await caso(r('ALFA', 0, [['Ana Prueba', 1000]]), /presupuesto/);
  await caso(r('ALFA', 1000, [['Ana Prueba', 0]]), /mayor a cero/);
  await caso(r('ALFA', 1000, [['Ana Prueba', -5]]), /mayor a cero/);
  await caso(r('ALFA', 1000, [['  ', 100]]), /sin nombre/);
  await caso(r('ALFA', 1000, [['Ana Prueba', 400], ['ana PRUEBA', 100]]), /dos veces/);
  await caso(r('LIMITE', 100000, Array.from({ length: MAX_PERSONAS + 1 }, (_, i) => [`Externa ${i}`, 1, true] as [string, number, boolean])), /más de 30 personas/);
  // Un monto que el porcentaje (de 6 decimales) no puede reproducir al centavo: se detiene antes de guardar algo distinto de lo que dice el Excel.
  await caso(r('ALFA', 10_000_000, [['Ana Prueba', 1.55]]), /el Hub mostraría/);
  const repetido = await planearCarga(archivo(r('ALFA', 1000, [['Ana Prueba', 1000]]), r('alfa', 2000, [['Ana Prueba', 2000]])));
  assert.deepEqual(repetido.map((p) => p.accion), ['cargar', 'error']);
  assert.match(repetido[1].motivo ?? '', /dos veces en el archivo/);
});

// ── aplicar ──────────────────────────────────────────────────────────────────
const buenos = archivo(
  r('ALFA', 25000, [['Ana Prueba', 12500], ['Beto Prueba', 8750]]),
  r('BETA', 33000, [['Ana Prueba', 16500], ['Beto Prueba', 11550]], ['2025 UNO', '2025 DOS']),
  r('GAMA', 10000, [['Ana Prueba', 3333.33], ['Beto Prueba', 3333.33], ['Carla Prueba', 3333.34]]),
  r('DELTA', 96250, []),
  r('ÉPSILON', 10000, [['Ana Prueba', 5000], ['Beto Prueba', 5500]]),
  r('ZETA', 10000, [['Rosa Externa', 2000, true], ['Ana Prueba', 3000]]),
);
let planBueno: RepartoPlaneado[] = [];

await prueba('aplicarCarga se niega a cargar nada si el plan trae un proyecto con problemas', async () => {
  const plan = await planearCarga(archivo(r('ALFA', 25000, [['Ana Prueba', 12500]]), r('NO EXISTE', 1000, [['Ana Prueba', 1000]])));
  await assert.rejects(() => aplicarCarga(plan), /no se carga nada/);
  assert.equal(await filasEnBD('pagos_management_proyectos'), 0);
});
await prueba('aplicarCarga guarda un reparto por proyecto: Management con el monto a mano en pesos y cada persona con su porcentaje', async () => {
  planBueno = await planearCarga(buenos);
  assert.deepEqual(planBueno.map((p) => p.accion), ['cargar', 'cargar', 'cargar', 'cargar', 'cargar', 'cargar']);
  const resultado = await aplicarCarga(planBueno);
  assert.deepEqual(resultado, { cargados: 6, saltados: 0 });
  assert.equal(await filasEnBD('pagos_management_proyectos'), 6);
  const datos = await listarPagosManagement(pool);
  const de = (codigo: string) => datos.proyectos.find((p) => p.codigo === codigo)!;
  const a = de('ALFA');
  assert.equal(presupuestoDe(a), 25000);
  assert.equal(a.moneda, 'MXN');
  assert.deepEqual(a.personas.map((x) => [x.nombre, x.porcentaje]), [['Ana Prueba', 50], ['Beto Prueba', 35]]);
  assert.equal(estadoReparto(a.personas), 'incompleto');
  assert.deepEqual(montosDe(presupuestoDe(a), a.personas), [12500, 8750]);
  assert.deepEqual(montosDe(presupuestoDe(de('GAMA')), de('GAMA').personas), [3333.33, 3333.33, 3333.34]);
  assert.equal(sumaPorcentajes(de('ÉPSILON').personas), 105);
  assert.deepEqual(de('ZETA').personas.map((x) => [x.nombre, x.externo]), [['Rosa Externa', true], ['Ana Prueba', false]]);
  const quien = (await pg.query<{ actualizado_por: string }>(`select distinct actualizado_por from pagos_management_proyectos`)).rows;
  assert.deepEqual(quien.map((x) => x.actualizado_por), [QUIEN_HISTORICO]);
});
await prueba('un presupuesto sin personas queda guardado con su monto y sin repartir', async () => {
  const d = (await listarPagosManagement(pool)).proyectos.find((p) => p.codigo === 'DELTA')!;
  assert.equal(presupuestoDe(d), 96250);
  assert.equal(d.personas.length, 0);
  assert.equal(estadoReparto(d.personas), 'sinRepartir');
  assert.equal(d.repartoId !== null, true);
});
await prueba('un proyecto con deal en dólares se guarda en pesos: el monto va a mano, no hay «el del deal»', async () => {
  const b = (await listarPagosManagement(pool)).proyectos.find((p) => p.codigo === 'BETA')!;
  assert.equal(b.moneda, 'MXN');
  assert.equal(b.monedaDeal, 'USD');
  assert.equal(presupuestoDe(b), 33000);
});
await prueba('verificarCarga: tras cargar, todo coincide con el plan (presupuesto, personas, porcentajes y montos)', async () => {
  assert.deepEqual(await verificarCarga(planBueno), []);
});
await prueba('verificarCarga detecta lo que no coincide: un porcentaje cambiado y un reparto que no quedó guardado', async () => {
  await pg.query(`update pagos_management_personas set porcentaje = 40 where reparto_id = (select id from pagos_management_proyectos where project_id = $1) and nombre = 'Beto Prueba'`, [alfa]);
  const d1 = await verificarCarga(planBueno);
  assert.equal(d1.length, 1);
  assert.match(d1[0], /ALFA: Beto Prueba quedó con 10000 y el Excel dice 8750/);
  await pg.query(`update pagos_management_personas set porcentaje = 35 where reparto_id = (select id from pagos_management_proyectos where project_id = $1) and nombre = 'Beto Prueba'`, [alfa]);
  assert.deepEqual(await verificarCarga(planBueno), []);
  await pg.query(`delete from pagos_management_proyectos where project_id = $1`, [zeta]);
  assert.deepEqual(await verificarCarga(planBueno), ['ZETA: no quedó guardado.']);
  // se vuelve a cargar solo ese
  const otra = await planearCarga(archivo(buenos.repartos[5]));
  assert.deepEqual(await aplicarCarga(otra), { cargados: 1, saltados: 0 });
  assert.deepEqual(await verificarCarga(planBueno), []);
});
await prueba('un proyecto que ya tiene reparto se salta y no se pisa, ni planeando ni aplicando', async () => {
  const antes = await pg.query(`select p.nombre, p.porcentaje from pagos_management_personas p join pagos_management_proyectos r on r.id = p.reparto_id where r.project_id = $1 order by p.orden`, [alfa]);
  const plan = await planearCarga(archivo(r('ALFA', 99999, [['Carla Prueba', 99999]])));
  assert.equal(plan[0].accion, 'saltar');
  assert.match(plan[0].motivo ?? '', /ya tiene un reparto/);
  assert.deepEqual(await aplicarCarga(plan), { cargados: 0, saltados: 1 });
  // aunque el reparto haya aparecido DESPUÉS de planear (plan viejo que decía «cargar»), tampoco se pisa
  const viejo: RepartoPlaneado[] = [{ ...(await planearCarga(archivo(r('ALFA', 99999, [['Carla Prueba', 99999]]))))[0], accion: 'cargar' }];
  assert.deepEqual(await aplicarCarga(viejo), { cargados: 0, saltados: 1 });
  const despues = await pg.query(`select p.nombre, p.porcentaje from pagos_management_personas p join pagos_management_proyectos r on r.id = p.reparto_id where r.project_id = $1 order by p.orden`, [alfa]);
  assert.deepEqual(despues.rows, antes.rows);
});
await prueba('volver a correr la carga completa no duplica nada: todo se salta', async () => {
  const plan = await planearCarga(buenos);
  assert.deepEqual(plan.map((p) => p.accion), ['saltar', 'saltar', 'saltar', 'saltar', 'saltar', 'saltar']);
  assert.deepEqual(await aplicarCarga(plan), { cargados: 0, saltados: 6 });
  assert.equal(await filasEnBD('pagos_management_proyectos'), 6);
});
await prueba('si algo falla a la mitad, se detiene diciendo en cuál y cuántos ya quedaron guardados; volver a correr continúa con los que faltan', async () => {
  const lote = archivo(
    r('FALLA UNO', 1000, [['Ana Prueba', 1000]]),
    r('FALLA DOS', 2000, [['Ana Prueba', 2000]]),
    r('FALLA TRES', 3000, [['Ana Prueba', 3000]]),
  );
  const plan = await planearCarga(lote);
  assert.deepEqual(plan.map((p) => p.accion), ['cargar', 'cargar', 'cargar']);
  await pg.query(`delete from projects where id = $1`, [fallaDos]); // el proyecto desaparece entre planear y aplicar
  await assert.rejects(() => aplicarCarga(plan), /Se detuvo en «FALLA DOS» \(ya se habían guardado 1\)/);
  assert.equal(await filasEnBD('pagos_management_proyectos'), 7, 'el primero quedó guardado y el tercero no se intentó');
  const segundo = await planearCarga(lote);
  assert.deepEqual(segundo.map((p) => p.accion), ['saltar', 'error', 'cargar']);
  assert.match(segundo[1].motivo ?? '', /No hay un proyecto/);
});
await prueba('lo cargado no toca el deal del proyecto: no se asigna ni se cambia ningún deal', async () => {
  const filas = (await pg.query<{ deal_asignado_id: string | null }>(`select deal_asignado_id from projects where id = any($1::uuid[])`, [[alfa, beta, gama, delta, epsilon, zeta]])).rows;
  assert.ok(filas.every((f) => f.deal_asignado_id === null));
  const vinculado = (await pg.query<{ deal_vinculado_id: string | null }>(`select deal_vinculado_id from projects where id = $1`, [beta])).rows[0].deal_vinculado_id;
  assert.equal(vinculado, dealUSD);
});

await prueba('se puede deshacer: borrar por quien lo cargó se lleva también sus rubros y sus personas, y no toca los repartos de otra persona', async () => {
  // un reparto que NO es de la carga (lo guardó otra persona desde la pantalla) tiene que sobrevivir
  const ajeno = await proyectoBD('AJENO', 'Cliente Diez', '2025-05-01');
  const { guardarReparto } = await import('../../src/serverUtils/pagosManagement/servicio');
  await guardarReparto({ projectId: ajeno, rubros: [{ rubro: 'Management', monto: 5000 }], moneda: 'MXN', personas: [{ userId: ana, nombre: 'Ana', externo: false, porcentaje: 100 }] }, 'sergio@sapience.com.mx');
  const antes = await filasEnBD('pagos_management_proyectos');
  await pg.query(`delete from pagos_management_proyectos where actualizado_por = $1`, [QUIEN_HISTORICO]);
  assert.equal(await filasEnBD('pagos_management_proyectos'), 1, `había ${antes} y solo debe quedar el ajeno`);
  assert.equal(await filasEnBD('pagos_management_rubros'), 1);
  assert.equal(await filasEnBD('pagos_management_personas'), 1);
});

console.log(fallas ? `\n${fallas} de ${n} pruebas fallaron` : `\nlas ${n} pruebas pasaron`);
process.exit(fallas ? 1 : 0);
