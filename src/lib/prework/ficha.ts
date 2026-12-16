// La ficha de una página por persona (Seguimiento → «Ficha»; PDF de todas con exportPreworkFichas): lo que entregó, día por
// día, con sus fotos y lo que dijo, para llevarla a la sesión. Sin React ni DOM: arma los datos (fichaDePersona) y el HTML
// (htmlDeFichas), el mismo para el iframe del panel y para imprimirlo con Chrome en el servidor. Todo lo que escribió la gente
// se escapa antes de ir al HTML.
import {
  DIMENSIONES, fechaCorta, fechaLargaMx, lineaDeRespuesta, archivosDelPaso, respuestaDelPaso,
  type Entrega, type ParticipanteSeguimiento, type Perfil,
} from './panel';

export interface FotoFicha { ruta: string; url?: string; oscura: boolean; pasoTitulo: string }
export interface DichoFicha {
  pasoTitulo: string;
  /** «linea» es la línea que acompañó a las fotos. */
  tipo: 'linea' | 'texto' | 'voz' | 'video' | 'escala' | 'opciones' | 'ordenar';
  texto: string;
}
export interface EntregaFicha {
  entregaId: string;
  misionId: string;
  misionTitulo: string;
  dia: number;
  entregadaAt?: string;
  fotos: FotoFicha[];
  dichos: DichoFicha[];
  /** Lo que no se pudo leer: una nota sin sonido, un video sin transcribir, fotos muy oscuras. */
  sinLeer: string[];
}
export interface FichaPersona {
  participanteId: string;
  nombre: string;
  email: string;
  inspirador: boolean;
  perfil?: Perfil;
  fechaInicio?: string;
  entregas: number;
  fotos: number;
  dias: { dia: number; entregas: EntregaFicha[] }[];
}

const porDiaYFecha = (a: EntregaFicha, b: EntregaFicha) => a.dia - b.dia || (a.entregadaAt ?? '').localeCompare(b.entregadaAt ?? '');

/** Una entrega como va en la ficha: sus fotos, lo que dijo (texto, transcripciones, escala, opciones, orden) y lo que no se pudo leer. */
export function entregaParaFicha(e: Entrega, dia: number): EntregaFicha {
  const fotos: FotoFicha[] = [];
  const dichos: DichoFicha[] = [];
  const sinLeer: string[] = [];
  for (const paso of e.pasos ?? []) {
    const r = respuestaDelPaso(e, paso.id);
    if (!r) continue;
    const archivos = archivosDelPaso(e, paso.id);
    if ('fotos' in r) {
      let oscuras = 0;
      for (const f of r.fotos) {
        const a = (e.archivos ?? []).find((x) => x.ruta === f.ruta);
        const oscura = f.aviso === 'oscura' || a?.aviso === 'oscura';
        if (oscura) oscuras++;
        fotos.push({ ruta: f.ruta, url: a?.url, oscura, pasoTitulo: paso.titulo });
      }
      if (oscuras) sinLeer.push(oscuras === 1 ? 'Una foto salió muy oscura' : `${oscuras} fotos salieron muy oscuras`);
      if (r.texto?.trim()) dichos.push({ pasoTitulo: paso.titulo, tipo: 'linea', texto: r.texto.trim() });
    } else if ('audio' in r || 'video' in r) {
      const ruta = 'audio' in r ? r.audio.ruta : r.video.ruta;
      const que = 'audio' in r ? 'Nota de voz' : 'Video';
      const a = archivos.find((x) => x.ruta === ruta) ?? (e.archivos ?? []).find((x) => x.ruta === ruta);
      if (a?.transcripcion) dichos.push({ pasoTitulo: paso.titulo, tipo: 'audio' in r ? 'voz' : 'video', texto: a.transcripcion });
      else if (a?.sinVoz) sinLeer.push(`${que} sin sonido`);
      else sinLeer.push(`${que} sin transcribir`);
    } else if ('texto' in r) {
      if (r.texto.trim()) dichos.push({ pasoTitulo: paso.titulo, tipo: 'texto', texto: r.texto.trim() });
    } else if ('valor' in r) {
      dichos.push({ pasoTitulo: paso.titulo, tipo: 'escala', texto: lineaDeRespuesta(paso, r, archivos) });
    } else if ('elegidas' in r) {
      dichos.push({ pasoTitulo: paso.titulo, tipo: 'opciones', texto: lineaDeRespuesta(paso, r, archivos) });
    } else if ('orden' in r) {
      dichos.push({ pasoTitulo: paso.titulo, tipo: 'ordenar', texto: lineaDeRespuesta(paso, r, archivos) });
    }
  }
  return { entregaId: e.id, misionId: e.misionId, misionTitulo: e.misionTitulo, dia, entregadaAt: e.entregadaAt, fotos, dichos, sinLeer };
}

/** La ficha de una persona a partir de todas las entregas del estudio (se queda con las suyas), por día y en orden. */
export function fichaDePersona(
  persona: ParticipanteSeguimiento, entregas: Entrega[], diaDe: (misionId: string) => number | undefined, perfil?: Perfil,
): FichaPersona {
  const suyas = entregas.filter((e) => e.participanteId === persona.participanteId).map((e) => entregaParaFicha(e, diaDe(e.misionId) ?? 1)).sort(porDiaYFecha);
  const porDia = new Map<number, EntregaFicha[]>();
  for (const e of suyas) porDia.set(e.dia, [...(porDia.get(e.dia) ?? []), e]);
  return {
    participanteId: persona.participanteId,
    nombre: persona.nombre,
    email: persona.email,
    inspirador: !!persona.inspirador,
    perfil,
    fechaInicio: persona.fechaInicio,
    entregas: suyas.length,
    fotos: suyas.reduce((t, e) => t + e.fotos.length, 0),
    dias: [...porDia.entries()].sort((a, b) => a[0] - b[0]).map(([dia, lista]) => ({ dia, entregas: lista })),
  };
}

/** Las fichas de varias personas, en el orden dado (por ejemplo las de la cuadrícula de Seguimiento). */
export function fichasDePersonas(
  personas: ParticipanteSeguimiento[], entregas: Entrega[], diaDe: (misionId: string) => number | undefined, perfilDe: (participanteId: string) => Perfil | undefined = () => undefined,
): FichaPersona[] {
  return personas.map((p) => fichaDePersona(p, entregas, diaDe, perfilDe(p.participanteId)));
}

export const escaparHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export interface OpcionesHtmlFicha {
  estudio: string;
  proyecto?: string;
  /** De dónde sale cada foto: la liga firmada (en el panel) o un data: URI (para el PDF). Sin src, se dibuja un cuadro gris. */
  fotoSrc: (f: FotoFicha) => string | undefined;
  /** Cuántas fotos por entrega se muestran (el resto se cuenta como «+N más»). */
  maxFotosPorEntrega?: number;
  /** CSS extra (las fuentes de marca en el servidor). */
  css?: string;
  /** Cuándo se generó (ISO); si no viene, no se escribe. */
  generadaAt?: string;
}

const ETIQUETA_DICHO: Record<DichoFicha['tipo'], string> = {
  linea: 'Con sus fotos', texto: 'Escribió', voz: 'Dijo (nota de voz)', video: 'Dijo (video)', escala: 'Calificó', opciones: 'Eligió', ordenar: 'Ordenó',
};

const CSS_FICHA = `
@page { size: A4; margin: 1.5cm 1.4cm 1.4cm; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Montserrat, -apple-system, 'Helvetica Neue', Arial, sans-serif; font-size: 9.5pt; line-height: 1.4; color: #1f1f1f; background: #fff; }
.persona { page-break-after: always; padding: 0 0 6pt; }
.persona:last-child { page-break-after: auto; }
.cab { border-bottom: 2pt solid #0F3D4D; padding-bottom: 6pt; margin-bottom: 8pt; }
.cab h1 { margin: 0; font-size: 16pt; line-height: 1.2; color: #0F3D4D; }
.cab h1 .estrella { color: #F4C025; margin-left: 4pt; }
.chips { margin-top: 3pt; }
.chips span { display: inline-block; background: #E6EEF0; color: #0F3D4D; border-radius: 10pt; padding: 1pt 7pt; font-size: 8pt; margin: 2pt 4pt 0 0; }
.meta { color: #6b7280; font-size: 8.5pt; margin-top: 3pt; }
h2 { font-size: 8.5pt; text-transform: uppercase; letter-spacing: .06em; color: #0F3D4D; margin: 10pt 0 4pt; border-bottom: .5pt solid #d1d5db; padding-bottom: 2pt; }
.entrega { page-break-inside: avoid; margin: 0 0 8pt; }
h3 { font-size: 10pt; margin: 0 0 3pt; }
h3 small { font-weight: normal; color: #6b7280; font-size: 8pt; margin-left: 6pt; }
.fotos { display: flex; flex-wrap: wrap; gap: 4pt; margin: 3pt 0 4pt; align-items: center; }
.fotos img, .fotos .cuadro { width: 3.3cm; height: 3.3cm; object-fit: cover; border-radius: 3pt; background: #e5e7eb; }
.fotos .cuadro { display: flex; align-items: center; justify-content: center; color: #6b7280; font-size: 7pt; text-align: center; padding: 4pt; }
.fotos .cuadro.oscura { background: #111; color: #fff; }
.fotos .mas { color: #6b7280; font-size: 8pt; padding-left: 2pt; }
.dicho { margin: 2pt 0 3pt; }
.dicho b { display: block; color: #6b7280; font-weight: 600; font-size: 7.5pt; text-transform: uppercase; letter-spacing: .04em; }
.dicho .cita { font-style: italic; }
.pend { color: #92400e; font-size: 8pt; margin-top: 2pt; }
.vacio { color: #6b7280; font-style: italic; }
.pie { color: #9ca3af; font-size: 7.5pt; margin-top: 10pt; }
`;

function htmlDeEntrega(e: EntregaFicha, o: OpcionesHtmlFicha): string {
  const max = o.maxFotosPorEntrega ?? 6;
  const visibles = e.fotos.slice(0, max);
  const fotos = visibles.map((f) => {
    if (f.oscura) return `<div class="cuadro oscura" title="${escaparHtml(f.pasoTitulo)}">Muy oscura</div>`;
    const src = o.fotoSrc(f);
    return src ? `<img src="${escaparHtml(src)}" alt="${escaparHtml(f.pasoTitulo)}">` : `<div class="cuadro">Sin liga</div>`;
  }).join('');
  const mas = e.fotos.length > max ? `<span class="mas">+${e.fotos.length - max} más</span>` : '';
  const dichos = e.dichos.map((d) => `<div class="dicho"><b>${escaparHtml(ETIQUETA_DICHO[d.tipo])} · ${escaparHtml(d.pasoTitulo)}</b>${d.tipo === 'escala' || d.tipo === 'opciones' || d.tipo === 'ordenar' ? escaparHtml(d.texto) : `<span class="cita">«${escaparHtml(d.texto)}»</span>`}</div>`).join('');
  const pend = e.sinLeer.length ? `<div class="pend">${escaparHtml(e.sinLeer.join(' · '))}</div>` : '';
  const vacio = !e.fotos.length && !e.dichos.length && !e.sinLeer.length ? '<p class="vacio">Entregó sin contenido legible.</p>' : '';
  return `<section class="entrega"><h3>${escaparHtml(e.misionTitulo)}${e.entregadaAt ? `<small>${escaparHtml(fechaCorta(e.entregadaAt.slice(0, 10)))}</small>` : ''}</h3>${fotos || mas ? `<div class="fotos">${fotos}${mas}</div>` : ''}${dichos}${pend}${vacio}</section>`;
}

function htmlDePersona(f: FichaPersona, o: OpcionesHtmlFicha): string {
  const chips = f.perfil ? DIMENSIONES.map((d) => f.perfil?.[d.key]).filter((v): v is string => !!v).map((v) => `<span>${escaparHtml(v)}</span>`).join('') : '';
  const meta = [
    escaparHtml(f.email),
    f.fechaInicio ? `Entró el ${escaparHtml(fechaCorta(f.fechaInicio))}` : 'No ha entrado',
    `${f.entregas} entrega${f.entregas === 1 ? '' : 's'}`,
    `${f.fotos} foto${f.fotos === 1 ? '' : 's'}`,
  ].join(' · ');
  const dias = f.dias.map((d) => `<h2>Día ${d.dia}</h2>${d.entregas.map((e) => htmlDeEntrega(e, o)).join('')}`).join('');
  return `<article class="persona">
  <header class="cab">
    <h1>${escaparHtml(f.nombre)}${f.inspirador ? '<span class="estrella" title="Inspirador: para llevar a la sesión">★</span>' : ''}</h1>
    ${chips ? `<div class="chips">${chips}</div>` : ''}
    <div class="meta">${meta}</div>
  </header>
  ${dias || '<p class="vacio">Todavía no ha entregado nada.</p>'}
  <div class="pie">Prework «${escaparHtml(o.estudio)}»${o.proyecto ? ` · ${escaparHtml(o.proyecto)}` : ''}${o.generadaAt ? ` · ficha del ${escaparHtml(fechaLargaMx(o.generadaAt))}` : ''}</div>
</article>`;
}

/** El documento HTML completo con una ficha por persona (cada una en su hoja al imprimir). */
export function htmlDeFichas(fichas: FichaPersona[], o: OpcionesHtmlFicha): string {
  const titulo = fichas.length === 1 ? `Ficha de ${fichas[0].nombre}` : `Fichas del prework «${o.estudio}»`;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${escaparHtml(titulo)}</title><style>${o.css ?? ''}${CSS_FICHA}</style></head><body>${fichas.map((f) => htmlDePersona(f, o)).join('\n')}</body></html>`;
}
