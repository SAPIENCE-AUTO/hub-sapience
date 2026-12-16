// Lo que el equipo baja del Material: el zip de fotos y el PowerPoint con fotos y frases por misión (y lo que comparten con las
// fichas: cargar el estudio completo y guardar el archivo en Storage con liga firmada). Qué va y en qué orden lo decide
// src/lib/prework/exportes.ts (sin librerías, probado aparte); aquí se bajan las fotos del bucket, se convierten con sharp, se
// arma el zip (jszip, que viene con pptxgenjs) y se dibuja el PowerPoint (pptxgenjs, el mismo de las propuestas).
import path from 'node:path';
import { createRequire } from 'node:module';
import pptxgenMod from 'pptxgenjs';
import { ZiteError, pool } from '../../../server/compat';
import { csvDeFotos, nombreSeguro, rutasEnZip, type Lamina, type PlanPowerPoint } from '../../lib/prework/exportes';
import type { Entrega, ParticipanteSeguimiento } from '../../lib/prework/panel';
import type { FotoMaterial } from '../../lib/prework/panel';
import { fotoParaExportar } from './fotos';
import { filaAMision, misionesDelEstudio, type FilaMision } from './misiones';
import { CARPETA_EXPORTES, descargar, subirArchivo, urlFirmadaDescarga } from './storage';
import type { ArchivoGuardado } from './transcribir';

const requireCjs = createRequire(import.meta.url);
const JSZip = requireCjs(requireCjs.resolve('jszip', { paths: [path.dirname(requireCjs.resolve('pptxgenjs'))] }));
// Bajo tsx el import por default de pptxgenjs (CJS) llega envuelto en { default }; bajo Node directo, no.
const pptxgen = (pptxgenMod as any).default ?? pptxgenMod;

/** Inyectable para las pruebas: de dónde salen los bytes de cada foto. */
export const depsExportes = {
  leerFoto: async (ruta: string): Promise<Buffer> => descargar(ruta),
};

export interface EstudioParaExportar {
  id: string;
  nombre: string;
  proyecto?: string;
  misiones: Awaited<ReturnType<typeof misionesDelEstudio>>;
  entregas: Entrega[];
  personas: ParticipanteSeguimiento[];
  diaDe: (misionId: string) => number | undefined;
}

/** El estudio completo para un exporte: sus misiones (con día), sus entregas (todas o solo las pedidas) y su gente. */
export async function cargarEstudioParaExportar(estudioId: string, respuestaIds?: string[]): Promise<EstudioParaExportar> {
  const { rows: est } = await pool.query<{ nombre: string; proyecto: string | null }>(
    `select e.nombre, coalesce(pr.full_name, pr.project_code) as proyecto
     from prework_estudios e left join projects pr on pr.id = e.proyecto_id where e.id = $1`,
    [estudioId],
  );
  if (!est[0]) throw new ZiteError({ code: 'NOT_FOUND', message: 'Estudio no encontrado' });
  const misiones = await misionesDelEstudio(estudioId);
  const dias = new Map(misiones.map((m) => [m.id, m.dia]));

  const valores: unknown[] = [estudioId];
  let filtro = '';
  if (respuestaIds) { valores.push(respuestaIds); filtro = ` and r.id = any($2::uuid[])`; }
  const { rows } = await pool.query<{
    id: string; mision_id: string; mision: FilaMision; participante_id: string; participante_nombre: string; participante_email: string;
    contenido: unknown; archivos: unknown; estado: string; entregada_at: Date | string | null;
  }>(
    `select r.id, r.mision_id, row_to_json(m) as mision, r.prework_participante_id as participante_id, p.nombre as participante_nombre,
            p.email as participante_email, r.contenido, r.archivos, r.estado, r.entregada_at
     from prework_respuestas r
     join prework_misiones m on m.id = r.mision_id
     join prework_participantes p on p.id = r.prework_participante_id
     where r.prework_estudio_id = $1${filtro}
     order by r.entregada_at desc nulls last`,
    valores,
  );
  const entregas: Entrega[] = rows.map((r) => {
    const mision = filaAMision(r.mision);
    const archivos = (Array.isArray(r.archivos) ? (r.archivos as ArchivoGuardado[]) : []).filter((a) => a && typeof a.ruta === 'string');
    return {
      id: r.id, misionId: r.mision_id, misionTitulo: mision.titulo, pasos: mision.pasos,
      participanteId: r.participante_id, participanteNombre: r.participante_nombre, participanteEmail: r.participante_email,
      contenido: (r.contenido ?? null) as Entrega['contenido'],
      archivos: archivos.map((a) => ({
        pasoId: a.pasoId ?? '', tipo: a.tipo ?? 'foto', ruta: a.ruta, nombre: a.nombre, segundos: a.segundos, transcripcion: a.transcripcion,
        ...(a.sinVoz ? { sinVoz: true } : {}), ...(a.aviso ? { aviso: a.aviso } : {}),
      })),
      estado: r.estado,
      entregadaAt: r.entregada_at instanceof Date ? r.entregada_at.toISOString() : r.entregada_at ? String(r.entregada_at) : undefined,
      tags: [],
    };
  });

  const { rows: gente } = await pool.query<{ participante_id: string; nombre: string; email: string; incluido: boolean; estado_participacion: string; fecha_inicio: string | Date | null; inspirador: boolean }>(
    `select a.prework_participante_id as participante_id, p.nombre, p.email, a.incluido, a.estado_participacion, a.fecha_inicio, a.inspirador
     from prework_asignaciones a join prework_participantes p on p.id = a.prework_participante_id
     where a.prework_estudio_id = $1 order by p.nombre`,
    [estudioId],
  );
  const personas: ParticipanteSeguimiento[] = gente.map((g) => ({
    participanteId: g.participante_id, nombre: g.nombre, email: g.email, incluido: g.incluido, estadoParticipacion: g.estado_participacion,
    fechaInicio: g.fecha_inicio instanceof Date ? g.fecha_inicio.toISOString().slice(0, 10) : g.fecha_inicio ? String(g.fecha_inicio).slice(0, 10) : undefined,
    inspirador: !!g.inspirador,
  }));

  return { id: estudioId, nombre: est[0].nombre, proyecto: est[0].proyecto ?? undefined, misiones, entregas, personas, diaDe: (id) => dias.get(id) };
}

/** Las misiones como las quiere la cuadrícula de Seguimiento (sin null en las fechas), en el orden del plan. */
export function misionesParaSeguimiento(misiones: EstudioParaExportar['misiones']) {
  return [...misiones].sort((a, b) => a.dia - b.dia || a.orden - b.orden).map((m) => ({
    id: m.id, titulo: m.titulo, dia: m.dia, estado: m.estado, modoProgramacion: m.modoProgramacion,
    fechaLanzamiento: m.fechaLanzamiento ?? undefined, diaRelativo: m.diaRelativo ?? undefined,
  }));
}

/** Corre `fn` sobre la lista de a `ancho` a la vez (bajar fotos del bucket sin abrir cien conexiones). */
async function enLotes<T, R>(lista: T[], ancho: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const resultados: R[] = new Array(lista.length);
  let siguiente = 0;
  await Promise.all(Array.from({ length: Math.min(ancho, lista.length) }, async () => {
    while (siguiente < lista.length) {
      const i = siguiente++;
      resultados[i] = await fn(lista[i], i);
    }
  }));
  return resultados;
}

/** Baja cada foto y la deja como JPEG rotado; si no se puede leer como imagen, se queda el archivo tal cual (marcado); si no se pudo bajar, null. */
async function fotosConvertidas(fotos: FotoMaterial[], lado: number, avisar?: (hechas: number) => void): Promise<{ items: { bytes: Buffer | null; convertida: boolean }[]; sinConvertir: number; faltantes: number }> {
  let sinConvertir = 0;
  let faltantes = 0;
  let hechas = 0;
  const items = await enLotes(fotos, 4, async (f) => {
    let bruto: Buffer;
    try { bruto = await depsExportes.leerFoto(f.ruta); } catch { faltantes++; hechas++; avisar?.(hechas); return { bytes: null, convertida: false }; }
    const jpeg = await fotoParaExportar(bruto, lado);
    if (!jpeg) sinConvertir++;
    hechas++;
    avisar?.(hechas);
    return { bytes: jpeg ?? bruto, convertida: !!jpeg };
  });
  return { items, sinConvertir, faltantes };
}

/** El zip: carpetas por día y misión, un archivo por foto con el nombre de la persona, y fotos.csv con el índice. */
export async function zipDeFotos(fotos: FotoMaterial[], avisar?: (hechas: number) => void): Promise<{ zip: Buffer; incluidas: number; sinConvertir: number; faltantes: number }> {
  const filas = rutasEnZip(fotos);
  const { items, sinConvertir, faltantes } = await fotosConvertidas(filas.map((f) => f.foto), 2000, avisar);
  const zip = new JSZip();
  // En el zip va todo lo que se pudo bajar, aunque no sea imagen (la persona subió ese archivo); en el PowerPoint, solo imágenes.
  const incluidasFilas = filas.filter((_, i) => items[i].bytes);
  filas.forEach(({ ruta }, i) => { if (items[i].bytes) zip.file(ruta, items[i].bytes!); });
  zip.file('fotos.csv', csvDeFotos(incluidasFilas));
  const buffer: Buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  return { zip: buffer, incluidas: incluidasFilas.length, sinConvertir, faltantes };
}

const TEAL = '0F3D4D';
const ORO = 'F4C025';
const GRIS = '6B7280';
const TINTA = '1F1F1F';
const FUENTE = 'Montserrat';
const ANCHO = 13.333;
const ALTO = 7.5;

const cortar = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** El PowerPoint del plan: portada, y por misión las láminas de fotos (6 por lámina) y de frases (4 por lámina). */
export async function pptxDePlan(plan: PlanPowerPoint, avisar?: (hechas: number) => void): Promise<{ pptx: Buffer; fotos: number; faltantes: number }> {
  const todas = plan.laminas.flatMap((l) => (l.tipo === 'fotos' ? l.fotos : []));
  const { items, faltantes, sinConvertir } = await fotosConvertidas(todas, 1600, avisar);
  const porRuta = new Map<string, Buffer>();
  todas.forEach((f, i) => { if (items[i].convertida && items[i].bytes) porRuta.set(`${f.entregaId}:${f.ruta}`, items[i].bytes!); });

  const pres = new pptxgen();
  pres.layout = 'LAYOUT_WIDE';
  pres.title = plan.titulo;
  const texto = (s: any, t: string, o: Record<string, unknown>) => s.addText(t, { fontFace: FUENTE, color: TINTA, margin: 0, isTextBox: true, valign: 'top', ...o });

  const encabezado = (s: any, l: Extract<Lamina, { tipo: 'fotos' | 'frases' }>, numero: number) => {
    texto(s, cortar(l.misionTitulo, 70), { x: 0.5, y: 0.35, w: 10.2, h: 0.6, fontSize: 22, bold: true, color: TEAL });
    texto(s, `Día ${l.dia}${l.paginas > 1 ? ` · ${l.pagina} de ${l.paginas}` : ''}`, { x: 10.8, y: 0.42, w: 2.03, h: 0.4, fontSize: 12, color: GRIS, align: 'right' });
    s.addShape(pres.ShapeType.line, { x: 0.5, y: 1.0, w: ANCHO - 1, h: 0, line: { color: ORO, width: 1.5 } });
    texto(s, `Prework «${cortar(plan.titulo, 60)}»`, { x: 0.5, y: ALTO - 0.42, w: 8, h: 0.3, fontSize: 9, color: GRIS });
    texto(s, String(numero), { x: ANCHO - 1.5, y: ALTO - 0.42, w: 1, h: 0.3, fontSize: 9, color: GRIS, align: 'right' });
  };

  plan.laminas.forEach((l, i) => {
    const s = pres.addSlide();
    if (l.tipo === 'portada') {
      s.background = { color: TEAL };
      texto(s, cortar(l.titulo, 90), { x: 0.8, y: 2.3, w: ANCHO - 1.6, h: 1.4, fontSize: 36, bold: true, color: 'FFFFFF', valign: 'middle' });
      texto(s, l.subtitulo, { x: 0.8, y: 3.75, w: ANCHO - 1.6, h: 0.5, fontSize: 18, color: ORO });
      texto(s, l.detalle, { x: 0.8, y: ALTO - 1.1, w: ANCHO - 1.6, h: 0.4, fontSize: 12, color: 'FFFFFF' });
      return;
    }
    encabezado(s, l, i + 1);
    if (l.tipo === 'fotos') {
      const cols = 3;
      const gap = 0.3;
      const w = (ANCHO - 1 - gap * (cols - 1)) / cols;
      const hImg = 2.35;
      const hCelda = hImg + 0.62;
      l.fotos.forEach((f, k) => {
        const x = 0.5 + (k % cols) * (w + gap);
        const y = 1.25 + Math.floor(k / cols) * (hCelda + 0.18);
        const data = porRuta.get(`${f.entregaId}:${f.ruta}`);
        if (data) s.addImage({ data: `image/jpeg;base64,${data.toString('base64')}`, x, y, w, h: hImg, sizing: { type: 'cover', w, h: hImg } });
        else s.addShape(pres.ShapeType.rect, { x, y, w, h: hImg, fill: { color: 'E5E7EB' }, line: { color: 'E5E7EB' } });
        texto(s, `${cortar(f.participanteNombre, 32)} · Día ${f.dia}`, { x, y: y + hImg + 0.05, w, h: 0.25, fontSize: 10, bold: true, color: TEAL });
        if (f.linea) texto(s, `«${cortar(f.linea, 95)}»`, { x, y: y + hImg + 0.3, w, h: 0.3, fontSize: 9, italic: true, color: GRIS });
      });
    } else {
      const cols = 2;
      const gap = 0.35;
      const w = (ANCHO - 1 - gap) / cols;
      const h = 2.55;
      l.frases.forEach((f, k) => {
        const x = 0.5 + (k % cols) * (w + gap);
        const y = 1.3 + Math.floor(k / cols) * (h + 0.3);
        s.addShape(pres.ShapeType.rect, { x, y, w, h, fill: { color: 'F5F7F8' }, line: { color: 'E5E7EB', width: 0.75 } });
        s.addShape(pres.ShapeType.rect, { x, y, w: 0.08, h, fill: { color: ORO }, line: { color: ORO } });
        texto(s, `«${cortar(f.texto, 420)}»`, { x: x + 0.3, y: y + 0.2, w: w - 0.5, h: h - 0.95, fontSize: 13, italic: true, color: TINTA, valign: 'top', fit: 'shrink' });
        const origen = { voz: 'nota de voz', video: 'video', texto: 'escribió', escala: 'calificó' }[f.origen];
        texto(s, cortar(f.participanteNombre, 40), { x: x + 0.3, y: y + h - 0.68, w: w - 0.5, h: 0.3, fontSize: 11, bold: true, color: TEAL });
        texto(s, `Día ${f.dia} · ${origen} · ${cortar(f.pasoTitulo, 60)}`, { x: x + 0.3, y: y + h - 0.4, w: w - 0.5, h: 0.28, fontSize: 9, color: GRIS });
      });
    }
  });
  const pptx: Buffer = await pres.write({ outputType: 'nodebuffer' }) as Buffer;
  return { pptx, fotos: porRuta.size, faltantes: faltantes + sinConvertir };
}

/** Guarda el archivo en el bucket privado, en la carpeta de exportes del estudio, y devuelve la liga de descarga (1 hora, con nombre). */
export async function guardarExporte(estudioId: string, nombre: string, datos: Buffer, contentType: string): Promise<{ url: string; nombre: string; ruta: string; bytes: number }> {
  const ruta = `${CARPETA_EXPORTES}${estudioId}/${Date.now()}-${nombreSeguro(nombre, 80).replace(/\s+/g, '_')}`;
  await subirArchivo(ruta, datos, contentType);
  const url = await urlFirmadaDescarga(ruta, 3600, nombre);
  return { url, nombre, ruta, bytes: datos.length };
}
