// Pruebas del Prework (docs/prework.md) contra una base en memoria (PGlite) con el esquema real, el SQL real de
// server/scripts/add-prework-tables.ts, add-prework-v2.ts, add-prework-v3.ts, add-prework-v4.ts y add-prework-v5.ts, igual que en producción. Nada sale a internet: el correo,
// Storage y la transcripción se simulan. Todo con datos inventados.
//
// Lo que cuidan: el catálogo de pasos (lo que se valida de cada tipo, los archivos aplanados, el texto para la IA), los días
// del estudio («Día 2 de 3», qué se abre y cuándo), las plantillas; la entrada con liga general + correo + código de 6 dígitos
// (solo invitados, 15 minutos, 5 intentos, un minuto entre códigos, el código se gasta, nunca se guarda en claro); las misiones
// con pasos del panel y lo que ve el participante; las entregas (validación, archivos solo de su carpeta, una sola vez salvo
// diario, ligas firmadas para el equipo), la transcripción en segundo plano y «Armar con IA» (los insumos por estudio y el plan).
// uso: node server/node_modules/.bin/tsx server/scripts/test-prework.ts
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FORMULARIO_ENDPOINTS, origenPermitido } from '../corsFormularios';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { DATE_OID, NUMERIC_OID, TIMESTAMPTZ_OID, parseDate, parseNumeric, parseTimestamptz } from '../compat/datetimeParsers';

process.env.STRICT_OUTPUT = 'true';
process.env.PREWORK_SESSION_SECRET = 'secreto-de-prueba';
delete process.env.ZITE_ABLY_API_KEY;
delete process.env.ZITE_OPENAI_ACCESS_TOKEN;
delete process.env.PREWORK_PUBLIC_URL;
delete process.env.PREWORK_SEND_AS_EMAIL;

const tipos = await import('../../src/lib/prework/tipos');
const { validarEntrega, archivosDeEntrega, textoDeEntrega, revisarPasos, fechaDisponible, numeroDeDia, diaDelEstudio, agruparMisiones, resumenDePasos, minutosDePasos, sumarDias, MisionBaseZ, pasoNuevo, idDePasoNuevo } = tipos;
const { PLANTILLAS, PLAN_TRES_DIAS, plantilla } = await import('../../src/lib/prework/plantillas');
const correo = await import('../../src/serverUtils/prework/correo');
const codigo = await import('../../src/serverUtils/prework/codigo');
const storage = await import('../../src/serverUtils/prework/storage');
const transcribir = await import('../../src/serverUtils/prework/transcribir');
const { verifySessionToken } = await import('../preworkAuth');
const { fechaHoyMexico } = await import('../preworkDate');
const { SQL_PREWORK } = await import('./add-prework-tables');
const { SQL_PREWORK_V2 } = await import('./add-prework-v2');
const { SQL_PREWORK_V3 } = await import('./add-prework-v3');
const { SQL_PREWORK_V4 } = await import('./add-prework-v4');
const { SQL_PREWORK_V5 } = await import('./add-prework-v5');
const { SQL_PREWORK_V6 } = await import('./add-prework-v6');
const { SQL_PREWORK_V7 } = await import('./add-prework-v7');
// Los endpoints devuelven `unknown` desde run(); aquí se miran como `any` para leer lo que contestan sin ceremonia.
const ep: Record<string, { run: (input: any, context: any, ...resto: any[]) => Promise<any> }> = {
  pedir: (await import('../../src/api/preworkPedirCodigo')).default,
  entrar: (await import('../../src/api/preworkEntrarConCodigo')).default,
  misionesP: (await import('../../src/api/preworkGetMisiones')).default,
  entregar: (await import('../../src/api/preworkSubmitRespuesta')).default,
  invitar: (await import('../../src/api/preworkInvitarParticipantes')).default,
  crear: (await import('../../src/api/createPreworkMision')).default,
  actualizar: (await import('../../src/api/updatePreworkMision')).default,
  misionesE: (await import('../../src/api/getPreworkMisiones')).default,
  respuestas: (await import('../../src/api/getPreworkRespuestas')).default,
  transcribir: (await import('../../src/api/transcribirPreworkRespuesta')).default,
  status: (await import('../../src/api/getPreworkParticipacionStatus')).default,
  asignacion: (await import('../../src/api/updatePreworkAsignacion')).default,
  seguimientoCrear: (await import('../../src/api/createPreworkSeguimiento')).default,
  seguimientos: (await import('../../src/api/getPreworkSeguimientos')).default,
  leidos: (await import('../../src/api/preworkMarcarSeguimientosLeidos')).default,
  responder: (await import('../../src/api/preworkResponderSeguimiento')).default,
  misEntregas: (await import('../../src/api/preworkGetMisEntregas')).default,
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
for (const sql of SQL_PREWORK_V7) await pg.exec(sql);

const una = async (sql: string, params: unknown[] = []) => (await pg.query<any>(sql, params as any)).rows[0];
const todas = async (sql: string, params: unknown[] = []) => (await pg.query<any>(sql, params as any)).rows;

// ── Lo simulado: correo, Storage, transcripción, reloj y azar ───────────────────────────────────────────────────────────
const enviados: { para: string; asunto: string; html: string; desde: string }[] = [];
let fallarEnvio = false;
correo.depsCorreo.enviar = async (c) => { if (fallarEnvio) throw new Error('Outlook no contesta'); enviados.push(c); };
let ahora = new Date('2026-12-10T15:00:00Z');
codigo.depsCodigo.ahora = () => ahora;
let proximoCodigo = '482913';
codigo.depsCodigo.generarCodigo = () => proximoCodigo;
const archivosGuardados = new Map<string, Buffer>();
storage.depsStorage.subir = async (ruta, data) => { archivosGuardados.set(ruta, data); };
storage.depsStorage.firmar = async (rutas) => Object.fromEntries(rutas.map((r) => [r, `https://firmada.test/${r}?token=abc`]));
storage.depsStorage.descargar = async (ruta) => archivosGuardados.get(ruta) ?? Buffer.from('audio de prueba');
storage.depsStorage.borrar = async () => {};
storage.depsStorage.firmarDescarga = async (ruta, _segundos, nombre) => `https://firmada.test/${ruta}?download=${encodeURIComponent(nombre)}`;
let transcripcionActiva = true;
transcribir.depsTranscribir.activo = () => transcripcionActiva;
transcribir.depsTranscribir.transcribir = async (_archivo, nombre) => `transcripción de ${nombre}`;

const hoy = fechaHoyMexico();
const manana = sumarDias(hoy, 1);
const ayer = sumarDias(hoy, -1);

// ── Datos inventados ────────────────────────────────────────────────────────────────────────────────────────────────────
const usuario = await una(`insert into users (email, first_name, last_name) values ('equipo@ejemplo.test', 'Equipo', 'Prueba') returning id`);
const equipo = { user: { id: usuario.id, email: 'equipo@ejemplo.test', role: 'Coordinador' } } as any;
const anonimo = { user: null } as any;
const proyecto = await una(`insert into projects (project_code, full_name, status, client) values ('PRY-777', 'Desayunos 2027', 'En curso', 'Cliente de Prueba') returning id`);
const estudio = await una(`insert into prework_estudios (proyecto_id, nombre, activo) values ($1, 'Prework desayunos', true) returning id`, [proyecto.id]);
const otroProyecto = await una(`insert into projects (project_code, status) values ('PRY-778', 'En curso') returning id`);
const estudioApagado = await una(`insert into prework_estudios (proyecto_id, nombre, activo) values ($1, 'Apagado', false) returning id`, [otroProyecto.id]);

const refri = plantilla('refri')!.mision;
const momento = plantilla('momento')!.mision; // foto + nota de voz, diario (permiteVarias)

// ═══ A. El catálogo de pasos (lógica pura) ══════════════════════════════════════════════════════════════════════════════
console.log('\n— catálogo de pasos —');

await prueba('las 12 plantillas pasan el esquema y la revisión de pasos, y el plan de 3 días solo usa claves que existen', () => {
  assert.equal(PLANTILLAS.length, 12);
  for (const p of PLANTILLAS) {
    const r = MisionBaseZ.safeParse(p.mision);
    assert.ok(r.success, `${p.clave}: ${r.success ? '' : r.error.message}`);
    assert.equal(revisarPasos(p.mision.pasos), null, p.clave);
    assert.ok(p.mision.instruccion.length > 0 && p.para.length > 0);
  }
  for (const d of PLAN_TRES_DIAS) for (const c of d.claves) assert.ok(plantilla(c), c);
  assert.deepEqual(PLAN_TRES_DIAS.map((d) => d.dia), [1, 2, 3]);
});

await prueba('foto: falta la foto obligatoria, pasa del máximo, falta la línea obligatoria, y la entrega limpia solo trae lo que existe', () => {
  const m: { pasos: any[] } = { pasos: [{ ...pasoNuevo('foto', 'p1'), titulo: 'Foto', config: { max: 2, texto: 'obligatorio' as const } }] };
  assert.deepEqual(validarEntrega(m, { pasos: {} }), { ok: false, errores: { p1: 'Falta contestar este paso' } });
  assert.deepEqual(validarEntrega(m, { pasos: { p1: { fotos: [] } } }), { ok: false, errores: { p1: 'Falta la foto' } });
  const tres = [1, 2, 3].map((i) => ({ ruta: `prework/x/${i}.jpg` }));
  assert.equal((validarEntrega(m, { pasos: { p1: { fotos: tres } } }) as any).errores.p1, 'Se pueden subir hasta 2 fotos');
  assert.equal((validarEntrega(m, { pasos: { p1: { fotos: tres.slice(0, 1) } } }) as any).errores.p1, 'Falta escribir la línea de texto');
  const ok = validarEntrega(m, { pasos: { p1: { fotos: tres.slice(0, 1), texto: '  el refri  ' }, basura: { texto: 'no existe' } } });
  assert.deepEqual(ok, { ok: true, contenido: { pasos: { p1: { fotos: [{ ruta: 'prework/x/1.jpg' }], texto: 'el refri' } } } });
});

await prueba('foto con texto «no»: la línea se descarta aunque la manden; paso no obligatorio sin respuesta pasa', () => {
  const m: { pasos: any[] } = { pasos: [{ ...pasoNuevo('foto', 'p1'), obligatorio: false, config: { max: 1, texto: 'no' as const } }] };
  assert.deepEqual(validarEntrega(m, { pasos: {} }), { ok: true, contenido: { pasos: {} } });
  const r = validarEntrega(m, { pasos: { p1: { fotos: [{ ruta: 'prework/x/1.jpg' }], texto: 'sobra' } } });
  assert.deepEqual(r, { ok: true, contenido: { pasos: { p1: { fotos: [{ ruta: 'prework/x/1.jpg' }] } } } });
});

await prueba('texto: vacío falta, por debajo del mínimo de palabras pide más, y el tipo equivocado se rechaza', () => {
  const m: { pasos: any[] } = { pasos: [{ ...pasoNuevo('texto', 'p1'), config: { largo: 'largo' as const, minPalabras: 5 } }] };
  assert.equal((validarEntrega(m, { pasos: { p1: { texto: '   ' } } }) as any).errores.p1, 'Falta escribir la respuesta');
  assert.equal((validarEntrega(m, { pasos: { p1: { texto: 'solo tres palabras' } } }) as any).errores.p1, 'Cuéntanos un poco más (al menos 5 palabras)');
  assert.equal((validarEntrega(m, { pasos: { p1: { valor: 3 } } }) as any).errores.p1, 'Aquí va un texto');
  assert.ok(validarEntrega(m, { pasos: { p1: { texto: 'uno dos tres cuatro cinco' } } }).ok);
});

await prueba('escala: fuera de rango se rechaza y el «por qué» solo se guarda si el paso lo pide', () => {
  const con: { pasos: any[] } = { pasos: [{ ...pasoNuevo('escala', 'p1'), config: { max: 5 as const, porQue: true } }] };
  const sin: { pasos: any[] } = { pasos: [{ ...pasoNuevo('escala', 'p1'), config: { max: 7 as const, porQue: false } }] };
  assert.equal((validarEntrega(con, { pasos: { p1: { valor: 6 } } }) as any).errores.p1, 'Elige un número del 1 al 5');
  assert.equal((validarEntrega(con, { pasos: { p1: { valor: 0 } } }) as any).errores.p1, 'Elige un número del 1 al 5');
  assert.deepEqual((validarEntrega(con, { pasos: { p1: { valor: 4, porQue: 'rico' } } }) as any).contenido.pasos.p1, { valor: 4, porQue: 'rico' });
  assert.deepEqual((validarEntrega(sin, { pasos: { p1: { valor: 7, porQue: 'rico' } } }) as any).contenido.pasos.p1, { valor: 7 });
});

await prueba('opciones: las que no existen se descartan, una sola cuando no son varias, tope con varias, y «Otro» solo si se permite', () => {
  const una1: { pasos: any[] } = { pasos: [{ ...pasoNuevo('opciones', 'p1'), config: { opciones: ['Súper', 'Oxxo', 'Mercado'], varias: false, otro: true } }] };
  const varias: { pasos: any[] } = { pasos: [{ ...pasoNuevo('opciones', 'p1'), config: { opciones: ['A', 'B', 'C', 'D'], varias: true, otro: false, max: 2 } }] };
  assert.equal((validarEntrega(una1, { pasos: { p1: { elegidas: ['Inventada'] } } }) as any).errores.p1, 'Falta elegir una opción');
  assert.equal((validarEntrega(una1, { pasos: { p1: { elegidas: ['Súper', 'Oxxo'] } } }) as any).errores.p1, 'Elige solo una opción');
  assert.equal((validarEntrega(una1, { pasos: { p1: { elegidas: ['Súper'], otro: 'tianguis' } } }) as any).errores.p1, 'Elige solo una opción');
  assert.deepEqual((validarEntrega(una1, { pasos: { p1: { elegidas: [], otro: 'tianguis' } } }) as any).contenido.pasos.p1, { elegidas: [], otro: 'tianguis' });
  assert.equal((validarEntrega(varias, { pasos: { p1: { elegidas: ['A', 'B', 'C'] } } }) as any).errores.p1, 'Marca hasta 2');
  assert.deepEqual((validarEntrega(varias, { pasos: { p1: { elegidas: ['A', 'B', 'A'], otro: 'ignorado' } } }) as any).contenido.pasos.p1, { elegidas: ['A', 'B'] });
});

await prueba('ordenar: incompleto se rechaza; con «cuantas» se piden solo las primeras N', () => {
  const todas4: { pasos: any[] } = { pasos: [{ ...pasoNuevo('ordenar', 'p1'), config: { opciones: ['A', 'B', 'C', 'D'] } }] };
  const top2: { pasos: any[] } = { pasos: [{ ...pasoNuevo('ordenar', 'p1'), config: { opciones: ['A', 'B', 'C', 'D'], cuantas: 2 } }] };
  assert.equal((validarEntrega(todas4, { pasos: { p1: { orden: ['A', 'B'] } } }) as any).errores.p1, 'Ordena todas las opciones');
  assert.ok(validarEntrega(todas4, { pasos: { p1: { orden: ['D', 'C', 'B', 'A'] } } }).ok);
  assert.equal((validarEntrega(top2, { pasos: { p1: { orden: ['A'] } } }) as any).errores.p1, 'Elige tus 2 primeras en orden');
  assert.deepEqual((validarEntrega(top2, { pasos: { p1: { orden: ['C', 'A', 'X'] } } }) as any).contenido.pasos.p1, { orden: ['C', 'A'] });
});

await prueba('voz y video: aceptan su archivo y rechazan otra cosa; una respuesta mal formada no truena', () => {
  const m: { pasos: any[] } = { pasos: [pasoNuevo('voz', 'p1'), pasoNuevo('video', 'p2')] };
  const r = validarEntrega(m, { pasos: { p1: { audio: { ruta: 'prework/x/a.webm', segundos: 42 } }, p2: { video: { ruta: 'prework/x/v.mp4' } } } });
  assert.ok(r.ok);
  assert.equal((validarEntrega(m, { pasos: { p1: { texto: 'no' }, p2: { audio: { ruta: 'x' } } } }) as any).errores.p1, 'Aquí va una nota de voz');
  assert.equal((validarEntrega(m, { pasos: { p1: { texto: 'no' }, p2: { audio: { ruta: 'x' } } } }) as any).errores.p2, 'Aquí va un video');
  assert.deepEqual(validarEntrega(m, 'basura'), { ok: false, errores: { _: 'La respuesta no tiene la forma esperada' } });
});

await prueba('archivos aplanados en el orden de los pasos, y el texto para la IA con la transcripción cuando ya existe', () => {
  const m: { pasos: any[] } = { pasos: [{ ...pasoNuevo('foto', 'p1'), titulo: 'Fotos del anaquel', config: { max: 3, texto: 'opcional' as const } }, { ...pasoNuevo('voz', 'p2'), titulo: '¿Cómo eliges?' }, { ...pasoNuevo('escala', 'p3'), titulo: '¿Qué tanto?' }] };
  const c = { pasos: { p3: { valor: 4, porQue: 'porque sí' }, p2: { audio: { ruta: 'prework/x/voz.webm' } }, p1: { fotos: [{ ruta: 'prework/x/1.jpg' }, { ruta: 'prework/x/2.jpg' }], texto: 'de noche' } } };
  assert.deepEqual(archivosDeEntrega(m, c), [
    { ruta: 'prework/x/1.jpg', pasoId: 'p1', tipo: 'foto' }, { ruta: 'prework/x/2.jpg', pasoId: 'p1', tipo: 'foto' }, { ruta: 'prework/x/voz.webm', pasoId: 'p2', tipo: 'audio' },
  ]);
  assert.equal(textoDeEntrega(m, c), 'Fotos del anaquel: 2 fotos — «de noche»\n¿Cómo eliges?: (nota de voz sin transcribir)\n¿Qué tanto?: 4 — «porque sí»');
  assert.ok(textoDeEntrega(m, c, { 'prework/x/voz.webm': 'veo el precio primero' }).includes('¿Cómo eliges?: «veo el precio primero»'));
});

await prueba('revisarPasos: ids repetidos, opciones repetidas y topes mayores que la lista se detectan; los ids nuevos no chocan', () => {
  assert.equal(revisarPasos([pasoNuevo('texto', 'p1'), pasoNuevo('voz', 'p1')]), 'El paso «p1» está repetido');
  assert.ok(revisarPasos([{ ...pasoNuevo('opciones', 'p1'), titulo: 'Dónde', config: { opciones: ['Súper', 'súper'], varias: false, otro: false } }] as any)!.includes('opciones repetidas'));
  assert.ok(revisarPasos([{ ...pasoNuevo('ordenar', 'p1'), titulo: 'Orden', config: { opciones: ['A', 'B'], cuantas: 3 } }] as any)!.includes('más opciones de las que tiene'));
  assert.equal(idDePasoNuevo([{ id: 'p1' }, { id: 'p3' }]), 'p2');
  assert.equal(revisarPasos(refri.pasos), null);
});

await prueba('resumen y minutos de una misión: «Foto y texto», al menos 1 minuto', () => {
  assert.equal(resumenDePasos(refri.pasos), 'Foto y texto');
  assert.equal(resumenDePasos(momento.pasos), 'Foto y nota de voz');
  assert.equal(resumenDePasos([pasoNuevo('voz', 'p1')]), 'Nota de voz');
  assert.ok(minutosDePasos(refri.pasos) >= 2 && minutosDePasos(refri.pasos) <= 6, String(minutosDePasos(refri.pasos)));
  assert.equal(minutosDePasos([pasoNuevo('opciones', 'p1')]), 1);
});

// ═══ B. Los días del estudio ════════════════════════════════════════════════════════════════════════════════════════════
console.log('\n— días del estudio —');

const rel = (dia: number, extra: Partial<{ entregas: number; permiteVarias: boolean }> = {}) => ({ modoProgramacion: 'relativo_inicio' as const, diaRelativo: dia, entregas: 0, permiteVarias: false, ...extra });
const fija = (fecha: string, extra: Partial<{ entregas: number; permiteVarias: boolean }> = {}) => ({ modoProgramacion: 'fecha_fija' as const, fechaLanzamiento: fecha, entregas: 0, permiteVarias: false, ...extra });

await prueba('fechaDisponible: relativa cuenta desde el día en que entró; sin entrar no hay fecha; fija es la fecha', () => {
  assert.equal(fechaDisponible(rel(1), '2026-12-10'), '2026-12-10');
  assert.equal(fechaDisponible(rel(3), '2026-12-10'), '2026-12-12');
  assert.equal(fechaDisponible(rel(3), null), null);
  assert.equal(fechaDisponible(fija('2026-12-20'), null), '2026-12-20');
  assert.equal(sumarDias('2026-12-31', 1), '2027-01-01');
});

await prueba('numeroDeDia: el relativo es su día; las fechas fijas se numeran por orden de fecha', () => {
  const lista = [fija('2026-12-12'), fija('2026-12-10'), fija('2026-12-12'), rel(2)];
  assert.equal(numeroDeDia(lista[0], lista), 2);
  assert.equal(numeroDeDia(lista[1], lista), 1);
  assert.equal(numeroDeDia(lista[3], lista), 2);
});

await prueba('diaDelEstudio: «Día 2 de 3»; antes de entrar no hay día; después del final se queda en el último; sin misiones nada', () => {
  const tres = [rel(1), rel(2), rel(3), rel(3)];
  assert.deepEqual(diaDelEstudio(tres, '2026-12-10', '2026-12-11'), { hoy: 2, total: 3 });
  assert.deepEqual(diaDelEstudio(tres, null, '2026-12-11'), { hoy: null, total: 3 });
  assert.deepEqual(diaDelEstudio(tres, '2026-12-10', '2026-12-20'), { hoy: 3, total: 3 });
  assert.deepEqual(diaDelEstudio([], '2026-12-10', '2026-12-11'), { hoy: null, total: 0 });
  const fijas = [fija('2026-12-10'), fija('2026-12-12')];
  assert.deepEqual(diaDelEstudio(fijas, null, '2026-12-09'), { hoy: null, total: 2 });
  assert.deepEqual(diaDelEstudio(fijas, null, '2026-12-11'), { hoy: 1, total: 2 });
});

await prueba('agruparMisiones: hoy, pendientes de antes, próximas y listas; un diario entregado sigue en «hoy»', () => {
  const lista = [rel(1), rel(1, { entregas: 1 }), rel(2), rel(2, { entregas: 2, permiteVarias: true }), rel(3), fija('2026-12-01')];
  const g = agruparMisiones(lista, '2026-12-10', '2026-12-11');
  assert.deepEqual(g.hoy, [lista[2], lista[3]]);
  assert.deepEqual(g.pendientes, [lista[5], lista[0]]);
  assert.deepEqual(g.proximas, [lista[4]]);
  assert.deepEqual(g.listas, [lista[1]]);
});

// ═══ C. El SQL de la segunda versión ════════════════════════════════════════════════════════════════════════════════════
console.log('\n— SQL v2 —');

await prueba('v2: un participante sin contraseña, una misión de voz (sin el CHECK viejo) y permite_varias en falso por defecto', async () => {
  const p = await una(`insert into prework_participantes (email, nombre) values ('sin-pass@ejemplo.test', 'Sin Pass') returning id, codigo_intentos`);
  assert.equal(p.codigo_intentos, 0);
  const m = await una(`insert into prework_misiones (prework_estudio_id, titulo, tipo, modo_programacion, dia_relativo) values ($1, 'Voz', 'voz', 'relativo_inicio', 1) returning permite_varias`, [estudio.id]);
  assert.equal(m.permite_varias, false);
  await pg.query(`delete from prework_misiones where titulo = 'Voz'`);
  await pg.query(`delete from prework_participantes where email = 'sin-pass@ejemplo.test'`);
});

await prueba('v2 es idempotente: correr el SQL dos veces no truena', async () => {
  for (const sql of SQL_PREWORK_V2) await pg.exec(sql);
for (const sql of SQL_PREWORK_V3) await pg.exec(sql);
for (const sql of SQL_PREWORK_V4) await pg.exec(sql);
for (const sql of SQL_PREWORK_V5) await pg.exec(sql);
});

// ═══ D. Entrar con liga general, correo y código ════════════════════════════════════════════════════════════════════════
console.log('\n— entrar con código —');

await prueba('un correo que nadie invitó no recibe código y se le dice en claro (sin mandar nada)', async () => {
  const r: any = await ep.pedir.run({ email: 'nadie@ejemplo.test' }, anonimo);
  assert.deepEqual(r, { enviado: false, motivo: 'no_invitado', mensaje: 'Este correo no está en ningún estudio. Escríbele a la persona que te invitó.' });
  assert.equal(enviados.length, 0);
});

await prueba('invitar crea la cuenta sin contraseña y manda la invitación con la liga general (nada de contraseñas en el correo)', async () => {
  const r: any = await ep.invitar.run({ estudioId: estudio.id, participantes: [{ nombre: 'Mariana <b>Prueba</b>', email: 'Mariana@Ejemplo.test ' }, { nombre: 'Repetida', email: 'mariana@ejemplo.test' }] }, equipo);
  assert.deepEqual(r, { invitadosNuevos: 1, yaExistian: 0, fallosEnvio: [] });
  const p = await una(`select email, nombre, password_hash, password_salt from prework_participantes where email = 'mariana@ejemplo.test'`);
  assert.ok(p && p.password_hash === null && p.password_salt === null);
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].para, 'mariana@ejemplo.test');
  assert.equal(enviados[0].desde, 'sesiones@sapience.com.mx');
  assert.ok(enviados[0].html.includes('https://sharpli.mx/prework'));
  assert.ok(enviados[0].html.includes('Prework desayunos') && enviados[0].html.includes('Desayunos 2027'));
  assert.ok(enviados[0].html.includes('&lt;b&gt;Prueba&lt;/b&gt;') && !enviados[0].html.includes('<b>Prueba</b>'), 'el nombre se escapa');
  assert.ok(enviados[0].html.includes('no necesitas contraseña') && !/contraseña temporal|tu contraseña es|password/i.test(enviados[0].html), 'no viaja ninguna contraseña');
});

await prueba('volver a invitar a la misma persona no la duplica y vuelve a incluirla si estaba excluida', async () => {
  await pg.query(`update prework_asignaciones set incluido = false where prework_estudio_id = $1`, [estudio.id]);
  const r: any = await ep.invitar.run({ estudioId: estudio.id, participantes: [{ nombre: 'Mariana', email: 'mariana@ejemplo.test' }], sinCorreo: true }, equipo);
  assert.deepEqual(r, { invitadosNuevos: 0, yaExistian: 1, fallosEnvio: [] });
  assert.equal((await todas(`select 1 from prework_participantes where email = 'mariana@ejemplo.test'`)).length, 1);
  assert.equal((await una(`select incluido from prework_asignaciones where prework_estudio_id = $1`, [estudio.id])).incluido, true);
  assert.equal(enviados.length, 1, 'sinCorreo no manda nada');
});

await prueba('pedir el código: llega por correo con los 6 dígitos y en la base solo queda su huella, no el código', async () => {
  const r: any = await ep.pedir.run({ email: 'MARIANA@ejemplo.test' }, anonimo);
  assert.deepEqual(r, { enviado: true });
  const c = enviados[enviados.length - 1];
  assert.equal(c.para, 'mariana@ejemplo.test');
  assert.ok(c.asunto.includes('482913') && c.html.includes('482913') && c.html.includes('15 minutos'));
  const p = await una(`select codigo_hash, codigo_expira, codigo_intentos, codigo_pedido_at from prework_participantes where email = 'mariana@ejemplo.test'`);
  assert.ok(p.codigo_hash && !p.codigo_hash.includes('482913') && p.codigo_hash.length === 64);
  assert.equal(new Date(p.codigo_expira).getTime(), ahora.getTime() + 15 * 60_000);
  assert.equal(p.codigo_intentos, 0);
});

await prueba('pedir otro de inmediato: se le pide esperar (menos de un minuto) y no sale otro correo', async () => {
  const antes = enviados.length;
  ahora = new Date(ahora.getTime() + 20_000);
  const r: any = await ep.pedir.run({ email: 'mariana@ejemplo.test' }, anonimo) as any;
  assert.equal(r.enviado, false);
  assert.equal(r.motivo, 'espera');
  assert.equal(r.esperaSegundos, 40);
  assert.equal(enviados.length, antes);
});

await prueba('un código mal tecleado no entra, cuenta el intento y dice cuántos quedan', async () => {
  await rechaza(() => ep.entrar.run({ email: 'mariana@ejemplo.test', codigo: '000000' }, anonimo), 'El código no coincide. Revisa los 6 dígitos del correo. Te quedan 4 intentos.');
  assert.equal((await una(`select codigo_intentos from prework_participantes where email = 'mariana@ejemplo.test'`)).codigo_intentos, 1);
});

await prueba('el código bueno entra: sesión de 30 días, el código se gasta, arranca su «Día 1» y queda su último acceso', async () => {
  const r: any = await ep.entrar.run({ email: ' Mariana@Ejemplo.test ', codigo: '482 913' }, anonimo);
  assert.equal(r.participante.email, 'mariana@ejemplo.test');
  assert.equal(r.participante.nombre, 'Mariana <b>Prueba</b>');
  assert.equal(verifySessionToken(r.token)?.participanteId, r.participante.id);
  const p = await una(`select codigo_hash, codigo_expira, codigo_intentos, ultimo_acceso_at from prework_participantes where id = $1`, [r.participante.id]);
  assert.ok(p.codigo_hash === null && p.codigo_expira === null && p.codigo_intentos === 0 && p.ultimo_acceso_at);
  const a = await una(`select fecha_inicio from prework_asignaciones where prework_participante_id = $1`, [r.participante.id]);
  assert.equal(String(a.fecha_inicio).slice(0, 10), hoy);
});

await prueba('el mismo código otra vez ya no sirve (se gastó)', async () => {
  await rechaza(() => ep.entrar.run({ email: 'mariana@ejemplo.test', codigo: '482913' }, anonimo), 'El código no coincide');
});

await prueba('cinco intentos fallidos lo bloquean y hay que pedir otro', async () => {
  ahora = new Date(ahora.getTime() + 61_000);
  proximoCodigo = '111222';
  assert.deepEqual(await ep.pedir.run({ email: 'mariana@ejemplo.test' }, anonimo), { enviado: true });
  for (let i = 4; i >= 1; i--) await rechaza(() => ep.entrar.run({ email: 'mariana@ejemplo.test', codigo: '999999' }, anonimo), `Te queda${i === 1 ? '' : 'n'} ${i} intento`);
  await rechaza(() => ep.entrar.run({ email: 'mariana@ejemplo.test', codigo: '999999' }, anonimo), 'Hubo demasiados intentos. Pide un código nuevo.');
  await rechaza(() => ep.entrar.run({ email: 'mariana@ejemplo.test', codigo: '111222' }, anonimo), 'El código no coincide');
  assert.equal((await una(`select codigo_hash from prework_participantes where email = 'mariana@ejemplo.test'`)).codigo_hash, null);
});

await prueba('un código de hace más de 15 minutos venció', async () => {
  ahora = new Date(ahora.getTime() + 61_000);
  proximoCodigo = '333444';
  assert.deepEqual(await ep.pedir.run({ email: 'mariana@ejemplo.test' }, anonimo), { enviado: true });
  ahora = new Date(ahora.getTime() + 16 * 60_000);
  await rechaza(() => ep.entrar.run({ email: 'mariana@ejemplo.test', codigo: '333444' }, anonimo), 'Ese código ya venció. Pide uno nuevo.');
});

await prueba('si Outlook falla, se le dice que lo intente de nuevo (sin romper nada)', async () => {
  ahora = new Date(ahora.getTime() + 61_000);
  fallarEnvio = true;
  const r: any = await ep.pedir.run({ email: 'mariana@ejemplo.test' }, anonimo) as any;
  fallarEnvio = false;
  assert.equal(r.motivo, 'falla_envio');
  assert.ok(r.mensaje.includes('No pudimos mandar el correo'));
});

await prueba('quien fue excluido o cuyo estudio se apagó ya no recibe código; con otro estudio activo sí', async () => {
  const excluida = await una(`insert into prework_participantes (email, nombre) values ('excluida@ejemplo.test', 'Excluida') returning id`);
  await pg.query(`insert into prework_asignaciones (prework_participante_id, prework_estudio_id, incluido) values ($1, $2, false)`, [excluida.id, estudio.id]);
  assert.equal(((await ep.pedir.run({ email: 'excluida@ejemplo.test' }, anonimo)) as any).motivo, 'no_invitado');
  const apagada = await una(`insert into prework_participantes (email, nombre) values ('apagada@ejemplo.test', 'Apagada') returning id`);
  await pg.query(`insert into prework_asignaciones (prework_participante_id, prework_estudio_id) values ($1, $2)`, [apagada.id, estudioApagado.id]);
  assert.equal(((await ep.pedir.run({ email: 'apagada@ejemplo.test' }, anonimo)) as any).motivo, 'no_invitado');
  await pg.query(`insert into prework_asignaciones (prework_participante_id, prework_estudio_id) values ($1, $2)`, [apagada.id, estudio.id]);
  ahora = new Date(ahora.getTime() + 61_000);
  assert.deepEqual(await ep.pedir.run({ email: 'apagada@ejemplo.test' }, anonimo), { enviado: true });
});

await prueba('un correo mal escrito se rechaza antes de tocar la base', async () => {
  await rechaza(() => ep.pedir.run({ email: 'no-es-correo' }, anonimo), 'email');
});

await prueba('sin PREWORK_SESSION_SECRET en el servidor, pedir el código y la sesión dicen en claro qué falta (no «Error interno»), y no se guarda ni se manda nada', async () => {
  await ep.invitar.run({ estudioId: estudio.id, participantes: [{ nombre: 'Sin llave', email: 'sinllave@ejemplo.test' }], sinCorreo: true }, equipo);
  const guardado = process.env.PREWORK_SESSION_SECRET;
  const correosAntes = enviados.length;
  delete process.env.PREWORK_SESSION_SECRET;
  try {
    await rechaza(() => ep.pedir.run({ email: 'sinllave@ejemplo.test' }, anonimo), 'falta PREWORK_SESSION_SECRET');
    await rechaza(() => ep.misionesP.run({ token: 'abc.def' }, anonimo), 'falta PREWORK_SESSION_SECRET');
  } finally {
    process.env.PREWORK_SESSION_SECRET = guardado;
  }
  const p = await una(`select codigo_hash, codigo_pedido_at from prework_participantes where email = 'sinllave@ejemplo.test'`);
  assert.ok(p && p.codigo_hash === null && p.codigo_pedido_at === null, 'no se guardó ningún código');
  assert.equal(enviados.length, correosAntes, 'no salió ningún correo');
  await pg.query(`delete from prework_asignaciones where prework_participante_id = (select id from prework_participantes where email = 'sinllave@ejemplo.test')`);
  await pg.query(`delete from prework_participantes where email = 'sinllave@ejemplo.test'`);
});

// La sesión de Mariana para lo que sigue.
ahora = new Date(ahora.getTime() + 61_000);
proximoCodigo = '555666';
await ep.pedir.run({ email: 'mariana@ejemplo.test' }, anonimo);
const sesion: any = await ep.entrar.run({ email: 'mariana@ejemplo.test', codigo: '555666' }, anonimo);
const token = sesion.token;
const mariana = sesion.participante.id;

// ═══ E. Misiones con pasos: el panel y lo que ve el participante ════════════════════════════════════════════════════════
console.log('\n— misiones con pasos —');

let misionRefri = '';
let misionDia2 = '';
let misionDiario = '';
let misionFijaAyer = '';
let misionBorrador = '';

await prueba('crear una misión desde una plantilla: nace con sus pasos, el tipo del primer paso y «Día 1»', async () => {
  const r: any = await ep.crear.run({ estudioId: estudio.id, mision: { ...refri, modoProgramacion: 'relativo_inicio', diaRelativo: 1, estado: 'publicada' } }, equipo);
  misionRefri = r.id;
  const f = await una(`select tipo, configuracion, permite_varias, estado, dia_relativo, fecha_lanzamiento, created_by from prework_misiones where id = $1`, [r.id]);
  assert.equal(f.tipo, 'foto');
  assert.equal(f.configuracion.pasos.length, 2);
  assert.equal(f.configuracion.pasos[1].tipo, 'texto');
  assert.equal(f.permite_varias, false);
  assert.equal(f.estado, 'publicada');
  assert.equal(f.dia_relativo, 1);
  assert.equal(f.fecha_lanzamiento, null);
  assert.equal(f.created_by, usuario.id);
});

await prueba('pasos con ids repetidos, sin pasos o en un estudio que no existe se rechazan', async () => {
  const dosP1 = { ...refri, pasos: [refri.pasos[0], { ...refri.pasos[1], id: 'p1' }], modoProgramacion: 'relativo_inicio' as const, diaRelativo: 1 };
  await rechaza(() => ep.crear.run({ estudioId: estudio.id, mision: dosP1 }, equipo), 'está repetido');
  await rechaza(() => ep.crear.run({ estudioId: estudio.id, mision: { ...refri, pasos: [], modoProgramacion: 'relativo_inicio', diaRelativo: 1 } }, equipo), 'pasos');
  await rechaza(() => ep.crear.run({ estudioId: '00000000-0000-0000-0000-000000000009', mision: { ...refri, modoProgramacion: 'relativo_inicio', diaRelativo: 1 } }, equipo), 'Estudio no encontrado');
});

await prueba('más misiones: día 2, un diario de día 1, una de fecha fija de ayer y un borrador', async () => {
  misionDia2 = (await ep.crear.run({ estudioId: estudio.id, mision: { ...plantilla('anaquel')!.mision, modoProgramacion: 'relativo_inicio', diaRelativo: 2, estado: 'publicada' } }, equipo)).id;
  misionDiario = (await ep.crear.run({ estudioId: estudio.id, mision: { ...momento, modoProgramacion: 'relativo_inicio', diaRelativo: 1, estado: 'publicada' } }, equipo)).id;
  misionFijaAyer = (await ep.crear.run({ estudioId: estudio.id, mision: { ...plantilla('ultima-vez')!.mision, modoProgramacion: 'fecha_fija', fechaLanzamiento: ayer, estado: 'publicada' } }, equipo)).id;
  misionBorrador = (await ep.crear.run({ estudioId: estudio.id, mision: { ...plantilla('ranking')!.mision, modoProgramacion: 'relativo_inicio', diaRelativo: 3 } }, equipo)).id;
  assert.ok(misionDia2 && misionDiario && misionFijaAyer && misionBorrador);
});

await prueba('el panel lista las 5 con sus pasos, su día y cero entregas', async () => {
  const r: any = await ep.misionesE.run({ estudioId: estudio.id }, equipo);
  assert.equal(r.misiones.length, 5);
  const porId = Object.fromEntries(r.misiones.map((m: any) => [m.id, m]));
  assert.equal(porId[misionRefri].dia, 1);
  assert.equal(porId[misionDia2].dia, 2);
  assert.equal(porId[misionFijaAyer].dia, 1);
  assert.equal(porId[misionBorrador].estado, 'borrador');
  assert.equal(porId[misionRefri].pasos.length, 2);
  assert.ok(r.misiones.every((m: any) => m.entregas === 0 && m.personas === 0));
  assert.equal(porId[misionDiario].permiteVarias, true);
});

await prueba('el participante ve lo publicado: hoy se abren las de día 1 y la de fecha fija, la de día 2 mañana, y el borrador no existe', async () => {
  const r: any = await ep.misionesP.run({ token }, anonimo);
  assert.equal(r.participanteNombre, 'Mariana <b>Prueba</b>');
  assert.equal(r.hoy, hoy);
  assert.equal(r.estudios.length, 1);
  assert.deepEqual(r.estudios[0].dia, { hoy: 1, total: 2 });
  assert.equal(r.estudios[0].nombre, 'Prework desayunos');
  const porId = Object.fromEntries(r.misiones.map((m: any) => [m.id, m]));
  assert.equal(r.misiones.length, 4);
  assert.ok(!porId[misionBorrador]);
  assert.equal(porId[misionRefri].disponible, true);
  assert.equal(porId[misionRefri].fechaDisponible, hoy);
  assert.equal(porId[misionDia2].disponible, false);
  assert.equal(porId[misionDia2].fechaDisponible, manana);
  assert.equal(porId[misionFijaAyer].disponible, true);
  assert.equal(porId[misionRefri].pasos[0].tipo, 'foto');
  assert.equal(porId[misionRefri].entregas, 0);
  assert.equal(porId[misionDiario].permiteVarias, true);
});

await prueba('sin sesión o con un token inventado no se ve nada', async () => {
  await rechaza(() => ep.misionesP.run({ token: 'inventado' }, anonimo), 'Sesión inválida');
});

await prueba('actualizar una misión guarda los pasos nuevos y publicar un borrador lo saca al participante', async () => {
  const nueva = { ...plantilla('ranking')!.mision, titulo: 'Ordena estas 3', pasos: [{ ...plantilla('ranking')!.mision.pasos[0], config: { opciones: ['Uno', 'Dos', 'Tres'] } }], modoProgramacion: 'relativo_inicio' as const, diaRelativo: 1, estado: 'publicada' as const };
  assert.deepEqual(await ep.actualizar.run({ id: misionBorrador, mision: nueva }, equipo), { success: true });
  const f = await una(`select titulo, tipo, configuracion, estado, dia_relativo from prework_misiones where id = $1`, [misionBorrador]);
  assert.equal(f.titulo, 'Ordena estas 3');
  assert.equal(f.tipo, 'ordenar');
  assert.deepEqual(f.configuracion.pasos[0].config.opciones, ['Uno', 'Dos', 'Tres']);
  assert.equal(f.estado, 'publicada');
  const r: any = await ep.misionesP.run({ token }, anonimo);
  assert.equal(r.misiones.length, 5);
  await rechaza(() => ep.actualizar.run({ id: '00000000-0000-0000-0000-000000000009', mision: nueva }, equipo), 'Misión no encontrada');
});

// ═══ F. Entregas ════════════════════════════════════════════════════════════════════════════════════════════════════════
console.log('\n— entregas —');

const miFoto = (n: string) => ({ ruta: `prework/${mariana}/${n}` });

await prueba('una entrega incompleta se rechaza con el mismo mensaje que vería en el celular', async () => {
  await rechaza(() => ep.entregar.run({ token, misionId: misionRefri, contenido: { pasos: { p1: { fotos: [] } } } }, anonimo), 'Falta la foto');
  await rechaza(() => ep.entregar.run({ token, misionId: misionRefri, contenido: { pasos: { p1: { fotos: [miFoto('a.jpg')] }, p2: { texto: 'poco' } } } }, anonimo), 'Cuéntanos un poco más');
});

await prueba('un archivo que no es de su carpeta se rechaza', async () => {
  const ajena = { pasos: { p1: { fotos: [{ ruta: 'prework/otra-persona/a.jpg' }] }, p2: { texto: 'uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince' } } };
  await rechaza(() => ep.entregar.run({ token, misionId: misionRefri, contenido: ajena }, anonimo), 'no es de esta persona');
  const trampa = { pasos: { p1: { fotos: [{ ruta: `prework/${mariana}/../otra/a.jpg` }] }, p2: ajena.pasos.p2 } };
  await rechaza(() => ep.entregar.run({ token, misionId: misionRefri, contenido: trampa }, anonimo), 'no es de esta persona');
});

const texto15 = 'nunca falta la leche porque mis hijos desayunan cereal todos los días antes de la escuela';
let entregaRefri = '';
await prueba('la entrega buena se guarda limpia, con los archivos aplanados, y la segunda vez dice que ya la entregó', async () => {
  const r: any = await ep.entregar.run({ token, misionId: misionRefri, contenido: { pasos: { p1: { fotos: [miFoto('refri1.jpg'), miFoto('refri2.jpg')], texto: '  arriba y la puerta ' }, p2: { texto: texto15 }, extra: { texto: 'basura' } } } }, anonimo);
  assert.equal(r.success, true);
  entregaRefri = r.id;
  const f = await una(`select contenido, archivos, estado, entregada_at, prework_estudio_id from prework_respuestas where id = $1`, [r.id]);
  assert.deepEqual(f.contenido, { pasos: { p1: { fotos: [miFoto('refri1.jpg'), miFoto('refri2.jpg')] }, p2: { texto: texto15 } } }, 'texto «no» en la plantilla del refri: la línea se descarta; «extra» no existe');
  assert.deepEqual(f.archivos, [{ ...miFoto('refri1.jpg'), pasoId: 'p1', tipo: 'foto' }, { ...miFoto('refri2.jpg'), pasoId: 'p1', tipo: 'foto' }]);
  assert.equal(f.estado, 'entregada');
  assert.ok(f.entregada_at);
  assert.equal(f.prework_estudio_id, estudio.id);
  await rechaza(() => ep.entregar.run({ token, misionId: misionRefri, contenido: { pasos: { p1: { fotos: [miFoto('x.jpg')] }, p2: { texto: texto15 } } } }, anonimo), 'Ya entregaste esta actividad.');
});

await prueba('una misión que todavía no se abre (día 2) o un borrador no se pueden entregar', async () => {
  const c = { pasos: { p1: { fotos: [miFoto('a.jpg')] }, p2: { elegidas: ['Súper'] }, p3: { audio: { ruta: `prework/${mariana}/voz.webm` } } } };
  await rechaza(() => ep.entregar.run({ token, misionId: misionDia2, contenido: c }, anonimo), 'Esta actividad no está disponible.');
  const borrador: any = (await ep.crear.run({ estudioId: estudio.id, mision: { ...refri, modoProgramacion: 'relativo_inicio', diaRelativo: 1 } }, equipo)).id;
  await rechaza(() => ep.entregar.run({ token, misionId: borrador, contenido: c }, anonimo), 'Esta actividad no está disponible.');
});

await prueba('un diario se entrega las veces que quiera; el participante ve cuántas lleva y sigue abierto', async () => {
  const c = { pasos: { p1: { fotos: [miFoto('cafe.jpg')] }, p2: { audio: { ruta: `prework/${mariana}/voz1.webm`, segundos: 33 } } } };
  await ep.entregar.run({ token, misionId: misionDiario, contenido: c }, anonimo);
  await transcribir.esperarTranscripciones();
  await ep.entregar.run({ token, misionId: misionDiario, contenido: { pasos: { p1: { fotos: [miFoto('cena.jpg')] }, p2: { audio: { ruta: `prework/${mariana}/voz2.webm` } } } } }, anonimo);
  await transcribir.esperarTranscripciones();
  const r: any = await ep.misionesP.run({ token }, anonimo);
  const d = r.misiones.find((m: any) => m.id === misionDiario)!;
  assert.equal(d.entregas, 2);
  assert.equal(d.disponible, true);
  assert.ok(d.ultimaEntregaAt);
  const refriP = r.misiones.find((m: any) => m.id === misionRefri)!;
  assert.equal(refriP.entregas, 1);
});

await prueba('la nota de voz se transcribe sola al entregar: por archivo y en el texto completo de la entrega', async () => {
  const f = await una(`select archivos, transcripcion, transcripcion_generada_at from prework_respuestas where mision_id = $1 order by entregada_at asc limit 1`, [misionDiario]);
  assert.equal(f.archivos[1].transcripcion, 'transcripción de voz1.webm');
  assert.equal(f.archivos[0].transcripcion, undefined, 'la foto no se transcribe');
  assert.ok(f.transcripcion.includes('Foto del momento: 1 foto') && f.transcripcion.includes('«transcripción de voz1.webm»'));
  assert.ok(f.transcripcion_generada_at);
});

await prueba('el equipo ve las entregas con los pasos de su misión, las ligas firmadas y los filtros por misión y persona', async () => {
  const r: any = await ep.respuestas.run({ estudioId: estudio.id }, equipo);
  assert.equal(r.respuestas.length, 3);
  const refriR = r.respuestas.find((x: any) => x.id === entregaRefri)!;
  assert.equal(refriR.misionTitulo, 'Tu refri por dentro');
  assert.equal(refriR.pasos.length, 2);
  assert.equal(refriR.participanteEmail, 'mariana@ejemplo.test');
  assert.equal(refriR.archivos.length, 2);
  assert.equal(refriR.archivos[0].url, `https://firmada.test/prework/${mariana}/refri1.jpg?token=abc`);
  assert.equal(refriR.archivos[0].pasoId, 'p1');
  const soloDiario: any = await ep.respuestas.run({ estudioId: estudio.id, misionId: misionDiario }, equipo);
  assert.equal(soloDiario.respuestas.length, 2);
  assert.equal(soloDiario.respuestas[0].archivos.find((a: any) => a.tipo === 'audio')!.transcripcion, 'transcripción de voz2.webm');
  const nadie: any = await ep.respuestas.run({ estudioId: estudio.id, participanteId: '00000000-0000-0000-0000-000000000009' }, equipo);
  assert.equal(nadie.respuestas.length, 0);
});

await prueba('el botón «Transcribir» rehace lo que falte y avisa cuando no hay nada que transcribir o no hay llave', async () => {
  await pg.query(`update prework_respuestas set archivos = (select jsonb_agg(a - 'transcripcion') from jsonb_array_elements(archivos) a), transcripcion = null where mision_id = $1`, [misionDiario]);
  const id = (await una(`select id from prework_respuestas where mision_id = $1 limit 1`, [misionDiario])).id;
  const r: any = await ep.transcribir.run({ respuestaId: id }, equipo);
  assert.equal(r.transcritos, 1);
  assert.ok(r.transcripcion.includes('transcripción de'));
  await rechaza(() => ep.transcribir.run({ respuestaId: entregaRefri }, equipo), 'no tiene nota de voz ni video');
  transcripcionActiva = false;
  await rechaza(() => ep.transcribir.run({ respuestaId: id }, equipo), 'falta la llave de OpenAI');
  transcripcionActiva = true;
});

await prueba('sin llave de OpenAI una entrega con voz se guarda igual y queda sin transcribir', async () => {
  transcripcionActiva = false;
  const r: any = await ep.entregar.run({ token, misionId: misionDiario, contenido: { pasos: { p1: { fotos: [miFoto('x.jpg')] }, p2: { audio: { ruta: `prework/${mariana}/voz3.webm` } } } } }, anonimo);
  await transcribir.esperarTranscripciones();
  transcripcionActiva = true;
  const f = await una(`select archivos, transcripcion from prework_respuestas where id = $1`, [r.id]);
  assert.equal(f.archivos[1].transcripcion, undefined);
  assert.equal(f.transcripcion, null);
});


// ── Lo que no se puede leer: grabaciones sin voz, fotos casi negras y el análisis honesto (transcribir.ts, fotos.ts, analisis.ts, analizarPrework*) ──
console.log('\n— sin voz, foto oscura y análisis con IA —');
const panel = await import('../../src/lib/prework/panel');
const fotos = await import('../../src/serverUtils/prework/fotos');
const analisis = await import('../../src/serverUtils/prework/analisis');
const sharp = (await import('sharp')).default;
(await import('../../src/serverUtils/guias/acceso')).reiniciarCuota();
ep.analizarR = (await import('../../src/api/analizarPreworkRespuesta')).default;
ep.analizarE = (await import('../../src/api/analizarPreworkEstudio')).default;
let entregaSilencio = '';

await prueba('transcripcionDudosa: lo que el transcriptor inventa con silencio se toma como «sin voz»; una frase de verdad no', () => {
  const { transcripcionDudosa } = transcribir;
  for (const t of ['', '   ', 'Он былем.', 'Gracias por ver el video', 'Subtítulos realizados por la comunidad de Amara.org', 'Thank you for watching!', 'sí sí sí sí sí sí sí', '...']) {
    assert.equal(transcripcionDudosa(t), true, `«${t}»`);
  }
  assert.equal(transcripcionDudosa('hola', 20), true, 'una palabra para 20 segundos');
  assert.equal(transcripcionDudosa('hola', 3), false, 'una palabra para 3 segundos puede ser real');
  assert.equal(transcripcionDudosa('Hoy desayuné huevos con jamón y café, como siempre a las siete.', 12), false);
  assert.equal(transcripcionDudosa('Gracias por ver cómo organizo mi refri: arriba van los lácteos, abajo las verduras y en la puerta las salsas que compramos en el súper.'), false, 'la frase inventada solo cuenta en textos cortos');
  assert.equal(transcripcionDudosa('Pues mira, yo creo que no, no, no, la verdad no.'), false, 'repetir una palabra dentro de una frase real no es ruido');
});

await prueba('una grabación sin voz: el transcriptor «oye» «Он былем.», queda marcada sinVoz, sin transcripción, y el texto de la entrega y el equipo lo ven', async () => {
  transcribir.depsTranscribir.transcribir = async () => 'Он былем.';
  const r: any = await ep.entregar.run({ token, misionId: misionDiario, contenido: { pasos: { p1: { fotos: [{ ...miFoto('negra.jpg'), aviso: 'oscura' }] }, p2: { audio: { ruta: `prework/${mariana}/silencio.webm`, segundos: 25 } } } } }, anonimo);
  await transcribir.esperarTranscripciones();
  transcribir.depsTranscribir.transcribir = async (_a, nombre) => `transcripción de ${nombre}`;
  entregaSilencio = r.id;
  const f = await una(`select archivos, transcripcion from prework_respuestas where id = $1`, [r.id]);
  assert.equal(f.archivos[0].aviso, 'oscura', 'el aviso de la foto viaja con el archivo');
  assert.equal(f.archivos[1].sinVoz, true);
  assert.equal(f.archivos[1].transcripcion, undefined, 'lo inventado no se guarda');
  assert.ok(f.transcripcion.includes('(nota de voz sin sonido: no se escuchó nada)') && f.transcripcion.includes('muy oscura'), f.transcripcion);
  const b: any = await ep.transcribir.run({ respuestaId: r.id }, equipo);
  assert.equal(b.transcritos, 0);
  assert.equal(b.sinVoz, 0, 'el botón no la reintenta: ya está marcada');
  await pg.query(`update prework_respuestas set archivos = (select jsonb_agg(a - 'sinVoz') from jsonb_array_elements(archivos) a), transcripcion = null where id = $1`, [r.id]);
  transcribir.depsTranscribir.transcribir = async () => 'Gracias por ver';
  const b2: any = await ep.transcribir.run({ respuestaId: r.id }, equipo);
  transcribir.depsTranscribir.transcribir = async (_a, nombre) => `transcripción de ${nombre}`;
  assert.equal(b2.sinVoz, 1, 'el botón cuenta la grabación sin voz para que la pantalla lo diga');
  assert.equal(b2.transcritos, 0);
  const vista: any = await ep.respuestas.run({ estudioId: estudio.id, misionId: misionDiario }, equipo);
  const e = vista.respuestas.find((x: any) => x.id === r.id)!;
  assert.equal(e.archivos.find((a: any) => a.tipo === 'audio').sinVoz, true);
  assert.equal(e.archivos.find((a: any) => a.tipo === 'foto').aviso, 'oscura');
  assert.equal(panel.faltaTranscribir({ ...e, archivos: e.archivos }), false, 'una grabación sin voz no pide «Transcribir»');
});

await prueba('revisarFoto: una foto casi negra avisa «oscura», una normal o una de noche con algo de luz no, y un archivo que no es imagen no detiene nada', async () => {
  const lisa = (r: number, g: number, b: number, w = 40, h = 30) => sharp({ create: { width: w, height: h, channels: 3, background: { r, g, b } } }).jpeg().toBuffer();
  assert.equal(await fotos.revisarFoto(await lisa(4, 4, 6)), 'oscura');
  assert.equal(await fotos.revisarFoto(await lisa(128, 128, 128)), undefined);
  assert.equal(await fotos.revisarFoto(await lisa(40, 38, 45)), undefined, 'una foto de noche con algo de luz se deja pasar');
  const brillo = await fotos.brilloDeImagen(await lisa(128, 128, 128));
  assert.ok(brillo !== null && brillo > 120 && brillo < 136, `brillo ${brillo}`);
  assert.equal(await fotos.brilloDeImagen(Buffer.from('esto no es una imagen')), null);
  assert.equal(await fotos.revisarFoto(Buffer.from('esto no es una imagen')), undefined);
  const chica = await fotos.fotoParaIA(await lisa(200, 100, 50, 3000, 2000));
  assert.ok(chica && chica.brillo !== null && chica.brillo > 100);
  const meta = await sharp(Buffer.from(chica!.base64, 'base64')).metadata();
  assert.equal(meta.width, 1024, 'la IA recibe una copia de lado mayor 1024');
  assert.equal(meta.format, 'jpeg');
  assert.equal(await fotos.fotoParaIA(Buffer.from('x')), null);
});

let capturado: { usuario: any[]; sistema: string } | null = null;
let respuestaIA: any = {};
analisis.depsAnalisis.llamar = async ({ usuario, sistema, esquema }) => { capturado = { usuario, sistema }; return esquema.parse(respuestaIA); };
analisis.depsAnalisis.leerFoto = async (ruta) => (ruta.includes('negra') ? { base64: 'AAAA', brillo: 6 } : { base64: 'BBBB', brillo: 118 });

await prueba('analizar una entrega: la IA recibe las fotos como imagen, el texto paso por paso y la referencia; el resultado se guarda y el estado no cambia', async () => {
  respuestaIA = { resumen: 'Mandó dos fotos de su refri abierto: leche, huevos y salsas en la puerta.', porPaso: [{ paso: 'Fotos de tu refri abierto', loQueHay: 'dos fotos con luz: lácteos arriba, salsas en la puerta' }], sinLeer: [], tagsSugeridos: ['refri lleno'] };
  const antes = (await una(`select estado from prework_respuestas where id = $1`, [entregaRefri])).estado;
  const r: any = await ep.analizarR.run({ respuestaId: entregaRefri }, equipo);
  assert.equal(r.resumen, respuestaIA.resumen);
  assert.deepEqual(r.tagsSugeridos, ['refri lleno']);
  assert.deepEqual(r.sinLeer, []);
  const u = capturado!.usuario;
  assert.equal(u.filter((b) => b.type === 'image').length, 2, 'las dos fotos del refri van como imagen');
  assert.equal(u.find((b) => b.type === 'image').source.media_type, 'image/jpeg');
  const texto = u.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  assert.ok(texto.includes('Mariana') && texto.includes('Tu refri por dentro') && texto.includes('Foto 1 del paso «Fotos de tu refri abierto»') && texto.includes('va adjunta a continuación'), texto);
  assert.ok(texto.includes('Paso 2 «¿Qué es lo que nunca falta en tu refri y por qué?» (texto): «'), 'el texto de la persona va entre comillas');
  assert.ok(capturado!.sistema.includes('Solo lo que está en la evidencia') && capturado!.sistema.includes('No inventes rasgos de la persona'));
  assert.ok(u[u.length - 1].text.includes('"resumen"'), 'el pedido con el formato va al final');
  const f = await una(`select analisis_ai, estado from prework_respuestas where id = $1`, [entregaRefri]);
  assert.equal(f.analisis_ai.resumen, respuestaIA.resumen);
  assert.ok(f.analisis_ai.generadoAt && f.analisis_ai.modelo);
  assert.equal(f.estado, antes, 'la IA no marca «revisada»: revisar es del equipo');
  const vista: any = await ep.respuestas.run({ estudioId: estudio.id }, equipo);
  assert.equal(vista.respuestas.find((x: any) => x.id === entregaRefri).analisisAi.resumen, respuestaIA.resumen);
  await rechaza(() => ep.analizarR.run({ respuestaId: '00000000-0000-0000-0000-000000000000' }, equipo), 'Respuesta no encontrada');
});

await prueba('una entrega con la foto casi negra y la nota sin sonido no se manda a la IA: el análisis dice en claro que no hay nada que leer', async () => {
  capturado = null;
  const r: any = await ep.analizarR.run({ respuestaId: entregaSilencio }, equipo);
  assert.equal(capturado, null, 'no se llamó a la IA');
  assert.ok(r.resumen.includes('no hay nada que leer'), r.resumen);
  assert.equal(r.sinLeer.length, 2, r.sinLeer.join(' | '));
  assert.ok(r.sinLeer[0].includes('Foto 1 del paso «Foto del momento» de Mariana') && r.sinLeer[0].includes('casi negra'));
  assert.ok(r.sinLeer[1].startsWith('Nota de voz del paso') && r.sinLeer[1].includes('sin sonido'));
  assert.deepEqual(r.porPaso, []);
  assert.deepEqual(r.tagsSugeridos, []);
  assert.equal((await una(`select analisis_ai from prework_respuestas where id = $1`, [entregaSilencio])).analisis_ai.sinLeer.length, 2);
});

await prueba('analizar el estudio: todas las entregas en una lectura en streaming, lo ilegible en claro aunque la IA lo omita, y el tope de 40 fotos', async () => {
  respuestaIA = { resumenGeneral: 'Cinco entregas de una persona: el refri y tres momentos de consumo.', porMision: [{ mision: 'Tu refri por dentro', loQueSeVe: 'dos fotos con luz' }], porPersona: [{ persona: 'Mariana', loQueDice: 'manda fotos y una nota' }], temas: [], sinLeer: [], alertas: [] };
  const avances: any[] = [];
  const r: any = await ep.analizarE.run({ estudioId: estudio.id }, equipo, (c: any) => avances.push(c));
  assert.equal(r.resumenGeneral, respuestaIA.resumenGeneral);
  assert.ok(r.sinLeer.some((s: string) => s.includes('casi negra')) && r.sinLeer.some((s: string) => s.includes('sin sonido')), 'lo que el servidor sabe que no se leyó va aunque la IA no lo diga: ' + r.sinLeer.join(' | '));
  const u = capturado!.usuario;
  assert.ok(u[0].text.includes('ESTUDIO «Prework desayunos»') && u[0].text.includes(' de 1 persona,'), u[0].text);
  assert.ok(u.some((b) => b.type === 'text' && b.text.includes('ENTREGA 1 de ')));
  assert.ok(u.filter((b) => b.type === 'image').length >= 3);
  assert.ok(u.filter((b) => b.type === 'text').some((b) => b.text.includes('SIN SONIDO')));
  assert.ok(u[u.length - 1].text.includes('"resumenGeneral"'));
  assert.ok(avances.length >= 1, 'hubo latido en el streaming');
  const muchas = { pasos: { p1: { fotos: Array.from({ length: 45 }, (_, i) => ({ ruta: `prework/x/f${i}.jpg` })) } } };
  await analisis.analizarEstudio({ estudioNombre: 'E', proyectoNombre: 'P', entregas: [{ mision: { ...refri, pasos: [refri.pasos[0]] }, contenido: muchas, archivos: [], participanteNombre: 'Ana' }] });
  assert.equal(capturado!.usuario.filter((b) => b.type === 'image').length, 40);
  assert.equal(capturado!.usuario.filter((b) => b.type === 'text').map((b) => b.text).join('\n').split('no va adjunta').length - 1, 5);
  await rechaza(() => analisis.analizarEstudio({ estudioNombre: 'E', proyectoNombre: 'P', entregas: [{ mision: momento, contenido: { pasos: { p1: { fotos: [{ ruta: 'prework/x/negra.jpg', aviso: 'oscura' }] }, p2: { audio: { ruta: 'prework/x/s.webm' } } } }, archivos: [{ ruta: 'prework/x/s.webm', pasoId: 'p2', tipo: 'audio', sinVoz: true }], participanteNombre: 'Ana' }] }), 'No hay nada que leer todavía');
  await rechaza(() => ep.analizarE.run({ estudioId: estudioApagado.id }, equipo), 'No hay entregas todavía');
  await rechaza(() => ep.analizarE.run({ estudioId: '00000000-0000-0000-0000-000000000000' }, equipo), 'Estudio no encontrado');
});

await prueba('unirSinLeer: lo del servidor primero y sin repetidos aunque la IA lo escriba distinto', () => {
  assert.deepEqual(analisis.unirSinLeer(['Foto 1: salió negra'], ['foto 1: salió negra.', 'Nota de voz: sin sonido', ' ']), ['Foto 1: salió negra', 'Nota de voz: sin sonido']);
});

await prueba('el estatus de participación del panel cuenta lo abierto hoy y lo contestado', async () => {
  const r: any = await ep.status.run({ estudioId: estudio.id }, equipo);
  const m = r.participantes.find((p: any) => p.email === 'mariana@ejemplo.test')!;
  assert.equal(m.misionesAsignadas, 4, 'refri, diario, fija de ayer y el ranking publicado; la de día 2 no');
  assert.equal(m.misionesCompletadas, 2, 'refri y diario');
  assert.ok(m.ultimaActividad);
});

await prueba('un correo con la liga general nunca lleva el código de nadie ni una liga personal', () => {
  for (const c of enviados) {
    assert.ok(!c.html.includes('/prework/login?') && !c.html.includes('token='), 'sin ligas personales');
    if (c.asunto.startsWith('Te invitamos')) assert.ok(!['482913', '111222', '333444', '555666'].some((x) => c.html.includes(x)), 'la invitación no trae código');
  }
  const inv = correo.correoDeInvitacion({ nombre: 'Ana', estudioNombre: 'E', proyectoNombre: 'P', url: 'https://sharpli.mx/prework' });
  assert.ok(inv.html.includes('>Entrar<') && inv.html.includes('sharpli.mx/prework'));
  const aviso = correo.correoDeAviso({ tipo: 'te_falta', nombre: 'Ana', estudioNombre: 'E', pendientes: ['Tu refri'], abreHoy: [], url: 'https://sharpli.mx/prework' });
  assert.ok(aviso.asunto.includes('Te falta una actividad') && aviso.html.includes('Tu refri'));
});

// ── Armar con IA: de los insumos a las misiones (src/serverUtils/prework/{ia,insumos}.ts, getPreworkInsumos, savePreworkInsumos, generatePreworkPlan) ──
const ia = await import('../../src/serverUtils/prework/ia');
const { EntradaMisionZ: EntradaZ, revisarEntrada: revisarE } = await import('../../src/serverUtils/prework/misiones');
const { reiniciarCuota } = await import('../../src/serverUtils/guias/acceso');
ep.plan = (await import('../../src/api/generatePreworkPlan')).default;
ep.insumos = (await import('../../src/api/getPreworkInsumos')).default;
ep.guardarInsumos = (await import('../../src/api/savePreworkInsumos')).default;

const BRIEF = 'Queremos entender cómo las familias de la Ciudad de México deciden qué cereal comprar para el desayuno entre semana, qué pesa más (el precio, lo que piden los hijos, lo que creen que es sano) y cómo se ve el desayuno real en su casa. Sesiones de grupo con mamás y papás de 30 a 45 años.';

await prueba('armar con IA: el pedido lleva los días, la nota, el proyecto, el formato con los 7 tipos y las 12 plantillas, y manda leer los insumos de arriba; el system prompt es la referencia del prework', () => {
  const p = ia.promptPlan({ dias: 3, nota: 'queremos ver el refri y el desayuno', proyecto: 'Cereal · estudio: Prework desayunos' });
  assert.ok(p.startsWith('Arma el plan de prework de 3 días a partir de los insumos de arriba'));
  assert.ok(p.includes('Nota del equipo') && p.includes('queremos ver el refri y el desayuno'));
  assert.ok(p.includes('Proyecto: Cereal · estudio: Prework desayunos'));
  for (const t of tipos.TIPOS_DE_PASO) assert.ok(p.includes(`"tipo": "${t}"`), `falta el tipo ${t} en el formato`);
  for (const pl of PLANTILLAS) assert.ok(p.includes(JSON.stringify(pl.mision.titulo)), `falta la plantilla ${pl.nombre}`);
  assert.ok(p.includes('"diario":true'), 'el diario de consumo va marcado como diario en los ejemplos');
  assert.ok(p.includes('"estimuloTexto"'), 'la reacción a un concepto lleva su estímulo de texto');
  assert.ok(ia.promptPlan({ dias: 1, proyecto: '' }).includes('plan de prework de 1 día a partir'));
  assert.ok(ia.promptPlan({ dias: 1, proyecto: '' }).includes('Proyecto: sin nombre'));
  assert.ok(!ia.promptPlan({ dias: 3, proyecto: 'X' }).includes('Nota del equipo'));
  assert.ok(ia.promptPlan({ dias: 40, proyecto: 'X' }).includes(`plan de prework de ${ia.MAX_DIAS} días`), 'los días se acotan');
  const sys = ia.systemPromptPrework();
  assert.ok(sys.startsWith('# El prework de Sapience'));
  for (const frase of ['## Modo Hub', 'Palabras de consumidor', 'La foto va casi siempre primero', 'Dos misiones por día', 'La marca del cliente no se nombra', 'no inventes otros']) assert.ok(sys.includes(frase), frase);
});

await prueba('armar con IA: lo que contesta la IA se vuelve misiones válidas del catálogo (ids, topes, opciones sin repetir, días acotados, 8 pasos) y lo inservible se descarta sin tronar', () => {
  const plan = ia.PlanIAZ.parse({
    supuestos: ['  Se asume cereal de caja  ', ''],
    misiones: [
      { dia: 1, titulo: '  Tu desayuno   de hoy ', instruccion: 'Antes de empezar a comer, tómale una foto.\n\n\nDonde se vea dónde estás.', pasos: [
        { tipo: 'Fotos', titulo: 'Foto de tu desayuno', fotos: 25, pistaTexto: '¿Dónde estás?' },
        { tipo: 'nota de voz', titulo: '¿Cómo fue hoy?', segundos: 5 },
        { tipo: 'opciones', titulo: '¿Con quién?', opciones: ['Sola', 'sola', 'Con mis hijos', ' ', 'Con toda la familia'], otro: true },
        { tipo: 'ranking', titulo: 'Ordena', opciones: ['A', 'B', 'C'], cuantas: 9 },
        { tipo: 'telepatía', titulo: 'No existe' },
        { tipo: 'opciones', titulo: 'Una sola opción', opciones: ['Única'] },
        { tipo: 'escala', titulo: '', escala: 5 },
      ] },
      { dia: '2', titulo: 'Sin pasos válidos', pasos: [{ tipo: 'foto', titulo: '' }] },
      { dia: 9, titulo: 'Fuera de rango', diario: true, estimuloTexto: ' Un concepto\ncon dos líneas ', pasos: [{ tipo: 'escala', titulo: '¿Qué tanto?', escala: 6, porQue: false }] },
      { dia: 0, titulo: 'Día cero', pasos: Array.from({ length: 10 }, (_, i) => ({ tipo: 'texto', titulo: `Paso ${i + 1}`, largo: 'corto' })) },
    ],
  });
  const r = ia.normalizarPlan(plan, 3);
  assert.equal(r.descartadas, 1);
  assert.deepEqual(r.supuestos, ['Se asume cereal de caja']);
  assert.deepEqual(r.misiones.map((m: any) => [m.titulo, m.diaRelativo, m.estado, m.orden, m.modoProgramacion]),
    [['Tu desayuno de hoy', 1, 'borrador', 0, 'relativo_inicio'], ['Día cero', 1, 'borrador', 1, 'relativo_inicio'], ['Fuera de rango', 3, 'borrador', 0, 'relativo_inicio']]);
  const [desayuno, cero, fuera] = r.misiones as any[];
  assert.equal(desayuno.instruccion, 'Antes de empezar a comer, tómale una foto.\n\nDonde se vea dónde estás.');
  assert.deepEqual(desayuno.pasos.map((p: any) => [p.id, p.tipo]), [['p1', 'foto'], ['p2', 'voz'], ['p3', 'opciones'], ['p4', 'ordenar']]);
  assert.deepEqual(desayuno.pasos[0].config, { max: 10, texto: 'opcional', pistaTexto: '¿Dónde estás?' });
  assert.equal(desayuno.pasos[1].config.maxSegundos, 15);
  assert.deepEqual(desayuno.pasos[2].config, { opciones: ['Sola', 'Con mis hijos', 'Con toda la familia'], varias: false, otro: true });
  assert.deepEqual(desayuno.pasos[3].config, { opciones: ['A', 'B', 'C'], cuantas: 3 });
  assert.equal(cero.pasos.length, 8);
  assert.equal(cero.pasos[7].id, 'p8');
  assert.equal(fuera.permiteVarias, true);
  assert.deepEqual(fuera.estimulo, { tipo: 'texto', texto: 'Un concepto\ncon dos líneas' });
  assert.deepEqual(fuera.pasos[0].config, { max: 5, porQue: false });
  for (const m of r.misiones) { assert.ok(EntradaZ.safeParse(m).success); assert.equal(revisarE(m), null); }
  assert.equal(ia.normalizarPlan({ supuestos: [], misiones: [] }, 3).misiones.length, 0);
  assert.equal(ia.tipoDePaso('Nota de voz'), 'voz');
  assert.equal(ia.tipoDePaso('VIDEO'), 'video');
  assert.equal(ia.tipoDePaso('encuesta'), null);
});

// Un Excel real (exceljs) y un Word mínimo (jszip): lo que se sube de verdad, leído a texto por el mismo lector de los Filtros.
async function excelDePrueba(): Promise<Buffer> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Muestra');
  ws.addRow(['Ciudad', 'Personas']);
  ws.addRow(['Ciudad de México', 8]);
  ws.addRow(['Guadalajara', 4]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
async function wordDePrueba(parrafos: string[]): Promise<Buffer> {
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${parrafos.map((t) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`);
  return zip.generateAsync({ type: 'nodebuffer' });
}
const b64 = (b: Buffer) => b.toString('base64');
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

await prueba('armar con IA: los insumos se guardan por estudio (notas, un Excel y un Word leídos a texto, una reunión de Notetaker del proyecto), al navegador van sin el texto de los archivos, quitar un archivo lo saca, y otro formato, un archivo roto o un estudio inexistente se rechazan en claro', async () => {
  let r: any = await ep.insumos.run({ estudioId: estudio.id }, equipo);
  assert.deepEqual(r, { insumos: { archivos: [], reuniones: [] }, reuniones: [] });
  r = await ep.guardarInsumos.run({ estudioId: estudio.id, notas: BRIEF }, equipo);
  assert.equal(r.insumos.notas, BRIEF);
  r = await ep.guardarInsumos.run({ estudioId: estudio.id, archivo: { nombre: 'muestra.xlsx', mime: XLSX_MIME, base64: b64(await excelDePrueba()) } }, equipo);
  assert.deepEqual(r.insumos.archivos.map((a: any) => [a.nombre, a.tipo, a.caracteres > 20, a.texto, a.ruta]), [['muestra.xlsx', 'xlsx', true, undefined, undefined]], 'al navegador va sin texto ni ruta');
  r = await ep.guardarInsumos.run({ estudioId: estudio.id, archivo: { nombre: 'brief.docx', mime: '', base64: b64(await wordDePrueba(['Brief del cereal: familias de la Ciudad de México.', 'Queremos ver el desayuno real.'])) } }, equipo);
  assert.deepEqual(r.insumos.archivos.map((a: any) => [a.nombre, a.tipo]), [['muestra.xlsx', 'xlsx'], ['brief.docx', 'docx']]);
  assert.equal(r.insumos.notas, BRIEF, 'subir un archivo no borra las notas');
  const fila = await una(`select insumos, updated_by from prework_insumos where prework_estudio_id = $1`, [estudio.id]);
  assert.equal(fila.updated_by, 'equipo@ejemplo.test');
  assert.ok(fila.insumos.archivos[0].texto.includes('Guadalajara'), 'el texto del Excel queda en la base');
  assert.equal(fila.insumos.archivos[1].texto, 'Brief del cereal: familias de la Ciudad de México.\nQueremos ver el desayuno real.', 'el Word queda en texto, un párrafo por renglón');
  // Las reuniones de Notetaker con transcripción del proyecto se ofrecen; las de otro proyecto o sin transcripción, no.
  const junta = await una(`insert into meeting_recordings (subject, meeting_type, meeting_start, transcript, project_id) values ('Kick-off cereal', 'Kick off con cliente', '2026-12-01T16:00:00Z', 'Cliente: lo que más nos importa es el desayuno entre semana, no el fin de semana.', $1) returning id`, [proyecto.id]);
  await una(`insert into meeting_recordings (subject, project_id) values ('Sin transcripción', $1) returning id`, [proyecto.id]);
  await una(`insert into meeting_recordings (subject, transcript, project_id) values ('De otro proyecto', 'x', $1) returning id`, [otroProyecto.id]);
  r = await ep.insumos.run({ estudioId: estudio.id }, equipo);
  assert.deepEqual(r.reuniones.map((x: any) => [x.titulo, x.tipo, x.fecha]), [['Kick-off cereal', 'Kick off con cliente', '2026-12-01T16:00:00.000Z']]);
  r = await ep.guardarInsumos.run({ estudioId: estudio.id, reuniones: [{ id: junta.id, titulo: 'Kick-off cereal', fecha: '2026-12-01T16:00:00.000Z' }] }, equipo);
  assert.deepEqual(r.insumos.reuniones, [{ id: junta.id, titulo: 'Kick-off cereal', fecha: '2026-12-01T16:00:00.000Z' }]);
  // Quitar un archivo.
  r = await ep.guardarInsumos.run({ estudioId: estudio.id, quitarArchivo: r.insumos.archivos[0].id }, equipo);
  assert.deepEqual(r.insumos.archivos.map((a: any) => a.nombre), ['brief.docx']);
  assert.equal(r.insumos.reuniones.length, 1);
  // Rechazos en claro, sin dejar nada a medias.
  await rechaza(() => ep.guardarInsumos.run({ estudioId: estudio.id, archivo: { nombre: 'brief.rtf', mime: '', base64: b64(Buffer.from('x')) } }, equipo), 'Sube un PDF');
  await rechaza(() => ep.guardarInsumos.run({ estudioId: estudio.id, archivo: { nombre: 'roto.docx', mime: '', base64: b64(Buffer.from('esto no es un Word')) } }, equipo), 'No se pudo leer');
  const vacio = b64(await wordDePrueba([]));
  await rechaza(() => ep.guardarInsumos.run({ estudioId: estudio.id, archivo: { nombre: 'vacio.docx', mime: '', base64: vacio } }, equipo), 'no tiene texto');
  await rechaza(() => ep.guardarInsumos.run({ estudioId: '00000000-0000-0000-0000-000000000000', notas: 'x' }, equipo), 'Estudio no encontrado');
  await rechaza(() => ep.insumos.run({ estudioId: '00000000-0000-0000-0000-000000000000' }, equipo), 'Estudio no encontrado');
  const despues: any = await ep.insumos.run({ estudioId: estudio.id }, equipo);
  assert.deepEqual(despues.insumos.archivos.map((a: any) => a.nombre), ['brief.docx'], 'los rechazos no tocaron lo guardado');
  // Si falta la tabla (no se corrió add-prework-v3.ts), lo dice en claro.
  await pg.exec('drop table prework_insumos');
  await rechaza(() => ep.insumos.run({ estudioId: estudio.id }, equipo), 'add-prework-v3');
  await rechaza(() => ep.guardarInsumos.run({ estudioId: estudio.id, notas: 'x' }, equipo), 'add-prework-v3');
  for (const sql of SQL_PREWORK_V3) await pg.exec(sql);
for (const sql of SQL_PREWORK_V4) await pg.exec(sql);
for (const sql of SQL_PREWORK_V5) await pg.exec(sql);
  await ep.guardarInsumos.run({ estudioId: estudio.id, notas: BRIEF }, equipo);
  await ep.guardarInsumos.run({ estudioId: estudio.id, archivo: { nombre: 'brief.docx', mime: '', base64: b64(await wordDePrueba(['Brief del cereal: familias de la Ciudad de México.'])) } }, equipo);
  await ep.guardarInsumos.run({ estudioId: estudio.id, reuniones: [{ id: junta.id, titulo: 'Kick-off cereal' }] }, equipo);
});

await prueba('armar con IA: el endpoint manda a la IA los insumos guardados (notas, el texto del Word, la transcripción del kick-off) en caché y el pedido al final con los días, la nota y el proyecto; avisa el avance; devuelve misiones listas y createPreworkMision las acepta tal cual; sin insumos, sin misiones válidas o sin estudio se niega', async () => {
  reiniciarCuota();
  let recibido: { usuario: any[] } | null = null;
  const llamarReal = ia.depsIA.llamar;
  ia.depsIA.llamar = async (opts: any) => {
    recibido = opts;
    return ia.PlanIAZ.parse({ supuestos: ['Se asumió cereal de caja'], misiones: [
      { dia: 1, titulo: 'Preséntanos tu casa', instruccion: 'Cuéntanos quién vive contigo.', pasos: [{ tipo: 'voz', titulo: '¿Quién vive contigo?', segundos: 120 }] },
      { dia: 1, titulo: 'Tu alacena', instruccion: 'Ábrela tal como está.', pasos: [{ tipo: 'foto', titulo: 'Fotos de tu alacena', fotos: 3, textoConFoto: 'obligatorio', pistaTexto: '¿Qué nunca falta?' }] },
      { dia: 2, titulo: 'Tu desayuno de hoy', instruccion: 'Antes de comer, una foto.', pasos: [{ tipo: 'foto', titulo: 'Foto', fotos: 2 }, { tipo: 'opciones', titulo: '¿Cómo fue?', opciones: ['Con calma', 'A las carreras'], otro: true }] },
      { dia: 3, titulo: 'Ordena estos cereales', pasos: [{ tipo: 'ordenar', titulo: 'Del que más al que menos', opciones: ['Avena', 'Granola', 'Hojuelas'] }] },
    ] });
  };
  try {
    const avances: any[] = [];
    const r: any = await ep.plan.run({ estudioId: estudio.id, dias: 3, nota: 'Nada de marcas' }, equipo, (c: any) => avances.push(c));
    const bloques = recibido!.usuario;
    assert.equal(bloques.length, 2, 'los insumos en un bloque (sin PDF ni imágenes) y el pedido en otro');
    assert.ok(bloques[0].text.startsWith('INSUMOS DEL ESTUDIO') && bloques[0].cache_control, 'los insumos van primero y en caché');
    assert.ok(bloques[0].text.includes(BRIEF), 'las notas');
    assert.ok(bloques[0].text.includes('ARCHIVO «brief.docx» (Word):\nBrief del cereal'), 'el texto del Word');
    assert.ok(bloques[0].text.includes('TRANSCRIPCIÓN DE LA REUNIÓN «Kick-off cereal» (2026-12-01):\nCliente: lo que más nos importa'), 'la transcripción del kick-off');
    assert.ok(bloques[1].text.startsWith('Arma el plan de prework de 3 días'), 'el pedido va al final');
    assert.ok(bloques[1].text.includes('Nada de marcas'));
    assert.ok(bloques[1].text.includes('estudio: Prework desayunos'), 'el nombre del estudio va en el pedido');
    assert.equal(r.misiones.length, 4);
    assert.equal(r.descartadas, 0);
    assert.deepEqual(r.supuestos, ['Se asumió cereal de caja']);
    assert.ok(avances.some((a) => String(a?.paso ?? '').includes('Leyendo los insumos')), 'avisa el avance por el stream');
    for (const m of r.misiones) assert.equal(m.estado, 'borrador');
    // Se crean tal cual y aparecen en el plan por día.
    const ids: string[] = [];
    for (const m of r.misiones) ids.push((await ep.crear.run({ estudioId: estudio.id, mision: m }, equipo)).id);
    const lista: any = await ep.misionesE.run({ estudioId: estudio.id }, equipo);
    const creadas = lista.misiones.filter((m: any) => ids.includes(m.id));
    assert.deepEqual(creadas.map((m: any) => [m.titulo, m.dia, m.estado]).sort(),
      [['Ordena estos cereales', 3, 'borrador'], ['Preséntanos tu casa', 1, 'borrador'], ['Tu alacena', 1, 'borrador'], ['Tu desayuno de hoy', 2, 'borrador']]);
    assert.deepEqual(creadas.find((m: any) => m.titulo === 'Tu alacena').pasos[0].config, { max: 3, texto: 'obligatorio', pistaTexto: '¿Qué nunca falta?' });
    // Sin misiones válidas, error en claro (no media propuesta).
    ia.depsIA.llamar = async () => ({ supuestos: [], misiones: [{ dia: 1, titulo: 'Nada', pasos: [{ tipo: 'nada', titulo: 'x' }] }] }) as any;
    await rechaza(() => ep.plan.run({ estudioId: estudio.id, dias: 3 }, equipo), 'no devolvió misiones válidas');
    // Sin nada que leer no se llama a la IA.
    let llamadas = 0;
    ia.depsIA.llamar = async () => { llamadas++; throw new Error('no debía llamarse'); };
    await rechaza(() => ep.plan.run({ estudioId: estudioApagado.id, dias: 3 }, equipo), 'Agrega algo que leer');
    assert.equal(llamadas, 0);
    await rechaza(() => ep.plan.run({ estudioId: '00000000-0000-0000-0000-000000000000' }, equipo), 'Estudio no encontrado');
    await assert.rejects(() => ep.plan.run({ estudioId: estudio.id, dias: 12 }, equipo));
  } finally {
    ia.depsIA.llamar = llamarReal;
  }
});

await prueba('armar con IA: la propuesta se agrupa por día (con el índice de cada misión) y se resume en una línea', () => {
  const voz = tipos.pasoNuevo('voz', 'p1');
  const foto = tipos.pasoNuevo('foto', 'p1');
  const ms = [
    { titulo: 'A', pasos: [voz], modoProgramacion: 'relativo_inicio', diaRelativo: 2 },
    { titulo: 'B', pasos: [foto, voz], modoProgramacion: 'relativo_inicio', diaRelativo: 1 },
    { titulo: 'C', pasos: [foto], modoProgramacion: 'relativo_inicio', diaRelativo: 2 },
  ];
  assert.deepEqual(panel.agruparPropuestaPorDia(ms).map((g) => [g.dia, g.misiones.map((m) => m.indice)]), [[1, [1]], [2, [0, 2]]]);
  const minutos = tipos.minutosDePasos([voz]) + tipos.minutosDePasos([foto, voz]) + tipos.minutosDePasos([foto]);
  assert.equal(panel.resumenDePropuesta(ms), `3 misiones en 2 días · unos ${minutos} min por persona en total`);
  assert.equal(panel.resumenDePropuesta([ms[0]]), `1 misión en 1 día · unos ${tipos.minutosDePasos([voz])} min por persona en total`);
  assert.equal(panel.resumenDePropuesta([]), 'Ninguna misión elegida');
});

// ═══ J. El panel en cinco secciones: Seguimiento (persona por día), Material (fotos y grabaciones con filtros) y la estrella ═══
console.log('\n— seguimiento, material y la estrella —');

await prueba('seguimiento: cada persona por día (entregó, una parte, pendiente, futuro, no ha entrado), quién va atrasada, quién está fuera, el orden y el resumen', () => {
  const HOY = '2026-12-16';
  const rel = (id: string, titulo: string, dia: number, estado: 'publicada' | 'borrador' | 'archivada' = 'publicada') => ({ id, titulo, dia, estado, modoProgramacion: 'relativo_inicio' as const, diaRelativo: dia });
  const misiones = [
    rel('m1', 'El refri', 1), rel('m2', 'El desayuno', 1), rel('m3', 'La compra', 2),
    { id: 'm4', titulo: 'Cierre', dia: 3, estado: 'publicada' as const, modoProgramacion: 'fecha_fija' as const, fechaLanzamiento: '2026-12-17' },
    rel('m5', 'Borrador', 1, 'borrador'), rel('m6', 'Vieja', 2, 'archivada'),
  ];
  const persona = (participanteId: string, nombre: string, extra: Partial<import('../../src/lib/prework/panel').ParticipanteSeguimiento> = {}) =>
    ({ participanteId, nombre, email: `${participanteId}@ejemplo.test`, incluido: true, estadoParticipacion: 'activo', ...extra });
  const participantes = [
    persona('eva', 'Eva', { fechaInicio: '2026-12-14', ultimaActividad: '2026-12-16T10:00:00Z', inspirador: true }),
    persona('dani', 'Dani', { incluido: false, fechaInicio: '2026-12-14' }),
    persona('carla', 'Carla'),
    persona('beto', 'Beto', { fechaInicio: HOY }),
    persona('ana', 'Ana', { fechaInicio: '2026-12-15' }),
  ];
  const entregas = [
    { participanteId: 'ana', misionId: 'm1' },
    { participanteId: 'eva', misionId: 'm1' }, { participanteId: 'eva', misionId: 'm2' }, { participanteId: 'eva', misionId: 'm3' },
    { participanteId: 'eva', misionId: 'm3' }, // diario: dos entregas de la misma misión cuentan una vez
    { participanteId: 'dani', misionId: 'm1' },
  ];
  const s = panel.armarSeguimiento(participantes, misiones, entregas, HOY);
  assert.deepEqual(s.dias, [1, 2, 3], 'solo los días con misiones publicadas');
  assert.deepEqual(s.filas.map((f) => f.nombre), ['Ana', 'Beto', 'Eva', 'Carla', 'Dani'], 'atrasadas, al día, sin entrar, fuera; alfabético dentro');

  const ana = s.filas[0];
  assert.equal(ana.situacion, 'atrasada');
  assert.deepEqual(ana.dias.map((d) => d.estado), ['parcial', 'pendiente', 'futuro']);
  assert.deepEqual(ana.dias[0].pendientes, [{ id: 'm2', titulo: 'El desayuno' }]);
  assert.equal(ana.dias[0].abreEl, '2026-12-15', 'el día 1 se le abrió ayer: por eso va atrasada');
  assert.equal(ana.dias[1].abreEl, HOY, 'el día 2 se abrió hoy: pendiente, pero no atrasa');
  assert.equal(ana.dias[2].abreEl, '2026-12-17');
  assert.equal(`${ana.entregadas}/${ana.abiertas}`, '1/3');

  const beto = s.filas[1];
  assert.equal(beto.situacion, 'al_dia', 'entró hoy y lo de hoy sigue abierto');
  assert.deepEqual(beto.dias.map((d) => d.estado), ['pendiente', 'futuro', 'futuro']);

  const eva = s.filas[2];
  assert.equal(eva.situacion, 'al_dia');
  assert.deepEqual(eva.dias.map((d) => d.estado), ['entrego', 'entrego', 'futuro']);
  assert.equal(`${eva.entregadas}/${eva.abiertas}`, '3/3');
  assert.equal(eva.inspirador, true);

  const carla = s.filas[3];
  assert.equal(carla.situacion, 'sin_entrar');
  assert.deepEqual(carla.dias.map((d) => d.estado), ['sin_entrar', 'sin_entrar', 'futuro'], 'la de fecha fija no depende de entrar');
  assert.equal(carla.dias[0].abreEl, undefined);

  const dani = s.filas[4];
  assert.equal(dani.situacion, 'fuera');
  assert.equal(dani.dias[0].estado, 'parcial', 'se ve, pero no cuenta');

  assert.deepEqual(s.resumen, { personas: 4, entraron: 3, alDia: 2, atrasadas: 1, sinEntrar: 1, fuera: 1 });
  assert.equal(panel.textoDeResumenSeguimiento(s.resumen), '2 al día · 1 atrasada · 1 sin entrar · 1 fuera');
  assert.equal(panel.textoDeResumenSeguimiento({ personas: 0, entraron: 0, alDia: 0, atrasadas: 0, sinEntrar: 0, fuera: 0 }), 'Todavía no hay nadie invitado');
  assert.equal(panel.textoDeResumenSeguimiento({ personas: 3, entraron: 3, alDia: 3, atrasadas: 0, sinEntrar: 0, fuera: 0 }), '3 al día');

  // Una misión de fecha fija ya abierta cuenta aunque la persona no haya entrado nunca: ahí sí va atrasada, no «sin entrar».
  const conFija = panel.armarSeguimiento([persona('carla', 'Carla')], [rel('m1', 'El refri', 1), { id: 'f', titulo: 'Fija', dia: 1, estado: 'publicada' as const, modoProgramacion: 'fecha_fija' as const, fechaLanzamiento: '2026-12-15' }], [], HOY);
  assert.equal(conFija.filas[0].dias[0].estado, 'pendiente');
  assert.equal(conFija.filas[0].situacion, 'atrasada');
  assert.deepEqual(panel.armarSeguimiento([], misiones, [], HOY).resumen.personas, 0);
  assert.deepEqual(panel.armarSeguimiento(participantes, [], [], HOY).dias, []);
});

await prueba('perfil: los valores de cada dimensión en orden alfabético y las opciones planas «dimension=valor» del filtro', () => {
  const perfiles = [
    { participanteId: 'a', genero: 'Mujer', nse: 'C+' }, { participanteId: 'b', genero: 'Hombre', nse: 'C+', region: 'CDMX' }, { participanteId: 'c' },
  ];
  assert.deepEqual(panel.valoresDePerfil(perfiles), { genero: ['Hombre', 'Mujer'], edad: [], nse: ['C+'], region: ['CDMX'] });
  assert.deepEqual(panel.opcionesDePerfil(perfiles).map((o) => o.clave), ['genero=Hombre', 'genero=Mujer', 'nse=C+', 'region=CDMX']);
  assert.deepEqual(panel.opcionesDePerfil(perfiles)[0], { clave: 'genero=Hombre', dimension: 'genero', label: 'Género', valor: 'Hombre' });
  assert.deepEqual(panel.opcionesDePerfil([]), []);
});

await prueba('material: todas las fotos y grabaciones de las entregas reales, con quién, misión, paso, día, línea, «oscura», «sin voz», de la más reciente a la más vieja', async () => {
  const r: any = await ep.respuestas.run({ estudioId: estudio.id }, equipo);
  const ms: any = await ep.misionesE.run({ estudioId: estudio.id }, equipo);
  const diaDe = (id: string) => ms.misiones.find((m: any) => m.id === id)?.dia;
  const fotos = panel.fotosDeEntregas(r.respuestas, diaDe);
  const delRefri = fotos.filter((f) => f.misionId === misionRefri);
  assert.equal(delRefri.length, 2, 'la entrega del refri trae dos fotos');
  const nombreMariana = (await una(`select nombre from prework_participantes where id = $1`, [mariana])).nombre;
  // La plantilla del refri no pide línea (texto: 'no'), así que la que mandó Mariana se descartó al entregar y aquí no hay línea.
  assert.deepEqual(delRefri.map((f) => [f.indice, f.total, f.linea, f.pasoTitulo, f.participanteNombre]), [[1, 2, undefined, 'Fotos de tu refri abierto', nombreMariana], [2, 2, undefined, 'Fotos de tu refri abierto', nombreMariana]]);
  // Con línea: viene recortada y es la misma para todas las fotos del paso; una foto sin archivo firmado queda sin url.
  const conLinea: any = {
    id: 'e-x', misionId: 'm-x', misionTitulo: 'Mi desayuno', pasos: [{ ...pasoNuevo('foto', 'p1'), titulo: 'Foto del plato', config: { max: 3, texto: 'opcional' } }],
    participanteId: 'px', participanteNombre: 'Ana', participanteEmail: 'ana@ejemplo.test',
    contenido: { pasos: { p1: { fotos: [{ ruta: 'prework/px/a.jpg' }, { ruta: 'prework/px/b.jpg', aviso: 'oscura' }], texto: '  huevos con salsa  ' } } },
    archivos: [{ pasoId: 'p1', tipo: 'foto', ruta: 'prework/px/a.jpg', url: 'https://firmada.test/a' }], estado: 'entregada', tags: [], entregadaAt: '2026-12-16T12:00:00Z',
  };
  const dos = panel.fotosDeEntregas([conLinea], () => 2);
  assert.deepEqual(dos.map((f) => [f.linea, f.oscura, f.url, f.dia, f.indice]), [['huevos con salsa', false, 'https://firmada.test/a', 2, 1], ['huevos con salsa', true, undefined, 2, 2]]);
  assert.equal(delRefri[0].dia, diaDe(misionRefri));
  assert.ok(delRefri[0].url?.startsWith('https://firmada.test/'), 'la liga firmada viene del archivo');
  assert.ok(delRefri.every((f) => f.entregaId === entregaRefri && f.clave === `${entregaRefri}:${f.ruta}`));
  assert.ok(fotos.some((f) => f.oscura), 'la foto casi negra de la prueba de arriba va marcada');
  for (let i = 1; i < fotos.length; i++) assert.ok((fotos[i - 1].entregadaAt ?? '') >= (fotos[i].entregadaAt ?? ''), 'más reciente primero');

  const grabaciones = panel.grabacionesDeEntregas(r.respuestas, diaDe);
  assert.ok(grabaciones.length >= 2);
  assert.ok(grabaciones.some((g) => g.sinVoz && !g.transcripcion), 'la nota sin sonido va marcada y sin transcripción');
  const conVoz = grabaciones.find((g) => g.transcripcion);
  assert.ok(conVoz && conVoz.tipo === 'audio' && conVoz.url && conVoz.pasoTitulo && conVoz.dia === diaDe(conVoz.misionId));

  assert.equal(panel.textoDeDuracion(25), '0:25');
  assert.equal(panel.textoDeDuracion(125.4), '2:05');
  assert.equal(panel.textoDeDuracion(0), '');
  assert.equal(panel.textoDeDuracion(undefined), '');

  const todas = panel.entregasConDia(r.respuestas, diaDe);
  assert.equal(todas.length, r.respuestas.length);
  assert.ok(todas.every((e) => typeof e.dia === 'number'));
});

await prueba('material: los filtros (misión, persona, día, perfil, solo inspiradores) y buscar una palabra sin acentos ni mayúsculas', async () => {
  const r: any = await ep.respuestas.run({ estudioId: estudio.id }, equipo);
  const ms: any = await ep.misionesE.run({ estudioId: estudio.id }, equipo);
  const diaDe = (id: string) => ms.misiones.find((m: any) => m.id === id)?.dia;
  const fotos = panel.fotosDeEntregas(r.respuestas, diaDe);
  const perfilDe = (id: string) => (id === mariana ? { participanteId: id, nse: 'C+', genero: 'Mujer' } : undefined);

  assert.equal(panel.filtrarMaterial(fotos, {}).length, fotos.length, 'sin filtro, todo');
  assert.ok(panel.filtrarMaterial(fotos, { misionId: misionRefri }).every((f) => f.misionId === misionRefri));
  assert.equal(panel.filtrarMaterial(fotos, { misionId: misionRefri }).length, 2);
  assert.equal(panel.filtrarMaterial(fotos, { participanteId: 'nadie' }).length, 0);
  assert.equal(panel.filtrarMaterial(fotos, { participanteId: mariana }).length, fotos.length);
  assert.equal(panel.filtrarMaterial(fotos, { dia: diaDe(misionRefri) }).length, fotos.filter((f) => f.dia === diaDe(misionRefri)).length);
  assert.equal(panel.filtrarMaterial(fotos, { dia: 99 }).length, 0);
  assert.equal(panel.filtrarMaterial(fotos, { perfil: 'nse=C+' }, perfilDe).length, fotos.length);
  assert.equal(panel.filtrarMaterial(fotos, { perfil: 'nse=D' }, perfilDe).length, 0);
  assert.equal(panel.filtrarMaterial(fotos, { perfil: 'genero=Mujer' }, () => undefined).length, 0, 'sin perfil conocido no pasa el filtro');
  assert.equal(panel.filtrarMaterial(fotos, { soloInspiradores: true }).length, 0);
  assert.equal(panel.filtrarMaterial(fotos, { soloInspiradores: true }, perfilDe, new Set([mariana])).length, fotos.length);
  assert.equal(panel.filtrarMaterial(fotos, { misionId: misionRefri, participanteId: mariana, dia: diaDe(misionRefri), perfil: 'nse=C+', soloInspiradores: true }, perfilDe, new Set([mariana])).length, 2, 'los filtros se suman');

  const grabaciones = panel.grabacionesDeEntregas(r.respuestas, diaDe);
  assert.equal(panel.buscarEnGrabaciones(grabaciones, '   ').length, grabaciones.length);
  const conVoz = grabaciones.filter((g) => g.transcripcion);
  assert.deepEqual(panel.buscarEnGrabaciones(grabaciones, 'TRANSCRIPCION').map((g) => g.clave).sort(), conVoz.map((g) => g.clave).sort(), 'sin acento ni mayúsculas');
  assert.equal(panel.buscarEnGrabaciones(grabaciones, 'mariana').length, grabaciones.filter((g) => g.participanteNombre.toLowerCase().includes('mariana')).length, 'también busca en el nombre');
  assert.equal(panel.buscarEnGrabaciones(grabaciones, 'palabra-que-nadie-dijo').length, 0);
});

await prueba('la estrella de inspirador: se pone y se quita por persona y estudio, el estatus la devuelve, y «nada que actualizar» se rechaza', async () => {
  const antes: any = await ep.status.run({ estudioId: estudio.id }, equipo);
  assert.equal(antes.participantes.find((p: any) => p.participanteId === mariana).inspirador, false, 'nadie empieza con estrella');
  await ep.asignacion.run({ estudioId: estudio.id, participanteId: mariana, inspirador: true }, equipo);
  const con: any = await ep.status.run({ estudioId: estudio.id }, equipo);
  assert.equal(con.participantes.find((p: any) => p.participanteId === mariana).inspirador, true);
  assert.equal((await una(`select inspirador from prework_asignaciones where prework_participante_id = $1 and prework_estudio_id = $2`, [mariana, estudio.id])).inspirador, true);
  await ep.asignacion.run({ estudioId: estudio.id, participanteId: mariana, inspirador: false }, equipo);
  const sin: any = await ep.status.run({ estudioId: estudio.id }, equipo);
  assert.equal(sin.participantes.find((p: any) => p.participanteId === mariana).inspirador, false);
  await rechaza(() => ep.asignacion.run({ estudioId: estudio.id, participanteId: mariana }, equipo), 'Nada que actualizar');
  await rechaza(() => ep.asignacion.run({ estudioId: estudio.id, participanteId: '00000000-0000-0000-0000-000000000000', inspirador: true }, equipo), 'Asignación no encontrada');
  await rechaza(() => ep.asignacion.run({ estudioId: estudio.id, participanteId: mariana, inspirador: true }, anonimo), 'Sesión requerida');
});

// ═══ H. Etapa 2 y 3: el análisis guardado, «Texto» por pregunta, la búsqueda, las fichas y lo que se baja ═══════════════
console.log('\n— análisis guardado, textos, fichas y exportes —');
ep.getAnalisis = (await import('../../src/api/getPreworkAnalisis')).default;
ep.exportFotos = (await import('../../src/api/exportPreworkFotos')).default;
ep.exportPptx = (await import('../../src/api/exportPreworkPowerPoint')).default;
ep.exportFichas = (await import('../../src/api/exportPreworkFichas')).default;
const exportesLib = await import('../../src/lib/prework/exportes');
const ficha = await import('../../src/lib/prework/ficha');
const excel = await import('../../src/lib/prework/excel');
const fichasSrv = await import('../../src/serverUtils/prework/fichas');
const requireCjs = createRequire(import.meta.url);
const JSZip = requireCjs(requireCjs.resolve('jszip', { paths: [path.dirname(requireCjs.resolve('pptxgenjs'))] }));

await prueba('el análisis del estudio queda guardado: getPreworkAnalisis lo devuelve con fecha y cuántas entregas leyó, y avisa si falta la v5', async () => {
  const g: any = await ep.getAnalisis.run({ estudioId: estudio.id }, equipo);
  assert.equal(g.analisis.resumenGeneral, respuestaIA.resumenGeneral, 'es el que contestó la IA en la prueba de arriba');
  assert.ok(g.analizadoAt && !Number.isNaN(new Date(g.analizadoAt).getTime()));
  const cuantas = Number((await una(`select count(*) as n from prework_respuestas where prework_estudio_id = $1`, [estudio.id])).n);
  assert.equal(g.entregasAnalizadas, cuantas);
  assert.equal(g.entregasAhora, cuantas);
  const vacio: any = await ep.getAnalisis.run({ estudioId: estudioApagado.id }, equipo);
  assert.equal(vacio.analisis, undefined);
  assert.equal(vacio.entregasAhora, 0);
  await rechaza(() => ep.getAnalisis.run({ estudioId: '00000000-0000-0000-0000-000000000000' }, equipo), 'Estudio no encontrado');
  await rechaza(() => ep.getAnalisis.run({ estudioId: estudio.id }, anonimo), 'Sesión requerida');
  // Sin la v5: leer lo dice en claro; analizar contesta igual (sin fecha) y no truena.
  await pg.exec('alter table prework_estudios drop column analisis, drop column analisis_at, drop column analisis_entregas');
  await rechaza(() => ep.getAnalisis.run({ estudioId: estudio.id }, equipo), 'add-prework-v5');
  const sinGuardar: any = await ep.analizarE.run({ estudioId: estudio.id }, equipo);
  assert.equal(sinGuardar.resumenGeneral, respuestaIA.resumenGeneral);
  assert.equal(sinGuardar.analizadoAt, undefined);
  for (const sql of SQL_PREWORK_V5) await pg.exec(sql);
  const otraVez: any = await ep.analizarE.run({ estudioId: estudio.id }, equipo);
  assert.ok(otraVez.analizadoAt, 'con la v5 de vuelta, se guarda y contesta la fecha');
  assert.equal(otraVez.entregasAnalizadas, cuantas);
});

const r2: any = await ep.respuestas.run({ estudioId: estudio.id }, equipo);
const ms2: any = await ep.misionesE.run({ estudioId: estudio.id }, equipo);
const st2: any = await ep.status.run({ estudioId: estudio.id }, equipo);
const diaDe2 = (id: string) => ms2.misiones.find((m: any) => m.id === id)?.dia;
const marianaFila = st2.participantes.find((p: any) => p.participanteId === mariana);

// Una misión más, publicada para el día 1, con opciones y escala, y su entrega: así hay «elegido» y «calificado» en el material.
const opciones = { ...pasoNuevo('opciones', 'p1'), titulo: '¿Qué desayunas entre semana?' } as any;
opciones.config = { ...opciones.config, opciones: ['Cereal', 'Huevos', 'Pan'], varias: true, otro: true };
const escala = { ...pasoNuevo('escala', 'p2'), titulo: '¿Qué tanto te gusta desayunar?' } as any;
escala.config = { ...escala.config, porQue: true };
const misionOpciones = (await ep.crear.run({ estudioId: estudio.id, mision: { ...refri, titulo: 'Desayuno entre semana', pasos: [opciones, escala], modoProgramacion: 'relativo_inicio', diaRelativo: 1, estado: 'publicada' } }, equipo) as any).id;
await ep.entregar.run({ token, misionId: misionOpciones, contenido: { pasos: { p1: { elegidas: ['Cereal', 'Huevos'], otro: 'Avena' }, p2: { valor: 4, porQue: 'porque me llena hasta la comida' } } } }, anonimo);
Object.assign(r2, await ep.respuestas.run({ estudioId: estudio.id }, equipo));
Object.assign(ms2, await ep.misionesE.run({ estudioId: estudio.id }, equipo));

await prueba('«Texto» por pregunta: lo escrito, elegido y calificado agrupado por misión y paso, y la búsqueda en todo el material', async () => {
  const textos = panel.textosDeEntregas(r2.respuestas, diaDe2);
  assert.ok(textos.some((t) => t.tipo === 'texto' && t.texto === texto15), 'el texto del refri');
  assert.ok(textos.some((t) => t.tipo === 'opciones' && t.texto === 'Cereal, Huevos, Otro: Avena'), 'lo elegido');
  assert.ok(textos.some((t) => t.tipo === 'escala' && t.texto === '4 de 5 — «porque me llena hasta la comida»'), 'lo calificado con su porqué');
  assert.ok(textos.every((t) => t.participanteNombre && t.misionTitulo && t.pasoTitulo && typeof t.dia === 'number'));
  const grupos = panel.agruparPorPregunta(textos, ms2.misiones.map((m: any) => m.id));
  assert.ok(grupos.length >= 2);
  assert.ok(grupos.every((g) => g.textos.every((t) => t.misionId === g.misionId && t.pasoId === g.pasoId)), 'cada grupo es una sola pregunta');
  for (let i = 1; i < grupos.length; i++) assert.ok(grupos[i - 1].dia <= grupos[i].dia, 'por día');
  assert.equal(panel.buscarEnMaterial(textos, 'AVENA', panel.camposDeTexto).length, 1, 'sin acento ni mayúsculas');
  assert.equal(panel.buscarEnMaterial(textos, 'hasta la comida', panel.camposDeTexto).length, 1, 'también en el porqué de la escala');
  assert.equal(panel.buscarEnMaterial(textos, '', panel.camposDeTexto).length, textos.length);
  const fotos = panel.fotosDeEntregas(r2.respuestas, diaDe2);
  assert.equal(panel.buscarEnMaterial(fotos, 'mariana', panel.camposDeFoto).length, fotos.length, 'en las fotos busca en el nombre');
  assert.equal(panel.buscarEnMaterial(fotos, 'nadie-dijo-esto', panel.camposDeFoto).length, 0);
  const grabaciones = panel.grabacionesDeEntregas(r2.respuestas, diaDe2);
  assert.deepEqual(panel.buscarEnMaterial(grabaciones, 'transcripcion', panel.camposDeGrabacion).map((g) => g.clave).sort(), panel.buscarEnGrabaciones(grabaciones, 'transcripcion').map((g) => g.clave).sort(), 'buscarEnGrabaciones sigue dando lo mismo');
  const todo = panel.entregasConDia(r2.respuestas, diaDe2);
  assert.equal(panel.buscarEnMaterial(todo, 'refri', panel.camposDeEntrega).length, todo.filter((e) => e.misionTitulo.toLowerCase().includes('refri')).length);
  assert.equal(panel.textoDeConteo({ fotos: 3, grabaciones: 1, textos: 4 }), '3 fotos, 1 grabación y 4 textos');
  assert.equal(panel.textoDeConteo({ entregas: 1 }), '1 entrega');
  assert.equal(panel.textoDeConteo({}), 'nada');
  assert.equal(panel.fechaLargaMx('2026-12-16T18:02:00Z'), '16 de diciembre de 2026, 12:02 p.m.'.replace(' p.m.', ' p.m.'), 'en hora de México');
  assert.equal(panel.fechaLargaMx('2026-12-16T18:02:00Z', false), '16 de diciembre de 2026');
  assert.equal(panel.fechaLargaMx(undefined), '');
});

await prueba('la ficha de una persona: sus entregas por día con fotos, lo que dijo y lo que no se pudo leer; el HTML escapa lo que escribió la gente', async () => {
  const f = ficha.fichaDePersona(marianaFila, r2.respuestas, diaDe2, { participanteId: mariana, genero: 'Mujer', nse: 'C+' });
  assert.equal(f.nombre, marianaFila.nombre);
  assert.equal(f.entregas, r2.respuestas.filter((e: any) => e.participanteId === mariana).length);
  assert.ok(f.fotos >= 4);
  for (let i = 1; i < f.dias.length; i++) assert.ok(f.dias[i - 1].dia < f.dias[i].dia, 'días en orden y sin repetir');
  const todas = f.dias.flatMap((d) => d.entregas);
  const refriF = todas.find((e) => e.misionId === misionRefri)!;
  assert.equal(refriF.fotos.length, 2);
  assert.ok(refriF.dichos.some((d) => d.tipo === 'texto' && d.texto === texto15));
  assert.ok(todas.some((e) => e.fotos.some((x) => x.oscura)), 'la foto casi negra va marcada');
  assert.ok(todas.some((e) => e.sinLeer.some((x) => x.includes('sin sonido'))), 'la nota sin sonido se dice');
  assert.ok(todas.some((e) => e.dichos.some((d) => d.tipo === 'voz' && d.texto.startsWith('transcripción de'))), 'la transcripción cuenta como lo que dijo');
  const html = ficha.htmlDeFichas([{ ...f, nombre: 'Mariana <b>Ejemplo</b>' }], { estudio: 'Prework desayunos', proyecto: 'Desayunos 2027', fotoSrc: (x) => x.url, generadaAt: '2026-12-16T18:02:00Z' });
  assert.ok(html.includes('Mariana &lt;b&gt;Ejemplo&lt;/b&gt;') && !html.includes('<b>Ejemplo'), 'nada de HTML de la gente');
  assert.ok(html.includes('src="https://firmada.test/prework/'), 'las fotos salen de la liga firmada del panel');
  assert.ok(html.includes('Muy oscura') && html.includes('Día 1') && html.includes('ficha del 16 de diciembre de 2026'));
  assert.ok(html.includes('C+') && html.includes('Mujer'), 'las pastillas del perfil');
  assert.ok(html.includes('page-break-after: always'), 'una hoja por persona');
  const sinNada = ficha.fichaDePersona({ participanteId: 'x', nombre: 'Nadie', email: 'nadie@ejemplo.test', incluido: true, estadoParticipacion: 'activo' }, r2.respuestas, diaDe2);
  assert.equal(sinNada.entregas, 0);
  assert.ok(ficha.htmlDeFichas([sinNada], { estudio: 'E', fotoSrc: () => undefined }).includes('Todavía no ha entregado nada'));
  assert.equal(ficha.fichasDePersonas([marianaFila, sinNada], r2.respuestas, diaDe2).map((x) => x.participanteId).join(','), `${mariana},x`, 'en el orden dado');
});

await prueba('el plan del PowerPoint: portada, fotos de 6 en 6 sin las oscuras, frases de 4 en 4, por misión en el orden del plan; nombres y rutas del zip', async () => {
  const orden = ms2.misiones.map((m: any) => m.id);
  const plan = exportesLib.planDePowerPoint({ estudio: 'Prework desayunos', proyecto: 'Desayunos 2027', entregas: r2.respuestas, diaDe: diaDe2, ordenMisiones: orden, fecha: '16 de diciembre de 2026' });
  assert.equal(plan.laminas[0].tipo, 'portada');
  assert.ok(plan.laminas[0].tipo === 'portada' && plan.laminas[0].detalle.includes('16 de diciembre'));
  assert.ok(plan.oscurasOmitidas >= 1 && plan.laminas.every((l) => l.tipo !== 'fotos' || l.fotos.every((f) => !f.oscura)), 'ninguna foto casi negra en láminas');
  assert.ok(plan.frases >= 2 && plan.laminas.some((l) => l.tipo === 'frases'));
  const frases = exportesLib.frasesDeEntregas(r2.respuestas, diaDe2);
  assert.ok(frases.some((f) => f.origen === 'texto' && f.texto === texto15) && frases.some((f) => f.origen === 'voz' && f.texto.startsWith('transcripción de')));
  assert.ok(!frases.some((f) => f.texto.includes('Cereal')), 'lo elegido no es frase');
  assert.ok(frases.some((f) => f.origen === 'escala' && f.texto === '4 de 5: porque me llena hasta la comida'), 'la escala con porqué sí');
  // Ocho fotos en una misión → dos láminas (6 y 2), numeradas; y cinco frases → 4 y 1.
  const ocho = { ...r2.respuestas[0], id: 'e-8', misionId: 'm-8', misionTitulo: 'Ocho fotos', pasos: [{ id: 'p1', tipo: 'foto', titulo: 'Fotos', config: { max: 10, texto: 'no' } }], contenido: { pasos: { p1: { fotos: Array.from({ length: 8 }, (_, i) => ({ ruta: `prework/x/f${i}.jpg` })) } } }, archivos: [] };
  const cinco = Array.from({ length: 5 }, (_, i) => ({ ...r2.respuestas[0], id: `e-t${i}`, misionId: 'm-8', misionTitulo: 'Ocho fotos', participanteNombre: `Persona ${i}`, pasos: [{ id: 'p1', tipo: 'texto', titulo: 'Cuéntanos', config: { min: 0, max: 500 } }], contenido: { pasos: { p1: { texto: `frase número ${i} larga` } } }, archivos: [] }));
  const p2 = exportesLib.planDePowerPoint({ estudio: 'E', entregas: [ocho, ...cinco] as any, diaDe: () => 1 });
  const deFotos = p2.laminas.filter((l) => l.tipo === 'fotos');
  assert.deepEqual(deFotos.map((l) => (l.tipo === 'fotos' ? [l.fotos.length, l.pagina, l.paginas] : null)), [[6, 1, 2], [2, 2, 2]]);
  const deFrases = p2.laminas.filter((l) => l.tipo === 'frases');
  assert.deepEqual(deFrases.map((l) => (l.tipo === 'frases' ? [l.frases.length, l.pagina, l.paginas] : null)), [[4, 1, 2], [1, 2, 2]]);
  assert.equal(p2.laminas.length, 5);
  const rutas = exportesLib.rutasEnZip(panel.fotosDeEntregas(r2.respuestas, diaDe2));
  assert.ok(rutas.every((x) => /^Día \d+ - [^/]+\/[^/]+ - \d+\.jpg$/.test(x.ruta)), rutas.map((x) => x.ruta).join('\n'));
  assert.equal(new Set(rutas.map((x) => x.ruta)).size, rutas.length, 'sin nombres repetidos');
  assert.ok(rutas.some((x) => x.ruta.startsWith('Día 1 - Tu refri por dentro/')));
  const csv = exportesLib.csvDeFotos(rutas);
  assert.ok(csv.startsWith('﻿"Archivo";"Persona";"Día";"Misión";"Paso";"Línea";"Aviso";"Entregó"') && csv.includes('"Muy oscura"'));
  assert.equal(exportesLib.nombreDeArchivo('Prework desayunos', 'fotos', '2026-12-16'), 'Prework desayunos - fotos - 2026-12-16.zip');
  assert.equal(exportesLib.nombreDeArchivo('a/b:c?', 'powerpoint', '2026-12-16'), 'a b c - powerpoint - 2026-12-16.pptx');
  assert.equal(exportesLib.nombreSeguro('   '), 'sin-nombre');
});

// Fotos de verdad en el bucket simulado: todas las de las entregas menos x.jpg, para ver que lo que no se puede convertir se baja tal cual.
{
  const filas = await todas(`select archivos from prework_respuestas where prework_estudio_id = $1`, [estudio.id]);
  const clara = await sharp({ create: { width: 640, height: 480, channels: 3, background: { r: 200, g: 180, b: 120 } } }).jpeg().toBuffer();
  const oscura = await sharp({ create: { width: 640, height: 480, channels: 3, background: { r: 8, g: 8, b: 10 } } }).jpeg().toBuffer();
  for (const f of filas) for (const a of f.archivos ?? []) if (a.tipo === 'foto' && !a.ruta.endsWith('/x.jpg')) archivosGuardados.set(a.ruta, a.ruta.includes('negra') ? oscura : clara);
}

await prueba('bajar las fotos en zip: carpetas por día y misión, JPEG convertidos, el índice en csv, los filtros por entrega y los topes', async () => {
  const avances: any[] = [];
  const r: any = await ep.exportFotos.run({ estudioId: estudio.id }, equipo, (c: any) => avances.push(c));
  const fotos = panel.fotosDeEntregas(r2.respuestas, diaDe2);
  assert.equal(r.fotos, fotos.length, 'todas, también la casi negra y la que no se pudo convertir (va tal cual)');
  assert.ok(r.sinConvertir >= 1 && r.faltantes === 0);
  assert.ok(r.nombre.endsWith('.zip') && r.url.includes(encodeURIComponent(r.nombre)), 'liga de descarga con nombre');
  assert.ok(avances.some((c) => String(c.paso).includes('Leyendo')));
  const ruta = [...archivosGuardados.keys()].find((k) => k.startsWith(`prework/exportes/${estudio.id}/`) && k.endsWith('.zip'))!;
  assert.ok(ruta, 'el zip quedó en la carpeta de exportes del estudio');
  const zip = await JSZip.loadAsync(archivosGuardados.get(ruta)!);
  const nombres = Object.keys(zip.files);
  assert.ok(nombres.includes('fotos.csv'));
  assert.equal(nombres.filter((x) => x.endsWith('.jpg')).length, fotos.length);
  assert.ok(nombres.some((x) => x.startsWith('Día 1 - Tu refri por dentro/') && x.includes(exportesLib.nombreSeguro(marianaFila.nombre, 40))), nombres.join('\n'));
  const unaFoto = nombres.find((x) => x.startsWith('Día 1 - Tu refri por dentro/') && x.endsWith('.jpg'))!;
  const meta = await sharp(await zip.file(unaFoto)!.async('nodebuffer')).metadata();
  assert.equal(meta.format, 'jpeg');
  const csv = await zip.file('fotos.csv')!.async('string');
  assert.ok(csv.includes('"Muy oscura"') && csv.split('\r\n').length >= fotos.length + 2);
  const solo: any = await ep.exportFotos.run({ estudioId: estudio.id, respuestaIds: [entregaRefri] }, equipo);
  assert.equal(solo.fotos, 2, 'con los filtros: solo la entrega del refri');
  await rechaza(() => ep.exportFotos.run({ estudioId: estudioApagado.id }, equipo), 'No hay fotos que bajar');
  await rechaza(() => ep.exportFotos.run({ estudioId: '00000000-0000-0000-0000-000000000000' }, equipo), 'Estudio no encontrado');
  await rechaza(() => ep.exportFotos.run({ estudioId: estudio.id }, anonimo), 'Sesión requerida');
});

await prueba('el PowerPoint de verdad: una lámina por cada una del plan, las fotos como imágenes y el nombre del estudio en la portada', async () => {
  const r: any = await ep.exportPptx.run({ estudioId: estudio.id }, equipo);
  assert.ok(r.laminas >= 3 && r.fotos >= 3 && r.frases >= 3 && r.oscurasOmitidas >= 1 && r.faltantes === 1, JSON.stringify(r));
  const convertibles = panel.fotosDeEntregas(r2.respuestas, diaDe2).filter((f) => !f.oscura && !f.ruta.endsWith('/x.jpg')).length;
  assert.equal(r.fotos, convertibles, 'solo las fotos de verdad; la que no es imagen no entra al PowerPoint');
  assert.ok(r.nombre.endsWith('.pptx'));
  const ruta = [...archivosGuardados.keys()].find((k) => k.startsWith(`prework/exportes/${estudio.id}/`) && k.endsWith('.pptx'))!;
  const zip = await JSZip.loadAsync(archivosGuardados.get(ruta)!);
  const slides = Object.keys(zip.files).filter((x) => /^ppt\/slides\/slide\d+\.xml$/.test(x));
  assert.equal(slides.length, r.laminas);
  assert.ok(Object.keys(zip.files).filter((x) => x.startsWith('ppt/media/')).length >= r.fotos, 'cada foto va como imagen');
  const portada = await zip.file('ppt/slides/slide1.xml')!.async('string');
  assert.ok(portada.includes('Prework desayunos') && portada.includes('Desayunos 2027'));
  const textos = await Promise.all(slides.map((s) => zip.file(s)!.async('string')));
  assert.ok(textos.some((t) => t.includes(ficha.escaparHtml(marianaFila.nombre))) && textos.some((t) => t.includes('transcripción de')), 'nombre y frases en las láminas');
  const solo: any = await ep.exportPptx.run({ estudioId: estudio.id, respuestaIds: [entregaRefri] }, equipo);
  assert.equal(solo.fotos, 2);
  await rechaza(() => ep.exportPptx.run({ estudioId: estudioApagado.id }, equipo), 'No hay fotos ni frases');
  await rechaza(() => ep.exportPptx.run({ estudioId: estudio.id }, anonimo), 'Sesión requerida');
});

await prueba('las fichas en PDF: una hoja por persona con las fotos incrustadas y la fuente de marca; de una sola persona; lo que no existe se dice', async () => {
  let htmlCapturado = '';
  fichasSrv.depsFichas.pdf = async (html) => { htmlCapturado = html; return Buffer.from('%PDF-de-prueba'); };
  const avances: any[] = [];
  const r: any = await ep.exportFichas.run({ estudioId: estudio.id }, equipo, (c: any) => avances.push(c));
  assert.equal(r.personas, st2.participantes.length, 'todas las personas del estudio, hayan entregado o no');
  assert.ok(r.fotos >= 3 && r.nombre.endsWith('.pdf') && r.url.includes('download='));
  assert.ok(htmlCapturado.includes(ficha.escaparHtml(marianaFila.nombre)) && !htmlCapturado.includes('<b>Prueba'), 'el nombre va escapado');
  assert.ok(htmlCapturado.includes('data:image/jpeg;base64,') && htmlCapturado.includes('@font-face') && htmlCapturado.includes('Prework desayunos'));
  assert.ok(!htmlCapturado.includes('https://firmada.test/'), 'en el PDF las fotos van incrustadas, no por liga');
  assert.ok(avances.some((c) => String(c.paso).includes('Imprimiendo')));
  const ruta = [...archivosGuardados.keys()].find((k) => k.startsWith(`prework/exportes/${estudio.id}/`) && k.endsWith('.pdf'))!;
  assert.equal(archivosGuardados.get(ruta)!.toString(), '%PDF-de-prueba');
  const una1: any = await ep.exportFichas.run({ estudioId: estudio.id, participanteId: mariana }, equipo);
  assert.equal(una1.personas, 1);
  assert.ok(una1.nombre.startsWith(`Ficha - ${exportesLib.nombreSeguro(marianaFila.nombre, 40)} - `) && una1.nombre.endsWith('.pdf'), una1.nombre);
  await rechaza(() => ep.exportFichas.run({ estudioId: estudio.id, participanteId: '00000000-0000-0000-0000-000000000000' }, equipo), 'Esa persona no está en el estudio');
  const vacio = await una(`insert into prework_estudios (proyecto_id, nombre, activo) values ($1, 'Sin gente', true) returning id`, [proyecto.id]);
  await rechaza(() => ep.exportFichas.run({ estudioId: vacio.id }, equipo), 'Todavía no hay nadie invitado');
  const apagada: any = await ep.exportFichas.run({ estudioId: estudioApagado.id }, equipo);
  assert.equal(apagada.personas, 1, 'una persona invitada sin entregas: su ficha dice que no ha entregado nada');
  assert.ok(htmlCapturado.includes('Todavía no ha entregado nada'));
  await rechaza(() => ep.exportFichas.run({ estudioId: estudio.id }, anonimo), 'Sesión requerida');
});

await prueba('el Excel de las entregas: una fila por paso contestado con el perfil, más Personas y Misiones; el archivo se vuelve a abrir', async () => {
  const ExcelJS = (await import('exceljs')).default;
  const datos = { estudio: 'Prework desayunos', proyecto: 'Desayunos 2027', entregas: r2.respuestas, misiones: ms2.misiones, personas: st2.participantes, perfiles: [{ participanteId: mariana, nse: 'C+', genero: 'Mujer' }], hoy };
  const filas = excel.filasDeEntregas(datos);
  assert.ok(filas.length >= r2.respuestas.length, 'al menos una fila por entrega');
  assert.ok(filas.some((f) => f.respuesta === `«${texto15}»` && f.tipo === 'Texto' && f.nse === 'C+' && f.genero === 'Mujer'));
  assert.ok(filas.some((f) => f.tipo === 'Opciones' && f.respuesta === 'Cereal, Huevos, Otro: Avena') && filas.some((f) => f.tipo === 'Escala' && f.respuesta.startsWith('4 de 5')));
  assert.ok(filas.some((f) => f.fotos === 2 && f.archivos.split('\n').length === 2));
  const wb = excel.armarLibroPrework(ExcelJS, datos);
  assert.deepEqual(wb.worksheets.map((w: any) => w.name), ['Entregas', 'Personas', 'Misiones']);
  const buf = await wb.xlsx.writeBuffer();
  const leido = new ExcelJS.Workbook();
  await leido.xlsx.load(buf);
  const hoja = leido.getWorksheet('Entregas')!;
  assert.equal(hoja.getCell(4, 1).value, 'Persona');
  assert.equal(hoja.getCell(5, 1).value, filas[0].persona);
  assert.equal(hoja.rowCount, 4 + filas.length);
  const personas = leido.getWorksheet('Personas')!;
  assert.equal(personas.rowCount, 4 + st2.participantes.length);
  const correos = Array.from({ length: st2.participantes.length }, (_, i) => personas.getCell(5 + i, 2).value);
  assert.ok(correos.includes('mariana@ejemplo.test'));
  assert.equal(leido.getWorksheet('Misiones')!.rowCount, 4 + ms2.misiones.length);
});


// ═══ L. Follow-ups de ida y vuelta: el equipo pregunta sobre una misión, la persona lo lee al abrirla y contesta ═══
console.log('\n— follow-ups de ida y vuelta —');

// Una segunda persona con sesión, para comprobar que nadie lee, marca ni contesta lo de otro.
await ep.invitar.run({ estudioId: estudio.id, participantes: [{ nombre: 'Toño Prueba', email: 'tono@ejemplo.test' }], sinCorreo: true }, equipo);
ahora = new Date(ahora.getTime() + 61_000);
proximoCodigo = '777888';
await ep.pedir.run({ email: 'tono@ejemplo.test' }, anonimo);
const tokenTono = ((await ep.entrar.run({ email: 'tono@ejemplo.test', codigo: '777888' }, anonimo)) as any).token;
let followUpRefri = '';
let followUpGeneral = '';
const tituloRefri = (await una(`select titulo from prework_misiones where id = $1`, [misionRefri])).titulo as string;

await prueba('el equipo manda un follow-up sobre la misión del refri y otro general: la persona los ve con el título de la misión y sin leer; el equipo, con quién', async () => {
  followUpRefri = ((await ep.seguimientoCrear.run({ estudioId: estudio.id, participanteId: mariana, misionId: misionRefri, mensaje: '¿Nos mandas también una foto de la puerta?' }, equipo)) as any).id;
  followUpGeneral = ((await ep.seguimientoCrear.run({ estudioId: estudio.id, participanteId: mariana, mensaje: 'Gracias por entrar, Mariana. Mañana viene una actividad corta.' }, equipo)) as any).id;
  const lista: any = await ep.misionesP.run({ token }, anonimo);
  const delRefri = lista.seguimientos.find((x: any) => x.id === followUpRefri);
  assert.equal(delRefri.misionId, misionRefri);
  assert.equal(delRefri.misionTitulo, tituloRefri);
  assert.equal(delRefri.leido, false);
  assert.equal(delRefri.respuestaParticipante, undefined);
  assert.equal(delRefri.respondidoAt, undefined);
  assert.match(delRefri.createdAt, /^\d{4}-\d{2}-\d{2}T/);
  const general = lista.seguimientos.find((x: any) => x.id === followUpGeneral);
  assert.equal(general.misionId, undefined);
  assert.equal(general.misionTitulo, undefined);
  assert.equal(general.leido, false);
  // Toño no ve nada de Mariana.
  assert.equal(((await ep.misionesP.run({ token: tokenTono }, anonimo)) as any).seguimientos.length, 0);
  // El equipo: de todo el estudio (con el id de la persona) o de una sola.
  const todos: any = await ep.seguimientos.run({ estudioId: estudio.id }, equipo);
  const mios = todos.seguimientos.filter((x: any) => [followUpRefri, followUpGeneral].includes(x.id));
  assert.equal(mios.length, 2);
  assert.ok(mios.every((x: any) => x.participanteId === mariana && x.leido === false && x.respondidoAt === undefined));
  assert.equal(mios.find((x: any) => x.id === followUpRefri).misionTitulo, tituloRefri);
  const deMariana: any = await ep.seguimientos.run({ estudioId: estudio.id, participanteId: mariana }, equipo);
  assert.ok(deMariana.seguimientos.every((x: any) => x.participanteId === mariana));
  assert.ok(deMariana.seguimientos.some((x: any) => x.id === followUpRefri));
  await rechaza(() => ep.seguimientos.run({ estudioId: estudio.id }, anonimo), 'Sesión requerida');
});

await prueba('abrir la misión marca sus mensajes como leídos: solo los de esa persona y esa misión; un mensaje general se marca por su id', async () => {
  assert.deepEqual(await ep.leidos.run({ token: tokenTono, misionId: misionRefri }, anonimo), { marcados: 0 }, 'Toño no marca lo de Mariana');
  assert.deepEqual(await ep.leidos.run({ token, misionId: misionRefri }, anonimo), { marcados: 1 });
  assert.deepEqual(await ep.leidos.run({ token, misionId: misionRefri }, anonimo), { marcados: 0 }, 'ya estaba leído');
  let lista: any = await ep.misionesP.run({ token }, anonimo);
  assert.equal(lista.seguimientos.find((x: any) => x.id === followUpRefri).leido, true);
  assert.equal(lista.seguimientos.find((x: any) => x.id === followUpGeneral).leido, false, 'el general sigue sin leer');
  assert.deepEqual(await ep.leidos.run({ token, ids: [followUpGeneral] }, anonimo), { marcados: 1 });
  lista = await ep.misionesP.run({ token }, anonimo);
  assert.equal(lista.seguimientos.find((x: any) => x.id === followUpGeneral).leido, true);
  assert.equal((await una(`select leido from prework_seguimientos where id = $1`, [followUpGeneral])).leido, true);
  await rechaza(() => ep.leidos.run({ token }, anonimo), 'Falta decir qué mensajes se leyeron');
  await rechaza(() => ep.leidos.run({ token: 'inventado', misionId: misionRefri }, anonimo), 'Sesión inválida');
});

await prueba('la persona contesta desde el celular: queda con su hora, marca leído, se puede cambiar, y solo un mensaje suyo', async () => {
  const otro = ((await ep.seguimientoCrear.run({ estudioId: estudio.id, participanteId: mariana, misionId: misionRefri, mensaje: '¿Y qué hay en el cajón de abajo?' }, equipo)) as any).id;
  const r: any = await ep.responder.run({ token, seguimientoId: otro, respuesta: '  Puras verduras y un queso  ' }, anonimo);
  assert.equal(r.ok, true);
  assert.match(r.respondidoAt, /^\d{4}-\d{2}-\d{2}T/);
  const fila = await una(`select respuesta_participante, leido from prework_seguimientos where id = $1`, [otro]);
  assert.equal(fila.respuesta_participante, 'Puras verduras y un queso', 'sin espacios de más');
  assert.equal(fila.leido, true, 'contestar también es leer');
  const equipoVe: any = await ep.seguimientos.run({ estudioId: estudio.id, participanteId: mariana }, equipo);
  const visto = equipoVe.seguimientos.find((x: any) => x.id === otro);
  assert.equal(visto.respuestaParticipante, 'Puras verduras y un queso');
  assert.match(visto.respondidoAt, /^\d{4}-\d{2}-\d{2}T/);
  const celular: any = await ep.misionesP.run({ token }, anonimo);
  assert.equal(celular.seguimientos.find((x: any) => x.id === otro).respuestaParticipante, 'Puras verduras y un queso');
  // Cambiar la respuesta la reemplaza.
  await ep.responder.run({ token, seguimientoId: otro, respuesta: 'Verduras, un queso y las cervezas' }, anonimo);
  assert.equal((await una(`select respuesta_participante from prework_seguimientos where id = $1`, [otro])).respuesta_participante, 'Verduras, un queso y las cervezas');
  // Lo que no se puede.
  await rechaza(() => ep.responder.run({ token: tokenTono, seguimientoId: otro, respuesta: 'Soy Toño' }, anonimo), 'no es tuyo');
  assert.equal((await una(`select respuesta_participante from prework_seguimientos where id = $1`, [otro])).respuesta_participante, 'Verduras, un queso y las cervezas', 'Toño no tocó nada');
  await rechaza(() => ep.responder.run({ token, seguimientoId: otro, respuesta: '   ' }, anonimo), 'Escribe tu respuesta');
  await rechaza(() => ep.responder.run({ token, seguimientoId: otro, respuesta: 'x'.repeat(2001) }, anonimo), 'muy larga');
  await rechaza(() => ep.responder.run({ token, seguimientoId: '00000000-0000-0000-0000-000000000000', respuesta: 'hola' }, anonimo), 'no es tuyo');
  await rechaza(() => ep.responder.run({ token: 'inventado', seguimientoId: otro, respuesta: 'hola' }, anonimo), 'Sesión inválida');
});

await prueba('lo que la persona ya mandó en una misión vuelve al celular con ligas firmadas, y solo lo suyo', async () => {
  const r: any = await ep.misEntregas.run({ token, misionId: misionRefri }, anonimo);
  assert.ok(r.entregas.length >= 1);
  const mia = r.entregas.find((e: any) => e.id === entregaRefri);
  assert.ok(mia, 'la entrega del refri de Mariana');
  assert.match(mia.entregadaAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(mia.contenido.pasos.p1.fotos.length, 2);
  assert.equal(mia.archivos.length, 2);
  assert.ok(mia.archivos.every((a: any) => a.pasoId === 'p1' && a.tipo === 'foto' && a.url.startsWith('https://firmada.test/')));
  assert.deepEqual(((await ep.misEntregas.run({ token: tokenTono, misionId: misionRefri }, anonimo)) as any).entregas, [], 'Toño no ve lo de Mariana');
  assert.deepEqual(((await ep.misEntregas.run({ token, misionId: '00000000-0000-0000-0000-000000000000' }, anonimo)) as any).entregas, []);
  await rechaza(() => ep.misEntregas.run({ token: 'inventado', misionId: misionRefri }, anonimo), 'Sesión inválida');
});

await prueba('en el panel: cómo va cada follow-up (sin ver, visto, contestó), la línea de la fila y sobre qué misiones puede ir uno', async () => {
  const panel = await import('../../src/lib/prework/panel');
  assert.equal(panel.estadoDeFollowUp({ leido: false }), 'sin_ver');
  assert.equal(panel.estadoDeFollowUp({ leido: true }), 'visto');
  assert.equal(panel.estadoDeFollowUp({ leido: true, respuestaParticipante: 'Sí' }), 'contesto');
  const f = (extra: Partial<import('../../src/lib/prework/panel').FollowUp>): import('../../src/lib/prework/panel').FollowUp =>
    ({ id: 'x', participanteId: 'pa1', mensaje: 'm', leido: false, createdAt: '2026-12-16T10:00:00Z', ...extra });
  assert.equal(panel.textoDeFollowUps([], 'pa1'), null);
  assert.deepEqual(panel.textoDeFollowUps([f({ id: 'a' })], 'pa1'), { texto: 'Follow-up sin ver', estado: 'sin_ver' });
  assert.deepEqual(panel.textoDeFollowUps([f({ id: 'a', leido: true })], 'pa1'), { texto: 'Follow-up visto, sin contestar', estado: 'visto' });
  // El más reciente manda, y se dice cuántos más hay.
  const lista = [
    f({ id: 'a', createdAt: '2026-12-15T10:00:00Z', leido: true }),
    f({ id: 'b', createdAt: '2026-12-16T10:00:00Z', leido: true, respuestaParticipante: 'Claro, va la de la puerta' }),
    f({ id: 'c', participanteId: 'pa2' }),
  ];
  assert.deepEqual(panel.textoDeFollowUps(lista, 'pa1'), { texto: 'Contestó: «Claro, va la de la puerta» · 1 más', estado: 'contesto' });
  assert.deepEqual(panel.textoDeFollowUps(lista, 'pa2'), { texto: 'Follow-up sin ver', estado: 'sin_ver' });
  const larga = panel.textoDeFollowUps([f({ leido: true, respuestaParticipante: 'a'.repeat(100) })], 'pa1')!.texto;
  assert.ok(larga.includes('…') && larga.length < 80, larga);
  // Sobre qué misiones: primero las que le faltan (en orden de día, sin repetir), luego las que ya entregó (en el orden del plan).
  const misiones = [{ id: 'm1', titulo: 'Refri' }, { id: 'm2', titulo: 'Momento' }, { id: 'm3', titulo: 'Compra' }, { id: 'm4', titulo: 'Cierre' }];
  const fila = { participanteId: 'pa1', dias: [
    { dia: 1, estado: 'pendiente' as const, abiertas: 2, entregadas: 1, pendientes: [{ id: 'm2', titulo: 'Momento' }] },
    { dia: 2, estado: 'pendiente' as const, abiertas: 1, entregadas: 0, pendientes: [{ id: 'm3', titulo: 'Compra' }, { id: 'm2', titulo: 'Momento' }] },
  ] };
  const entregas = [{ participanteId: 'pa1', misionId: 'm1' }, { participanteId: 'pa1', misionId: 'm1' }, { participanteId: 'pa2', misionId: 'm4' }];
  assert.deepEqual(panel.misionesParaFollowUp(fila, misiones, entregas), {
    pendientes: [{ id: 'm2', titulo: 'Momento' }, { id: 'm3', titulo: 'Compra' }],
    entregadas: [{ id: 'm1', titulo: 'Refri' }],
  });
});

// ── M. Idioma del estudio, plantillas traducidas, la propuesta editable y «Pedir un ajuste» (idioma.ts, plantillas.ts, panel.ts, ia.ts, adjustPreworkPlan, estudios) ──
const plantillasMod = await import('../../src/lib/prework/plantillas');
const idiomaMod = await import('../../src/lib/prework/idioma');
ep.plan ??= (await import('../../src/api/generatePreworkPlan')).default;
ep.ajustar = (await import('../../src/api/adjustPreworkPlan')).default;
ep.estudioCrear = (await import('../../src/api/createPreworkEstudio')).default;
ep.estudioActualizar = (await import('../../src/api/updatePreworkEstudio')).default;
ep.estudios = (await import('../../src/api/getPreworkEstudios')).default;

await prueba('las 12 plantillas salen completas en inglés y en portugués: ningún texto del participante se queda sin traducir y la estructura (pasos, ids, tipos, opciones) es la misma', () => {
  for (const idioma of ['en', 'pt'] as const) {
    for (const p of PLANTILLAS) assert.deepEqual(plantillasMod.sinTraducir(p.mision, idioma), [], `${p.clave} en ${idioma}`);
    const lista = plantillasMod.plantillas(idioma);
    assert.equal(lista.length, 12);
    lista.forEach((p, i) => {
      const es = PLANTILLAS[i].mision;
      assert.equal(p.clave, PLANTILLAS[i].clave);
      assert.equal(p.nombre, PLANTILLAS[i].nombre, 'el nombre del menú sigue en español');
      assert.deepEqual(p.mision.pasos.map((x) => [x.id, x.tipo, x.obligatorio]), es.pasos.map((x) => [x.id, x.tipo, x.obligatorio]));
      assert.notEqual(p.mision.titulo, es.titulo, `${p.clave}: el título cambió de idioma`);
      assert.equal(tipos.MisionBaseZ.safeParse(p.mision).success, true, `${p.clave} en ${idioma} pasa el esquema`);
      assert.equal(tipos.revisarPasos(p.mision.pasos), null);
      p.mision.pasos.forEach((x, k) => {
        if (x.tipo === 'opciones' || x.tipo === 'ordenar') assert.equal(x.config.opciones.length, (es.pasos[k] as typeof x).config.opciones.length);
      });
    });
  }
  assert.equal(plantillasMod.plantilla('refri', 'en')!.mision.titulo, 'Inside your fridge');
  assert.equal(plantillasMod.plantilla('refri', 'pt')!.mision.titulo, 'Sua geladeira por dentro');
  assert.equal(plantillasMod.plantilla('refri')!.mision.titulo, 'Tu refri por dentro', 'sin idioma, español');
  assert.strictEqual(plantillasMod.plantillas('es'), PLANTILLAS, 'en español son las mismas, sin copiar');
  const desayunoEn = plantillasMod.plantilla('desayuno', 'en')!.mision;
  assert.deepEqual((desayunoEn.pasos[1] as any).config.opciones, ['Relaxed', 'In a rush', 'On the go', 'I almost skipped it']);
  assert.equal((desayunoEn.pasos[0] as any).config.pistaTexto, 'Where are you, and who are you with?');
  const conceptoPt = plantillasMod.plantilla('concepto', 'pt')!.mision;
  assert.equal((conceptoPt.pasos[0] as any).config.etiquetaMax, 'Muito');
  assert.equal(conceptoPt.estimulo?.tipo === 'texto' && conceptoPt.estimulo.texto, 'Aqui vai o conceito, a embalagem ou o anúncio (troque por uma imagem se tiver).');
  // El plan de tres días en portugués: mismos días y orden, títulos en portugués.
  const tres = panel.misionesDelPlanDeTresDias('pt');
  const diaY = (m: { orden?: number }) => [(m as { diaRelativo?: number }).diaRelativo, m.orden];
  assert.deepEqual(tres.map(diaY), panel.misionesDelPlanDeTresDias().map(diaY));
  assert.equal(tres[0].titulo, 'Apresente a sua casa');
  // Un texto que no esté en el diccionario se queda en español, sin tronar.
  const rara = { ...PLANTILLAS[0].mision, titulo: 'Un título que nadie tradujo' };
  assert.equal(plantillasMod.traducirMision(rara, 'en').titulo, 'Un título que nadie tradujo');
  assert.deepEqual(plantillasMod.sinTraducir(rara, 'en'), ['Un título que nadie tradujo']);
  assert.deepEqual(idiomaMod.IDIOMAS, ['es', 'en', 'pt']);
  assert.equal(idiomaMod.idiomaOEspanol('fr'), 'es');
  assert.equal(idiomaMod.idiomaOEspanol('pt'), 'pt');
});

await prueba('la IA recibe el idioma del participante: en inglés el pedido lo dice y los ejemplos van en inglés; en español el pedido queda como siempre', () => {
  const es = ia.promptPlan({ dias: 3, proyecto: 'Cereal', idioma: 'es' });
  const sinIdioma = ia.promptPlan({ dias: 3, proyecto: 'Cereal' });
  assert.equal(es, sinIdioma, 'español = sin idioma');
  assert.ok(!es.includes('Idioma del participante'));
  assert.ok(es.includes('"Tu refri por dentro"'));
  const en = ia.promptPlan({ dias: 3, proyecto: 'Cereal', idioma: 'en' });
  assert.ok(en.includes('Idioma del participante: inglés'));
  assert.ok(en.includes('Los «supuestos» siguen en español'));
  assert.ok(en.includes('"Inside your fridge"') && en.includes('"Photos of your open fridge"') && !en.includes('"Fotos de tu refri abierto"'), 'los ejemplos van en inglés');
  const pt = ia.promptPlan({ dias: 2, proyecto: 'Cereal', idioma: 'pt' });
  assert.ok(pt.includes('Idioma del participante: portugués') && pt.includes('"Sua geladeira por dentro"'));
  assert.equal(ia.instruccionDeIdioma(undefined), '');
});

await prueba('«Pedir un ajuste»: el pedido lleva el plan tal como está (aplanado como los ejemplos), el cambio y la regla de conservar lo demás', () => {
  const plan = { supuestos: ['Cereal de caja'], misiones: panel.misionesDelPlanDeTresDias().slice(0, 2).map((m) => ({ ...m, titulo: m.titulo + ' (corregido a mano)' })) };
  const texto = ia.promptAjuste({ plan, pedido: 'Que el día 1 solo tenga una misión', dias: 3, proyecto: 'Cereal' });
  assert.ok(texto.startsWith('Este es el plan de prework actual de 3 días'));
  assert.ok(texto.includes('Preséntanos tu casa (corregido a mano)'), 'lo corregido a mano viaja');
  assert.ok(texto.includes('"supuestos":["Cereal de caja"]'));
  assert.ok(texto.includes('"dia":1') && texto.includes('"tipo":"voz"') && texto.includes('"segundos":120'), 'los pasos aplanados');
  assert.ok(texto.includes('"Que el día 1 solo tenga una misión"'));
  assert.ok(texto.includes('conserva todo lo demás tal cual'));
  assert.ok(texto.includes('Responde solo con este JSON'), 'el mismo formato de respuesta');
  assert.ok(!texto.includes('Idioma del participante'));
  const en = ia.promptAjuste({ plan, pedido: 'Shorter', dias: 3, proyecto: 'Cereal', idioma: 'en' });
  assert.ok(en.includes('Idioma del participante: inglés'));
  const aplanada = ia.aplanarMision(plan.misiones[0]);
  assert.deepEqual(Object.keys(aplanada), ['dia', 'titulo', 'instruccion', 'pasos']);
  const diario = ia.aplanarMision({ ...plan.misiones[0], permiteVarias: true, estimulo: { tipo: 'texto', texto: 'Un concepto' } });
  assert.equal(diario.diario, true);
  assert.equal(diario.estimuloTexto, 'Un concepto');
});

await prueba('la propuesta se corrige a mano: mover dentro del día (sin cruzar de día), cambiar de día (al final del nuevo), quitar un paso (nunca el último) y renumerar el orden', () => {
  const base = panel.misionesDelPlanDeTresDias(); // [casa d1, refri d1, desayuno d2, momento d2, anaquel d3, no-puede-faltar d3]
  const t = (l: typeof base) => l.map((m) => `${m.titulo.split(' ')[0]}:${(m as { diaRelativo?: number }).diaRelativo}/${m.orden}`);
  assert.deepEqual(t(panel.moverMisionEnDia(base, 0, -1)), t(base), 'arriba del todo no se mueve');
  assert.deepEqual(t(panel.moverMisionEnDia(base, 1, 1)), t(base), 'el último de su día no baja al día siguiente');
  const bajada = panel.moverMisionEnDia(base, 0, 1);
  assert.deepEqual(t(bajada).slice(0, 2), ['Tu:1/0', 'Preséntanos:1/1']);
  assert.deepEqual(t(bajada).slice(2), t(base).slice(2), 'los otros días no cambian');
  const subida = panel.moverMisionEnDia(bajada, 1, -1);
  assert.deepEqual(t(subida), t(base), 'ida y vuelta');
  // Cambiar de día: el refri pasa al día 2, al final del día 2.
  const cambiada = panel.cambiarDiaDeMision(base, 1, 2);
  assert.deepEqual(t(cambiada), ['Preséntanos:1/0', 'Tu:2/0', 'Un:2/1', 'Tu:2/2', 'El:3/0', 'Lo:3/1']);
  assert.equal(cambiada[3].titulo, 'Tu refri por dentro');
  // A un día nuevo (4): al final de todo.
  const alCuatro = panel.cambiarDiaDeMision(base, 0, 4);
  assert.deepEqual(t(alCuatro).slice(-1), ['Preséntanos:4/0']);
  assert.deepEqual(panel.agruparPropuestaPorDia(alCuatro).map((g) => g.dia), [1, 2, 3, 4]);
  // Quitar un paso.
  const refri = base[1];
  assert.equal(refri.pasos.length, 2);
  assert.deepEqual(panel.quitarPasoDeMision(refri, 'p2').pasos.map((p) => p.id), ['p1']);
  assert.strictEqual(panel.quitarPasoDeMision(panel.quitarPasoDeMision(refri, 'p2'), 'p1').pasos.length, 1, 'nunca se queda sin pasos');
  assert.deepEqual(panel.renumerarOrden([{ modoProgramacion: 'relativo_inicio', diaRelativo: 2, orden: 9 }, { modoProgramacion: 'relativo_inicio', diaRelativo: 2 }, { modoProgramacion: 'fecha_fija' }]).map((m) => m.orden), [0, 1, 0]);
  assert.strictEqual(panel.moverMisionEnDia(base, 99, 1), base);
});

await prueba('el estudio tiene idioma: nace en español si no se dice, se crea en inglés, se cambia a portugués, y un idioma que no existe se rechaza', async () => {
  const creado: any = await ep.estudioCrear.run({ proyectoId: proyecto.id, nombre: 'Prework Brasil', idioma: 'pt' }, equipo);
  const porDefecto: any = await ep.estudioCrear.run({ proyectoId: proyecto.id, nombre: 'Prework sin idioma' }, equipo);
  const lista: any = await ep.estudios.run({ proyectoId: proyecto.id }, equipo);
  const de = (id: string) => lista.estudios.find((e: any) => e.id === id);
  assert.equal(de(creado.id).idioma, 'pt');
  assert.equal(de(porDefecto.id).idioma, 'es');
  assert.equal(de(estudio.id).idioma, 'es');
  await ep.estudioActualizar.run({ id: creado.id, idioma: 'en' }, equipo);
  const despues: any = await ep.estudios.run({ proyectoId: proyecto.id }, equipo);
  assert.equal(despues.estudios.find((e: any) => e.id === creado.id).idioma, 'en');
  await assert.rejects(() => ep.estudioCrear.run({ proyectoId: proyecto.id, nombre: 'Francés', idioma: 'fr' }, equipo));
  await assert.rejects(() => ep.estudioActualizar.run({ id: creado.id, idioma: 'fr' }, equipo));
  const conIdioma = await (await import('../../src/serverUtils/prework/insumos')).estudioConProyecto(creado.id);
  assert.equal(conIdioma.idioma, 'en');
  await q(`delete from prework_estudios where id in ($1, $2)`, [creado.id, porDefecto.id]);
});

await prueba('generatePreworkPlan manda el idioma del estudio a la IA (en inglés, el pedido lo dice y los ejemplos van en inglés)', async () => {
  reiniciarCuota();
  let recibido: { usuario: any[] } | null = null;
  const llamarReal = ia.depsIA.llamar;
  ia.depsIA.llamar = async (opts: any) => {
    recibido = opts;
    return ia.PlanIAZ.parse({ supuestos: [], misiones: [{ dia: 1, titulo: 'Inside your fridge', instruccion: 'Open it.', pasos: [{ tipo: 'foto', titulo: 'Photos', fotos: 2 }] }] });
  };
  try {
    await ep.estudioActualizar.run({ id: estudio.id, idioma: 'en' }, equipo);
    const r: any = await ep.plan.run({ estudioId: estudio.id, dias: 3 }, equipo);
    const pedido = recibido!.usuario.at(-1).text as string;
    assert.ok(pedido.includes('Idioma del participante: inglés'));
    assert.ok(pedido.includes('"Inside your fridge"'));
    assert.equal(r.misiones[0].titulo, 'Inside your fridge');
  } finally {
    ia.depsIA.llamar = llamarReal;
    await ep.estudioActualizar.run({ id: estudio.id, idioma: 'es' }, equipo);
  }
});

await prueba('la transcripción le dice al transcriptor el idioma del estudio (en, pt o es), para que no «oiga» otro idioma', async () => {
  const idiomas: string[] = [];
  const antes = transcribir.depsTranscribir.transcribir;
  transcribir.depsTranscribir.transcribir = async (_a, nombre, idioma) => { idiomas.push(idioma); return `transcripción de ${nombre}`; };
  try {
    const f = await una(`select r.id, m.prework_estudio_id from prework_respuestas r join prework_misiones m on m.id = r.mision_id where r.transcripcion is not null limit 1`);
    for (const idioma of ['pt', 'en', 'es']) {
      await pg.query(`update prework_estudios set idioma = $2 where id = $1`, [f.prework_estudio_id, idioma]);
      await pg.query(`update prework_respuestas set archivos = (select jsonb_agg((a - 'transcripcion') - 'sinVoz') from jsonb_array_elements(archivos) a) where id = $1`, [f.id]);
      const r: any = await ep.transcribir.run({ respuestaId: f.id }, equipo);
      assert.ok(r.transcritos >= 1, `volvió a transcribir en ${idioma}`);
      assert.equal(idiomas[idiomas.length - 1], idioma, 'el transcriptor recibe el idioma del estudio');
    }
  } finally {
    transcribir.depsTranscribir.transcribir = antes;
  }
});

await prueba('todo endpoint público del portal (authenticated: false, prework*) está en la lista de CORS del dominio de participantes', async () => {
  const dir = fileURLToPath(new URL('../../src/api/', import.meta.url));
  const publicos = readdirSync(dir)
    .filter((f) => /^prework.*\.ts$/.test(f) && readFileSync(dir + f, 'utf8').includes('authenticated: false'))
    .map((f) => f.replace(/\.ts$/, ''));
  assert.ok(publicos.length >= 10, 'públicos: ' + publicos.join(', '));
  const faltan = publicos.filter((n) => !FORMULARIO_ENDPOINTS.has(n));
  assert.deepEqual(faltan, [], 'faltan en server/corsFormularios.ts (desde sharpli.mx el navegador los bloquea en silencio): ' + faltan.join(', '));
  for (const n of ['preworkResponderSeguimiento', 'preworkMarcarSeguimientosLeidos', 'preworkGetMisEntregas']) {
    assert.equal(origenPermitido('https://sharpli.mx', n, []), 'https://sharpli.mx', n);
  }
  assert.equal(origenPermitido('https://sharpli.mx', 'getPreworkRespuestas', []), null, 'lo del equipo no se abre al dominio de participantes');
});

await prueba('adjustPreworkPlan: los insumos van primero si los hay, luego el plan corregido y el pedido; lo que contesta vuelve normalizado; sin misiones válidas el plan se queda como estaba; y sin insumos también funciona', async () => {
  reiniciarCuota();
  let recibido: { usuario: any[] } | null = null;
  const llamarReal = ia.depsIA.llamar;
  const plan = { supuestos: ['Cereal de caja'], misiones: panel.misionesDelPlanDeTresDias().slice(0, 3).map((m, i) => (i === 0 ? { ...m, titulo: 'Tu casa (corregido)' } : m)) };
  ia.depsIA.llamar = async (opts: any) => {
    recibido = opts;
    return ia.PlanIAZ.parse({ supuestos: ['Se quitó la del refri como se pidió'], misiones: [
      { dia: 1, titulo: 'Tu casa (corregido)', instruccion: 'Cuéntanos quién vive contigo.', pasos: [{ tipo: 'voz', titulo: '¿Quién vive contigo?', segundos: 120 }] },
      { dia: 2, titulo: 'Tu desayuno de hoy', instruccion: 'Antes de comer, una foto.', pasos: [{ tipo: 'foto', titulo: 'Foto', fotos: 2 }, { tipo: 'nada', titulo: 'se descarta' }] },
      { dia: 9, titulo: 'Sin pasos válidos', pasos: [{ tipo: 'nada', titulo: 'x' }] },
    ] });
  };
  try {
    const avances: any[] = [];
    const r: any = await ep.ajustar.run({ estudioId: estudio.id, dias: 3, pedido: 'Quita la del refri', plan }, equipo, (c: any) => avances.push(c));
    const bloques = recibido!.usuario;
    assert.equal(bloques.length, 2, 'los insumos del estudio en un bloque y el pedido en otro');
    assert.ok(bloques[0].text.startsWith('INSUMOS DEL ESTUDIO') && bloques[0].cache_control, 'los insumos primero y en caché');
    assert.ok(bloques[1].text.startsWith('Este es el plan de prework actual de 3 días'));
    assert.ok(bloques[1].text.includes('Tu casa (corregido)') && bloques[1].text.includes('"Quita la del refri"'));
    assert.ok(bloques[1].text.includes('estudio: Prework desayunos'));
    assert.ok(avances.some((a) => String(a?.paso ?? '').includes('Ajustando')), 'avisa el avance');
    assert.deepEqual(r.misiones.map((m: any) => [m.titulo, m.diaRelativo, m.estado, m.pasos.length]), [['Tu casa (corregido)', 1, 'borrador', 1], ['Tu desayuno de hoy', 2, 'borrador', 1]]);
    assert.equal(r.descartadas, 1);
    assert.deepEqual(r.supuestos, ['Se quitó la del refri como se pidió']);
    // Sin insumos (el estudio apagado no tiene): solo el pedido, y funciona igual.
    recibido = null;
    await ep.ajustar.run({ estudioId: estudioApagado.id, dias: 3, pedido: 'Quita la del refri', plan }, equipo);
    assert.equal(recibido!.usuario.length, 1, 'sin insumos, solo el pedido');
    // Nada válido: error en claro y el plan no cambia (la pantalla se queda con lo que tenía).
    ia.depsIA.llamar = async () => ({ supuestos: [], misiones: [{ dia: 1, titulo: 'Nada', pasos: [{ tipo: 'nada', titulo: 'x' }] }] }) as any;
    await rechaza(() => ep.ajustar.run({ estudioId: estudio.id, dias: 3, pedido: 'Algo', plan }, equipo), 'El plan se queda como estaba');
    // Entradas que no pasan: pedido vacío o muy corto, plan sin misiones, estudio inexistente.
    await assert.rejects(() => ep.ajustar.run({ estudioId: estudio.id, dias: 3, pedido: 'a', plan }, equipo));
    await assert.rejects(() => ep.ajustar.run({ estudioId: estudio.id, dias: 3, pedido: 'Quita algo', plan: { misiones: [], supuestos: [] } }, equipo));
    await rechaza(() => ep.ajustar.run({ estudioId: '00000000-0000-0000-0000-000000000000', dias: 3, pedido: 'Quita algo', plan }, equipo), 'Estudio no encontrado');
  } finally {
    ia.depsIA.llamar = llamarReal;
  }
});

// ═══ N. Recordatorios automáticos (src/lib/prework/avisos.ts, src/serverUtils/prework/avisos.ts, server/preworkAvisosProgramados.ts) ═══
// El criterio de Sergio (21-dic-2026): un correo al día como máximo; «se abre» a quien va al día, «te falta» a quien va atrasada,
// «todavía no entras» a quien no ha entrado; dos avisos seguidos sin respuesta y ya no se le manda otro; si vuelve y entrega, la
// cuenta empieza de cero; nada a quien está fuera, con el estudio apagado ni después de 2 días de su último día.
console.log('\n— recordatorios automáticos —');
const av = await import('../../src/lib/prework/avisos');
const avisosSrv = await import('../../src/serverUtils/prework/avisos');
const programados = await import('../preworkAvisosProgramados');

{
  type PersonaDeAviso = import('../../src/lib/prework/avisos').PersonaDeAviso;
  const D = '2026-12-21';
  const m = (id: string, dia: number, orden = 0) => ({ id, titulo: id, modoProgramacion: 'relativo_inicio' as const, diaRelativo: dia, orden });
  const fija = (id: string, fecha: string) => ({ id, titulo: id, modoProgramacion: 'fecha_fija' as const, fechaLanzamiento: fecha });
  const plan = [m('refri', 1), m('desayuno', 2), m('super', 3)];
  const persona = (extra: Partial<PersonaDeAviso> = {}): PersonaDeAviso =>
    ({ estudioActivo: true, incluido: true, estadoParticipacion: 'activo', fechaInicio: D, invitadoEl: sumarDias(D, -1), entregas: [], avisos: [], ...extra });
  const entrega = (misionId: string, fecha: string, hora = '20:00:00Z') => ({ misionId, at: `${fecha}T${hora}` });
  const aviso = (tipo: 'se_abre' | 'te_falta' | 'no_entra', fecha: string, hora = '15:00:00Z') => ({ fecha, tipo, enviadoAt: `${fecha}T${hora}` });
  const titulos = (xs: { titulo: string }[]) => xs.map((x) => x.titulo);

  await prueba('avisos: a quien va al día le llega «hoy se abre» solo el día que se abre algo, y no cuenta para el tope', () => {
    let d = av.decidirAviso(persona(), plan, D);
    assert.equal(d.tipo, 'se_abre');
    assert.deepEqual(titulos(d.abreHoy), ['refri']);
    assert.deepEqual(d.pendientes, []);
    d = av.decidirAviso(persona({ entregas: [entrega('refri', D)] }), plan, D);
    assert.equal(d.tipo, null);
    assert.equal(d.motivo, 'va al día y hoy no se abre nada');
    d = av.decidirAviso(persona({ entregas: [entrega('refri', D)], avisos: [aviso('se_abre', D)] }), plan, sumarDias(D, 1));
    assert.equal(d.tipo, 'se_abre');
    assert.deepEqual(titulos(d.abreHoy), ['desayuno']);
    assert.equal(d.sinRespuesta, 0, '«se abre» no cuenta para el tope');
    d = av.decidirAviso(persona({ entregas: ['refri', 'desayuno', 'super'].map((x) => entrega(x, D)) }), plan, sumarDias(D, 2));
    assert.equal(d.tipo, null);
    assert.equal(d.motivo, 'ya entregó todo');
  });

  await prueba('avisos: a quien va atrasada, «te falta» con lo pendiente en orden y, en el mismo correo, lo que se abre hoy', () => {
    let d = av.decidirAviso(persona(), plan, sumarDias(D, 1));
    assert.equal(d.tipo, 'te_falta');
    assert.deepEqual(titulos(d.pendientes), ['refri']);
    assert.deepEqual(titulos(d.abreHoy), ['desayuno']);
    d = av.decidirAviso(persona(), plan, sumarDias(D, 2));
    assert.deepEqual(titulos(d.pendientes), ['refri', 'desayuno']);
    assert.deepEqual(titulos(d.abreHoy), ['super']);
    d = av.decidirAviso(persona(), [m('segunda', 1, 2), m('primera', 1, 1)], sumarDias(D, 1));
    assert.deepEqual(titulos(d.pendientes), ['primera', 'segunda'], 'las del mismo día, en el orden del plan');
  });

  await prueba('avisos: dos «te falta» seguidos sin entregar nada y ya no se le manda otro; si entrega, la cuenta empieza de cero', () => {
    const dos = [aviso('te_falta', sumarDias(D, 1)), aviso('te_falta', sumarDias(D, 2))];
    let d = av.decidirAviso(persona({ avisos: dos }), plan, sumarDias(D, 3));
    assert.equal(d.tipo, null);
    assert.equal(d.dejoDeContestar, true);
    assert.equal(d.sinRespuesta, 2);
    assert.match(d.motivo, /dejó de contestar/);
    d = av.decidirAviso(persona({ avisos: dos, entregas: [entrega('refri', sumarDias(D, 2))] }), plan, sumarDias(D, 3));
    assert.equal(d.tipo, 'te_falta', 'entregó después del segundo aviso: vuelve a recibir');
    assert.equal(d.sinRespuesta, 0);
    assert.equal(d.dejoDeContestar, false);
    assert.deepEqual(titulos(d.pendientes), ['desayuno', 'super']);
    d = av.decidirAviso(persona({ avisos: dos, entregas: [entrega('refri', D, '10:00:00Z')] }), plan, sumarDias(D, 3));
    assert.equal(d.dejoDeContestar, true, 'lo que entregó antes de los avisos no cuenta como respuesta');
    d = av.decidirAviso(persona({ avisos: [aviso('se_abre', D), aviso('te_falta', sumarDias(D, 1))] }), plan, sumarDias(D, 2));
    assert.equal(d.tipo, 'te_falta', 'un «se abre» y un «te falta»: todavía le toca otro');
    assert.equal(d.sinRespuesta, 1);
  });

  await prueba('avisos: a quien no ha entrado, el día siguiente a la invitación y el otro; nada el mismo día, después del tope ni con invitaciones viejas', () => {
    const sinEntrar = persona({ fechaInicio: null, invitadoEl: D });
    assert.equal(av.decidirAviso(sinEntrar, plan, D).tipo, null, 'el día de la invitación ya le llegó la invitación');
    assert.equal(av.decidirAviso(sinEntrar, plan, sumarDias(D, 1)).tipo, 'no_entra');
    assert.equal(av.decidirAviso(persona({ fechaInicio: null, invitadoEl: D, avisos: [aviso('no_entra', sumarDias(D, 1))] }), plan, sumarDias(D, 2)).tipo, 'no_entra');
    const dosAvisos = [aviso('no_entra', sumarDias(D, 1)), aviso('no_entra', sumarDias(D, 2))];
    const d = av.decidirAviso(persona({ fechaInicio: null, invitadoEl: D, avisos: dosAvisos }), plan, sumarDias(D, 3));
    assert.equal(d.tipo, null);
    assert.equal(d.dejoDeContestar, true);
    assert.match(av.decidirAviso(persona({ fechaInicio: null, invitadoEl: '2026-09-03' }), plan, D).motivo, /más de 3 días/);
    assert.equal(av.decidirAviso(persona({ fechaInicio: null, invitadoEl: null }), plan, D).motivo, 'no tiene invitación');
    const e = av.decidirAviso(persona({ fechaInicio: sumarDias(D, 3), invitadoEl: D, avisos: dosAvisos }), plan, sumarDias(D, 4));
    assert.equal(e.tipo, 'te_falta', 'ya que entra, los avisos de «no entra» no cuentan para «te falta»');
    assert.equal(e.sinRespuesta, 0);
  });

  await prueba('avisos: con fechas fijas no se le recuerda entrar antes de que se abra la primera actividad', () => {
    const fijas = [fija('x', sumarDias(D, 3)), fija('y', sumarDias(D, 4))];
    const sinEntrar = persona({ fechaInicio: null, invitadoEl: D });
    assert.equal(av.decidirAviso(sinEntrar, fijas, sumarDias(D, 1)).tipo, null);
    assert.equal(av.decidirAviso(sinEntrar, fijas, sumarDias(D, 3)).tipo, null, 'el día que se abre la primera, todavía no');
    assert.equal(av.decidirAviso(sinEntrar, fijas, sumarDias(D, 4)).tipo, 'no_entra');
    assert.equal(av.decidirAviso(sinEntrar, fijas, sumarDias(D, 8)).tipo, null);
    const d = av.decidirAviso(persona(), fijas, sumarDias(D, 4));
    assert.equal(d.tipo, 'te_falta');
    assert.deepEqual(titulos(d.pendientes), ['x']);
    assert.deepEqual(titulos(d.abreHoy), ['y']);
  });

  await prueba('avisos: nada a quien está fuera (excluida, pausada, en abandono, completada) ni si el estudio está apagado o no tiene actividades', () => {
    const casos: [Partial<PersonaDeAviso>, string][] = [
      [{ incluido: false }, 'está excluida del estudio'],
      [{ estadoParticipacion: 'pausado' }, 'está pausada'],
      [{ estadoParticipacion: 'abandono' }, 'está en abandono'],
      [{ estadoParticipacion: 'completado' }, 'la marcaron como completada'],
      [{ estudioActivo: false }, 'el estudio está apagado'],
    ];
    for (const [extra, motivo] of casos) {
      const d = av.decidirAviso(persona(extra), plan, sumarDias(D, 1));
      assert.equal(d.tipo, null, motivo);
      assert.equal(d.motivo, motivo);
    }
    assert.equal(av.decidirAviso(persona(), [], sumarDias(D, 1)).motivo, 'el estudio no tiene actividades publicadas');
  });

  await prueba('avisos: dos días de gracia después de su último día y luego nada; y nunca dos el mismo día', () => {
    assert.equal(av.decidirAviso(persona(), plan, sumarDias(D, 4)).tipo, 'te_falta');
    assert.match(av.decidirAviso(persona(), plan, sumarDias(D, 5)).motivo, /ya pasaron 2 días/);
    const d = av.decidirAviso(persona({ avisos: [aviso('se_abre', sumarDias(D, 1))] }), plan, sumarDias(D, 1));
    assert.equal(d.tipo, null);
    assert.equal(d.motivo, 'ya se le mandó un aviso hoy');
  });

  await prueba('avisos: la línea de Seguimiento dice cuántos lleva y «Dejó de contestar» cuando ya no se le mandan', () => {
    assert.equal(av.textoDeAvisos(undefined), null);
    assert.equal(av.textoDeAvisos({ enviados: 0, sinRespuesta: 0, dejoDeContestar: false }), null);
    const uno = av.estadoDeAvisos(persona({ avisos: [aviso('se_abre', D)] }), plan, sumarDias(D, 1));
    assert.deepEqual(uno, { enviados: 1, ultimoFecha: D, ultimoTipo: 'se_abre', sinRespuesta: 0, dejoDeContestar: false });
    assert.equal(av.textoDeAvisos(uno)!.texto, '1 aviso por correo · el último el 21 dic');
    const dejo = av.estadoDeAvisos(persona({ avisos: [aviso('te_falta', sumarDias(D, 1)), aviso('te_falta', sumarDias(D, 2))] }), plan, sumarDias(D, 3));
    assert.equal(dejo.dejoDeContestar, true);
    assert.equal(dejo.ultimoFecha, sumarDias(D, 2));
    const t = av.textoDeAvisos(dejo)!;
    assert.equal(t.estado, 'dejo');
    assert.equal(t.texto, 'Dejó de contestar · 2 avisos sin respuesta');
    assert.match(av.TEXTO_RECORDATORIOS, /a las 9/);
  });

  await prueba('avisos: salen de 9 de la mañana a 8 de la noche, hora de México, y solo en Render', () => {
    assert.deepEqual([8, 9, 19, 20].map((h) => programados.tocaMandar(h)), [false, true, true, false]);
    assert.deepEqual(programados.horaEnMexico(new Date('2026-12-21T15:30:00Z')), { fecha: '2026-12-21', hora: 9 });
    assert.deepEqual(programados.horaEnMexico(new Date('2026-12-22T05:30:00Z')), { fecha: '2026-12-21', hora: 23 });
    assert.equal(programados.avisosAutomaticosPrendidos({ RENDER: 'true' }), true);
    assert.equal(programados.avisosAutomaticosPrendidos({}), false, 'en una computadora no: ahí la base es la de producción');
    assert.equal(programados.avisosAutomaticosPrendidos({ RENDER: 'true', PREWORK_AVISOS_AUTOMATICOS: 'off' }), false);
    assert.equal(programados.avisosAutomaticosPrendidos({ PREWORK_AVISOS_AUTOMATICOS: 'on' }), true);
  });
}

// ── Con la base: el simulacro, el envío de verdad, el tope, los reintentos y Seguimiento ──
{
  // Solo los estudios de esta parte quedan prendidos: los de arriba tienen sus propias personas y misiones.
  const prendidosAntes = (await todas(`select id from prework_estudios where activo = true`)).map((r) => r.id as string);
  await pg.query(`update prework_estudios set activo = false`);
  const proyAv = await una(`insert into projects (project_code, full_name, status) values ('PRY-901', 'Avisos 2027', 'En curso') returning id`);
  const eAv = await una(`insert into prework_estudios (proyecto_id, nombre, activo) values ($1, 'Recordatorios', true) returning id`, [proyAv.id]);
  const eEn = await una(`insert into prework_estudios (proyecto_id, nombre, activo, idioma) values ($1, 'Breakfast', true, 'en') returning id`, [proyAv.id]);
  const misionAv = async (estudioId: string, titulo: string, dia: number, estado = 'publicada') =>
    ((await ep.crear.run({ estudioId, mision: { ...refri, titulo, modoProgramacion: 'relativo_inicio', diaRelativo: dia, estado } }, equipo)) as { id: string }).id;
  const mRefri = await misionAv(eAv.id, 'Tu refri', 1);
  await misionAv(eAv.id, 'Tu desayuno', 2);
  await misionAv(eAv.id, 'Tu súper', 3);
  await misionAv(eAv.id, 'Borrador', 1, 'borrador');
  await misionAv(eEn.id, 'Inside your fridge', 1);
  const alta = async (nombre: string, email: string, estudioId: string, a: { fechaInicio?: string | null; invitado?: string | null; estado?: string; incluido?: boolean }) => {
    const p = await una(`insert into prework_participantes (email, nombre) values ($1, $2) returning id`, [email, nombre]);
    await pg.query(
      `insert into prework_asignaciones (prework_participante_id, prework_estudio_id, invitado_at, fecha_inicio, estado_participacion, incluido) values ($1, $2, $3, $4, $5, $6)`,
      [p.id, estudioId, a.invitado ?? null, a.fechaInicio ?? null, a.estado ?? 'activo', a.incluido ?? true],
    );
    return p.id as string;
  };
  const entregaAv = (misionId: string, participanteId: string, estudioId: string, at: string) =>
    pg.query(
      `insert into prework_respuestas (mision_id, prework_participante_id, prework_estudio_id, estado, entregada_at) values ($1, $2, $3, 'entregada', $4)`,
      [misionId, participanteId, estudioId, at],
    );
  const invitadoAyer = `${ayer}T18:00:00Z`;
  const ana = await alta('Ana Aviso', 'ana.aviso@ejemplo.test', eAv.id, { fechaInicio: ayer, invitado: invitadoAyer });
  await entregaAv(mRefri, ana, eAv.id, `${ayer}T18:30:00Z`);
  const beto = await alta('Beto Aviso', 'beto.aviso@ejemplo.test', eAv.id, { fechaInicio: ayer, invitado: invitadoAyer });
  await alta('Caro Aviso', 'caro.aviso@ejemplo.test', eAv.id, { invitado: invitadoAyer });
  await alta('Dani Aviso', 'dani.aviso@ejemplo.test', eAv.id, { invitado: '2026-09-03T18:00:00Z' });
  await alta('Eva Aviso', 'eva.aviso@ejemplo.test', eAv.id, { fechaInicio: ayer, invitado: invitadoAyer, estado: 'pausado' });
  await alta('Fer Aviso', 'fer.aviso@ejemplo.test', eAv.id, { fechaInicio: ayer, invitado: invitadoAyer, incluido: false });
  await alta('Gabi Aviso', 'gabi.aviso@ejemplo.test', eEn.id, { fechaInicio: ayer, invitado: invitadoAyer });
  const por = (r: { decisiones: { email: string }[] }, quien: string) => r.decisiones.find((d) => d.email === `${quien}.aviso@ejemplo.test`) as any;
  const pasado = sumarDias(hoy, 2);

  await prueba('avisos con la base: el simulacro dice qué saldría sin mandar ni guardar nada', async () => {
    const antes = enviados.length;
    const r = await avisosSrv.enviarAvisosDelDia({ hoy, simular: true });
    assert.equal(por(r, 'ana').tipo, 'se_abre');
    assert.deepEqual(por(r, 'ana').misiones, ['Tu desayuno']);
    assert.equal(por(r, 'beto').tipo, 'te_falta');
    assert.deepEqual(por(r, 'beto').misiones, ['Tu refri', 'Tu desayuno']);
    assert.equal(por(r, 'caro').tipo, 'no_entra');
    assert.equal(por(r, 'gabi').tipo, 'te_falta');
    for (const [quien, motivo] of [['dani', /más de 3 días/], ['eva', /pausada/], ['fer', /excluida/]] as const) {
      assert.equal(por(r, quien).tipo, null);
      assert.match(por(r, quien).motivo, motivo);
    }
    assert.ok(r.decisiones.every((d) => !d.misiones.includes('Borrador')), 'lo que está en borrador no se avisa');
    assert.ok(r.decisiones.every((d) => d.resultado === (d.tipo ? 'simulado' : 'nada')));
    assert.equal(enviados.length, antes);
    assert.equal((await una(`select count(*)::int as n from prework_avisos`)).n, 0);
  });

  await prueba('avisos con la base: el envío manda uno por persona, en el idioma de su estudio, y la misma mañana no repite', async () => {
    const antes = enviados.length;
    const r = await avisosSrv.enviarAvisosDelDia({ hoy });
    assert.equal(r.enviados, 4);
    assert.equal(r.fallidos, 0);
    const nuevos = enviados.slice(antes);
    const a = (quien: string) => nuevos.find((c) => c.para === `${quien}.aviso@ejemplo.test`)!;
    assert.deepEqual(nuevos.map((c) => c.para.split('.')[0]).sort(), ['ana', 'beto', 'caro', 'gabi']);
    assert.equal(a('ana').asunto, 'Hoy se abre una actividad — Recordatorios');
    assert.ok(a('ana').html.includes('<b>Tu desayuno</b>'));
    assert.equal(a('beto').asunto, 'Te falta una actividad — Recordatorios');
    assert.ok(a('beto').html.includes('<b>Tu refri</b>') && a('beto').html.includes('Y hoy se abre:') && a('beto').html.includes('<b>Tu desayuno</b>'));
    assert.equal(a('caro').asunto, 'Todavía no entras a Recordatorios');
    assert.ok(a('caro').html.includes('no necesitas contraseña'));
    assert.equal(a('gabi').asunto, 'You still have one activity to do — Breakfast');
    assert.ok(a('gabi').html.includes('<html lang="en">') && a('gabi').html.includes('href="https://sharpli.mx/prework?idioma=en"'));
    assert.ok(nuevos.every((c) => c.desde === 'sesiones@sapience.com.mx' && c.html.includes('sharpli.mx/prework')));
    const filas = await todas(`select fecha, enviado_at from prework_avisos`);
    assert.equal(filas.length, 4);
    assert.ok(filas.every((f) => f.fecha === hoy && f.enviado_at));
    const otraVez = await avisosSrv.enviarAvisosDelDia({ hoy });
    assert.equal(otraVez.enviados, 0, 'el servidor reiniciado a media mañana no repite');
    assert.equal(por(otraVez, 'beto').motivo, 'ya se le mandó un aviso hoy');
    assert.equal(enviados.length, antes + 4);
  });

  await prueba('avisos con la base: dos envíos a la vez no duplican; el tope corta a quien no hace nada y una entrega lo reactiva', async () => {
    const antes = enviados.length;
    const [x, y] = await Promise.all([avisosSrv.enviarAvisosDelDia({ hoy: manana }), avisosSrv.enviarAvisosDelDia({ hoy: manana })]);
    assert.equal(x.enviados + y.enviados, 4, 'Ana, Beto, Caro y Gabi, una vez cada quien');
    const nuevos = enviados.slice(antes);
    assert.equal(new Set(nuevos.map((c) => c.para)).size, 4);
    assert.equal(nuevos.find((c) => c.para === 'ana.aviso@ejemplo.test')!.asunto, 'Te falta una actividad — Recordatorios');
    const r = await avisosSrv.enviarAvisosDelDia({ hoy: pasado, simular: true });
    for (const quien of ['beto', 'caro', 'gabi']) assert.match(por(r, quien).motivo, /dejó de contestar/, quien);
    assert.equal(por(r, 'ana').tipo, 'te_falta', 'Ana lleva uno sin respuesta: todavía le toca');
    await entregaAv(mRefri, beto, eAv.id, new Date(Date.now() + 1000).toISOString());
    const r2 = await avisosSrv.enviarAvisosDelDia({ hoy: pasado, simular: true });
    assert.equal(por(r2, 'beto').tipo, 'te_falta', 'Beto entregó: la cuenta empieza de cero');
    assert.deepEqual(por(r2, 'beto').misiones, ['Tu desayuno', 'Tu súper']);
  });

  await prueba('avisos con la base: si Outlook no lo acepta, no cuenta y la siguiente vuelta lo vuelve a intentar', async () => {
    fallarEnvio = true;
    try {
      const r = await avisosSrv.enviarAvisosDelDia({ hoy: pasado });
      assert.equal(r.enviados, 0);
      assert.equal(r.fallidos, 2, 'Ana y Beto');
      assert.equal(por(r, 'ana').resultado, 'fallo');
      assert.equal((await una(`select count(*)::int as n from prework_avisos where fecha = $1`, [pasado])).n, 0, 'la fila se suelta');
    } finally {
      fallarEnvio = false;
    }
    const antes = enviados.length;
    const r = await avisosSrv.enviarAvisosDelDia({ hoy: pasado });
    assert.equal(r.enviados, 2);
    assert.deepEqual(enviados.slice(antes).map((c) => c.para).sort(), ['ana.aviso@ejemplo.test', 'beto.aviso@ejemplo.test']);
  });

  await prueba('avisos en Seguimiento: cuántos lleva cada persona y «Dejó de contestar»; sin la tabla, todo sigue funcionando', async () => {
    const s: any = await ep.status.run({ estudioId: eEn.id }, equipo);
    const g = s.participantes.find((p: any) => p.email === 'gabi.aviso@ejemplo.test');
    assert.deepEqual(g.avisos, { enviados: 2, ultimoFecha: manana, ultimoTipo: 'te_falta', sinRespuesta: 2, dejoDeContestar: true });
    const s2: any = await ep.status.run({ estudioId: eAv.id }, equipo);
    assert.equal(s2.participantes.find((p: any) => p.email === 'dani.aviso@ejemplo.test').avisos.enviados, 0);
    await pg.exec(`drop table prework_avisos`);
    try {
      const s3: any = await ep.status.run({ estudioId: eEn.id }, equipo);
      assert.equal(s3.participantes.find((p: any) => p.email === 'gabi.aviso@ejemplo.test').avisos.enviados, 0, 'sin la tabla, la lista sale igual');
      const sim = await avisosSrv.enviarAvisosDelDia({ hoy, simular: true });
      assert.ok(sim.decisiones.length > 0, 'el simulacro funciona aunque falte la tabla');
      await rechaza(() => avisosSrv.enviarAvisosDelDia({ hoy }), 'Falta la tabla prework_avisos');
      assert.equal(await programados.vueltaDeAvisos(new Date('2030-01-07T16:00:00Z'), null), '2030-01-07', 'la vuelta del servidor no truena');
      assert.equal(await programados.vueltaDeAvisos(new Date('2030-01-07T13:00:00Z'), null), null, 'antes de las 9 no hace nada');
    } finally {
      for (const sql of SQL_PREWORK_V7) await pg.exec(sql);
    }
  });

  await pg.query(`update prework_estudios set activo = true where id = any($1::uuid[])`, [prendidosAntes]);
}

// ═══ O. La entrada de Prework en tarjetas (getPreworkEstudios + src/lib/prework/panel.ts) ═══
// Sergio (21-dic-2026): «me aparecen en lista y es confuso». Cada estudio va en una tarjeta con su plan, su gente, cómo va y la
// última entrega; el servidor manda los números y panel.ts los vuelve texto.
console.log('\n— la entrada de Prework en tarjetas —');
{
  await prueba('tarjetas: el plan, la última entrega, cómo va la gente y el orden, en palabras', () => {
    const plan = (misionesPublicadas: number, misionesBorrador: number, dias: number, totalMisiones = misionesPublicadas + misionesBorrador) =>
      panel.textoDelPlan({ misionesPublicadas, misionesBorrador, dias, totalMisiones });
    assert.equal(plan(6, 0, 3), '6 misiones en 3 días');
    assert.equal(plan(1, 0, 1), '1 misión en 1 día');
    assert.equal(plan(6, 2, 3), '6 misiones en 3 días · 2 borradores');
    assert.equal(plan(0, 1, 0), 'Nada publicado todavía · 1 borrador');
    assert.equal(plan(0, 0, 0), 'Todavía no tiene misiones');
    assert.equal(plan(0, 0, 0, 2), 'Sin misiones publicadas', 'solo archivadas');
    assert.equal(panel.diasDelPlan([
      { modoProgramacion: 'relativo_inicio', diaRelativo: 1 }, { modoProgramacion: 'relativo_inicio', diaRelativo: 2 },
      { modoProgramacion: 'relativo_inicio', diaRelativo: 2 }, { modoProgramacion: 'fecha_fija', fechaLanzamiento: '2026-12-24' },
      { modoProgramacion: 'fecha_fija', fechaLanzamiento: '2026-12-24T00:00:00Z' }, { modoProgramacion: 'fecha_fija', fechaLanzamiento: '2026-12-26' },
    ]), 4, 'dos días relativos y dos fechas fijas, como cuenta la guía');
    const ahora = new Date('2026-12-21T18:00:00Z');
    assert.equal(panel.textoDeUltimaEntrega({ entregas: 0 }, ahora), 'Sin entregas todavía');
    assert.equal(panel.textoDeUltimaEntrega({ entregas: 3, ultimaEntregaAt: '2026-12-21T16:00:00Z' }, ahora), 'Última entrega: hace 2 h');
    assert.equal(panel.textoDeUltimaEntrega({ entregas: 3, ultimaEntregaAt: '2026-12-10T16:00:00Z' }, ahora), 'Última entrega: 10 dic');
    assert.equal(panel.fechaCortaDeMomento('2026-12-16T03:00:00Z'), '15 dic', 'la fecha de México, no la de Londres');
    assert.equal(panel.fechaCortaDeMomento(undefined), '');
    const resumen = { personas: 5, entraron: 3, alDia: 1, atrasadas: 2, sinEntrar: 2, fuera: 0 };
    assert.deepEqual(panel.chipsDeSeguimiento(resumen).map((c) => c.texto), ['1 al día', '2 sin entrar', '2 atrasadas'], 'el gris en medio del verde y el rojo');
    assert.deepEqual(panel.chipsDeSeguimiento({ ...resumen, alDia: 0, atrasadas: 1, sinEntrar: 0, fuera: 1 }).map((c) => c.texto), ['1 atrasada', '1 fuera']);
    assert.deepEqual(panel.chipsDeSeguimiento({ personas: 0, entraron: 0, alDia: 0, atrasadas: 0, sinEntrar: 0, fuera: 0 }), []);
    assert.deepEqual(panel.barraDeSeguimiento({ ...resumen, fuera: 4 }), [
      { clave: 'al_dia', n: 1, pct: 20 }, { clave: 'sin_entrar', n: 2, pct: 40 }, { clave: 'atrasada', n: 2, pct: 40 },
    ], 'quien está fuera no entra en la barra');
    assert.deepEqual(panel.barraDeSeguimiento({ personas: 3, entraron: 3, alDia: 2, atrasadas: 1, sinEntrar: 0, fuera: 0 }).map((t) => [t.clave, t.pct]), [['al_dia', 66.7], ['atrasada', 33.3]]);
    assert.deepEqual(panel.barraDeSeguimiento({ personas: 0, entraron: 0, alDia: 0, atrasadas: 0, sinEntrar: 0, fuera: 2 }), []);
    const conPasos = (...tipos: string[]) => ({ pasos: tipos.map((tipo, i) => pasoNuevo(tipo as any, `p${i + 1}`)) });
    assert.deepEqual(panel.tiposDeMision(conPasos('foto', 'texto', 'foto', 'voz')), ['foto', 'texto', 'voz'], 'sin repetir, en su orden');
    assert.equal(panel.textoDeDia([]), '0 misiones');
    assert.match(panel.textoDeDia([conPasos('foto', 'texto')]), /^1 misión · unos \d+ min por persona$/);
    assert.match(panel.textoDeDia([conPasos('foto'), conPasos('voz')]), /^2 misiones · unos \d+ min por persona$/);
    const orden = panel.ordenarEstudios([
      { nombre: 'Viejo apagado', activo: false, createdAt: '2026-09-01T00:00:00Z' },
      { nombre: 'Viejo activo', activo: true, createdAt: '2026-10-01T00:00:00Z' },
      { nombre: 'Nuevo apagado', activo: false, createdAt: '2026-12-20T00:00:00Z' },
      { nombre: 'Nuevo activo', activo: true, createdAt: '2026-12-01T00:00:00Z' },
    ]).map((e) => e.nombre);
    assert.deepEqual(orden, ['Nuevo activo', 'Viejo activo', 'Nuevo apagado', 'Viejo apagado'], 'los activos primero, el más nuevo arriba');
  });

  await prueba('tarjetas con la base: getPreworkEstudios manda el plan publicado, la gente, cómo va, las entregas y el análisis de cada estudio', async () => {
    const proyT = await una(`insert into projects (project_code, full_name, status) values ('PRY-902', 'Tarjetas 2027', 'En curso') returning id`);
    const uno: any = await ep.estudioCrear.run({ proyectoId: proyT.id, nombre: 'Oleada 1' }, equipo);
    const dos: any = await ep.estudioCrear.run({ proyectoId: proyT.id, nombre: 'Oleada 2', idioma: 'en' }, equipo);
    await ep.estudioActualizar.run({ id: dos.id, activo: false }, equipo);
    const mision = async (titulo: string, prog: Record<string, unknown>, estado = 'publicada') =>
      ((await ep.crear.run({ estudioId: uno.id, mision: { ...refri, titulo, ...prog, estado } }, equipo)) as { id: string }).id;
    const m1 = await mision('Tu refri', { modoProgramacion: 'relativo_inicio', diaRelativo: 1 });
    await mision('Tu desayuno', { modoProgramacion: 'relativo_inicio', diaRelativo: 2 });
    await mision('Tu súper', { modoProgramacion: 'relativo_inicio', diaRelativo: 3 });
    await mision('Navidad en casa', { modoProgramacion: 'fecha_fija', fechaLanzamiento: sumarDias(hoy, 3) });
    await mision('Borrador', { modoProgramacion: 'relativo_inicio', diaRelativo: 1 }, 'borrador');
    await mision('Archivada', { modoProgramacion: 'relativo_inicio', diaRelativo: 2 }, 'archivada');
    const alta = async (nombre: string, a: { fechaInicio?: string; incluido?: boolean }) => {
      const p = await una(`insert into prework_participantes (email, nombre) values ($1, $2) returning id`, [`${nombre.toLowerCase()}.tarjeta@ejemplo.test`, nombre]);
      await pg.query(
        `insert into prework_asignaciones (prework_participante_id, prework_estudio_id, invitado_at, fecha_inicio, incluido) values ($1, $2, now(), $3, $4)`,
        [p.id, uno.id, a.fechaInicio ?? null, a.incluido ?? true],
      );
      return p.id as string;
    };
    const ana = await alta('Ana', { fechaInicio: ayer });
    await alta('Beto', { fechaInicio: sumarDias(hoy, -3) });
    await alta('Caro', {});
    await alta('Dani', { fechaInicio: ayer, incluido: false });
    await pg.query(
      `insert into prework_respuestas (mision_id, prework_participante_id, prework_estudio_id, estado, entregada_at) values ($1, $2, $3, 'entregada', $4)`,
      [m1, ana, uno.id, `${ayer}T20:00:00Z`],
    );
    await pg.query(`update prework_estudios set analisis_at = '2026-12-16T03:00:00Z' where id = $1`, [uno.id]);

    const r: any = await ep.estudios.run({ proyectoId: proyT.id }, equipo);
    assert.equal(r.estudios.length, 2);
    const a = r.estudios.find((e: any) => e.id === uno.id);
    assert.equal(a.activo, true);
    assert.equal(a.idioma, 'es');
    assert.equal(a.totalMisiones, 6, 'todas, también el borrador y la archivada');
    assert.equal(a.misionesPublicadas, 4);
    assert.equal(a.misionesBorrador, 1);
    assert.equal(a.dias, 4, 'tres días relativos y una fecha fija');
    assert.equal(a.totalParticipantes, 3, 'quien está excluida no cuenta');
    assert.equal(a.entregas, 1);
    assert.equal(a.ultimaEntregaAt, new Date(`${ayer}T20:00:00Z`).toISOString());
    assert.equal(a.analisisAt, '2026-12-16T03:00:00.000Z');
    assert.deepEqual(a.seguimiento, { personas: 3, entraron: 2, alDia: 1, atrasadas: 1, sinEntrar: 1, fuera: 1 });
    assert.equal(panel.textoDelPlan(a), '4 misiones en 4 días · 1 borrador');
    assert.deepEqual(panel.chipsDeSeguimiento(a.seguimiento).map((c) => c.texto), ['1 al día', '1 sin entrar', '1 atrasada', '1 fuera']);
    const b = r.estudios.find((e: any) => e.id === dos.id);
    assert.equal(b.activo, false);
    assert.equal(b.idioma, 'en');
    assert.deepEqual(
      { misiones: b.totalMisiones, publicadas: b.misionesPublicadas, dias: b.dias, entregas: b.entregas, gente: b.totalParticipantes },
      { misiones: 0, publicadas: 0, dias: 0, entregas: 0, gente: 0 },
    );
    assert.equal(b.ultimaEntregaAt, undefined);
    assert.equal(b.analisisAt, undefined);
    assert.deepEqual(b.seguimiento, { personas: 0, entraron: 0, alDia: 0, atrasadas: 0, sinEntrar: 0, fuera: 0 });
    assert.equal(panel.textoDelPlan(b), 'Todavía no tiene misiones');
    assert.deepEqual(panel.ordenarEstudios(r.estudios).map((e: any) => e.nombre), ['Oleada 1', 'Oleada 2']);
    const vacio: any = await ep.estudios.run({ proyectoId: (await una(`insert into projects (project_code, full_name, status) values ('PRY-903', 'Sin prework', 'En curso') returning id`)).id }, equipo);
    assert.deepEqual(vacio.estudios, [], 'un proyecto sin prework');
  });
}

console.log(`\n${n - fallas} de ${n} pruebas pasaron${fallas ? `, ${fallas} FALLARON` : ''}`);
await pg.close();
process.exit(fallas ? 1 : 0);
