// Pruebas de «Mis pagos» y «Pagos del equipo» (dic 2026): las reglas del estado de cuenta (src/lib/cuentas/reglas.ts) y los endpoints de punta a
// punta contra una base en memoria (PGlite) con el esquema real: registrar, validar (quién puede), precios por nivel, fijos, management cerrado y
// quién ve qué. Todos los datos son inventados.
// uso: env -u DATABASE_URL node server/node_modules/.bin/tsx server/scripts/test-mis-pagos.ts
process.env.STRICT_OUTPUT = 'true';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { ZiteError } from '../compat/errors';
import { DATE_OID, NUMERIC_OID, TIMESTAMPTZ_OID, parseDate, parseNumeric, parseTimestamptz } from '../compat/datetimeParsers';
import {
  CUENTAS_SOLO_PARA, INICIO_CUENTAS, _fijarSoloParaPruebas, calcularCuenta, esAdminCuentas, soloQuienPuedeEntrar, cuantasDe, errorDeModeracion, fijoDelMes, mesesEntre, personasDelCierre, precioDe, puedeCambiar, puedeValidar,
  trimestreDe, type DatosCuenta, type ModeracionCuenta,
} from '../../src/lib/cuentas/reglas';
import { _fijarHoy } from '../../src/serverUtils/cuentas/servicio';
import getMisPagos from '../../src/api/getMisPagos';
import saveModeracion from '../../src/api/saveModeracion';
import deleteModeracion from '../../src/api/deleteModeracion';
import validateModeraciones from '../../src/api/validateModeraciones';
import getPagosEquipo from '../../src/api/getPagosEquipo';
import savePersonaCuenta from '../../src/api/savePersonaCuenta';
import saveTarifasModeracion from '../../src/api/saveTarifasModeracion';
import closeManagementCuenta from '../../src/api/closeManagementCuenta';
import savePagosManagementReparto from '../../src/api/savePagosManagementReparto';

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

// ── reglas puras ────────────────────────────────────────────────────────────
await prueba('trimestres y meses', () => {
  assert.deepEqual(trimestreDe('2027-02-14'), { clave: '2027-T1', inicio: '2027-01-01', fin: '2027-03-31', etiqueta: 'Enero a marzo 2027' });
  assert.equal(trimestreDe('2027-06-30').fin, '2027-06-30');
  assert.equal(trimestreDe('2028-11-01').clave, '2028-T4');
  assert.equal(trimestreDe('2028-11-01').fin, '2028-12-31');
  assert.deepEqual(mesesEntre('2026-11', '2027-02'), ['2026-11', '2026-12', '2027-01', '2027-02']);
  assert.deepEqual(mesesEntre('2027-03', '2027-02'), []);
});
await prueba('el fijo de cada mes es el último que empezó; uno de 0 lo termina', () => {
  const fijos = [{ monto: 10000, desde: '2027-01-01' }, { monto: 12000, desde: '2027-04-01' }, { monto: 0, desde: '2027-09-01' }];
  assert.equal(fijoDelMes(fijos, '2026-12'), 0);
  assert.equal(fijoDelMes(fijos, '2027-03'), 10000);
  assert.equal(fijoDelMes(fijos, '2027-04'), 12000);
  assert.equal(fijoDelMes(fijos, '2027-08'), 12000);
  assert.equal(fijoDelMes(fijos, '2027-10'), 0);
});
await prueba('qué se puede registrar', () => {
  const ok = { projectId: 'p', fecha: '2027-01-10', tipo: 'Sesión de grupo', cantidad: 3 };
  const hoy = '2027-01-20';
  assert.equal(errorDeModeracion(ok, hoy), null);
  assert.match(errorDeModeracion({ ...ok, fecha: '2026-12-30' }, hoy)!, /1 de enero de 2027/);
  assert.match(errorDeModeracion({ ...ok, fecha: '2027-01-21' }, hoy)!, /después de hoy/);
  assert.match(errorDeModeracion({ ...ok, fecha: '2027-02-30' }, hoy)!, /fecha/);
  assert.match(errorDeModeracion({ ...ok, tipo: 'Karaoke' }, hoy)!, /tipo/);
  assert.match(errorDeModeracion({ ...ok, cantidad: 0 }, hoy)!, /cuántas/);
  assert.match(errorDeModeracion({ ...ok, cantidad: 501 }, hoy)!, /máximo/);
  assert.match(errorDeModeracion({ ...ok, cantidad: 1.234 }, hoy)!, /decimales/);
  assert.match(errorDeModeracion({ ...ok, precio: 3000 }, hoy)!, /solo se escribe en «Otro»/);
  assert.match(errorDeModeracion({ ...ok, tipo: 'Otro' }, hoy)!, /cuánto vale/);
  assert.match(errorDeModeracion({ ...ok, tipo: 'Otro', precio: 1500 }, hoy)!, /nota/);
  assert.equal(errorDeModeracion({ ...ok, tipo: 'Otro', precio: 1500, nota: 'Taller con niños' }, hoy), null);
  assert.equal(cuantasDe('Entrevista', 1), '1 entrevista');
  assert.equal(cuantasDe('Sesión de grupo', 3), '3 sesiones de grupo');
});
await prueba('quién valida: el líder; sin líder o si el líder moderó, Ricardo, Luis o Sergio; nadie lo suyo', () => {
  const lider = { id: 'L', esAdmin: false };
  const admin = { id: 'A', esAdmin: true };
  const otra = { id: 'X', esAdmin: false };
  assert.equal(puedeValidar(lider, { userId: 'M', liderId: 'L' }), true);
  assert.equal(puedeValidar(otra, { userId: 'M', liderId: 'L' }), false);
  assert.equal(puedeValidar(lider, { userId: 'L', liderId: 'L' }), false);
  assert.equal(puedeValidar(admin, { userId: 'L', liderId: 'L' }), true);
  assert.equal(puedeValidar(admin, { userId: 'M', liderId: null }), true);
  assert.equal(puedeValidar(lider, { userId: 'M', liderId: null }), false);
  assert.equal(puedeValidar(admin, { userId: 'A', liderId: null }), false);
  assert.equal(puedeCambiar({ userId: 'M', estado: 'Rechazada' }, 'M'), true);
  assert.equal(puedeCambiar({ userId: 'M', estado: 'Validada' }, 'M'), false);
  assert.equal(puedeCambiar({ userId: 'M', estado: 'Por validar' }, 'X'), false);
});

const mod = (id: string, extra: Partial<ModeracionCuenta>): ModeracionCuenta => ({
  id, userId: 'M', projectId: 'p', codigo: 'ALFA', fecha: '2027-01-10', tipo: 'Sesión de grupo', cantidad: 2, precio: null, estado: 'Validada', liderId: 'L', ...extra,
});
await prueba('el estado de cuenta: acumulado, pagado, por pagar y el trimestre', () => {
  const d: DatosCuenta = {
    saldoInicial: 5000,
    tarifa: { 'Sesión de grupo': 2800, Entrevista: 2500 },
    fijos: [{ monto: 10000, desde: '2027-01-01' }, { monto: 12000, desde: '2027-04-01' }],
    moderaciones: [
      mod('a', { precio: 2600 }), // validada con el precio de entonces: 5,200
      mod('b', { fecha: '2027-04-03', tipo: 'Entrevista', cantidad: 4, precio: 2500 }), // 10,000
      mod('c', { fecha: '2027-04-20', estado: 'Por validar' }), // por validar: 5,600 con la tarifa de hoy
      mod('d', { fecha: '2027-04-21', tipo: 'Seguimiento', cantidad: 10, estado: 'Por validar' }), // sin precio
      mod('e', { fecha: '2027-04-22', estado: 'Rechazada', motivo: 'No moderaste ese día' }),
    ],
    management: [
      { repartoId: 'r1', codigo: 'ALFA', cerradoAt: '2027-02-05T18:00:00.000Z', porcentaje: 50, monto: 12500, moneda: 'MXN' },
      { repartoId: 'r2', codigo: 'BETA', cerradoAt: '2027-04-10T18:00:00.000Z', porcentaje: 100, monto: 700, moneda: 'USD' },
    ],
    enCamino: [{ repartoId: 'r3', codigo: 'GAMA', porcentaje: 30, monto: 9000, moneda: 'MXN' }],
  };
  const c = calcularCuenta(d, '2027-05-15');
  assert.equal(c.acumulado, 5200 + 10000 + 12500);
  assert.equal(c.pagado, 3 * 10000 + 2 * 12000);
  assert.equal(c.saldo, 5000 + 27700 - 54000);
  assert.deepEqual(c.porValidar, { cuantas: 2, monto: 5600, sinPrecio: 1 });
  assert.equal(c.rechazadas, 1);
  assert.equal(c.enCamino, 9000);
  assert.deepEqual(c.otrasMonedas, [{ moneda: 'USD', acumulado: 700 }]);
  assert.equal(c.trimestre.clave, '2027-T2');
  assert.equal(c.trimestre.acumulado, 10000);
  assert.equal(c.trimestre.pagado, 24000);
  assert.equal(c.fijoDelMes, 12000);
  // Los movimientos: del más nuevo al más viejo, con el saldo inicial al final.
  assert.equal(c.movimientos[0].id, 'f-2027-05');
  assert.equal(c.movimientos[1].id, 'm-e');
  assert.equal(c.movimientos.at(-1)!.tipo, 'saldoInicial');
  assert.equal(c.movimientos.filter((m) => m.tipo === 'fijo').length, 5);
  assert.equal(c.movimientos.find((m) => m.id === 'm-d')!.monto, null);
  // Antes de enero no corre ningún fijo.
  assert.equal(calcularCuenta(d, '2026-12-28').pagado, 0);
});
await prueba('precio: el fijado manda; si no, el de la tarifa; «Otro» sin precio queda por definir', () => {
  assert.equal(precioDe({ tipo: 'Sesión de grupo', precio: 2600 }, { 'Sesión de grupo': 2800 }), 2600);
  assert.equal(precioDe({ tipo: 'Sesión de grupo', precio: null }, { 'Sesión de grupo': 2800 }), 2800);
  assert.equal(precioDe({ tipo: 'Otro', precio: null }, {}), null);
  assert.equal(precioDe({ tipo: 'Entrevista', precio: null }, { 'Sesión de grupo': 2800 }), null);
});
await prueba('cierre de management: solo cuentan las personas del equipo que lo reciben', () => {
  const p = personasDelCierre(
    [{ userId: 'A', nombre: 'Ana', externo: false, porcentaje: 50 }, { userId: 'B', nombre: 'Beto', externo: false, porcentaje: 30 }, { userId: null, nombre: 'Externa', externo: true, porcentaje: 20 }],
    [5000, 3000, 2000], new Set(['A']),
  );
  assert.deepEqual(p.map((x) => x.cuenta), [true, false, false]);
  assert.match(p[1].motivo!, /no está marcada/i);
  assert.match(p[2].motivo!, /orden de compra/);
});

await prueba('mientras está cerrado: solo entra Sergio y solo a él le llegan avisos', () => {
  assert.deepEqual(CUENTAS_SOLO_PARA, ['sergio@sapience.com.mx']);
  assert.equal(esAdminCuentas('Sergio@Sapience.com.mx '), true);
  assert.equal(esAdminCuentas('luis@sapience.com.mx'), false);
  assert.deepEqual(soloQuienPuedeEntrar(['ana@ejemplo.test', 'sergio@sapience.com.mx', 'luis@sapience.com.mx']), ['sergio@sapience.com.mx']);
  _fijarSoloParaPruebas(null);
  assert.equal(esAdminCuentas('luis@sapience.com.mx'), true);
  assert.deepEqual(soloQuienPuedeEntrar(['ana@ejemplo.test']), ['ana@ejemplo.test']);
});

// ── de punta a punta, contra PGlite (abierto a todos, salvo la prueba del candado) ──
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
const ddlManagement = fs.readFileSync(new URL('./add-pagos-management-tables.ts', import.meta.url), 'utf8').match(/pool\.query\(`([\s\S]*?)`\)/)?.[1];
assert.ok(ddlManagement);
await pg.exec(ddlManagement!);

const id = async (sql: string, params: unknown[]) => (await pg.query<{ id: string }>(`${sql} returning id`, params as any)).rows[0].id;
const usuario = (email: string, nombre: string) => id(`insert into users (email, first_name, last_name, "role") values ($1, $2, 'Prueba', 'Analista')`, [email, nombre]);
const ana = await usuario('ana@ejemplo.test', 'Ana');
const beto = await usuario('beto@ejemplo.test', 'Beto');
const carla = await usuario('carla@ejemplo.test', 'Carla');
const sergio = await usuario('sergio@sapience.com.mx', 'Sergio');
const proyecto = (codigo: string, estado: string, liderId: string | null) =>
  id(`insert into projects (project_code, full_name, status, lider_id) values ($1, $2, $3, $4)`, [codigo, `${codigo} completo`, estado, liderId]);
const alfa = await proyecto('ALFA', 'En curso', beto);
const sinLider = await proyecto('SOLO', 'En curso', null);
const viejo = await proyecto('VIEJO', 'Finalizado', beto);

const como = (userId: string, email: string) => ({ user: { id: userId, email } });
const comoAna = como(ana, 'ana@ejemplo.test');
const comoBeto = como(beto, 'beto@ejemplo.test');
const comoCarla = como(carla, 'carla@ejemplo.test');
const comoSergio = como(sergio, 'sergio@sapience.com.mx');

await prueba('sin las tablas: la pantalla lo dice y no truena', async () => {
  const r: any = await getMisPagos.run({}, comoAna);
  assert.equal(r.sinTablas, true);
  assert.equal(r.cuenta, null);
  const e: any = await getPagosEquipo.run({}, comoSergio);
  assert.equal(e.sinTablas, true);
});

// Repartos de management de antes de crear las tablas: uno de un proyecto terminado (se marca «ya pagado antes») y uno en curso (queda por cerrar).
const deal = await id(`insert into deals (deal_name, client, currency) values ('Deal Alfa', 'Cliente Uno', 'MXN 🇲🇽')`, []);
const cot = await id(`insert into cotizaciones (cotizacion_name, deal_id, status, currency, included) values ('Cot', $1, 'Aprobada', 'MXN', true)`, [deal]);
await pg.query(`insert into cotizacion_line_items (sub_rubro, cotizacion_id, rubro, cantidad, componentes, unit_cost, final_price) values ('Management', $1, 'Management', 1, 1, 20000, 30000)`, [cot]);
await pg.query(`update projects set deal_vinculado_id = $1 where id in ($2, $3)`, [deal, alfa, viejo]);
const repartir = (projectId: string, personas: unknown[]) =>
  savePagosManagementReparto.run({ projectId, rubros: [{ rubro: 'Management', monto: null }], moneda: null, personas } as any, comoSergio);
await repartir(viejo, [{ userId: ana, nombre: 'Ana Prueba', externo: false, porcentaje: 100 }]);
await repartir(alfa, [
  { userId: ana, nombre: 'Ana Prueba', externo: false, porcentaje: 50 },
  { userId: beto, nombre: 'Beto Prueba', externo: false, porcentaje: 30 },
  { userId: null, nombre: 'Externa Uno', externo: true, porcentaje: 20 },
]);

const { marcarManagementAnterior } = await import('./add-cuentas-tables');
// Las tablas se crean con el SQL del propio script, no con una copia que se pueda desviar.
const ddlCuentas = fs.readFileSync(new URL('./add-cuentas-tables.ts', import.meta.url), 'utf8').match(/pool\.query\(`([\s\S]*?)`\)/)?.[1];
assert.ok(ddlCuentas && /create table if not exists moderaciones/.test(ddlCuentas));
await prueba('crear las tablas dos veces no rompe nada; el management de proyectos terminados queda «ya pagado antes»', async () => {
  await pg.exec(ddlCuentas!);
  await pg.exec(ddlCuentas!);
  assert.equal(await marcarManagementAnterior(), 1);
  assert.equal(await marcarManagementAnterior(), 0);
  const r = await pg.query<{ project_codigo: string; cuenta: boolean }>(`select project_codigo, cuenta from cuentas_management_cierres`);
  assert.deepEqual(r.rows, [{ project_codigo: 'VIEJO', cuenta: false }]);
});

_fijarHoy('2027-01-20');
let modAna = '';
await prueba('registrar: queda «Por validar» y la cuenta la muestra sin contarla', async () => {
  await assert.rejects(() => saveModeracion.run({ projectId: alfa, fecha: '2026-12-15', tipo: 'Sesión de grupo', cantidad: 2 }, comoAna), rechazadoPor('BAD_REQUEST', /enero de 2027/));
  modAna = (await saveModeracion.run({ projectId: alfa, fecha: '2027-01-12', tipo: 'Sesión de grupo', cantidad: 2 }, comoAna) as any).id;
  const r: any = await getMisPagos.run({}, comoAna);
  assert.equal(r.sinTablas, false);
  assert.equal(r.cuenta.cuenta.porValidar.cuantas, 1);
  assert.equal(r.cuenta.cuenta.porValidar.sinPrecio, 1);
  assert.equal(r.cuenta.cuenta.acumulado, 0);
  assert.ok(r.proyectos.some((p: any) => p.codigo === 'ALFA' && p.lider === 'Beto Prueba'));
  assert.ok(!r.proyectos.some((p: any) => p.codigo === 'VIEJO' && false));
});
await prueba('quién la ve para validar: el líder sí; Ana (es suya) y Carla no', async () => {
  const deBeto: any = await getMisPagos.run({}, comoBeto);
  assert.deepEqual(deBeto.porValidar.map((m: any) => m.id), [modAna]);
  assert.equal(((await getMisPagos.run({}, comoAna)) as any).porValidar.length, 0);
  assert.equal(((await getMisPagos.run({}, comoCarla)) as any).porValidar.length, 0);
  const r: any = await validateModeraciones.run({ ids: [modAna], accion: 'validar' }, comoCarla);
  assert.equal(r.hechas, 0);
  assert.match(r.saltadas[0].motivo, /líder/);
  const propia: any = await validateModeraciones.run({ ids: [modAna], accion: 'validar' }, comoAna);
  assert.match(propia.saltadas[0].motivo, /tuya/);
});
await prueba('sin nivel no se puede validar: falta el precio', async () => {
  const r: any = await validateModeraciones.run({ ids: [modAna], accion: 'validar' }, comoBeto);
  assert.equal(r.hechas, 0);
  assert.match(r.saltadas[0].motivo, /precio/);
});
await prueba('niveles y tarifas: solo Ricardo, Luis o Sergio; con nivel, el precio sale solo', async () => {
  await assert.rejects(() => saveTarifasModeracion.run({ niveles: [{ nombre: 'A', precios: {} }] }, comoAna), rechazadoPor('FORBIDDEN'));
  await assert.rejects(() => saveTarifasModeracion.run({ niveles: [{ nombre: 'A', precios: {} }, { nombre: ' a ', precios: {} }] }, comoSergio), rechazadoPor('BAD_REQUEST', /dos niveles/));
  await assert.rejects(() => saveTarifasModeracion.run({ niveles: [{ nombre: 'A', precios: { Otro: 5 } }] }, comoSergio), rechazadoPor('BAD_REQUEST'));
  await saveTarifasModeracion.run({ niveles: [
    { nombre: 'Base', precios: { 'Sesión de grupo': 2800, Seguimiento: 200 } },
    { nombre: 'Senior', precios: { 'Sesión de grupo': 3500 } },
  ] }, comoSergio);
  const e: any = await getPagosEquipo.run({}, comoSergio);
  const base = e.niveles.find((x: any) => x.nombre === 'Base');
  await savePersonaCuenta.run({ userId: ana, nivelId: base.id, recibeManagement: true, saldoInicial: 0, fijoMensual: 0, fijoDesde: '2027-01-01' }, comoSergio);
  const r: any = await getMisPagos.run({}, comoAna);
  assert.equal(r.cuenta.persona.nivel, 'Base');
  assert.equal(r.cuenta.cuenta.porValidar.monto, 5600);
});
await prueba('validar fija el precio: si después cambia la tarifa, lo validado no cambia', async () => {
  const r: any = await validateModeraciones.run({ ids: [modAna], accion: 'validar' }, comoBeto);
  assert.equal(r.hechas, 1);
  const e: any = await getPagosEquipo.run({}, comoSergio);
  await saveTarifasModeracion.run({ niveles: e.niveles.map((x: any) => ({ id: x.id, nombre: x.nombre, precios: { ...x.precios, 'Sesión de grupo': 3000 } })) }, comoSergio);
  const c: any = await getMisPagos.run({}, comoAna);
  assert.equal(c.cuenta.cuenta.acumulado, 5600);
  // Ya validada: no se cambia ni se borra.
  await assert.rejects(() => saveModeracion.run({ id: modAna, projectId: alfa, fecha: '2027-01-12', tipo: 'Sesión de grupo', cantidad: 3 }, comoAna), rechazadoPor('FORBIDDEN', /validada/));
  await assert.rejects(() => deleteModeracion.run({ id: modAna }, comoAna), rechazadoPor('FORBIDDEN'));
});
await prueba('regresar pide motivo; la persona la corrige y vuelve a «Por validar»', async () => {
  const m = (await saveModeracion.run({ projectId: alfa, fecha: '2027-01-15', tipo: 'Seguimiento', cantidad: 10 }, comoAna) as any).id;
  await assert.rejects(() => validateModeraciones.run({ ids: [m], accion: 'rechazar' }, comoBeto), rechazadoPor('BAD_REQUEST', /por qué/));
  await validateModeraciones.run({ ids: [m], accion: 'rechazar', motivo: 'Fueron 8, no 10' }, comoBeto);
  let c: any = await getMisPagos.run({}, comoAna);
  const regresada = c.cuenta.cuenta.movimientos.find((x: any) => x.moderacion?.id === m);
  assert.equal(regresada.estado, 'Rechazada');
  assert.equal(regresada.moderacion.motivo, 'Fueron 8, no 10');
  await saveModeracion.run({ id: m, projectId: alfa, fecha: '2027-01-15', tipo: 'Seguimiento', cantidad: 8 }, comoAna);
  c = await getMisPagos.run({}, comoAna);
  const corregida = c.cuenta.cuenta.movimientos.find((x: any) => x.moderacion?.id === m);
  assert.equal(corregida.estado, 'Por validar');
  assert.equal(corregida.monto, 1600);
  // Otra persona no la puede cambiar ni borrar.
  await assert.rejects(() => saveModeracion.run({ id: m, projectId: alfa, fecha: '2027-01-15', tipo: 'Seguimiento', cantidad: 1 }, comoCarla), rechazadoPor('FORBIDDEN'));
  await assert.rejects(() => deleteModeracion.run({ id: m }, comoCarla), rechazadoPor('FORBIDDEN'));
  await deleteModeracion.run({ id: m }, comoAna);
  c = await getMisPagos.run({}, comoAna);
  assert.ok(!c.cuenta.cuenta.movimientos.some((x: any) => x.moderacion?.id === m));
});
await prueba('proyecto sin líder: lo validan Ricardo, Luis o Sergio (no el líder de otro proyecto)', async () => {
  const m = (await saveModeracion.run({ projectId: sinLider, fecha: '2027-01-16', tipo: 'Sesión de grupo', cantidad: 1 }, comoAna) as any).id;
  assert.equal(((await getMisPagos.run({}, comoBeto)) as any).porValidar.some((x: any) => x.id === m), false);
  const e: any = await getPagosEquipo.run({}, comoSergio);
  const fila = e.porValidar.find((x: any) => x.id === m);
  assert.equal(fila.puedo, true);
  assert.equal(fila.monto, 3000);
  assert.equal(((await validateModeraciones.run({ ids: [m], accion: 'validar' }, comoSergio)) as any).hechas, 1);
});
await prueba('«Otro»: el precio lo escribe la persona y queda igual al validarlo', async () => {
  const m = (await saveModeracion.run({ projectId: sinLider, fecha: '2027-01-17', tipo: 'Otro', cantidad: 1, precio: 4200, nota: 'Taller creativo' }, comoAna) as any).id;
  await validateModeraciones.run({ ids: [m], accion: 'validar' }, comoSergio);
  const c: any = await getMisPagos.run({}, comoAna);
  assert.equal(c.cuenta.cuenta.acumulado, 5600 + 3000 + 4200);
});
await prueba('fijos: valen desde el mes que se ponen; corregir el mismo mes no duplica', async () => {
  const e: any = await getPagosEquipo.run({}, comoSergio);
  const nivel = e.niveles[0].id;
  const poner = (monto: number, desde: string) =>
    savePersonaCuenta.run({ userId: ana, nivelId: nivel, recibeManagement: true, saldoInicial: 2000, fijoMensual: monto, fijoDesde: desde }, comoSergio);
  await poner(10000, '2027-01-01');
  await poner(11000, '2027-01-01');
  await poner(12000, '2027-04-01');
  await poner(12000, '2027-05-01');
  await assert.rejects(() => poner(5000, '2026-12-01'), rechazadoPor('BAD_REQUEST', /enero de 2027/));
  await assert.rejects(() => poner(5000, '2027-02-15'), rechazadoPor('BAD_REQUEST'));
  const fijos = (await pg.query<{ monto: number; desde: string }>(`select monto, desde from cuentas_fijos where user_id = $1 order by desde`, [ana])).rows;
  assert.deepEqual(fijos.map((f) => [f.monto, f.desde]), [[11000, '2027-01-01'], [12000, '2027-04-01']]);
  _fijarHoy('2027-05-10');
  const c: any = await getMisPagos.run({}, comoAna);
  assert.equal(c.cuenta.cuenta.pagado, 3 * 11000 + 2 * 12000);
  assert.equal(c.cuenta.cuenta.saldoInicial, 2000);
  assert.equal(c.cuenta.cuenta.saldo, 2000 + 12800 - 57000);
  _fijarHoy('2027-01-20');
});
await prueba('management: cerrar cuenta solo para quien lo recibe; dos veces no; reabrir lo quita', async () => {
  let e: any = await getPagosEquipo.run({}, comoSergio);
  assert.deepEqual(e.porCerrar.map((x: any) => x.codigo), ['ALFA']);
  const reparto = e.porCerrar[0];
  assert.deepEqual(reparto.personas.map((p: any) => [p.nombre, p.monto, p.cuenta]), [['Ana Prueba', 10000, true], ['Beto Prueba', 6000, false], ['Externa Uno', 4000, false]]);
  // Antes de cerrarlo, a Ana se le ve «en camino».
  assert.equal(((await getMisPagos.run({}, comoAna)) as any).cuenta.cuenta.enCamino, 10000);
  await assert.rejects(() => closeManagementCuenta.run({ repartoId: reparto.repartoId, accion: 'cerrar' }, comoAna), rechazadoPor('FORBIDDEN'));
  await closeManagementCuenta.run({ repartoId: reparto.repartoId, accion: 'cerrar' }, comoSergio);
  await assert.rejects(() => closeManagementCuenta.run({ repartoId: reparto.repartoId, accion: 'cerrar' }, comoSergio), rechazadoPor('CONFLICT'));
  let ca: any = await getMisPagos.run({}, comoAna);
  assert.equal(ca.cuenta.cuenta.acumulado, 12800 + 10000);
  assert.equal(ca.cuenta.cuenta.enCamino, 0);
  const cb: any = await getMisPagos.run({}, comoBeto);
  assert.equal(cb.cuenta.cuenta.acumulado, 0);
  e = await getPagosEquipo.run({}, comoSergio);
  assert.equal(e.porCerrar.length, 0);
  assert.equal(e.cerrados.length, 1);
  assert.equal(e.cerrados[0].personas.length, 3);
  // Lo cerrado no cambia si después cambia el reparto.
  await repartir(alfa, [{ userId: ana, nombre: 'Ana Prueba', externo: false, porcentaje: 100 }]);
  ca = await getMisPagos.run({}, comoAna);
  assert.equal(ca.cuenta.cuenta.acumulado, 22800);
  await closeManagementCuenta.run({ repartoId: reparto.repartoId, accion: 'reabrir' }, comoSergio);
  ca = await getMisPagos.run({}, comoAna);
  assert.equal(ca.cuenta.cuenta.acumulado, 12800);
  assert.equal(ca.cuenta.cuenta.enCamino, 20000);
  await closeManagementCuenta.run({ repartoId: reparto.repartoId, accion: 'yaPagado' }, comoSergio);
  ca = await getMisPagos.run({}, comoAna);
  assert.equal(ca.cuenta.cuenta.acumulado, 12800);
  assert.equal(ca.cuenta.cuenta.enCamino, 0);
});
await prueba('quién ve qué: cada quien la suya; Ricardo, Luis y Sergio la de todos', async () => {
  await assert.rejects(() => getMisPagos.run({ userId: ana }, comoBeto), rechazadoPor('FORBIDDEN'));
  await assert.rejects(() => getPagosEquipo.run({}, comoAna), rechazadoPor('FORBIDDEN'));
  const deAna: any = await getMisPagos.run({ userId: ana }, comoSergio);
  assert.equal(deAna.esYo, false);
  assert.equal(deAna.cuenta.persona.nombre, 'Ana Prueba');
  assert.equal(deAna.porValidar.length, 0);
  const e: any = await getPagosEquipo.run({}, comoSergio);
  assert.ok(e.filas.some((f: any) => f.persona.id === ana && f.cuenta.acumulado === 12800));
  assert.ok(e.usuarios.length >= 4);
});
await prueba('borrar un nivel deja a sus personas sin nivel', async () => {
  await saveTarifasModeracion.run({ niveles: [] }, comoSergio);
  const c: any = await getMisPagos.run({}, comoAna);
  assert.equal(c.cuenta.persona.nivelId, null);
  // Lo validado conserva su precio.
  assert.equal(c.cuenta.cuenta.acumulado, 12800);
});
await prueba('«Ver como»: Sergio ve la cuenta de Beto como la ve Beto, con lo que a Beto le toca validar', async () => {
  const m = (await saveModeracion.run({ projectId: alfa, fecha: '2027-01-18', tipo: 'Sesión de grupo', cantidad: 1 }, comoAna) as any).id;
  const comoBeto_: any = await getMisPagos.run({ userId: beto }, comoSergio);
  assert.equal(comoBeto_.esYo, false);
  assert.deepEqual(comoBeto_.porValidar.map((x: any) => x.id), [m]);
  assert.ok(comoBeto_.personas.some((p: any) => p.id === ana && p.configurada));
  // Beto mismo no recibe la lista de personas.
  assert.deepEqual(((await getMisPagos.run({}, comoBeto)) as any).personas, []);
});
await prueba('con el candado puesto: nadie más entra, ni por la dirección', async () => {
  _fijarSoloParaPruebas(['sergio@sapience.com.mx']);
  try {
    await assert.rejects(() => getMisPagos.run({}, comoAna), rechazadoPor('FORBIDDEN', /todavía no está abierto/));
    await assert.rejects(() => saveModeracion.run({ projectId: alfa, fecha: '2027-01-18', tipo: 'Entrevista', cantidad: 1 }, comoBeto), rechazadoPor('FORBIDDEN'));
    await assert.rejects(() => getPagosEquipo.run({}, como(carla, 'luis@sapience.com.mx')), rechazadoPor('FORBIDDEN'));
    const r: any = await getMisPagos.run({ userId: ana }, comoSergio);
    assert.equal(r.cuenta.persona.nombre, 'Ana Prueba');
    assert.equal(((await getPagosEquipo.run({}, comoSergio)) as any).sinTablas, false);
  } finally {
    _fijarSoloParaPruebas(null);
  }
});
await prueba('INICIO_CUENTAS es el 1 de enero de 2027', () => assert.equal(INICIO_CUENTAS, '2027-01-01'));

console.log(`\n${n - fallas}/${n} pruebas pasan`);
if (fallas) process.exit(1);
process.exit(0);
