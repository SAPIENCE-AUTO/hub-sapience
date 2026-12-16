// La guía del prework en Word y en PDF (endpoint exportPreworkGuia): el modelo lo arma src/lib/prework/guia.ts (guiaDePlan); aquí
// solo se dibuja. El Word va sobre la misma plantilla y con los mismos helpers que la guía de tópicos (src/serverUtils/guias/
// skill/scripts/word.mjs: encabezado con el logo de Sapience, Source Sans Pro, la viñeta de la agencia); el PDF es el HTML de
// htmlDeGuia (el look de las fichas, Montserrat incrustada) impreso con Chrome por la misma cola que las fichas (depsFichas.pdf).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { W, construirWordDesdeCuerpo, p, r, tblPr, tc } from '../guias/skill/scripts/word.mjs';
import { fechaCorta } from '../../lib/prework/panel';
import { htmlDeGuia, type GuiaPrework, type MisionGuia } from '../../lib/prework/guia';
import { depsFichas, fuentesCss } from './fichas';

// jszip viene con pptxgenjs (igual que en guias/word.ts): así no hace falta declararlo aparte.
const requireCjs = createRequire(import.meta.url);
const JSZip = requireCjs(requireCjs.resolve('jszip', { paths: [path.dirname(requireCjs.resolve('pptxgenjs'))] }));

const PLANTILLA = path.join(import.meta.dirname, '..', 'guias', 'skill', 'assets', 'plantilla-guia.docx');
let plantilla: Buffer | null = null;

// El teal de la marca y un ámbar oscuro para «DIARIO» (el oro #F4C025 no se lee como texto sobre blanco; en el PDF va de fondo del chip).
const TEAL = '0F3D4D';
const GRIS = '595959';
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** La tabla de la portada: un renglón por día (y por fecha fija), con sus misiones y los minutos por persona. */
function tablaDelPlan(g: GuiaPrework): string {
  const ws = [1500, 5519, 2000];
  const celda = (contenido: string, i: number, o: { fill?: string; v?: 'top' | 'center' } = {}) => tc(contenido, ws[i], o);
  const hdr = ['Día', 'Misiones', 'Tiempo por persona'].map((h, i) => celda(p(r(h, { b: true, color: 'FFFFFF', sz: 15 }), { center: i !== 1 }), i, { fill: TEAL, v: 'center' })).join('');
  let filas = `<w:tr><w:trPr><w:tblHeader/></w:trPr>${hdr}</w:tr>`;
  const fila = (dia: string, misiones: MisionGuia[], minutos: number) => {
    const titulos = misiones.map((m) => p(r(m.titulo, { sz: 15 }), { before: 20 })).join('');
    filas += `<w:tr><w:trPr><w:cantSplit/></w:trPr>${celda(p(r(dia, { b: true, sz: 15, color: TEAL }), { center: true }), 0, { v: 'center' })}${celda(titulos, 1)}${celda(p(r(`unos ${minutos} min`, { sz: 14, color: GRIS }), { center: true }), 2, { v: 'center' })}</w:tr>`;
  };
  for (const d of g.dias) fila(d.titulo, d.misiones, d.minutos);
  for (const f of [...new Set(g.conFecha.map((m) => m.fecha ?? ''))]) {
    const lista = g.conFecha.filter((m) => (m.fecha ?? '') === f);
    fila(f ? fechaCorta(f) : 'Con fecha', lista, lista.reduce((t, m) => t + m.minutos, 0));
  }
  filas += `<w:tr><w:trPr><w:cantSplit/></w:trPr>${celda(p(r('Total', { b: true, sz: 15 }), { center: true }), 0, { fill: 'F2F2F2', v: 'center' })}${celda(p(r(plural(g.totalMisiones, 'misión', 'misiones'), { b: true, sz: 15 })), 1, { fill: 'F2F2F2', v: 'center' })}${celda(p(r(`unos ${g.minutosTotal} min`, { b: true, sz: 14 }), { center: true }), 2, { fill: 'F2F2F2', v: 'center' })}</w:tr>`;
  return `<w:tbl>${tblPr(W)}<w:tblGrid>${ws.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${filas}</w:tbl>`;
}

/** El encabezado de un día («DÍA 1   unos 8 min por persona»); el primero arranca en hoja nueva, después de la portada. */
const encabezadoDeDia = (titulo: string, detalle: string, hojaNueva: boolean) =>
  p([r(titulo.toUpperCase(), { b: true, sz: 24, color: TEAL }), r(`   ${detalle}`, { sz: 15, color: GRIS })], { pageBreakBefore: hojaNueva, before: hojaNueva ? 0 : 280, after: 80, keepNext: true });

/** Una misión: el título en negritas teal (con «Diario» y los minutos), la fecha si la tiene, la instrucción, el estímulo y los pasos como lista. */
function bloqueDeMision(m: MisionGuia): string {
  let x = p([
    r(`${m.numero}. ${m.titulo}`, { b: true, sz: 20, color: TEAL }),
    ...(m.diario ? [r('   DIARIO', { b: true, sz: 13, color: 'A67C00' })] : []),
    r(`   unos ${m.minutos} min`, { sz: 14, color: GRIS }),
  ], { before: 200, after: 40, keepNext: true });
  if (m.fechaTexto) x += p(r(m.fechaTexto, { semi: true, sz: 15, color: TEAL }), { after: 40, keepNext: true });
  for (const linea of m.instruccion.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) x += p(r(linea, { sz: 16 }), { after: 40, keepNext: true });
  if (m.estimulo) {
    x += p([
      r(`Estímulo · ${m.estimulo.etiqueta}: `, { semi: true, sz: 15, color: GRIS }),
      r(m.estimulo.texto, { i: true, sz: 15 }),
      ...(m.estimulo.url ? [r(`  ${m.estimulo.url}`, { sz: 14, color: '1795D3', u: true })] : []),
    ], { before: 40, after: 40, keepNext: true });
  }
  if (!m.pasos.length) x += p(r('Sin pasos.', { i: true, sz: 15, color: GRIS }), { before: 40 });
  m.pasos.forEach((paso, i) => {
    x += p([
      r(paso.titulo, { b: true, sz: 16 }),
      ...(paso.opcional ? [r(' (opcional)', { i: true, sz: 14, color: GRIS })] : []),
      r(` — ${paso.pide}`, { sz: 16 }),
    ], { list: 0, before: 60, keepNext: i < m.pasos.length - 1 || !!paso.ayuda });
    if (paso.ayuda) x += p([r('Ayuda: ', { i: true, semi: true, sz: 14, color: GRIS }), r(paso.ayuda, { i: true, sz: 14, color: GRIS })], { list: 1, before: 20 });
  });
  return x;
}

/** El XML del cuerpo del Word (lo que reemplaza {{BODY}} en la plantilla). */
export function cuerpoDeGuia(g: GuiaPrework): string {
  let x = '';
  x += p(r('GUÍA DEL PREWORK', { b: true, sz: 28 }), { center: true, after: 120 });
  x += p(r(g.estudio, { semi: true, sz: 24, color: TEAL }), { center: true, after: 240 });
  const datos: [string, string][] = [];
  if (g.proyecto) datos.push(['Proyecto', g.cliente ? `${g.proyecto} · ${g.cliente}` : g.proyecto]);
  datos.push(['Idioma del prework', g.idiomaTexto]);
  datos.push(['Plan', g.resumen]);
  datos.push(['Guía generada', g.generadaTexto]);
  for (const [k, v] of datos) x += p([r(`${k}: `, { b: true, sz: 17 }), r(v, { sz: 17 })], { after: 60 });
  x += p(r('—'.repeat(40), { color: 'BFBFBF', sz: 14 }), { before: 160, after: 160 });
  x += p([r('EL PLAN', { b: true, sz: 22 }), r('   lo que recibe cada persona, día por día', { sz: 15, color: GRIS })], { after: 100, keepNext: true });
  if (g.totalMisiones) x += tablaDelPlan(g);
  else x += p(r('Todavía no hay misiones.', { i: true, sz: 16, color: GRIS }));
  x += p(r('Los textos de cada misión van tal cual los ve el participante en el celular, en el idioma del prework; lo que describe cada paso es para el equipo.', { i: true, sz: 15, color: GRIS }), { before: 160 });
  let primero = true;
  for (const d of g.dias) {
    x += encabezadoDeDia(d.titulo, `unos ${d.minutos} min por persona`, primero);
    primero = false;
    for (const m of d.misiones) x += bloqueDeMision(m);
  }
  if (g.conFecha.length) {
    x += encabezadoDeDia('Con fecha', `unos ${g.minutosConFecha} min por persona`, primero);
    for (const m of g.conFecha) x += bloqueDeMision(m);
  }
  x += p(r(`Prework «${g.estudio}»${g.proyecto ? ` · ${g.proyecto}` : ''} · guía del ${g.generadaTexto}`, { sz: 13, color: '9CA3AF' }), { before: 320 });
  return x;
}

/** El .docx de la guía sobre la plantilla de Sapience (plantilla-guia.docx), como Buffer. */
export async function wordDeGuia(g: GuiaPrework): Promise<Buffer> {
  plantilla ??= fs.readFileSync(PLANTILLA);
  const bytes = await construirWordDesdeCuerpo({ cuerpo: cuerpoDeGuia(g), plantilla, JSZip });
  return Buffer.from(bytes);
}

/** El PDF de la guía: el HTML con la fuente de marca incrustada, impreso con Chrome en la cola de las fichas. */
export function pdfDeGuia(g: GuiaPrework): Promise<Buffer> {
  return depsFichas.pdf(htmlDeGuia(g, { css: fuentesCss() }));
}
