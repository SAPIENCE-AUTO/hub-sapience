// Pruebas de «Mis pagos» y «Pagos del equipo» (dic 2026): las reglas de la cuenta de pagos adicionales (src/lib/cuentas/reglas.ts) y los
// endpoints de punta a punta contra una base en memoria (PGlite) con el esquema real: el líder registra las moderaciones (quién puede), precios
// por nivel, pagos directos, fijos, management cerrado para todo el equipo y quién ve qué. Todos los datos son inventados.
// uso: env -u DATABASE_URL node server/node_modules/.bin/tsx server/scripts/test-mis-pagos.ts
process.env.STRICT_OUTPUT = 'true';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { ZiteError } from '../compat/errors';
import { DATE_OID, NUMERIC_OID, TIMESTAMPTZ_OID, parseDate, parseNumeric, parseTimestamptz } from '../compat/datetimeParsers';
import {
  CUENTAS_SOLO_PARA, INICIO_CUENTAS, _fijarSoloParaPruebas, calcularCuenta, esAdminCuentas, soloQuienPuedeEntrar, cuantasDe, errorDeModeracion, errorDePago, fijoDelMes,
  mesesEntre, personasDelCierre, precioDe, puedeRegistrar, trimestreDe, type DatosCuenta, type ModeracionCuenta,
} from '../../src/lib/cuentas/reglas';
import { _fijarHoy } from '../../src/serverUtils/cuentas/servicio';
import getMisPagos from '../../src/api/getMisPagos';
import saveModeracion from '../../src/api/saveModeracion';
import deleteModeracion from '../../src/api/deleteModeracion';
import savePagoCuenta from '../../src/api/savePagoCuenta';
import deletePagoCuenta from '../../src/api/deletePagoCuenta';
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
  const ok = { userId: 'u', projectId: 'p', fecha: '2027-01-10', tipo: 'Sesión de grupo', cantidad: 3 };
  const hoy = '2027-01-20';
  assert.equal(errorDeModeracion(ok, hoy), null);
  assert.match(errorDeModeracion({ ...ok, userId: '' }, hoy)!, /quién moderó/);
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
await prueba('quién registra: el líder del proyecto; sin líder o las del líder, Ricardo, Luis o Sergio; nadie las suyas', () => {
  const lider = { id: 'L', esAdmin: false };
  const admin = { id: 'A', esAdmin: true };
  const otra = { id: 'X', esAdmin: false };
  assert.equal(puedeRegistrar(lider, { userId: 'M', liderId: 'L' }), true);
  assert.equal(puedeRegistrar(otra, { userId: 'M', liderId: 'L' }), false);
  assert.equal(puedeRegistrar(otra, { userId: 'X', liderId: 'L' }), false);
  assert.equal(puedeRegistrar(lider, { userId: 'L', liderId: 'L' }), false);
  assert.equal(puedeRegistrar(admin, { userId: 'L', liderId: 'L' }), true);
  assert.equal(puedeRegistrar(admin, { userId: 'M', liderId: null }), true);
  assert.equal(puedeRegistrar(lider, { userId: 'M', liderId: null }), false);
  assert.equal(puedeRegistrar(admin, { userId: 'A', liderId: null }), false);
});
await prueba('qué pago directo se puede meter', () => {
  const ok = { userId: 'u', tipo: 'Bono', fecha: '2027-01-10', monto: 5000 };
  const hoy = '2027-01-20';
  assert.equal(errorDePago(ok, hoy), null);
  assert.match(errorDePago({ ...ok, userId: '' }, hoy)!, /a quién/);
  assert.match(errorDePago({ ...ok, tipo: 'Regalo' }, hoy)!, /tipo/);
  assert.match(errorDePago({ ...ok, fecha: '2026-12-31' }, hoy)!, /saldo inicial/);
  assert.match(errorDePago({ ...ok, fecha: '2027-01-21' }, hoy)!, /después de hoy/);
  assert.match(errorDePago({ ...ok, monto: 0 }, hoy)!, /monto/);
  assert.match(errorDePago({ ...ok, monto: 10.555 }, hoy)!, /decimales/);
  assert.match(errorDePago({ ...ok, tipo: 'Otro' }, hoy)!, /nota/);
  assert.equal(errorDePago({ ...ok, tipo: 'Otro', nota: 'Apoyo en mudanza de oficina' }, hoy), null);
});

const mod = (id: string, extra: Partial<ModeracionCuenta>): ModeracionCuenta => ({
  id, userId: 'M', projectId: 'p', codigo: 'ALFA', fecha: '2027-01-10', tipo: 'Sesión de grupo', cantidad: 2, precio: null, estado: 'Validada', liderId: 'L', ...extra,
});
await prueba('la cuenta: ganado por origen, pagado, por pagar y el trimestre', () => {
  const d: DatosCuenta = {
    saldoInicial: 5000,
    tarifa: { 'Sesión de grupo': 2800, Entrevista: 2500 },
    fijos: [{ monto: 10000, desde: '2027-01-01' }, { monto: 12000, desde: '2027-04-01' }],
    moderaciones: [
      mod('a', { precio: 2600 }), // con el precio de cuando se registró: 5,200
      mod('b', { fecha: '2027-04-03', tipo: 'Entrevista', cantidad: 4, precio: 2500 }), // 10,000
      // Las que se quedaron «Por validar» o «Rechazada» con el flujo anterior no cuentan ni se ven.
      mod('c', { fecha: '2027-04-20', estado: 'Por validar' }),
      mod('e', { fecha: '2027-04-22', estado: 'Rechazada', motivo: 'No fue ese día' }),
    ],
    pagos: [
      { id: 'p1', userId: 'M', tipo: 'Producción', fecha: '2027-04-25', monto: 3000, projectId: 'p', codigo: 'ALFA' },
      { id: 'p2', userId: 'M', tipo: 'Bono', fecha: '2027-02-01', monto: 1500, projectId: null, nota: 'Cierre impecable' },
    ],
    management: [
      { repartoId: 'r1', codigo: 'ALFA', cerradoAt: '2027-02-05T18:00:00.000Z', porcentaje: 50, monto: 12500, moneda: 'MXN' },
      { repartoId: 'r2', codigo: 'BETA', cerradoAt: '2027-04-10T18:00:00.000Z', porcentaje: 100, monto: 700, moneda: 'USD' },
    ],
    enCamino: [{ repartoId: 'r3', codigo: 'GAMA', porcentaje: 30, monto: 9000, moneda: 'MXN' }],
  };
  const c = calcularCuenta(d, '2027-05-15');
  assert.equal(c.acumulado, 5200 + 10000 + 12500 + 3000 + 1500);
  assert.deepEqual(c.porOrigen, { moderacion: 15200, management: 12500, pago: 4500 });
  assert.equal(c.pagado, 3 * 10000 + 2 * 12000);
  assert.equal(c.saldo, 5000 + 32200 - 54000);
  assert.equal(c.enCamino, 9000);
  assert.deepEqual(c.otrasMonedas, [{ moneda: 'USD', acumulado: 700 }]);
  assert.equal(c.trimestre.clave, '2027-T2');
  assert.equal(c.trimestre.acumulado, 10000 + 3000);
  assert.equal(c.trimestre.pagado, 24000);
  assert.equal(c.fijoDelMes, 12000);
  // Los movimientos: del más nuevo al más viejo, con el saldo inicial al final.
  assert.equal(c.movimientos[0].id, 'f-2027-05');
  assert.equal(c.movimientos[1].id, 'p-p1');
  assert.equal(c.movimientos[1].titulo, 'Producción');
  assert.equal(c.movimientos.at(-1)!.tipo, 'saldoInicial');
  assert.equal(c.movimientos.filter((m) => m.tipo === 'fijo').length, 5);
  assert.ok(!c.movimientos.some((m) => m.id === 'm-c' || m.id === 'm-e'));
  assert.equal(c.movimientos.find((m) => m.id === 'p-p2')!.detalle, 'Cierre impecable');
  // Antes de enero no corre ningún fijo.
  assert.equal(calcularCuenta(d, '2026-12-28').pagado, 0);
});
await prueba('precio: el fijado manda; si no, el de la tarifa; «Otro» sin precio queda por definir', () => {
  assert.equal(precioDe({ tipo: 'Sesión de grupo', precio: 2600 }, { 'Sesión de grupo': 2800 }), 2600);
  assert.equal(precioDe({ tipo: 'Sesión de grupo', precio: null }, { 'Sesión de grupo': 2800 }), 2800);
  assert.equal(precioDe({ tipo: 'Otro', precio: null }, {}), null);
  assert.equal(precioDe({ tipo: 'Entrevista', precio: null }, { 'Sesión de grupo': 2800 }), null);
});
await prueba('cierre de management: cuenta para todas las personas del equipo; las externas van con orden de compra', () => {
  const p = personasDelCierre(
    [{ userId: 'A', nombre: 'Ana', externo: false, porcentaje: 50 }, { userId: 'B', nombre: 'Beto', externo: false, porcentaje: 30 }, { userId: null, nombre: 'Externa', externo: true, porcentaje: 20 }],
    [5000, 3000, 2000],
  );
  assert.deepEqual(p.map((x) => x.cuenta), [true, true, false]);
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
const { DDL_MODERADOR_CALENDARIO } = await import('./add-moderador-calendario');
// Las tablas se crean con el SQL de los propios scripts, no con una copia que se pueda desviar.
const ddlDe = (archivo: string) => fs.readFileSync(new URL(archivo, import.meta.url), 'utf8').match(/pool\.query\(`([\s\S]*?)`\)/)?.[1];
const ddlCuentas = ddlDe('./add-cuentas-tables.ts');
const ddlPagos = ddlDe('./add-cuentas-pagos.ts');
assert.ok(ddlCuentas && /create table if not exists moderaciones/.test(ddlCuentas));
assert.ok(ddlPagos && /create table if not exists cuentas_pagos/.test(ddlPagos));
await prueba('sin la tabla de pagos directos todavía: la pantalla dice que faltan tablas', async () => {
  await pg.exec(ddlCuentas!);
  assert.equal(((await getMisPagos.run({}, comoAna)) as any).sinTablas, true);
});
await prueba('crear las tablas dos veces no rompe nada; el management de proyectos terminados queda «ya pagado antes»', async () => {
  await pg.exec(ddlCuentas!);
  await pg.exec(ddlPagos!);
  await pg.exec(ddlPagos!);
  await pg.exec(DDL_MODERADOR_CALENDARIO);
  await pg.exec(DDL_MODERADOR_CALENDARIO);
  assert.equal(await marcarManagementAnterior(), 1);
  assert.equal(await marcarManagementAnterior(), 0);
  const r = await pg.query<{ project_codigo: string; cuenta: boolean }>(`select project_codigo, cuenta from cuentas_management_cierres`);
  assert.deepEqual(r.rows, [{ project_codigo: 'VIEJO', cuenta: false }]);
});

const mov = (r: any, idMod: string) => r.cuenta.cuenta.movimientos.find((x: any) => x.moderacion?.id === idMod || x.pago?.id === idMod);
const ganado = async (ctx: ReturnType<typeof como>) => ((await getMisPagos.run({}, ctx)) as any).cuenta.cuenta.acumulado;
const registrar = (ctx: ReturnType<typeof como>, e: Record<string, unknown>) =>
  saveModeracion.run({ fecha: '2027-01-12', tipo: 'Sesión de grupo', cantidad: 1, ...e } as any, ctx).then((r: any) => r.id as string);

_fijarHoy('2027-01-20');
await prueba('quien no lidera proyectos no registra: no recibe proyectos y el servidor lo frena', async () => {
  const r: any = await getMisPagos.run({}, comoAna);
  assert.equal(r.sinTablas, false);
  assert.deepEqual(r.registro.proyectos, []);
  assert.equal(r.cuenta.cuenta.acumulado, 0);
  await assert.rejects(() => registrar(comoAna, { userId: carla, projectId: alfa }), rechazadoPor('FORBIDDEN', /lidera/));
});
await prueba('niveles y tarifas: solo Ricardo, Luis o Sergio', async () => {
  await assert.rejects(() => saveTarifasModeracion.run({ niveles: [{ nombre: 'A', precios: {} }] }, comoAna), rechazadoPor('FORBIDDEN'));
  await assert.rejects(() => saveTarifasModeracion.run({ niveles: [{ nombre: 'A', precios: {} }, { nombre: ' a ', precios: {} }] }, comoSergio), rechazadoPor('BAD_REQUEST', /dos niveles/));
  await assert.rejects(() => saveTarifasModeracion.run({ niveles: [{ nombre: 'A', precios: { Otro: 5 } }] }, comoSergio), rechazadoPor('BAD_REQUEST'));
  await saveTarifasModeracion.run({ niveles: [
    { nombre: 'Base', precios: { 'Sesión de grupo': 2800, Seguimiento: 200 } },
    { nombre: 'Senior', precios: { 'Sesión de grupo': 3500 } },
  ] }, comoSergio);
  const e: any = await getPagosEquipo.run({}, comoSergio);
  const base = e.niveles.find((x: any) => x.nombre === 'Base');
  await assert.rejects(() => savePersonaCuenta.run({ userId: ana, nivelId: base.id, saldoInicial: 0, fijoMensual: 0, fijoDesde: '2027-01-01' }, comoAna), rechazadoPor('FORBIDDEN'));
  await savePersonaCuenta.run({ userId: ana, nivelId: base.id, saldoInicial: 0, fijoMensual: 0, fijoDesde: '2027-01-01' }, comoSergio);
  assert.equal(((await getMisPagos.run({}, comoAna)) as any).cuenta.persona.nivel, 'Base');
});
let modAna = '';
await prueba('el líder registra la moderación de Ana: cuenta en ese momento, con el precio de su nivel', async () => {
  await assert.rejects(() => registrar(comoBeto, { userId: ana, projectId: alfa, fecha: '2026-12-15' }), rechazadoPor('BAD_REQUEST', /enero de 2027/));
  modAna = await registrar(comoBeto, { userId: ana, projectId: alfa, cantidad: 2 });
  const ca: any = await getMisPagos.run({}, comoAna);
  assert.equal(ca.cuenta.cuenta.acumulado, 5600);
  assert.equal(ca.cuenta.cuenta.porOrigen.moderacion, 5600);
  const m = mov(ca, modAna);
  assert.equal(m.titulo, '2 sesiones de grupo');
  assert.equal(m.moderacion.validadaPor, 'Beto Prueba');
  // Lo que ve Beto para registrar: solo sus proyectos, quién puede moderar con su tarifa y lo ya registrado.
  const cb: any = await getMisPagos.run({}, comoBeto);
  const codigos = cb.registro.proyectos.map((p: any) => p.codigo);
  assert.ok(codigos.includes('ALFA') && !codigos.includes('SOLO'));
  assert.deepEqual(cb.registro.recientes.map((x: any) => [x.id, x.persona, x.monto, x.puedo]), [[modAna, 'Ana Prueba', 5600, true]]);
  assert.equal(cb.registro.equipo.find((p: any) => p.id === ana).tarifa['Sesión de grupo'], 2800);
});
await prueba('nadie registra las suyas; sin precio no se registra; las del líder las registran Ricardo, Luis o Sergio', async () => {
  await assert.rejects(() => registrar(comoBeto, { userId: beto, projectId: alfa }), rechazadoPor('FORBIDDEN'));
  await assert.rejects(() => registrar(comoSergio, { userId: sergio, projectId: sinLider }), rechazadoPor('FORBIDDEN'));
  await assert.rejects(() => registrar(comoSergio, { userId: carla, projectId: sinLider }), rechazadoPor('BAD_REQUEST', /precio/));
  await registrar(comoSergio, { userId: beto, projectId: alfa, fecha: '2027-01-14', tipo: 'Otro', precio: 4200, nota: 'Taller creativo' });
  assert.equal(await ganado(comoBeto), 4200);
});
await prueba('proyecto sin líder: solo Ricardo, Luis o Sergio', async () => {
  await assert.rejects(() => registrar(comoBeto, { userId: ana, projectId: sinLider }), rechazadoPor('FORBIDDEN'));
  const m = await registrar(comoSergio, { userId: ana, projectId: sinLider, fecha: '2027-01-16' });
  assert.equal(await ganado(comoAna), 5600 + 2800);
  assert.ok(!((await getMisPagos.run({}, comoBeto)) as any).registro.recientes.some((x: any) => x.id === m));
});
await prueba('el precio queda fijo al registrar; al corregir se toma el de hoy', async () => {
  const e: any = await getPagosEquipo.run({}, comoSergio);
  await saveTarifasModeracion.run({ niveles: e.niveles.map((x: any) => ({ id: x.id, nombre: x.nombre, precios: { ...x.precios, 'Sesión de grupo': 3000 } })) }, comoSergio);
  assert.equal(await ganado(comoAna), 5600 + 2800);
  await registrar(comoBeto, { id: modAna, userId: ana, projectId: alfa, cantidad: 3 });
  assert.equal(await ganado(comoAna), 9000 + 2800);
});
await prueba('corregir y borrar: el líder sí; quien moderó y los demás no', async () => {
  await assert.rejects(() => registrar(comoCarla, { id: modAna, userId: ana, projectId: alfa }), rechazadoPor('FORBIDDEN'));
  await assert.rejects(() => registrar(comoAna, { id: modAna, userId: ana, projectId: alfa }), rechazadoPor('FORBIDDEN'));
  await assert.rejects(() => deleteModeracion.run({ id: modAna }, comoAna), rechazadoPor('FORBIDDEN'));
  await assert.rejects(() => deleteModeracion.run({ id: modAna }, comoCarla), rechazadoPor('FORBIDDEN'));
  const m = await registrar(comoBeto, { userId: ana, projectId: alfa, fecha: '2027-01-15', tipo: 'Seguimiento', cantidad: 8 });
  assert.equal(await ganado(comoAna), 11800 + 1600);
  await deleteModeracion.run({ id: m }, comoBeto);
  assert.equal(await ganado(comoAna), 11800);
});
await prueba('pagos directos: solo Ricardo, Luis o Sergio, nunca a sí mismos; cuentan al momento', async () => {
  const bono = { userId: ana, tipo: 'Bono', fecha: '2027-01-19', monto: 5000, projectId: alfa, nota: 'Cierre impecable' };
  await assert.rejects(() => savePagoCuenta.run(bono, comoAna), rechazadoPor('FORBIDDEN'));
  await assert.rejects(() => savePagoCuenta.run({ ...bono, userId: sergio }, comoSergio), rechazadoPor('FORBIDDEN', /sí mismo/));
  await assert.rejects(() => savePagoCuenta.run({ ...bono, tipo: 'Otro', nota: null }, comoSergio), rechazadoPor('BAD_REQUEST', /nota/));
  await assert.rejects(() => savePagoCuenta.run({ ...bono, tipo: 'Regalo' }, comoSergio), rechazadoPor('BAD_REQUEST', /tipo/));
  await assert.rejects(() => savePagoCuenta.run({ ...bono, fecha: '2027-01-21' }, comoSergio), rechazadoPor('BAD_REQUEST', /después de hoy/));
  const id1 = ((await savePagoCuenta.run(bono, comoSergio)) as any).id;
  let ca: any = await getMisPagos.run({}, comoAna);
  assert.equal(ca.cuenta.cuenta.acumulado, 11800 + 5000);
  assert.deepEqual(ca.cuenta.cuenta.porOrigen, { moderacion: 11800, management: 0, pago: 5000 });
  const m = mov(ca, id1);
  assert.equal(m.tipo, 'pago');
  assert.equal(m.titulo, 'Bono');
  assert.match(m.detalle, /ALFA/);
  assert.equal(m.pago.registradoPor, 'Sergio Prueba');
  await savePagoCuenta.run({ ...bono, id: id1, monto: 6000 }, comoSergio);
  const e: any = await getPagosEquipo.run({}, comoSergio);
  assert.deepEqual(e.pagos.map((x: any) => [x.persona, x.tipo, x.monto]), [['Ana Prueba', 'Bono', 6000]]);
  assert.ok(e.proyectos.some((p: any) => p.codigo === 'SOLO'));
  const id2 = ((await savePagoCuenta.run({ userId: ana, tipo: 'Producción', fecha: '2027-01-18', monto: 3000 }, comoSergio)) as any).id;
  assert.equal(await ganado(comoAna), 11800 + 6000 + 3000);
  await assert.rejects(() => deletePagoCuenta.run({ id: id2 }, comoAna), rechazadoPor('FORBIDDEN'));
  await deletePagoCuenta.run({ id: id2 }, comoSergio);
  ca = await getMisPagos.run({}, comoAna);
  assert.equal(ca.cuenta.cuenta.acumulado, 17800);
});
await prueba('fijos: valen desde el mes que se ponen; corregir el mismo mes no duplica', async () => {
  const e: any = await getPagosEquipo.run({}, comoSergio);
  const nivel = e.niveles[0].id;
  const poner = (monto: number, desde: string) =>
    savePersonaCuenta.run({ userId: ana, nivelId: nivel, saldoInicial: 2000, fijoMensual: monto, fijoDesde: desde }, comoSergio);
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
  assert.equal(c.cuenta.cuenta.saldo, 2000 + 17800 - 57000);
  _fijarHoy('2027-01-20');
});
await prueba('management: al cerrarlo cuenta para todo el equipo; dos veces no; reabrir lo quita', async () => {
  let e: any = await getPagosEquipo.run({}, comoSergio);
  assert.deepEqual(e.porCerrar.map((x: any) => x.codigo), ['ALFA']);
  const reparto = e.porCerrar[0];
  assert.deepEqual(reparto.personas.map((p: any) => [p.nombre, p.monto, p.cuenta]), [['Ana Prueba', 10000, true], ['Beto Prueba', 6000, true], ['Externa Uno', 4000, false]]);
  // Antes de cerrarlo, a Ana se le ve «en camino».
  assert.equal(((await getMisPagos.run({}, comoAna)) as any).cuenta.cuenta.enCamino, 10000);
  await assert.rejects(() => closeManagementCuenta.run({ repartoId: reparto.repartoId, accion: 'cerrar' }, comoAna), rechazadoPor('FORBIDDEN'));
  await closeManagementCuenta.run({ repartoId: reparto.repartoId, accion: 'cerrar' }, comoSergio);
  await assert.rejects(() => closeManagementCuenta.run({ repartoId: reparto.repartoId, accion: 'cerrar' }, comoSergio), rechazadoPor('CONFLICT'));
  let ca: any = await getMisPagos.run({}, comoAna);
  assert.equal(ca.cuenta.cuenta.acumulado, 17800 + 10000);
  assert.equal(ca.cuenta.cuenta.porOrigen.management, 10000);
  assert.equal(ca.cuenta.cuenta.enCamino, 0);
  assert.equal(await ganado(comoBeto), 4200 + 6000);
  e = await getPagosEquipo.run({}, comoSergio);
  assert.equal(e.porCerrar.length, 0);
  assert.equal(e.cerrados.length, 1);
  assert.equal(e.cerrados[0].personas.length, 3);
  // Lo cerrado no cambia si después cambia el reparto.
  await repartir(alfa, [{ userId: ana, nombre: 'Ana Prueba', externo: false, porcentaje: 100 }]);
  assert.equal(await ganado(comoAna), 27800);
  await closeManagementCuenta.run({ repartoId: reparto.repartoId, accion: 'reabrir' }, comoSergio);
  ca = await getMisPagos.run({}, comoAna);
  assert.equal(ca.cuenta.cuenta.acumulado, 17800);
  assert.equal(ca.cuenta.cuenta.enCamino, 20000);
  await closeManagementCuenta.run({ repartoId: reparto.repartoId, accion: 'yaPagado' }, comoSergio);
  ca = await getMisPagos.run({}, comoAna);
  assert.equal(ca.cuenta.cuenta.acumulado, 17800);
  assert.equal(ca.cuenta.cuenta.enCamino, 0);
});
await prueba('quién ve qué: cada quien la suya; Ricardo, Luis y Sergio la de todo el equipo', async () => {
  await assert.rejects(() => getMisPagos.run({ userId: ana }, comoBeto), rechazadoPor('FORBIDDEN'));
  await assert.rejects(() => getPagosEquipo.run({}, comoAna), rechazadoPor('FORBIDDEN'));
  const deAna: any = await getMisPagos.run({ userId: ana }, comoSergio);
  assert.equal(deAna.esYo, false);
  assert.equal(deAna.cuenta.persona.nombre, 'Ana Prueba');
  assert.deepEqual(deAna.registro.proyectos, []);
  const e: any = await getPagosEquipo.run({}, comoSergio);
  // Todos tienen cuenta, sin tener que «agregarlos».
  assert.equal(e.filas.length, e.usuarios.length);
  assert.ok(e.filas.some((f: any) => f.persona.id === carla && f.cuenta.acumulado === 0));
  assert.ok(e.filas.some((f: any) => f.persona.id === ana && f.cuenta.acumulado === 17800));
});
await prueba('borrar un nivel deja a sus personas sin nivel; lo registrado conserva su precio', async () => {
  await saveTarifasModeracion.run({ niveles: [] }, comoSergio);
  const c: any = await getMisPagos.run({}, comoAna);
  assert.equal(c.cuenta.persona.nivelId, null);
  assert.equal(c.cuenta.cuenta.acumulado, 17800);
});
await prueba('«Ver como»: Sergio ve lo de Beto como lo ve Beto, con los proyectos que lidera', async () => {
  const comoBeto_: any = await getMisPagos.run({ userId: beto }, comoSergio);
  assert.equal(comoBeto_.esYo, false);
  assert.ok(comoBeto_.registro.proyectos.some((p: any) => p.codigo === 'ALFA'));
  assert.ok(comoBeto_.registro.recientes.some((x: any) => x.id === modAna && x.puedo));
  assert.ok(comoBeto_.personas.some((p: any) => p.id === ana && p.configurada));
  // Beto mismo no recibe la lista de personas.
  assert.deepEqual(((await getMisPagos.run({}, comoBeto)) as any).personas, []);
});
await prueba('con el candado puesto: nadie más entra, ni por la dirección', async () => {
  _fijarSoloParaPruebas(['sergio@sapience.com.mx']);
  try {
    await assert.rejects(() => getMisPagos.run({}, comoAna), rechazadoPor('FORBIDDEN', /todavía no está abierto/));
    await assert.rejects(() => registrar(comoBeto, { userId: ana, projectId: alfa }), rechazadoPor('FORBIDDEN'));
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
