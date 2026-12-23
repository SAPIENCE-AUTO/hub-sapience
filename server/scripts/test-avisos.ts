// Pruebas de los avisos al celular (docs/avisos.md): guardar la dirección de avisos de cada aparato, mandar solo a quien
// mencionaron en el chat (nunca a quien escribe ni a quien no mencionaron), borrar aparatos que ya no existen, no tronar si
// faltan las llaves o la tabla, no escribir la dirección en registros, qué hace el service worker al recibir y al tocar un
// aviso, y las piezas de la pantalla. Base en memoria (PGlite) con el esquema real; el envío a Google o Apple es de mentira.
// Datos inventados.
// uso: node server/node_modules/.bin/tsx server/scripts/test-avisos.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { DATE_OID, NUMERIC_OID, TIMESTAMPTZ_OID, parseDate, parseNumeric, parseTimestamptz } from '../compat/datetimeParsers';
import { SQL_TABLA_AVISOS, _cambiarEnvioParaPruebas, _olvidarLlavesParaPruebas, avisarA, configuracionAvisos, type Suscripcion } from '../avisos/push';
import sendMessage from '../../src/api/sendMessage';
import savePushSubscription from '../../src/api/savePushSubscription';
import getPushConfig from '../../src/api/getPushConfig';
import sendTestPush from '../../src/api/sendTestPush';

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

// Lo que se «manda» a Google o Apple, y lo que se escribe en registros.
let mandados: { endpoint: string; aviso: any }[] = [];
let respuesta: (s: Suscripcion) => number = () => 201;
_cambiarEnvioParaPruebas(async (s, cuerpo) => {
  const status = respuesta(s);
  if (status >= 400) throw Object.assign(new Error(`status ${status}`), { statusCode: status });
  mandados.push({ endpoint: s.endpoint, aviso: JSON.parse(cuerpo) });
});
const registros: string[] = [];
for (const k of ['log', 'warn', 'error'] as const) {
  const original = console[k].bind(console);
  console[k] = (...a: unknown[]) => { registros.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')); if (k === 'log' && String(a[0]).startsWith('ok')) original(...a); else if (k === 'log' && String(a[0]).startsWith('FALLA')) original(...a); else if (k === 'log' && String(a[0]).startsWith('\n')) original(...a); };
}
const esperar = () => new Promise((r) => setTimeout(r, 30));
const conLlaves = () => { process.env.VAPID_PUBLIC_KEY = 'LLAVE-PUBLICA-DE-PRUEBA'; process.env.VAPID_PRIVATE_KEY = 'LLAVE-PRIVADA-DE-PRUEBA'; };
const sinLlaves = () => { delete process.env.VAPID_PUBLIC_KEY; delete process.env.VAPID_PRIVATE_KEY; };
const sub = (nombre: string): Suscripcion => ({ endpoint: `https://push.ejemplo.test/${nombre}/TOKEN-DEL-APARATO`, p256dh: `P256DH-${nombre}-0123456789`, auth: `AUTH-${nombre}-0123` });

// ── Gente inventada ─────────────────────────────────────────────────────────────────────────────────────────────────
const usuario = async (nombre: string, apellido: string) =>
  (await pg.query<{ id: string }>(`insert into users (email, first_name, last_name) values ($1, $2, $3) returning id`,
    [`${nombre.toLowerCase()}@ejemplo.test`, nombre, apellido])).rows[0].id;
const idAna = await usuario('Ana', 'López');
const idBeto = await usuario('Beto', 'Ruiz');
await usuario('Carla', 'Díaz');
const ctx = (id: string, nombre: string, apellido: string) => ({ user: { id, email: `${nombre.toLowerCase()}@ejemplo.test`, firstName: nombre, lastName: apellido } }) as any;
const comoAna = ctx(idAna, 'Ana', 'López');
const comoBeto = ctx(idBeto, 'Beto', 'Ruiz');

await prueba('sin las tablas y sin llaves en Render: la pantalla no recibe llave (no ofrece activar) y nada truena', async () => {
  sinLlaves();
  _olvidarLlavesParaPruebas();
  assert.equal((await getPushConfig.run({} as any, comoBeto)).llavePublica, null);
  const r = await avisarA(['beto@ejemplo.test'], { titulo: 't', cuerpo: 'c', etiqueta: 'e' });
  assert.equal(r.sinConfigurar, true);
});

await prueba('sin la tabla, mandar avisos no truena (solo no manda)', async () => {
  conLlaves();
  const r = await avisarA(['beto@ejemplo.test'], { titulo: 't', cuerpo: 'c', etiqueta: 'e' });
  assert.equal(r.enviados, 0);
});

await pg.exec(SQL_TABLA_AVISOS);

await prueba('las tablas se crean dos veces sin error y la API pública de Supabase no las puede leer (RLS sin políticas)', async () => {
  await pg.exec(SQL_TABLA_AVISOS);
  const r = await pg.query<{ relname: string; relrowsecurity: boolean }>(`select relname, relrowsecurity from pg_class where relname in ('push_subscriptions', 'push_config') order by 1`);
  assert.deepEqual(r.rows, [{ relname: 'push_config', relrowsecurity: true }, { relname: 'push_subscriptions', relrowsecurity: true }]);
});

await prueba('guardar el aparato: el correo sale de la sesión, y un aparato que cambia de persona pasa a la nueva', async () => {
  await savePushSubscription.run({ ...sub('beto-cel'), aparato: 'Android (app)' } as any, comoBeto);
  await savePushSubscription.run({ ...sub('compartido') } as any, comoAna);
  await savePushSubscription.run({ ...sub('compartido') } as any, comoBeto); // el mismo aparato, ahora con Beto
  const r = await pg.query<{ user_email: string; n: number }>(`select user_email, count(*)::int as n from push_subscriptions group by user_email order by 1`);
  assert.deepEqual(r.rows, [{ user_email: 'beto@ejemplo.test', n: 2 }]);
});

await prueba('no se acepta una dirección de avisos que no sea https', async () => {
  await assert.rejects(() => savePushSubscription.run({ endpoint: 'http://push.ejemplo.test/x', p256dh: 'P256DH-0123456789', auth: 'AUTH-0123' } as any, comoBeto));
});

await prueba('sin llaves en Render, el Hub crea las suyas una sola vez, las guarda y nunca entrega la privada', async () => {
  sinLlaves();
  _olvidarLlavesParaPruebas();
  const salida1 = await getPushConfig.run({} as any, comoBeto);
  _olvidarLlavesParaPruebas(); // como si fuera otro servidor u otro día
  const salida2 = await getPushConfig.run({} as any, comoBeto);
  assert.ok(salida1.llavePublica && salida1.llavePublica.length > 60);
  assert.equal(salida2.llavePublica, salida1.llavePublica);
  assert.deepEqual(Object.keys(salida1), ['llavePublica']);
  const filas = await pg.query<{ publica: string; privada: string }>(`select publica, privada from push_config`);
  assert.equal(filas.rows.length, 1);
  assert.equal(filas.rows[0].publica, salida1.llavePublica);
  assert.notEqual(filas.rows[0].privada, filas.rows[0].publica);
  assert.ok(!registros.some((l) => l.includes(filas.rows[0].privada)), 'la llave privada apareció en un registro');
  // Con llaves en Render, mandan esas.
  assert.equal(configuracionAvisos({ VAPID_PUBLIC_KEY: 'x' } as any), null);
  conLlaves();
  assert.equal((await getPushConfig.run({} as any, comoBeto)).llavePublica, 'LLAVE-PUBLICA-DE-PRUEBA');
});

await prueba('una mención en el chat avisa a quien mencionaron, en todos sus aparatos, con el título y texto del escritorio', async () => {
  mandados = [];
  await sendMessage.run({ channel: 'general', content: '@Beto Ruiz ¿ya viste el filtro?' } as any, comoAna);
  await esperar();
  assert.equal(mandados.length, 2);
  for (const m of mandados) {
    assert.ok(m.endpoint.includes('beto') || m.endpoint.includes('compartido'));
    assert.equal(m.aviso.titulo, 'Ana López en #general');
    assert.equal(m.aviso.cuerpo, 'Te mencionó: @Beto Ruiz ¿ya viste el filtro?');
    assert.equal(m.aviso.etiqueta, 'chat-general');
    assert.equal(m.aviso.canalDelChat, 'general');
    assert.ok(!m.aviso.siempre);
  }
});

await prueba('un mensaje sin mención no manda avisos', async () => {
  mandados = [];
  await sendMessage.run({ channel: 'general', content: 'Buenos días a todos' } as any, comoAna);
  await esperar();
  assert.equal(mandados.length, 0);
});

await prueba('quien escribe no se avisa a sí mismo aunque se mencione', async () => {
  mandados = [];
  await savePushSubscription.run({ ...sub('ana-cel') } as any, comoAna);
  await sendMessage.run({ channel: 'general', content: '@Ana López nota para mí' } as any, comoAna);
  await esperar();
  assert.equal(mandados.length, 0);
});

await prueba('en un grupo, el aviso lleva el nombre del grupo y abre esa conversación', async () => {
  const conv = (await pg.query<{ id: string }>(
    `insert into chat_conversations (conversation_name, type, members) values ('Equipo Campo', 'Group', $1) returning id`,
    [JSON.stringify(['ana@ejemplo.test', 'beto@ejemplo.test', 'carla@ejemplo.test'])],
  )).rows[0].id;
  mandados = [];
  await sendMessage.run({ channel: conv, content: '@Beto Ruiz revisa la lista' } as any, comoAna);
  await esperar();
  assert.ok(mandados.length > 0);
  assert.equal(mandados[0].aviso.titulo, 'Ana López en Equipo Campo');
  assert.equal(mandados[0].aviso.canalDelChat, conv);
});

await prueba('en un chat directo (1 a 1) avisa a la otra persona aunque no la mencionen, con el texto del mensaje', async () => {
  const conv = (await pg.query<{ id: string }>(
    `insert into chat_conversations (conversation_name, type, members) values (null, 'DM', $1) returning id`,
    [JSON.stringify(['ana@ejemplo.test', 'beto@ejemplo.test'])],
  )).rows[0].id;
  mandados = [];
  await sendMessage.run({ channel: conv, content: '¿Tienes un minuto?' } as any, comoAna);
  await esperar();
  assert.ok(mandados.length > 0, 'no avisó en el directo');
  assert.ok(!mandados.some((m) => m.endpoint.includes('ana-cel')), 'avisó a quien escribió');
  assert.ok(mandados.some((m) => m.endpoint.includes('beto-cel')), 'no le llegó a Beto');
  assert.equal(mandados[0].aviso.titulo, 'Ana López');
  assert.equal(mandados[0].aviso.cuerpo, '¿Tienes un minuto?');
  assert.equal(mandados[0].aviso.canalDelChat, conv);
  // Con mención en el directo: un solo aviso por aparato, con «Te mencionó».
  mandados = [];
  await sendMessage.run({ channel: conv, content: '@Beto Ruiz mira esto' } as any, comoAna);
  await esperar();
  assert.equal(new Set(mandados.map((m) => m.endpoint)).size, mandados.length, 'avisó dos veces al mismo aparato');
  assert.equal(mandados[0].aviso.cuerpo, 'Te mencionó: @Beto Ruiz mira esto');
});

await prueba('en un grupo sin mención no avisa al celular', async () => {
  const conv = (await pg.query<{ id: string }>(
    `insert into chat_conversations (conversation_name, type, members) values ('Equipo Dos', 'Group', $1) returning id`,
    [JSON.stringify(['ana@ejemplo.test', 'beto@ejemplo.test'])],
  )).rows[0].id;
  mandados = [];
  await sendMessage.run({ channel: conv, content: 'Hola equipo' } as any, comoAna);
  await esperar();
  assert.equal(mandados.length, 0);
});

await prueba('un aparato que ya no existe (410) se borra; otro error solo se cuenta', async () => {
  respuesta = (s) => (s.endpoint.includes('compartido') ? 410 : s.endpoint.includes('beto-cel') ? 500 : 201);
  registros.length = 0;
  const r = await avisarA(['beto@ejemplo.test'], { titulo: 't', cuerpo: 'c', etiqueta: 'e' });
  assert.deepEqual([r.enviados, r.borrados, r.fallidos], [0, 1, 1]);
  const quedan = await pg.query<{ endpoint: string }>(`select endpoint from push_subscriptions where user_email = 'beto@ejemplo.test'`);
  assert.deepEqual(quedan.rows.map((x) => x.endpoint.includes('beto-cel')), [true]);
  respuesta = () => 201;
});

await prueba('la dirección del aparato (con su token) nunca se escribe en los registros', () => {
  assert.ok(registros.length > 0);
  assert.ok(!registros.some((l) => l.includes('TOKEN-DEL-APARATO')), 'apareció la dirección en un registro');
});

await prueba('«Probar» manda a mis aparatos un aviso que se muestra aunque el Hub esté a la vista', async () => {
  mandados = [];
  const r = await sendTestPush.run({} as any, comoBeto);
  assert.equal(r.enviados, 1);
  assert.equal(r.aparatos, 1);
  assert.equal(mandados[0].aviso.siempre, true);
  // Sin llaves en Render ni tabla de llaves: no se puede probar y lo dice.
  sinLlaves();
  _olvidarLlavesParaPruebas();
  await pg.exec('alter table push_config rename to push_config_aparte');
  assert.equal((await sendTestPush.run({} as any, comoBeto)).sinConfigurar, true);
  await pg.exec('alter table push_config_aparte rename to push_config');
  conLlaves();
});

// ── El service worker (public/sw.js), con un «self» de mentira ─────────────────────────────────────────────────────
function cargarSW(o: { ventanas: { url: string; visibilityState: string }[]; ua?: string }) {
  const oyentes: Record<string, (e: any) => void> = {};
  const mostradas: { titulo: string; opciones: any }[] = [];
  const abiertas: string[] = [];
  const mensajes: any[] = [];
  let enfocada = false;
  const ventanas = o.ventanas.map((v) => ({ ...v, focus: async () => { enfocada = true; }, postMessage: (m: any) => mensajes.push(m) }));
  const self = {
    addEventListener: (tipo: string, f: (e: any) => void) => { oyentes[tipo] = f; },
    skipWaiting: () => {},
    navigator: { userAgent: o.ua ?? 'Mozilla/5.0 (Linux; Android 14) Chrome/130' },
    location: { origin: 'https://hub.ejemplo.test' },
    clients: { claim: async () => {}, matchAll: async () => ventanas, openWindow: async (u: string) => { abiertas.push(u); } },
    registration: { showNotification: async (titulo: string, opciones: any) => { mostradas.push({ titulo, opciones }); } },
  };
  vm.runInNewContext(fs.readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8'), { self, URL, encodeURIComponent });
  const correr = async (tipo: string, e: any) => { let p: Promise<unknown> = Promise.resolve(); oyentes[tipo]({ ...e, waitUntil: (x: Promise<unknown>) => { p = x; } }); await p; };
  return {
    recibir: (aviso: any) => correr('push', { data: { json: () => aviso, text: () => JSON.stringify(aviso) } }),
    tocar: (data: any) => correr('notificationclick', { notification: { data, close: () => {} } }),
    mostradas, abiertas, mensajes, enfocada: () => enfocada,
  };
}
const HUB = 'https://hub.ejemplo.test/chat';

await prueba('service worker: con el Hub cerrado muestra el aviso con su etiqueta y la conversación', async () => {
  const sw = cargarSW({ ventanas: [] });
  await sw.recibir({ titulo: 'Ana López', cuerpo: 'Te mencionó: hola', etiqueta: 'chat-x', canalDelChat: 'x' });
  assert.equal(sw.mostradas.length, 1);
  assert.equal(sw.mostradas[0].titulo, 'Ana López');
  assert.equal(sw.mostradas[0].opciones.tag, 'chat-x');
  assert.equal(sw.mostradas[0].opciones.data.canalDelChat, 'x');
});

await prueba('service worker: con el Hub a la vista no lo repite (avisa el propio chat), salvo la prueba', async () => {
  const sw = cargarSW({ ventanas: [{ url: HUB, visibilityState: 'visible' }] });
  await sw.recibir({ titulo: 't', cuerpo: 'c', etiqueta: 'e' });
  assert.equal(sw.mostradas.length, 0);
  await sw.recibir({ titulo: 't', cuerpo: 'c', etiqueta: 'e', siempre: true });
  assert.equal(sw.mostradas.length, 1);
});

await prueba('service worker: en el iPhone siempre lo muestra (si no, Apple deja de mandarlos)', async () => {
  const sw = cargarSW({ ventanas: [{ url: HUB, visibilityState: 'visible' }], ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' });
  await sw.recibir({ titulo: 't', cuerpo: 'c', etiqueta: 'e' });
  assert.equal(sw.mostradas.length, 1);
});

await prueba('service worker: tocar el aviso abre la conversación (Hub cerrado) o la pide al Hub abierto', async () => {
  const cerrado = cargarSW({ ventanas: [] });
  await cerrado.tocar({ canalDelChat: 'abc-123' });
  assert.deepEqual(cerrado.abiertas, ['/chat?abrir=abc-123']);
  const abierto = cargarSW({ ventanas: [{ url: HUB, visibilityState: 'hidden' }] });
  await abierto.tocar({ canalDelChat: 'abc-123' });
  assert.ok(abierto.enfocada());
  assert.deepEqual(JSON.parse(JSON.stringify(abierto.mensajes)), [{ tipo: 'abrir-chat', canal: 'abc-123' }]);
  assert.equal(abierto.abiertas.length, 0);
});

// ── Piezas de la pantalla ───────────────────────────────────────────────────────────────────────────────────────────
const { pedidoDeAbrirChat } = await import('../../src/lib/appInstalable');
const { llaveEnBytes } = await import('../../src/lib/avisosLlave');

await prueba('la pantalla lee ?abrir= y convierte la llave pública a bytes', () => {
  assert.equal(pedidoDeAbrirChat('?abrir=abc-123'), 'abc-123');
  assert.equal(pedidoDeAbrirChat('?otra=1'), null);
  assert.equal(pedidoDeAbrirChat(`?abrir=${'x'.repeat(300)}`), null);
  const bytes = Uint8Array.from([4, 250, 251, 252, 0, 63, 62]);
  const b64url = Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  assert.deepEqual([...llaveEnBytes(b64url)], [...bytes]);
});

await prueba('el botón para activar pide la suscripción directo en el toque (si espera algo antes, el iPhone no pregunta)', () => {
  const lib = fs.readFileSync(new URL('../../src/lib/avisosPush.ts', import.meta.url), 'utf8');
  const cuerpo = lib.slice(lib.indexOf('export function activarAvisosDesdeUnToque'), lib.indexOf('/** Al entrar al Hub'));
  assert.doesNotMatch(cuerpo, /\bawait\b/);
  assert.match(cuerpo, /reg\.pushManager\s*\.subscribe\(/);
});

console.log(`\n${n - fallas}/${n} pruebas pasan`);
process.exit(fallas ? 1 : 0);
