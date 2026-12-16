// Lo que se baja del Material (menú «Bajar»): el plan del PowerPoint con fotos y frases por misión, los nombres de los archivos y
// la estructura del zip de fotos. Sin React ni librerías: el servidor (src/serverUtils/prework/exportes.ts) dibuja el plan con
// pptxgenjs y arma el zip; aquí solo se decide qué va y en qué orden, para probarlo sin navegador.
import { fotosDeEntregas, grabacionesDeEntregas, hoyMexico, respuestaDelPaso, type Entrega, type FotoMaterial } from './panel';

/** Más fotos que esto no se bajan de una vez: el zip y el PowerPoint se arman en memoria en el servidor. Se filtra y se baja por partes. */
export const TOPE_FOTOS_EXPORTE = 300;
export const FOTOS_POR_LAMINA = 6;
export const FRASES_POR_LAMINA = 4;

/** Una frase para el PowerPoint: lo que alguien dijo en una nota de voz o un video (transcrito), escribió, o calificó con su porqué. */
export interface FraseExporte {
  entregaId: string;
  participanteId: string;
  participanteNombre: string;
  dia: number;
  misionId: string;
  misionTitulo: string;
  pasoTitulo: string;
  origen: 'voz' | 'video' | 'texto' | 'escala';
  texto: string;
}

const porPersonaYFecha = (a: { participanteNombre: string; entregadaAt?: string }, b: { participanteNombre: string; entregadaAt?: string }) =>
  a.participanteNombre.localeCompare(b.participanteNombre, 'es') || (a.entregadaAt ?? '').localeCompare(b.entregadaAt ?? '');

/** Las frases de las entregas: transcripciones con voz, textos y escalas con porqué (las opciones y el orden son datos, no frases). */
export function frasesDeEntregas(entregas: Entrega[], diaDe: (misionId: string) => number | undefined): FraseExporte[] {
  const lista: (FraseExporte & { entregadaAt?: string })[] = [];
  for (const g of grabacionesDeEntregas(entregas, diaDe)) {
    if (!g.transcripcion?.trim()) continue;
    lista.push({ entregaId: g.entregaId, participanteId: g.participanteId, participanteNombre: g.participanteNombre, dia: g.dia, misionId: g.misionId, misionTitulo: g.misionTitulo, pasoTitulo: g.pasoTitulo, origen: g.tipo === 'audio' ? 'voz' : 'video', texto: g.transcripcion.trim(), entregadaAt: g.entregadaAt });
  }
  for (const e of entregas) {
    for (const paso of e.pasos ?? []) {
      const r = respuestaDelPaso(e, paso.id);
      if (!r) continue;
      const base = { entregaId: e.id, participanteId: e.participanteId, participanteNombre: e.participanteNombre, dia: diaDe(e.misionId) ?? 1, misionId: e.misionId, misionTitulo: e.misionTitulo, pasoTitulo: paso.titulo, entregadaAt: e.entregadaAt };
      if ('texto' in r && !('fotos' in r) && r.texto.trim()) lista.push({ ...base, origen: 'texto', texto: r.texto.trim() });
      else if ('valor' in r && r.porQue?.trim()) {
        const max = paso.tipo === 'escala' ? paso.config.max : undefined;
        lista.push({ ...base, origen: 'escala', texto: `${r.valor}${max ? ` de ${max}` : ''}: ${r.porQue.trim()}` });
      }
    }
  }
  return lista.sort(porPersonaYFecha).map(({ entregadaAt: _e, ...f }) => f);
}

export type Lamina =
  | { tipo: 'portada'; titulo: string; subtitulo: string; detalle: string }
  | { tipo: 'fotos'; misionId: string; misionTitulo: string; dia: number; fotos: FotoMaterial[]; pagina: number; paginas: number }
  | { tipo: 'frases'; misionId: string; misionTitulo: string; dia: number; frases: FraseExporte[]; pagina: number; paginas: number };

export interface PlanPowerPoint {
  titulo: string;
  laminas: Lamina[];
  fotos: number;
  frases: number;
  misiones: number;
  /** Fotos casi negras que no se pusieron (serían cuadros negros). */
  oscurasOmitidas: number;
}

const enPartes = <T>(lista: T[], tamano: number): T[][] => {
  const partes: T[][] = [];
  for (let i = 0; i < lista.length; i += tamano) partes.push(lista.slice(i, i + tamano));
  return partes;
};

/**
 * El plan del PowerPoint: la portada y, misión por misión en el orden del plan, las láminas de fotos (6 por lámina, con quién, día
 * y su línea) y las de frases (4 por lámina). Las fotos muy oscuras no van. Las misiones sin fotos ni frases no aparecen.
 */
export function planDePowerPoint(a: {
  estudio: string; proyecto?: string; entregas: Entrega[]; diaDe: (misionId: string) => number | undefined; ordenMisiones?: string[]; fecha?: string;
}): PlanPowerPoint {
  const fotosTodas = fotosDeEntregas(a.entregas, a.diaDe);
  const oscurasOmitidas = fotosTodas.filter((f) => f.oscura).length;
  const fotos = fotosTodas.filter((f) => !f.oscura).sort(porPersonaYFecha);
  const frases = frasesDeEntregas(a.entregas, a.diaDe);
  const orden = a.ordenMisiones ?? [];
  const lugar = (id: string) => { const i = orden.indexOf(id); return i === -1 ? Number.MAX_SAFE_INTEGER : i; };
  const misiones = new Map<string, { misionTitulo: string; dia: number }>();
  for (const x of [...fotos, ...frases]) if (!misiones.has(x.misionId)) misiones.set(x.misionId, { misionTitulo: x.misionTitulo, dia: x.dia });
  const ids = [...misiones.keys()].sort((x, y) => misiones.get(x)!.dia - misiones.get(y)!.dia || lugar(x) - lugar(y) || misiones.get(x)!.misionTitulo.localeCompare(misiones.get(y)!.misionTitulo, 'es'));

  const personas = new Set(a.entregas.map((e) => e.participanteId)).size;
  const laminas: Lamina[] = [{
    tipo: 'portada',
    titulo: a.estudio,
    subtitulo: a.proyecto ? `Prework · ${a.proyecto}` : 'Prework',
    detalle: `${a.entregas.length} entrega${a.entregas.length === 1 ? '' : 's'} de ${personas} persona${personas === 1 ? '' : 's'} · ${fotos.length} foto${fotos.length === 1 ? '' : 's'} · ${frases.length} frase${frases.length === 1 ? '' : 's'}${a.fecha ? ` · ${a.fecha}` : ''}`,
  }];
  for (const misionId of ids) {
    const { misionTitulo, dia } = misiones.get(misionId)!;
    const deFotos = enPartes(fotos.filter((f) => f.misionId === misionId), FOTOS_POR_LAMINA);
    deFotos.forEach((parte, i) => laminas.push({ tipo: 'fotos', misionId, misionTitulo, dia, fotos: parte, pagina: i + 1, paginas: deFotos.length }));
    const deFrases = enPartes(frases.filter((f) => f.misionId === misionId), FRASES_POR_LAMINA);
    deFrases.forEach((parte, i) => laminas.push({ tipo: 'frases', misionId, misionTitulo, dia, frases: parte, pagina: i + 1, paginas: deFrases.length }));
  }
  return { titulo: a.estudio, laminas, fotos: fotos.length, frases: frases.length, misiones: ids.length, oscurasOmitidas };
}

/** Un nombre que sirve en cualquier sistema de archivos: sin barras ni caracteres raros, sin espacios dobles, acotado. */
export const nombreSeguro = (s: string, largo = 60) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, largo).trim() || 'sin-nombre';

/** «Prework desayunos - fotos - 2026-12-16.zip». */
export function nombreDeArchivo(estudio: string, tipo: 'fotos' | 'powerpoint' | 'fichas' | 'excel', fecha = hoyMexico()): string {
  const ext = { fotos: 'zip', powerpoint: 'pptx', fichas: 'pdf', excel: 'xlsx' }[tipo];
  return `${nombreSeguro(estudio, 50)} - ${tipo} - ${fecha}.${ext}`;
}

export interface FotoEnZip { foto: FotoMaterial; ruta: string }

/** Dónde va cada foto dentro del zip: «Día 1 - Tu refri por dentro/Ana Ejemplo - 1.jpg», sin repetir nombres. */
export function rutasEnZip(fotos: FotoMaterial[]): FotoEnZip[] {
  const usadas = new Set<string>();
  return [...fotos].sort((x, y) => x.dia - y.dia || x.misionTitulo.localeCompare(y.misionTitulo, 'es') || porPersonaYFecha(x, y)).map((foto) => {
    const carpeta = `Día ${foto.dia} - ${nombreSeguro(foto.misionTitulo, 50)}`;
    const ext = (foto.ruta.match(/\.([a-z0-9]{2,5})$/i)?.[1] ?? 'jpg').toLowerCase();
    let n = 1;
    let ruta = '';
    do { ruta = `${carpeta}/${nombreSeguro(foto.participanteNombre, 40)} - ${n}.${ext}`; n++; } while (usadas.has(ruta));
    usadas.add(ruta);
    return { foto, ruta };
  });
}

/** El índice del zip (fotos.csv, se abre en Excel): archivo, persona, día, misión, paso, línea, si salió muy oscura y cuándo entregó. */
export function csvDeFotos(filas: FotoEnZip[]): string {
  const celda = (v: string | number | undefined) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const encabezado = ['Archivo', 'Persona', 'Día', 'Misión', 'Paso', 'Línea', 'Aviso', 'Entregó'].map(celda).join(';');
  const cuerpo = filas.map(({ foto, ruta }) => [ruta, foto.participanteNombre, foto.dia, foto.misionTitulo, foto.pasoTitulo, foto.linea ?? '', foto.oscura ? 'Muy oscura' : '', foto.entregadaAt ?? ''].map(celda).join(';'));
  return `﻿${[encabezado, ...cuerpo].join('\r\n')}\r\n`;
}
