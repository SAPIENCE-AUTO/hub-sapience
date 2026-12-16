// Las fichas por persona en PDF (Seguimiento → «Ficha» → «Bajar PDF», y «Fichas de todos»): el mismo HTML que ve el panel
// (src/lib/prework/ficha.ts), con las fotos incrustadas (chicas) y la fuente de marca, impreso con Chrome (puppeteer) como los PDF
// del NDA y de los Filtros. Un Chrome a la vez (la cola del NDA), porque cada uno gasta cientos de MB.
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer';
import { enCola } from '../nda/pdf';
import { getPerfilesParticipantes } from '../preworkPerfiles';
import { fichasDePersonas, htmlDeFichas, type FichaPersona } from '../../lib/prework/ficha';
import { armarSeguimiento, hoyMexico } from '../../lib/prework/panel';
import { cargarEstudioParaExportar, depsExportes, misionesParaSeguimiento } from './exportes';
import { fotoParaExportar } from './fotos';

/** Más fotos que esto no se incrustan en un PDF (son las de las fichas pedidas, hasta 6 por entrega). */
export const TOPE_FOTOS_FICHAS = 400;
const FOTOS_POR_ENTREGA = 6;

const FUENTES = path.join(import.meta.dirname, '../formularios/marca/fuentes');
let fuentes: string | undefined;
/** Montserrat (regular y bold) incrustada como @font-face, para los PDF que imprime Chrome (fichas, guía del prework). */
export const fuentesCss = () => (fuentes ??= ([['Regular', 400], ['Bold', 700]] as const)
  .map(([v, peso]) => `@font-face { font-family: Montserrat; font-weight: ${peso}; font-style: normal; src: url(data:font/ttf;base64,${fs.readFileSync(path.join(FUENTES, `Montserrat-${v}.ttf`)).toString('base64')}) format('truetype'); }`)
  .join('\n'));

/** Inyectable para las pruebas: el HTML → PDF con Chrome. */
export const depsFichas = {
  pdf: (html: string): Promise<Buffer> => enCola(async () => {
    const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
    try {
      const page = await browser.newPage();
      await page.setContent(html, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      return Buffer.from(await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true }));
    } finally {
      await browser.close();
    }
  }),
};

/** Las fichas de un estudio (todas, en el orden de la cuadrícula de Seguimiento) o la de una persona. */
export async function fichasDelEstudio(estudioId: string, participanteId?: string): Promise<{ estudio: string; proyecto?: string; fichas: FichaPersona[] }> {
  const e = await cargarEstudioParaExportar(estudioId);
  const perfiles = await getPerfilesParticipantes(estudioId).catch(() => new Map());
  const orden = armarSeguimiento(e.personas, misionesParaSeguimiento(e.misiones), e.entregas.map((x) => ({ participanteId: x.participanteId, misionId: x.misionId })), hoyMexico()).filas;
  const personas = participanteId ? orden.filter((p) => p.participanteId === participanteId) : orden;
  if (personas.length === 0) throw new Error(participanteId ? 'Esa persona no está en el estudio' : 'Todavía no hay nadie invitado');
  return { estudio: e.nombre, proyecto: e.proyecto, fichas: fichasDePersonas(personas, e.entregas, e.diaDe, (id) => perfiles.get(id)) };
}

/** El PDF con una hoja por persona: las fotos van incrustadas chicas (800 px) para que el archivo pese poco. */
export async function pdfDeFichas(estudioId: string, participanteId?: string, avisar?: (mensaje: string) => void): Promise<{ pdf: Buffer; personas: number; fotos: number }> {
  const { estudio, proyecto, fichas } = await fichasDelEstudio(estudioId, participanteId);
  const rutas = [...new Set(fichas.flatMap((f) => f.dias.flatMap((d) => d.entregas.flatMap((e) => e.fotos.filter((x) => !x.oscura).slice(0, FOTOS_POR_ENTREGA).map((x) => x.ruta)))))];
  if (rutas.length > TOPE_FOTOS_FICHAS) throw new Error(`Son ${rutas.length} fotos y el PDF admite ${TOPE_FOTOS_FICHAS}: baja las fichas de una persona a la vez.`);
  const datos = new Map<string, string>();
  let hechas = 0;
  for (const ruta of rutas) {
    try {
      const jpeg = await fotoParaExportar(await depsExportes.leerFoto(ruta), 800);
      if (jpeg) datos.set(ruta, `data:image/jpeg;base64,${jpeg.toString('base64')}`);
    } catch { /* sin esa foto: la ficha dice «Sin liga» en su lugar */ }
    hechas++;
    if (hechas % 10 === 0) avisar?.(`Preparando las fotos… ${hechas} de ${rutas.length}`);
  }
  avisar?.('Imprimiendo las fichas…');
  const html = htmlDeFichas(fichas, { estudio, proyecto, fotoSrc: (f) => datos.get(f.ruta), maxFotosPorEntrega: FOTOS_POR_ENTREGA, css: fuentesCss(), generadaAt: new Date().toISOString() });
  return { pdf: await depsFichas.pdf(html), personas: fichas.length, fotos: datos.size };
}
