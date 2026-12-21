// Pruebas del idioma del Prework (docs/prework.md): un estudio en inglés o portugués y lo que ve el participante en su
// idioma. Contra una base en memoria (PGlite) con el esquema real y el SQL real de server/scripts/add-prework-tables.ts a
// add-prework-v6.ts (la columna prework_estudios.idioma), igual que en producción. Nada sale a internet: el correo y Storage
// se simulan. Todo con datos inventados (correos @ejemplo.test).
//
// Lo que cuidan: la invitación y el código salen en el idioma del estudio, con la liga que abre la entrada en ese idioma
// (?idioma=en); preworkGetMisiones trae el idioma de cada estudio; los endpoints públicos contestan en el idioma que les
// manda el celular (validación, «ya entregaste», sesión vencida, follow-ups); un estudio en español sigue igual que hoy; el
// recordatorio en portugués; y lo que el transcriptor inventa en portugués se toma como «sin voz».
// uso: node server/node_modules/.bin/tsx server/scripts/test-prework-idioma.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { DATE_OID, NUMERIC_OID, TIMESTAMPTZ_OID, parseDate, parseNumeric, parseTimestamptz } from '../compat/datetimeParsers';

process.env.STRICT_OUTPUT = 'true';
process.env.PREWORK_SESSION_SECRET = 'secreto-de-prueba';
delete process.env.ZITE_ABLY_API_KEY;
delete process.env.ZITE_OPENAI_ACCESS_TOKEN;
delete process.env.PREWORK_PUBLIC_URL;
delete process.env.PREWORK_SEND_AS_EMAIL;

const { plantilla } = await import('../../src/lib/prework/plantillas');
const { EN, ES, PT } = await import('../../src/lib/prework/textos');
const correo = await import('../../src/serverUtils/prework/correo');
const codigo = await import('../../src/serverUtils/prework/codigo');
const storage = await import('../../src/serverUtils/prework/storage');
const transcribir = await import('../../src/serverUtils/prework/transcribir');
const { misionesDelParticipante } = await import('../../src/serverUtils/prework/misiones');
const { fechaHoyMexico } = await import('../preworkDate');
const { SQL_PREWORK } = await import('./add-prework-tables');
const { SQL_PREWORK_V2 } = await import('./add-prework-v2');
const { SQL_PREWORK_V3 } = await import('./add-prework-v3');
const { SQL_PREWORK_V4 } = await import('./add-prework-v4');
const { SQL_PREWORK_V5 } = await import('./add-prework-v5');
const { SQL_PREWORK_V6 } = await import('./add-prework-v6');
// Los endpoints devuelven `unknown` desde run(); aquí se miran como `any` para leer lo que contestan sin ceremonia.
const ep: Record<string, { run: (input: any, context: any, ...resto: any[]) => Promise<any> }> = {
  pedir: (await import('../../src/api/preworkPedirCodigo')).default,
  entrar: (await import('../../src/api/preworkEntrarConCodigo')).default,
  misionesP: (await import('../../src/api/preworkGetMisiones')).default,
  entregar: (await import('../../src/api/preworkSubmitRespuesta')).default,
  invitar: (await import('../../src/api/preworkInvitarParticipantes')).default,
  crear: (await import('../../src/api/createPreworkMision')).default,
  leidos: (await import('../../src/api/preworkMarcarSeguimientosLeidos')).default,
  responder: (await import('../../src/api/preworkResponderSeguimiento')).default,
};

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
const rechaza = (fn: () => Promise<unknown>, texto: string) =>
  assert.rejects(fn, (e: Error) => { assert.ok(e.message.includes(texto), `esperaba «${texto}» y salió «${e.message}»`); return true; });

// ── Base en memoria con el SQL real ─────────────────────────────────────────────────────────────────────────────────────
const parsers = { [DATE_OID]: parseDate, [TIMESTAMPTZ_OID]: parseTimestamptz, [NUMERIC_OID]: parseNumeric };
const pg = await PGlite.create({ parsers });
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
for (const sql of SQL_PREWORK) await pg.exec(sql);
for (const sql of SQL_PREWORK_V2) await pg.exec(sql);
for (const sql of SQL_PREWORK_V3) await pg.exec(sql);
for (const sql of SQL_PREWORK_V4) await pg.exec(sql);
for (const sql of SQL_PREWORK_V5) await pg.exec(sql);
for (const sql of SQL_PREWORK_V6) await pg.exec(sql);

const una = async (sql: string, params: unknown[] = []) => (await pg.query<any>(sql, params as any)).rows[0];

// ── Lo simulado: correo, Storage, transcripción, reloj y azar ───────────────────────────────────────────────────────────
const enviados: { para: string; asunto: string; html: string; desde: string }[] = [];
correo.depsCorreo.enviar = async (c) => { enviados.push(c); };
let ahora = new Date('2026-12-10T15:00:00Z');
codigo.depsCodigo.ahora = () => ahora;
let proximoCodigo = '482913';
codigo.depsCodigo.generarCodigo = () => proximoCodigo;
storage.depsStorage.subir = async () => {};
storage.depsStorage.firmar = async (rutas) => Object.fromEntries(rutas.map((r) => [r, `https://firmada.test/${r}?token=abc`]));
storage.depsStorage.descargar = async () => Buffer.from('audio de prueba');
storage.depsStorage.borrar = async () => {};
storage.depsStorage.firmarDescarga = async (ruta, _segundos, nombre) => `https://firmada.test/${ruta}?download=${encodeURIComponent(nombre)}`;
transcribir.depsTranscribir.activo = () => false;
const ultimo = () => enviados[enviados.length - 1];

// ── Datos inventados ────────────────────────────────────────────────────────────────────────────────────────────────────
const usuario = await una(`insert into users (email, first_name, last_name) values ('equipo@ejemplo.test', 'Equipo', 'Prueba') returning id`);
const equipo = { user: { id: usuario.id, email: 'equipo@ejemplo.test', role: 'Coordinador' } } as any;
const anonimo = { user: null } as any;
const proyecto = await una(`insert into projects (project_code, full_name, status, client) values ('PRY-901', 'Breakfast 2027', 'En curso', 'Cliente de Prueba') returning id`);
const estudioEn = await una(`insert into prework_estudios (proyecto_id, nombre, activo, idioma) values ($1, 'Breakfast prework', true, 'en') returning id`, [proyecto.id]);
const estudioEs = await una(`insert into prework_estudios (proyecto_id, nombre, activo) values ($1, 'Prework desayunos', true) returning id, idioma`, [proyecto.id]);
const estudioPt = await una(`insert into prework_estudios (proyecto_id, nombre, activo, idioma) values ($1, 'Prework café da manhã', true, 'pt') returning id`, [proyecto.id]);
const refri = plantilla('refri')!.mision; // hasta 3 fotos + texto largo de 15 palabras
const texto15 = 'milk never runs out because my kids have cereal every single morning before they leave for school';

// ═══ A. La invitación y el código en el idioma del estudio ══════════════════════════════════════════════════════════════
console.log('\n— la invitación y el código —');

await prueba('la columna idioma nace en español y solo acepta es, en o pt', async () => {
  assert.equal(estudioEs.idioma, 'es');
  await assert.rejects(() => pg.query(`insert into prework_estudios (proyecto_id, nombre, activo, idioma) values ($1, 'Mal', true, 'fr')`, [proyecto.id]));
});

await prueba('urlDelPortal: la liga general sin nada en español y con ?idioma= en inglés y portugués (también si la base ya trae ?)', () => {
  assert.equal(correo.urlDelPortal(), 'https://sharpli.mx/prework');
  assert.equal(correo.urlDelPortal('es'), 'https://sharpli.mx/prework');
  assert.equal(correo.urlDelPortal('en'), 'https://sharpli.mx/prework?idioma=en');
  assert.equal(correo.urlDelPortal('pt'), 'https://sharpli.mx/prework?idioma=pt');
  process.env.PREWORK_PUBLIC_URL = 'https://pruebas.ejemplo.test/prework?v=2';
  assert.equal(correo.urlDelPortal('en'), 'https://pruebas.ejemplo.test/prework?v=2&idioma=en');
  delete process.env.PREWORK_PUBLIC_URL;
});

await prueba('un estudio en inglés: la invitación sale en inglés, con <html lang="en"> y la liga con ?idioma=en, sin token', async () => {
  const r: any = await ep.invitar.run({ estudioId: estudioEn.id, participantes: [{ nombre: 'Emma Prueba', email: 'emma@ejemplo.test' }] }, equipo);
  assert.equal(r.invitados ?? r.enviados ?? 1, 1);
  const c = ultimo();
  assert.equal(c.para, 'emma@ejemplo.test');
  assert.equal(c.asunto, "You're invited to Breakfast prework");
  assert.ok(c.html.includes('<html lang="en">'), 'lang');
  assert.ok(c.html.includes('href="https://sharpli.mx/prework?idioma=en"'), 'la liga con el idioma');
  assert.ok(c.html.includes('>Sign in<'), 'el botón');
  assert.ok(c.html.includes('Hi Emma'), 'el saludo');
  assert.ok(c.html.includes('no password needed'), 'sin contraseña');
  assert.ok(!c.html.includes('no necesitas contraseña'), 'nada en español');
  assert.ok(!c.html.includes('token='), 'sin token en la liga');
  assert.equal(c.desde, 'sesiones@sapience.com.mx', 'el remitente no cambia');
  assert.ok(c.html.includes('sapience-logo.png'), 'el logo no cambia');
});

await prueba('participanteInvitado trae el idioma del estudio activo al que está invitada', async () => {
  const p = await codigo.participanteInvitado('emma@ejemplo.test');
  assert.equal(p?.idioma, 'en');
  assert.equal(await codigo.participanteInvitado('nadie@ejemplo.test'), null);
});

await prueba('pedir el código: el correo sale en inglés (el idioma del estudio) aunque la pantalla no mande idioma; la respuesta sigue siendo { enviado: true }', async () => {
  assert.deepEqual(await ep.pedir.run({ email: 'emma@ejemplo.test' }, anonimo), { enviado: true });
  const c = ultimo();
  assert.equal(c.asunto, 'Your sign-in code: 482913');
  assert.ok(c.html.includes('<html lang="en">'));
  assert.ok(c.html.includes('Hi Emma'));
  assert.ok(c.html.includes("It's valid for 15 minutes"));
  assert.ok(!c.html.includes('Vale 15 minutos'));
});

await prueba('lo que se le dice en pantalla al pedir otro código: en el idioma del estudio si la pantalla no manda, en el que mande si manda', async () => {
  const sinIdioma: any = await ep.pedir.run({ email: 'emma@ejemplo.test' }, anonimo);
  assert.equal(sinIdioma.motivo, 'espera');
  assert.equal(sinIdioma.mensaje, EN.motivo.espera);
  assert.ok(sinIdioma.mensaje.startsWith('We sent you a code'), sinIdioma.mensaje);
  const enPt: any = await ep.pedir.run({ email: 'emma@ejemplo.test', idioma: 'pt' }, anonimo);
  assert.equal(enPt.mensaje, PT.motivo.espera);
  const noInvitado: any = await ep.pedir.run({ email: 'nadie@ejemplo.test', idioma: 'en' }, anonimo);
  assert.equal(noInvitado.motivo, 'no_invitado');
  assert.equal(noInvitado.mensaje, EN.motivo.no_invitado);
  const noInvitadoEs: any = await ep.pedir.run({ email: 'nadie@ejemplo.test' }, anonimo);
  assert.equal(noInvitadoEs.mensaje, 'Este correo no está en ningún estudio. Escríbele a la persona que te invitó.');
  await rechaza(() => ep.pedir.run({ email: 'emma@ejemplo.test', idioma: 'fr' }, anonimo), 'idioma');
});

let tokenEn = '';
let emma = '';
await prueba('entrar con el código: el error va en el idioma que manda la pantalla, con «You have 4 attempts left.»; el bueno entra', async () => {
  await rechaza(() => ep.entrar.run({ email: 'emma@ejemplo.test', codigo: '000000', idioma: 'en' }, anonimo), "The code doesn't match. Check the 6 digits in the email. You have 4 attempts left.");
  await rechaza(() => ep.entrar.run({ email: 'emma@ejemplo.test', codigo: '000000', idioma: 'pt' }, anonimo), 'Você ainda tem 3 tentativas.');
  await rechaza(() => ep.entrar.run({ email: 'emma@ejemplo.test', codigo: '000000' }, anonimo), 'El código no coincide. Revisa los 6 dígitos del correo. Te quedan 2 intentos.');
  const r: any = await ep.entrar.run({ email: 'emma@ejemplo.test', codigo: '482913', idioma: 'en' }, anonimo);
  assert.ok(r.token);
  tokenEn = r.token;
  emma = r.participante.id;
});

// ═══ B. Lo que ve el participante ═══════════════════════════════════════════════════════════════════════════════════════
console.log('\n— lo que ve el participante —');

let misionEn = '';
await prueba('preworkGetMisiones trae idioma: "en" en el estudio en inglés (y misionesDelParticipante también)', async () => {
  const r: any = await ep.crear.run({ estudioId: estudioEn.id, mision: { ...refri, titulo: 'Inside your fridge', modoProgramacion: 'relativo_inicio', diaRelativo: 1, estado: 'publicada' } }, equipo);
  misionEn = r.id;
  const carga: any = await ep.misionesP.run({ token: tokenEn }, anonimo);
  assert.equal(carga.estudios.length, 1);
  assert.equal(carga.estudios[0].idioma, 'en');
  assert.equal(carga.estudios[0].dia.hoy, 1, 'ya entró: corre el día 1');
  assert.equal(carga.misiones[0].disponible, true);
  const directo = await misionesDelParticipante(emma, fechaHoyMexico());
  assert.equal(directo.estudios[0].idioma, 'en');
});

await prueba('preworkSubmitRespuesta: el error de validación en portugués con idioma "pt", en inglés con "en", en español sin idioma', async () => {
  const vacia = { pasos: { p1: { fotos: [] } } };
  await rechaza(() => ep.entregar.run({ token: tokenEn, misionId: misionEn, contenido: vacia, idioma: 'pt' }, anonimo), 'Falta a foto');
  await rechaza(() => ep.entregar.run({ token: tokenEn, misionId: misionEn, contenido: vacia, idioma: 'en' }, anonimo), 'The photo is missing');
  await rechaza(() => ep.entregar.run({ token: tokenEn, misionId: misionEn, contenido: vacia }, anonimo), 'Falta la foto');
  const corta = { pasos: { p1: { fotos: [{ ruta: `prework/${emma}/a.jpg` }] }, p2: { texto: 'short' } } };
  await rechaza(() => ep.entregar.run({ token: tokenEn, misionId: misionEn, contenido: corta, idioma: 'en' }, anonimo), 'Tell us a bit more (at least 15 words)');
  await rechaza(() => ep.entregar.run({ token: tokenEn, misionId: misionEn, contenido: corta, idioma: 'pt' }, anonimo), PT.cuentanosMas(15));
});

await prueba('«ya entregaste», «no está disponible», sesión vencida y archivo ajeno, en el idioma que manda el celular', async () => {
  const buena = { pasos: { p1: { fotos: [{ ruta: `prework/${emma}/fridge.jpg` }] }, p2: { texto: texto15 } } };
  await rechaza(() => ep.entregar.run({ token: 'inventado', misionId: misionEn, contenido: buena, idioma: 'en' }, anonimo), 'Your session is invalid or has expired.');
  await rechaza(() => ep.entregar.run({ token: tokenEn, misionId: misionEn, contenido: { pasos: { p1: { fotos: [{ ruta: 'prework/otra/a.jpg' }] }, p2: { texto: texto15 } } }, idioma: 'en' }, anonimo), EN.archivoAjeno);
  const r: any = await ep.entregar.run({ token: tokenEn, misionId: misionEn, contenido: buena, idioma: 'en' }, anonimo);
  assert.equal(r.success, true);
  await rechaza(() => ep.entregar.run({ token: tokenEn, misionId: misionEn, contenido: buena, idioma: 'en' }, anonimo), "You've already completed this activity.");
  await rechaza(() => ep.entregar.run({ token: tokenEn, misionId: misionEn, contenido: buena, idioma: 'pt' }, anonimo), 'Você já entregou esta atividade.');
  await rechaza(() => ep.entregar.run({ token: tokenEn, misionId: misionEn, contenido: buena }, anonimo), 'Ya entregaste esta actividad.');
  await rechaza(() => ep.entregar.run({ token: tokenEn, misionId: '00000000-0000-0000-0000-000000000009', contenido: buena, idioma: 'en' }, anonimo), "This activity isn't available.");
});

await prueba('los follow-ups: marcar leídos sin decir cuáles y contestar vacío, en el idioma que manda el celular', async () => {
  await rechaza(() => ep.leidos.run({ token: tokenEn, idioma: 'en' }, anonimo), 'Missing which messages were read.');
  await rechaza(() => ep.leidos.run({ token: tokenEn }, anonimo), 'Falta decir qué mensajes se leyeron.');
  await rechaza(() => ep.responder.run({ token: tokenEn, seguimientoId: '00000000-0000-4000-8000-000000000009', respuesta: '  ', idioma: 'pt' }, anonimo), 'Escreva sua resposta antes de mandar.');
  await rechaza(() => ep.responder.run({ token: tokenEn, seguimientoId: '00000000-0000-4000-8000-000000000009', respuesta: 'x'.repeat(2001), idioma: 'en' }, anonimo), 'the limit is 2,000 characters');
  await rechaza(() => ep.responder.run({ token: tokenEn, seguimientoId: '00000000-0000-4000-8000-000000000009', respuesta: 'hello', idioma: 'en' }, anonimo), EN.mensajeYaNoEsta);
  await rechaza(() => ep.responder.run({ token: 'inventado', seguimientoId: '00000000-0000-4000-8000-000000000009', respuesta: 'oi', idioma: 'pt' }, anonimo), 'Sessão inválida ou expirada.');
});

// ═══ C. Un estudio en español sigue igual que hoy ═══════════════════════════════════════════════════════════════════════
console.log('\n— español, igual que hoy —');

await prueba('un estudio en español: la invitación y el código salen como siempre, la liga sin ?idioma= y <html lang="es">', async () => {
  await ep.invitar.run({ estudioId: estudioEs.id, participantes: [{ nombre: 'Sofía', email: 'sofia@ejemplo.test' }] }, equipo);
  const inv = ultimo();
  assert.equal(inv.asunto, 'Te invitamos a Prework desayunos');
  assert.ok(inv.html.includes('<html lang="es">'));
  assert.ok(inv.html.includes('href="https://sharpli.mx/prework"'), 'la liga general tal cual');
  assert.ok(!inv.html.includes('?idioma='), 'sin idioma en la liga');
  assert.ok(inv.html.includes('no necesitas contraseña'));
  assert.ok(inv.html.includes('>Entrar<'));
  assert.ok(inv.html.includes('Hola Sofía,'), 'el saludo de siempre');
  ahora = new Date(ahora.getTime() + 61_000);
  proximoCodigo = '555666';
  assert.deepEqual(await ep.pedir.run({ email: 'sofia@ejemplo.test' }, anonimo), { enviado: true });
  const cod = ultimo();
  assert.equal(cod.asunto, 'Tu código para entrar: 555666');
  assert.ok(cod.html.includes('<html lang="es">'));
  assert.ok(cod.html.includes('Vale 15 minutos. Si no lo pediste, ignora este correo.'));
  assert.equal((await codigo.participanteInvitado('sofia@ejemplo.test'))?.idioma, 'es');
  const r: any = await ep.entrar.run({ email: 'sofia@ejemplo.test', codigo: '555666' }, anonimo);
  const carga: any = await ep.misionesP.run({ token: r.token }, anonimo);
  assert.equal(carga.estudios.length, 0, 'sin misiones publicadas todavía no hay estudio en la lista');
  await ep.crear.run({ estudioId: estudioEs.id, mision: { ...refri, modoProgramacion: 'relativo_inicio', diaRelativo: 1, estado: 'publicada' } }, equipo);
  const carga2: any = await ep.misionesP.run({ token: r.token }, anonimo);
  assert.equal(carga2.estudios[0].idioma, 'es');
});

await prueba('una persona en dos estudios activos: el código sale en el idioma de la invitación más reciente', async () => {
  await ep.invitar.run({ estudioId: estudioPt.id, participantes: [{ nombre: 'Sofía', email: 'sofia@ejemplo.test' }] }, equipo);
  const inv = ultimo();
  assert.equal(inv.asunto, 'Convite para Prework café da manhã');
  assert.ok(inv.html.includes('<html lang="pt">'));
  assert.ok(inv.html.includes('href="https://sharpli.mx/prework?idioma=pt"'));
  assert.ok(inv.html.includes('Olá, Sofía'));
  assert.ok(inv.html.includes('você não precisa de senha'));
  assert.equal((await codigo.participanteInvitado('sofia@ejemplo.test'))?.idioma, 'pt');
  ahora = new Date(ahora.getTime() + 61_000);
  proximoCodigo = '777888';
  assert.deepEqual(await ep.pedir.run({ email: 'sofia@ejemplo.test' }, anonimo), { enviado: true });
  assert.equal(ultimo().asunto, 'Seu código para entrar: 777888');
  assert.ok(ultimo().html.includes('<html lang="pt">'));
});

// ═══ D. Los recordatorios y el transcriptor ═══════════════════════════════════════════════════════════════════════════════
console.log('\n— recordatorios y transcriptor —');

await prueba('los recordatorios de cada mañana en portugués y en inglés, con su liga; en español sin ?idioma', () => {
  const pt = correo.correoDeAviso({ tipo: 'te_falta', nombre: 'Sofía', estudioNombre: 'Prework café da manhã', pendientes: ['Sua geladeira por dentro', 'Seu café'], abreHoy: ['Sua feira'], url: correo.urlDelPortal('pt'), idioma: 'pt' });
  assert.equal(pt.asunto, 'Faltam 2 atividades — Prework café da manhã');
  assert.ok(pt.html.includes('<html lang="pt">'));
  assert.ok(pt.html.includes('href="https://sharpli.mx/prework?idioma=pt"'));
  assert.ok(pt.html.includes('<b>Sua geladeira por dentro</b>') && pt.html.includes('E hoje abre:') && pt.html.includes('<b>Sua feira</b>'));
  const en = correo.correoDeAviso({ tipo: 'se_abre', nombre: 'Emma', estudioNombre: 'Breakfast prework', pendientes: [], abreHoy: ['Inside your fridge'], url: correo.urlDelPortal('en'), idioma: 'en' });
  assert.equal(en.asunto, 'A new activity opens today — Breakfast prework');
  assert.ok(en.html.includes('Hi Emma') && en.html.includes('<b>Inside your fridge</b>'));
  const noEntra = correo.correoDeAviso({ tipo: 'no_entra', nombre: 'Emma', estudioNombre: 'Breakfast prework', pendientes: [], abreHoy: [], url: correo.urlDelPortal('en'), idioma: 'en' });
  assert.equal(noEntra.asunto, "You haven't signed in to Breakfast prework yet");
  const es = correo.correoDeAviso({ tipo: 'te_falta', nombre: 'Sofía', estudioNombre: 'Prework desayunos', pendientes: ['Tu refri <b>'], abreHoy: [], url: correo.urlDelPortal() });
  assert.equal(es.asunto, 'Te falta una actividad — Prework desayunos');
  assert.ok(es.html.includes('<html lang="es">') && !es.html.includes('?idioma='));
  assert.ok(es.html.includes('Tu refri &lt;b&gt;'), 'el título de la misión va escapado');
  assert.equal(ES.avisoSeAbreAsunto('X', 3), 'Hoy se abren 3 actividades — X');
});

await prueba('transcripcionDudosa: lo que el transcriptor inventa en portugués se toma como «sin voz»; una frase real con ã, ç y õ no', () => {
  const { transcripcionDudosa } = transcribir;
  for (const t of ['Obrigado por assistir!', 'Obrigada por assistir.', 'Legendas pela comunidade Amara.org', 'Inscreva-se no canal', 'Se inscreva e deixe o like', 'Até o próximo vídeo!']) {
    assert.equal(transcripcionDudosa(t), true, `«${t}»`);
  }
  assert.equal(transcripcionDudosa('Não, não falta nada: café, pão, manteiga e açúcar.', 10), false, 'las letras del portugués cuentan como alfabeto latino');
  assert.equal(transcripcionDudosa('Hoje de manhã tomei café com pão e manteiga, como sempre, antes de levar as crianças pra escola.', 14), false);
  assert.equal(transcripcionDudosa('Thanks for watching, please subscribe!'), true);
  assert.equal(transcripcionDudosa('Он былем.'), true, 'otro alfabeto sigue siendo inventado');
});

console.log(`\n${n - fallas} de ${n} pruebas pasaron${fallas ? `, ${fallas} FALLARON` : ''}`);
process.exit(fallas ? 1 : 0);
