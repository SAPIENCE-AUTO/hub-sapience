// Pruebas de la guía del prework en Word y en PDF (Plan → «Bajar la guía ▾» y la propuesta de «Armar con IA» sin guardar):
// el modelo con los 7 tipos de paso, el diario, el estímulo, la fecha fija y los minutos; el HTML; el Word sobre la plantilla de
// Sapience (abierto con JSZip); el PDF con el impresor simulado; y el endpoint exportPreworkGuia de punta a punta contra una
// base en memoria (PGlite) con el esquema real y el SQL real del Prework. Nada sale a internet. Todo con datos inventados.
// uso: node server/node_modules/.bin/tsx server/scripts/test-prework-guia.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { DATE_OID, NUMERIC_OID, TIMESTAMPTZ_OID, parseDate, parseNumeric, parseTimestamptz } from '../compat/datetimeParsers';
import type { Paso } from '../../src/lib/prework/tipos';
import type { MisionParaGuia } from '../../src/lib/prework/guia';

process.env.STRICT_OUTPUT = 'true';
process.env.PREWORK_SESSION_SECRET = 'secreto-de-prueba';
delete process.env.ZITE_ABLY_API_KEY;
delete process.env.ZITE_OPENAI_ACCESS_TOKEN;

const { minutosDePasos } = await import('../../src/lib/prework/tipos');
const { plantilla } = await import('../../src/lib/prework/plantillas');
const { guiaDePlan, htmlDeGuia, nombreDeGuia, textoDePaso, fechaEnPalabras } = await import('../../src/lib/prework/guia');
const guiaSrv = await import('../../src/serverUtils/prework/guia');
const fichasSrv = await import('../../src/serverUtils/prework/fichas');
const storage = await import('../../src/serverUtils/prework/storage');
const { SQL_PREWORK } = await import('./add-prework-tables');
const { SQL_PREWORK_V2 } = await import('./add-prework-v2');
const { SQL_PREWORK_V3 } = await import('./add-prework-v3');
const { SQL_PREWORK_V4 } = await import('./add-prework-v4');
const { SQL_PREWORK_V5 } = await import('./add-prework-v5');
const { SQL_PREWORK_V6 } = await import('./add-prework-v6');
// Los endpoints devuelven `unknown` desde run(); aquí se miran como `any` para leer lo que contestan sin ceremonia.
const ep: Record<string, { run: (input: any, context: any, ...resto: any[]) => Promise<any> }> = {
  crear: (await import('../../src/api/createPreworkMision')).default,
  guia: (await import('../../src/api/exportPreworkGuia')).default,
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

// Lo simulado: Storage (las ligas firmadas de un estímulo con imagen) y el impresor de PDF (Chrome).
storage.depsStorage.firmar = async (rutas) => Object.fromEntries(rutas.map((r) => [r, `https://firmada.test/${r}?token=abc`]));
storage.depsStorage.subir = async () => {};
let htmlImpreso = '';
fichasSrv.depsFichas.pdf = async (html) => { htmlImpreso = html; return Buffer.from(html); };

const requireCjs = createRequire(import.meta.url);
const JSZip = requireCjs(requireCjs.resolve('jszip', { paths: [path.dirname(requireCjs.resolve('pptxgenjs'))] }));
const documentoDe = async (base64: string): Promise<string> => {
  const zip = await JSZip.loadAsync(Buffer.from(base64, 'base64'));
  return zip.file('word/document.xml').async('string');
};
const bienFormado = (xml: string) => {
  const ruta = path.join(process.env.TMPDIR ?? '/tmp', `guia-prework-prueba-${process.pid}.xml`);
  fs.writeFileSync(ruta, xml);
  try { execFileSync('xmllint', ['--noout', ruta], { stdio: 'pipe' }); } catch (e: any) { if (e.code !== 'ENOENT') throw new Error(`document.xml mal formado: ${String(e.stderr).slice(0, 300)}`); } finally { fs.unlinkSync(ruta); }
};

// ── Datos inventados ────────────────────────────────────────────────────────────────────────────────────────────────────
const usuario = await una(`insert into users (email, first_name, last_name) values ('equipo@ejemplo.test', 'Equipo', 'Prueba') returning id`);
const equipo = { user: { id: usuario.id, email: 'equipo@ejemplo.test', role: 'Coordinador' } } as any;
const anonimo = { user: null } as any;
const proyecto = await una(`insert into projects (project_code, full_name, status, client) values ('PRY-777', 'Desayunos 2027', 'En curso', 'Cliente de Prueba') returning id`);
const estudio = await una(`insert into prework_estudios (proyecto_id, nombre, activo, idioma) values ($1, 'Prework desayunos', true, 'en') returning id`, [proyecto.id]);
const estudioVacio = await una(`insert into prework_estudios (proyecto_id, nombre, activo) values ($1, 'Sin misiones', true) returning id`, [proyecto.id]);

const refri = plantilla('refri')!.mision;
const momento = plantilla('momento')!.mision; // foto + nota de voz, diario (permiteVarias)

/** Los 7 tipos de paso, con las configuraciones que más se usan. */
const pasos7: Paso[] = [
  { id: 'p1', tipo: 'foto', titulo: 'Tu refri abierto', obligatorio: true, config: { max: 3, texto: 'obligatorio', pistaTexto: '¿Qué nunca falta?' } },
  { id: 'p2', tipo: 'voz', titulo: '¿Por qué eso?', ayuda: 'Cuéntanoslo como si estuviéramos en tu cocina', obligatorio: true, config: { maxSegundos: 90 } },
  { id: 'p3', tipo: 'video', titulo: 'Un recorrido por tu cocina', obligatorio: false, config: { maxSegundos: 60 } },
  { id: 'p4', tipo: 'texto', titulo: 'Cuéntanos tu desayuno de hoy', obligatorio: true, config: { largo: 'largo', minPalabras: 15 } },
  { id: 'p5', tipo: 'escala', titulo: '¿Qué tanto te gustó?', obligatorio: true, config: { max: 5, etiquetaMin: 'Nada', etiquetaMax: 'Muchísimo', porQue: true } },
  { id: 'p6', tipo: 'opciones', titulo: '¿Qué compraste?', obligatorio: true, config: { opciones: ['Leche', 'Pan', 'Huevo'], varias: false, otro: true } },
  { id: 'p7', tipo: 'ordenar', titulo: 'De lo que más a lo que menos', obligatorio: true, config: { opciones: ['A', 'B', 'C', 'D'] } },
];
const mision = (extra: Partial<MisionParaGuia> & Pick<MisionParaGuia, 'titulo' | 'modoProgramacion'>): MisionParaGuia => ({
  instruccion: '', pasos: pasos7.slice(0, 1), permiteVarias: false, visibilidad: 'privada', ...extra,
});
const generadaAt = '2026-12-16T18:00:00Z';
const misionesDePrueba = (): MisionParaGuia[] => [
  mision({ titulo: 'Segunda del día 2', modoProgramacion: 'relativo_inicio', diaRelativo: 2, orden: 1, pasos: pasos7.slice(3, 5) }),
  mision({ titulo: 'Primera del día 2', modoProgramacion: 'relativo_inicio', diaRelativo: 2, orden: 0, pasos: pasos7.slice(5) }),
  mision({
    titulo: 'Tu refri <por dentro>', modoProgramacion: 'relativo_inicio', diaRelativo: 1, orden: 0, permiteVarias: true,
    instruccion: 'Ábrelo y tómale fotos.\nLuego cuéntanos.', estimulo: { tipo: 'texto', texto: 'Piensa en un día normal entre semana.' }, pasos: pasos7,
  }),
  mision({ titulo: 'Con fecha del 20', modoProgramacion: 'fecha_fija', fechaLanzamiento: '2026-12-20', estimulo: { tipo: 'imagen', ruta: 'prework/estimulos/x.jpg', pie: 'El anaquel de la tienda' } }),
  mision({ titulo: 'Con fecha del 18', modoProgramacion: 'fecha_fija', fechaLanzamiento: '2026-12-18', estimulo: { tipo: 'enlace', url: 'https://ejemplo.test/video' } }),
  mision({ titulo: 'Archivada, no va', modoProgramacion: 'relativo_inicio', diaRelativo: 1, estado: 'archivada' }),
];
const guiaDePrueba = () => guiaDePlan({ estudio: 'Prework desayunos', proyecto: 'Desayunos 2027', cliente: 'Cliente de Prueba', idioma: 'es', misiones: misionesDePrueba(), generadaAt });

// ═══ A. El modelo (lógica pura) ═════════════════════════════════════════════════════════════════════════════════════════
console.log('\n— el modelo de la guía —');

await prueba('los 7 tipos de paso se describen en palabras para el equipo, con la ayuda y lo opcional', () => {
  const g = guiaDePrueba();
  const refri = g.dias[0].misiones[0];
  assert.deepEqual(refri.pasos.map((p) => p.pide), [
    'Hasta 3 fotos · con una línea de texto obligatoria: “¿Qué nunca falta?”',
    'Nota de voz, hasta 90 s',
    'Video, hasta 60 s',
    'Respuesta escrita larga, mínimo 15 palabras',
    'Del 1 al 5: Nada → Muchísimo · y por qué',
    'Una opción: Leche, Pan, Huevo · con “Otro”',
    'Ordenar: A, B, C, D',
  ]);
  assert.deepEqual(refri.pasos.map((p) => p.numero), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(refri.pasos.map((p) => p.tipo), ['foto', 'voz', 'video', 'texto', 'escala', 'opciones', 'ordenar']);
  assert.equal(refri.pasos[1].ayuda, 'Cuéntanoslo como si estuviéramos en tu cocina');
  assert.equal(refri.pasos[0].ayuda, undefined);
  assert.deepEqual(refri.pasos.map((p) => p.opcional), [false, false, true, false, false, false, false]);
  assert.equal(refri.pasos[0].titulo, 'Tu refri abierto', 'la pregunta del paso va tal cual');
  // las otras configuraciones
  assert.equal(textoDePaso({ id: 'a', tipo: 'foto', titulo: 'x', obligatorio: true, config: { max: 1, texto: 'no' } }), 'Una foto · sin texto');
  assert.equal(textoDePaso({ id: 'a', tipo: 'foto', titulo: 'x', obligatorio: true, config: { max: 2, texto: 'opcional' } }), 'Hasta 2 fotos · línea de texto opcional');
  assert.equal(textoDePaso({ id: 'a', tipo: 'foto', titulo: 'x', obligatorio: true, config: { max: 2, texto: 'opcional', pistaTexto: 'Una línea' } }), 'Hasta 2 fotos · línea de texto opcional: “Una línea”');
  assert.equal(textoDePaso({ id: 'a', tipo: 'texto', titulo: 'x', obligatorio: true, config: { largo: 'corto', minPalabras: 0 } }), 'Respuesta escrita corta');
  assert.equal(textoDePaso({ id: 'a', tipo: 'escala', titulo: 'x', obligatorio: true, config: { max: 7, porQue: false } }), 'Del 1 al 7');
  assert.equal(textoDePaso({ id: 'a', tipo: 'escala', titulo: 'x', obligatorio: true, config: { max: 10, etiquetaMax: 'Mucho', porQue: false } }), 'Del 1 al 10: 1 → Mucho');
  assert.equal(textoDePaso({ id: 'a', tipo: 'opciones', titulo: 'x', obligatorio: true, config: { opciones: ['Leche', 'Pan'], varias: true, otro: false, max: 2 } }), 'Varias opciones (hasta 2): Leche, Pan');
  assert.equal(textoDePaso({ id: 'a', tipo: 'opciones', titulo: 'x', obligatorio: true, config: { opciones: ['Leche', 'Pan'], varias: true, otro: false } }), 'Varias opciones: Leche, Pan');
  assert.equal(textoDePaso({ id: 'a', tipo: 'ordenar', titulo: 'x', obligatorio: true, config: { opciones: ['A', 'B', 'C'], cuantas: 2 } }), 'Ordenar las 2 primeras: A, B, C');
});

await prueba('las misiones van por día y luego por orden; las de fecha fija al final en «Con fecha», por fecha; las archivadas no van', () => {
  const g = guiaDePrueba();
  assert.deepEqual(g.dias.map((d) => [d.dia, d.titulo]), [[1, 'Día 1'], [2, 'Día 2']]);
  assert.deepEqual(g.dias[1].misiones.map((m) => [m.numero, m.titulo]), [[1, 'Primera del día 2'], [2, 'Segunda del día 2']]);
  assert.deepEqual(g.conFecha.map((m) => [m.numero, m.titulo, m.fecha, m.fechaTexto]), [
    [1, 'Con fecha del 18', '2026-12-18', '18 de diciembre de 2026'],
    [2, 'Con fecha del 20', '2026-12-20', '20 de diciembre de 2026'],
  ]);
  assert.ok(!JSON.stringify(g).includes('Archivada, no va'));
  assert.equal(g.totalMisiones, 5);
  assert.equal(g.totalDias, 4, 'dos días relativos y dos fechas fijas distintas');
  assert.equal(fechaEnPalabras('2026-01-05'), '5 de enero de 2026');
});

await prueba('el diario, el estímulo (texto, imagen solo con su pie, liga) y los minutos por misión, por día y en total', () => {
  const g = guiaDePrueba();
  const refri = g.dias[0].misiones[0];
  assert.equal(refri.diario, true);
  assert.equal(g.dias[1].misiones[0].diario, false);
  assert.equal(refri.instruccion, 'Ábrelo y tómale fotos.\nLuego cuéntanos.');
  assert.deepEqual(refri.estimulo, { tipo: 'texto', etiqueta: 'Texto', texto: 'Piensa en un día normal entre semana.' });
  assert.deepEqual(g.conFecha[1].estimulo, { tipo: 'imagen', etiqueta: 'Imagen', texto: 'El anaquel de la tienda' }, 'de la imagen solo va el pie, nunca la ruta');
  assert.deepEqual(g.conFecha[0].estimulo, { tipo: 'enlace', etiqueta: 'Liga', texto: 'https://ejemplo.test/video', url: 'https://ejemplo.test/video' });
  assert.equal(g.dias[1].misiones[1].estimulo, undefined);
  assert.equal(refri.minutos, minutosDePasos(pasos7));
  assert.equal(g.dias[0].minutos, refri.minutos);
  assert.equal(g.dias[1].minutos, minutosDePasos(pasos7.slice(5)) + minutosDePasos(pasos7.slice(3, 5)));
  assert.equal(g.minutosConFecha, 2 * minutosDePasos(pasos7.slice(0, 1)));
  assert.equal(g.minutosTotal, g.dias[0].minutos + g.dias[1].minutos + g.minutosConFecha);
  assert.equal(g.resumen, `5 misiones en 4 días · unos ${g.minutosTotal} min por persona en total`);
  assert.equal(g.idiomaTexto, 'Español');
  assert.equal(g.generadaTexto, '16 de diciembre de 2026');
  assert.equal(g.proyecto, 'Desayunos 2027');
  assert.equal(g.cliente, 'Cliente de Prueba');
  const sinImagenPie = guiaDePlan({ estudio: 'x', idioma: 'pt', misiones: [mision({ titulo: 'a', modoProgramacion: 'relativo_inicio', diaRelativo: 1, estimulo: { tipo: 'imagen', ruta: 'prework/estimulos/y.jpg' } })], generadaAt });
  assert.equal(sinImagenPie.dias[0].misiones[0].estimulo?.texto, 'Imagen (se ve en el celular, no en esta guía)');
  assert.equal(sinImagenPie.idiomaTexto, 'Portugués');
  assert.equal(sinImagenPie.resumen, `1 misión en 1 día · unos ${minutosDePasos(pasos7.slice(0, 1))} min por persona en total`);
  assert.equal(minutosDePasos(pasos7.slice(0, 1)), 3, 'tres fotos con línea: 150 s, redondeado hacia arriba');
  const vacia = guiaDePlan({ estudio: 'x', idioma: 'es', misiones: [], generadaAt });
  assert.equal(vacia.resumen, 'Sin misiones');
  assert.deepEqual([vacia.dias, vacia.conFecha, vacia.totalDias], [[], [], 0]);
});

await prueba('el nombre del archivo: el estudio sin caracteres raros, «Guía del prework», la fecha y la extensión', () => {
  assert.equal(nombreDeGuia('Prework: desayunos/2027', 'docx', '2026-12-16'), 'Prework desayunos 2027 - Guía del prework - 2026-12-16.docx');
  assert.equal(nombreDeGuia('Prework desayunos', 'pdf', '2026-12-16'), 'Prework desayunos - Guía del prework - 2026-12-16.pdf');
  assert.match(nombreDeGuia('x', 'pdf'), /^x - Guía del prework - \d{4}-\d{2}-\d{2}\.pdf$/);
});

// ═══ B. El HTML, el Word y el PDF ═══════════════════════════════════════════════════════════════════════════════════════
console.log('\n— HTML, Word y PDF —');

await prueba('el HTML: portada con el plan, un h2 por día y «Con fecha», cada misión con sus pasos numerados; todo escapado; el css entra', () => {
  const html = htmlDeGuia(guiaDePrueba(), { css: '@font-face { font-family: Montserrat; }' });
  assert.ok(html.startsWith('<!doctype html>') && html.includes('<title>Guía del prework «Prework desayunos»</title>'));
  assert.ok(html.includes('@font-face { font-family: Montserrat; }') && html.includes('@page { size: A4;'));
  assert.ok(html.includes('<h1>Prework desayunos</h1>') && html.includes('Desayunos 2027 · Cliente de Prueba · Prework en español · 5 misiones en 4 días'));
  assert.ok(html.includes('Generada el 16 de diciembre de 2026'));
  assert.ok(html.includes('<h2>El plan</h2>') && html.includes('<table class="plan">') && html.includes('<td class="dia">Día 1</td>') && html.includes('<td class="dia">18 dic</td>') && html.includes('<td class="dia">Total</td>'));
  assert.ok(html.includes('<h2>Día 1<small>') && html.includes('<h2>Día 2<small>') && html.includes('<h2>Con fecha<small>'));
  assert.ok(html.includes('Tu refri &lt;por dentro&gt;') && !html.includes('<por dentro>'), 'el título va escapado');
  assert.ok(html.includes('<span class="chip">Diario</span>'), 'el diario lleva su chip');
  assert.ok(html.includes('Ábrelo y tómale fotos.<br>Luego cuéntanos.'), 'la instrucción conserva sus renglones');
  assert.ok(html.includes('<b>Estímulo · Texto</b>Piensa en un día normal entre semana.'));
  assert.ok(html.includes('<b>Estímulo · Imagen</b>El anaquel de la tienda') && !html.includes('prework/estimulos/x.jpg'), 'de la imagen solo el pie');
  assert.ok(html.includes('<a href="https://ejemplo.test/video">https://ejemplo.test/video</a>'));
  assert.ok(html.includes('<ol class="pasos">') && html.includes('<li><b>Tu refri abierto</b> <span class="pide">— Hasta 3 fotos · con una línea de texto obligatoria: “¿Qué nunca falta?”</span></li>'));
  assert.ok(html.includes('<b>Un recorrido por tu cocina</b><span class="opc">opcional</span>'));
  assert.ok(html.includes('<div class="ayuda">Ayuda: Cuéntanoslo como si estuviéramos en tu cocina</div>'));
  assert.ok(html.includes('<div class="fecha">18 de diciembre de 2026</div>'));
  assert.ok(!html.includes('Archivada, no va'));
  const sinNada = htmlDeGuia(guiaDePlan({ estudio: 'x', idioma: 'es', misiones: [], generadaAt }));
  assert.ok(sinNada.includes('Todavía no hay misiones.'));
});

await prueba('el Word sale sobre la plantilla de Sapience: sin {{BODY}}, con la portada, los días, las misiones en teal, los pasos como lista; XML bien formado', async () => {
  const docx = await guiaSrv.wordDeGuia(guiaDePrueba());
  assert.ok(Buffer.isBuffer(docx) && docx.length > 5_000);
  const zip = await JSZip.loadAsync(docx);
  assert.ok(zip.file('word/header1.xml') || zip.file('word/header2.xml') || Object.keys(zip.files).some((k) => k.startsWith('word/header')), 'conserva el encabezado de la plantilla');
  const xml: string = await zip.file('word/document.xml').async('string');
  assert.ok(!xml.includes('{{BODY}}'));
  assert.ok(xml.includes('GUÍA DEL PREWORK') && xml.includes('Prework desayunos') && xml.includes('Desayunos 2027 · Cliente de Prueba'));
  assert.ok(xml.includes('Idioma del prework: ') && xml.includes('Español'));
  assert.ok(xml.includes('5 misiones en 4 días'));
  assert.ok(xml.includes('EL PLAN') && xml.includes('<w:tbl>') && xml.includes('Tiempo por persona'));
  assert.ok(xml.includes('DÍA 1') && xml.includes('DÍA 2') && xml.includes('CON FECHA'));
  assert.ok(xml.includes('<w:color w:val="0F3D4D"/>'), 'los títulos en teal');
  assert.ok(xml.includes('1. Tu refri &lt;por dentro&gt;') && xml.includes('DIARIO'), 'el título va escapado y el diario marcado');
  assert.ok(xml.includes('1. Primera del día 2') && xml.includes('2. Segunda del día 2'));
  assert.ok(xml.includes('18 de diciembre de 2026') && xml.includes('20 de diciembre de 2026'));
  assert.ok(xml.includes('Ábrelo y tómale fotos.') && xml.includes('Luego cuéntanos.'));
  assert.ok(xml.includes('Estímulo · Texto: ') && xml.includes('Estímulo · Imagen: ') && xml.includes('El anaquel de la tienda') && !xml.includes('prework/estimulos/'));
  assert.ok(xml.includes('https://ejemplo.test/video'));
  assert.ok(xml.includes('<w:numId w:val="18"/>'), 'los pasos van con la viñeta de la agencia');
  assert.ok(xml.includes(' — Hasta 3 fotos · con una línea de texto obligatoria: “¿Qué nunca falta?”'));
  assert.ok(xml.includes(' (opcional)') && xml.includes('Ayuda: ') && xml.includes('Cuéntanoslo como si estuviéramos en tu cocina'));
  assert.ok(xml.includes('w:pageBreakBefore'), 'los días arrancan en hoja nueva después de la portada');
  assert.ok(!xml.includes('Archivada, no va'));
  assert.ok(!/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(xml), 'sin caracteres de control');
  bienFormado(xml);
  // un carácter de control y un «$&» en los textos no rompen el Word ni se interpretan
  const raro = guiaDePlan({ estudio: 'Estudio $& raro', idioma: 'es', misiones: [mision({ titulo: 'Con \u0007 control', modoProgramacion: 'relativo_inicio', diaRelativo: 1 })], generadaAt });
  const xmlRaro = await documentoDe((await guiaSrv.wordDeGuia(raro)).toString('base64'));
  assert.ok(xmlRaro.includes('Estudio $&amp; raro') && xmlRaro.includes('Con  control') && !/\u0007/.test(xmlRaro));
  bienFormado(xmlRaro);
});

await prueba('el PDF: el HTML de la guía con la fuente de marca incrustada, impreso por la cola de las fichas', async () => {
  htmlImpreso = '';
  const pdf = await guiaSrv.pdfDeGuia(guiaDePrueba());
  assert.ok(Buffer.isBuffer(pdf));
  assert.equal(pdf.toString(), htmlImpreso, 'lo que devuelve el impresor es lo que se manda');
  assert.ok(htmlImpreso.includes('@font-face { font-family: Montserrat; font-weight: 400;') && htmlImpreso.includes('font-weight: 700;'));
  assert.ok(htmlImpreso.includes('<h1>Prework desayunos</h1>') && htmlImpreso.includes('Tu refri &lt;por dentro&gt;') && htmlImpreso.includes('Con fecha del 18'));
});

// ═══ C. El endpoint de punta a punta ════════════════════════════════════════════════════════════════════════════════════
console.log('\n— exportPreworkGuia —');

await prueba('con las misiones del estudio (borradores y publicadas): el Word abre como zip con document.xml y trae el estudio, el proyecto, el idioma y las misiones', async () => {
  await ep.crear.run({ estudioId: estudio.id, mision: { ...refri, modoProgramacion: 'relativo_inicio', diaRelativo: 1, estado: 'publicada' } }, equipo);
  await ep.crear.run({ estudioId: estudio.id, mision: { ...momento, modoProgramacion: 'relativo_inicio', diaRelativo: 2, estado: 'borrador' } }, equipo);
  const w = await ep.guia.run({ estudioId: estudio.id, formato: 'word' }, equipo);
  assert.deepEqual(Object.keys(w).sort(), ['base64', 'nombre']);
  assert.ok(w.nombre.startsWith('Prework desayunos - Guía del prework - ') && w.nombre.endsWith('.docx'), w.nombre);
  const xml = await documentoDe(w.base64);
  assert.ok(!xml.includes('{{BODY}}'));
  assert.ok(xml.includes('Prework desayunos') && xml.includes('Desayunos 2027 · Cliente de Prueba'));
  assert.ok(xml.includes('Inglés'), 'el idioma del estudio, en palabras');
  assert.ok(xml.includes(`1. ${refri.titulo}`) && xml.includes(`1. ${momento.titulo}`), 'las dos misiones, cada una primera de su día');
  assert.ok(xml.includes('2 misiones en 2 días'));
  assert.ok(xml.includes('DÍA 1') && xml.includes('DÍA 2'));
  bienFormado(xml);
});

await prueba('en PDF: el nombre termina en .pdf y el base64 es lo que imprimió Chrome (el HTML con las misiones y la fuente)', async () => {
  htmlImpreso = '';
  const r = await ep.guia.run({ estudioId: estudio.id, formato: 'pdf' }, equipo);
  assert.ok(r.nombre.startsWith('Prework desayunos - Guía del prework - ') && r.nombre.endsWith('.pdf'), r.nombre);
  const html = Buffer.from(r.base64, 'base64').toString();
  assert.equal(html, htmlImpreso);
  assert.ok(html.includes('<h1>Prework desayunos</h1>') && html.includes(refri.titulo) && html.includes(momento.titulo) && html.includes('@font-face'));
  assert.ok(html.includes('Prework en inglés'));
});

await prueba('con `misiones` en la entrada (la propuesta de la IA sin guardar): va esa lista tal cual y la base no cambia', async () => {
  const antes = Number((await una(`select count(*) as n from prework_misiones where prework_estudio_id = $1`, [estudio.id])).n);
  const propuesta = [
    { ...refri, titulo: 'Propuesta A', modoProgramacion: 'relativo_inicio', diaRelativo: 1, estado: 'borrador', orden: 0 },
    { ...momento, titulo: 'Propuesta B', modoProgramacion: 'relativo_inicio', diaRelativo: 1, estado: 'borrador', orden: 1 },
    { ...refri, titulo: 'Propuesta C', modoProgramacion: 'fecha_fija', fechaLanzamiento: '2027-01-10' },
  ];
  const w = await ep.guia.run({ estudioId: estudio.id, formato: 'word', misiones: propuesta }, equipo);
  const xml = await documentoDe(w.base64);
  assert.ok(xml.includes('1. Propuesta A') && xml.includes('2. Propuesta B') && xml.includes('1. Propuesta C') && xml.includes('10 de enero de 2027'));
  assert.ok(!xml.includes(momento.titulo), 'las guardadas no se mezclan con la propuesta');
  assert.ok(xml.includes('3 misiones en 2 días'));
  const despues = Number((await una(`select count(*) as n from prework_misiones where prework_estudio_id = $1`, [estudio.id])).n);
  assert.equal(despues, antes, 'no se guarda nada');
  const r = await ep.guia.run({ estudioId: estudio.id, formato: 'pdf', misiones: propuesta }, equipo);
  assert.ok(Buffer.from(r.base64, 'base64').toString().includes('Propuesta C'));
  // una propuesta mal formada no pasa la validación de entrada
  await rechaza(() => ep.guia.run({ estudioId: estudio.id, formato: 'word', misiones: [{ titulo: 'Sin pasos', pasos: [], modoProgramacion: 'relativo_inicio', diaRelativo: 1 }] }, equipo), 'pasos');
});

await prueba('una misión archivada no va; sin misiones avisa; un estudio que no existe, un formato raro o sin sesión se rechazan', async () => {
  await una(`update prework_misiones set estado = 'archivada' where prework_estudio_id = $1 and titulo = $2`, [estudio.id, momento.titulo]);
  const xml = await documentoDe((await ep.guia.run({ estudioId: estudio.id, formato: 'word' }, equipo)).base64);
  assert.ok(xml.includes(refri.titulo) && !xml.includes(momento.titulo));
  assert.ok(xml.includes('1 misión en 1 día'));
  await rechaza(() => ep.guia.run({ estudioId: estudioVacio.id, formato: 'word' }, equipo), 'Todavía no hay misiones que bajar');
  await rechaza(() => ep.guia.run({ estudioId: '00000000-0000-0000-0000-000000000000', formato: 'pdf' }, equipo), 'Estudio no encontrado');
  await rechaza(() => ep.guia.run({ estudioId: estudio.id, formato: 'excel' }, equipo), 'formato');
  await rechaza(() => ep.guia.run({ estudioId: estudio.id, formato: 'word' }, anonimo), 'Sesión requerida');
});

console.log(`\n${n - fallas} de ${n} pruebas pasaron${fallas ? `, ${fallas} FALLARON` : ''}`);
await pg.close();
process.exit(fallas ? 1 : 0);
