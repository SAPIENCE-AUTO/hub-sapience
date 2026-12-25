// Pruebas de la numeración de las órdenes de compra (src/serverUtils/poNumbering.ts y el alta en src/api/savePurchaseOrder.ts):
// la serie no se atora en RI-03999 (desde el 8-dic-2026 salía RI-04000 una y otra vez) ni con las de 4 dígitos de Moderaciones
// (desde el 5-may-2026 todas salieron MD-00375), no tiene tope y no repite números. Datos inventados; base en memoria (PGlite).
// uso: node server/node_modules/.bin/tsx server/scripts/test-numeracion-odc.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { DATE_OID, NUMERIC_OID, TIMESTAMPTZ_OID, parseDate, parseNumeric, parseTimestamptz } from '../compat/datetimeParsers';
import { patronSqlNumeroOdc, siguienteNumeroOdc, type NumeroExistente } from '../../src/serverUtils/poNumbering';
import savePurchaseOrder from '../../src/api/savePurchaseOrder';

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

// ── La regla (sin base de datos) ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const s = (...nums: string[]): NumeroExistente[] => nums.map(poNumber => ({ poNumber, origen: 'Sistema' }));
const mg = (...nums: string[]): NumeroExistente[] => nums.map(poNumber => ({ poNumber, origen: 'Migrada' }));

const casos: Array<[string, string, NumeroExistente[], string]> = [
  ['serie normal: sigue al mayor de 5 dígitos', 'RI', [...mg('RI-01000', 'RI-02999'), ...s('RI-03001', 'RI-03695')], 'RI-03696'],
  ['sin ninguna: arranca en 03001', 'MG', [], 'MG-03001'],
  ['solo cuentan los números del mismo prefijo', 'LG', s('LG-03038', 'RI-03695'), 'LG-03039'],
  ['si no hay de ese prefijo arranca en 03001 aunque existan otros', 'TR', s('LG-03038', 'RI-03695'), 'TR-03001'],
  // Moderaciones (5-may-2026 a hoy): números viejos de 4 dígitos (MD-0374 empieza con «MD-03»…) y 165 repetidos de MD-00375
  ['Moderaciones: ignora los viejos de 4 dígitos y los repetidos MD-00375', 'MD', [...mg('MD-0002', 'MD-0374'), ...s('MD-00375', 'MD-00375', 'MD-00375')], 'MD-03001'],
  ['Moderaciones: después de MD-03001 sigue MD-03002', 'MD', [...mg('MD-0374'), ...s('MD-00375', 'MD-03001')], 'MD-03002'],
  // Reclutamiento al llegar a 03999 (8-dic-2026, 16:04): RI-04000 y las 9 siguientes salieron con el mismo número
  ['pasa de RI-03999 a RI-04000', 'RI', s('RI-03999'), 'RI-04000'],
  ['con RI-04000 ya repetido sigue en RI-04001', 'RI', s('RI-03999', ...Array(10).fill('RI-04000')), 'RI-04001'],
  ['y sigue en RI-04002', 'RI', s('RI-03999', 'RI-04000', 'RI-04001'), 'RI-04002'],
  ['no confunde números de 4 dígitos ni de 6 con cero a la izquierda', 'RI', s('RI-0310', 'RI-030001'), 'RI-03001'],
  ['no confunde otro prefijo que termina igual', 'RI', s('LRI-03999', 'XRI-04500'), 'RI-03001'],
  ['no confunde otro prefijo que empieza igual', 'RC', s('RI-03695', 'RC-0044'), 'RC-03001'],
  // Los 8 RI migrados de Zite con números 36527 a 36545 no son de esta serie
  ['ignora los migrados RI-365xx', 'RI', [...mg('RI-02978', 'RI-36527', 'RI-36545'), ...s('RI-03695')], 'RI-03696'],
  ['con RI-365xx y la serie cruzando 03999', 'RI', [...mg('RI-36545'), ...s('RI-03999', 'RI-04000')], 'RI-04001'],
  // Sin tope: los del Hub cuentan sea cual sea su tamaño
  ['pasa de RI-09999 a RI-10000', 'RI', s('RI-09999'), 'RI-10000'],
  ['sigue en RI-10001 aunque haya migrados altos', 'RI', [...mg('RI-36545'), ...s('RI-10000')], 'RI-10001'],
  ['los números del Hub arriba de RI-36545 también cuentan', 'RI', [...mg('RI-36545'), ...s('RI-36600')], 'RI-36601'],
  ['pasa de RI-99999 a RI-100000 (6 dígitos)', 'RI', s('RI-99999'), 'RI-100000'],
  ['y sigue en RI-100001', 'RI', s('RI-99999', 'RI-100000'), 'RI-100001'],
  ['un millón no es problema', 'RI', s('RI-999999'), 'RI-1000000'],
  ['sin origen cuenta como del Hub', 'RI', [{ poNumber: 'RI-03999' }, { poNumber: 'RI-04000', origen: null }], 'RI-04001'],
];

for (const [nombre, prefijo, existentes, esperado] of casos) {
  await prueba(`${nombre} → ${esperado}`, () => assert.equal(siguienteNumeroOdc(prefijo, existentes), esperado));
}

await prueba('el patrón de la consulta acepta lo mismo que la regla (5 dígitos, o 6 y más sin cero a la izquierda)', () => {
  const re = new RegExp(patronSqlNumeroOdc('RI'));
  for (const bueno of ['RI-03001', 'RI-04000', 'RI-99999', 'RI-100000', 'RI-1000000']) assert.ok(re.test(bueno), bueno);
  for (const malo of ['RI-0310', 'RI-030001', 'RI-3001', 'MD-03001', 'XRI-03001', 'RI-03001x', 'RI-']) assert.ok(!re.test(malo), malo);
});

// ── El alta de una ODC de verdad (savePurchaseOrder) contra una base en memoria con el esquema real ────────────────────────────────────────────
const bitacora = { log: console.log, warn: console.warn };
const callado = async <T>(f: () => Promise<T>): Promise<T> => {
  console.log = () => {}; console.warn = () => {};
  try { return await f(); } finally { console.log = bitacora.log; console.warn = bitacora.warn; }
};
process.env.ZITE_ABLY_API_KEY = ''; // que ninguna prueba publique eventos de verdad

const pg = await PGlite.create({ parsers: { [DATE_OID]: parseDate, [TIMESTAMPTZ_OID]: parseTimestamptz, [NUMERIC_OID]: parseNumeric } });
const sentencias: string[] = [];
const q = async (sql: string, params?: unknown[]) => {
  sentencias.push(sql.replace(/\s+/g, ' ').trim());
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

const sembrar = async (numero: string, origen: 'Migrada' | 'Sistema', veces = 1) => {
  for (let i = 0; i < veces; i++) {
    await pg.query(`insert into purchase_orders (po_number, supplier_name, status, origen) values ($1, 'Proveedora Uno', 'Aprobada', $2)`, [numero, origen]);
  }
};
// Reclutamiento: la serie justo antes de cruzar 03999 y un migrado fuera de serie
await sembrar('RI-02978', 'Migrada'); await sembrar('RI-36527', 'Migrada');
for (const k of ['RI-03997', 'RI-03998', 'RI-03999']) await sembrar(k, 'Sistema');
// Moderaciones: como está hoy en producción (4 dígitos migrados y el repetido)
await sembrar('MD-0002', 'Migrada'); await sembrar('MD-0374', 'Migrada'); await sembrar('MD-00375', 'Sistema', 3);
// Logística
await sembrar('LG-03044', 'Sistema');

const ctx = { user: { id: 'u1', email: 'alguien@ejemplo.test', purchaseLevel: 'Creador', firstName: 'Ana', lastName: 'Prueba' } } as any;
const crear = (category?: string) => callado(() => savePurchaseOrder.run({ supplierName: 'Proveedora Uno', category, totalAmount: 1000, currency: 'MXN' }, ctx)) as Promise<{ success: boolean; id: string }>;
const numeroDe = async (idOrden: string) => (await pg.query<{ po_number: string }>(`select po_number from purchase_orders where id = $1`, [idOrden])).rows[0].po_number;

const nuevas: string[] = [];
await prueba('Reclutamiento cruza RI-03999: salen RI-04000, RI-04001 y RI-04002, sin repetir (antes: RI-04000 una y otra vez)', async () => {
  const got: string[] = [];
  for (let i = 0; i < 3; i++) got.push(await numeroDe((await crear('Reclutamiento e Incentivos')).id));
  nuevas.push(...got);
  assert.deepEqual(got, ['RI-04000', 'RI-04001', 'RI-04002']);
});
await prueba('Moderaciones arranca en MD-03001 y sigue MD-03002 aunque existan MD-0374 y tres MD-00375 (antes: MD-00375 siempre)', async () => {
  const got: string[] = [];
  for (let i = 0; i < 2; i++) got.push(await numeroDe((await crear('Moderaciones')).id));
  nuevas.push(...got);
  assert.deepEqual(got, ['MD-03001', 'MD-03002']);
});
await prueba('Logística sigue su serie, y Otros y sin categoría arrancan en 03001', async () => {
  const got = [await numeroDe((await crear('Logística')).id), await numeroDe((await crear('Otros')).id), await numeroDe((await crear()).id), await numeroDe((await crear('Management')).id)];
  nuevas.push(...got);
  assert.deepEqual(got, ['LG-03045', 'TR-03001', 'OC-03001', 'MG-03001']);
});
await prueba('un migrado muy por encima de la serie (RI-36527) no se lleva la numeración', async () => {
  assert.equal(await numeroDe((await crear('Reclutamiento e Incentivos')).id), 'RI-04003');
});
await prueba('después de RI-09999 sigue RI-10000: la serie del Hub no tiene tope', async () => {
  await sembrar('RI-09999', 'Sistema');
  assert.equal(await numeroDe((await crear('Reclutamiento e Incentivos')).id), 'RI-10000');
  assert.equal(await numeroDe((await crear('Reclutamiento e Incentivos')).id), 'RI-10001');
});
await prueba('ninguna de las ODC nuevas repite número y cada una es del Hub, en Borrador y con su bitácora «Creada»', async () => {
  assert.equal(new Set(nuevas).size, nuevas.length);
  const filas = (await pg.query<any>(`select po_number, origen, status, created_by from purchase_orders where po_number = any($1)`, [nuevas])).rows;
  assert.equal(filas.length, nuevas.length);
  for (const f of filas) assert.deepEqual([f.origen, f.status, f.created_by], ['Sistema', 'Borrador', 'alguien@ejemplo.test']);
  const bit = (await pg.query<any>(`select po_number from po_audit_logs where action = 'Creada' and po_number = any($1)`, [nuevas])).rows.map((r: any) => r.po_number).sort();
  assert.deepEqual(bit, [...nuevas].sort());
});
await prueba('escoger el número y guardar la ODC van en una sola transacción con candado por prefijo', async () => {
  sentencias.length = 0;
  await crear('Reclutamiento e Incentivos');
  const i = (re: RegExp) => sentencias.findIndex(x => re.test(x));
  const [begin, candado, lee, inserta, commit] = [i(/^begin$/i), i(/pg_advisory_xact_lock/), i(/select po_number, origen from purchase_orders/), i(/^insert into "purchase_orders"/), i(/^commit$/i)];
  assert.ok(begin >= 0 && begin < candado && candado < lee && lee < inserta && inserta < commit, JSON.stringify({ begin, candado, lee, inserta, commit }));
});
await prueba('si el guardado falla no queda la transacción abierta ni se gasta un número (la siguiente sale bien)', async () => {
  sentencias.length = 0;
  await assert.rejects(() => crear('Categoría que no existe'));
  assert.ok(sentencias.some(x => /^rollback$/i.test(x)), 'no hizo rollback');
  assert.equal(await numeroDe((await crear()).id), 'OC-03002');
});
await prueba('duplicar (D5): la copia sale con su propio número y el historial dice de cuál se copió', async () => {
  const r = await callado(() => savePurchaseOrder.run({ supplierName: 'Proveedora Uno', category: 'Logística', totalAmount: 1000, currency: 'MXN', copiaDe: 'LG-03044' }, ctx)) as { id: string };
  const numero = await numeroDe(r.id);
  assert.notEqual(numero, 'LG-03044');
  assert.match(numero, /^LG-\d+$/);
  const h = await pg.query<{ comments: string | null }>(`select comments from po_audit_logs where purchase_order_id = $1 and action = 'Creada'`, [r.id]);
  assert.equal(h.rows[0]?.comments, 'Se hizo copiando la ODC LG-03044.');
});
await prueba('quien solo puede ver (Visor) sigue sin poder crear', async () => {
  const visor = { user: { id: 'u2', email: 'visor@ejemplo.test', purchaseLevel: 'Visor' } } as any;
  await assert.rejects(() => callado(() => savePurchaseOrder.run({ supplierName: 'Proveedora Uno', category: 'Otros' }, visor)), /No tienes permisos/);
});

console.log(fallas ? `\n${fallas} de ${n} pruebas fallaron` : `\nlas ${n} pruebas pasaron`);
process.exit(fallas ? 1 : 0);
