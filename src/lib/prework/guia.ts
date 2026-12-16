// La guía del prework en papel (Plan → «Bajar la guía ▾», y la propuesta de «Armar con IA» antes de guardarla): las misiones
// por día con cada paso descrito en palabras, para revisarla, mandársela al cliente o correr el prework por WhatsApp. Sin React
// ni Node: arma el modelo (guiaDePlan), el HTML del PDF (htmlDeGuia, mismo look que las fichas) y el nombre del archivo; el Word
// lo arma el servidor en src/serverUtils/prework/guia.ts con el mismo modelo. Los textos de la misión (título, instrucción,
// estímulo, pregunta de cada paso) van tal cual, en el idioma del estudio; lo que describe cada paso va en español, para el equipo.
import { minutosDePasos, type Estimulo, type MisionBase, type Paso, type TipoPaso } from './tipos';
import { NOMBRE_IDIOMA, type Idioma } from './idioma';
import { fechaCorta, fechaLargaMx, hoyMexico } from './panel';
import { nombreSeguro } from './exportes';
import { escaparHtml } from './ficha';

/** Lo mínimo que necesita la guía de cada misión: sirve con lo guardado (Mision, MisionPanel) y con la propuesta de la IA (MisionParaGuardar). */
export type MisionParaGuia = MisionBase & {
  modoProgramacion: 'fecha_fija' | 'relativo_inicio';
  diaRelativo?: number | null;
  fechaLanzamiento?: string | null;
  orden?: number;
  estado?: string;
};

export interface PasoGuia {
  numero: number;
  tipo: TipoPaso;
  /** La pregunta o instrucción del paso, como la lee el participante. */
  titulo: string;
  /** Qué se le pide, en español para el equipo: «Hasta 3 fotos · con una línea de texto obligatoria: “¿Qué nunca falta?”». */
  pide: string;
  ayuda?: string;
  opcional: boolean;
}

export interface EstimuloGuia {
  tipo: Estimulo['tipo'];
  /** «Imagen», «Texto» o «Liga». */
  etiqueta: string;
  /** El pie de la imagen (o «Imagen» a secas: la imagen no va en la guía), el texto, o el pie de la liga. */
  texto: string;
  url?: string;
}

export interface MisionGuia {
  /** Su número dentro del día (o de «Con fecha»). */
  numero: number;
  titulo: string;
  /** Un diario: la persona puede entregarla varias veces. */
  diario: boolean;
  instruccion: string;
  estimulo?: EstimuloGuia;
  pasos: PasoGuia[];
  /** Minutos estimados para contestarla. */
  minutos: number;
  /** Solo en «Con fecha»: YYYY-MM-DD y en palabras («10 de diciembre de 2026»). */
  fecha?: string;
  fechaTexto?: string;
}

export interface DiaGuia { dia: number; titulo: string; misiones: MisionGuia[]; minutos: number }

export interface GuiaPrework {
  estudio: string;
  proyecto?: string;
  cliente?: string;
  idioma: Idioma;
  /** «Español», «Inglés», «Portugués». */
  idiomaTexto: string;
  generadaAt: string;
  /** «16 de diciembre de 2026». */
  generadaTexto: string;
  totalMisiones: number;
  /** Días relativos más fechas fijas distintas. */
  totalDias: number;
  minutosTotal: number;
  /** «6 misiones en 3 días · unos 20 min por persona en total». */
  resumen: string;
  /** Los «Día N», en orden, con sus misiones por `orden`. */
  dias: DiaGuia[];
  /** Las de fecha fija, al final, por fecha. */
  conFecha: MisionGuia[];
  minutosConFecha: number;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** «10 de diciembre de 2026» a partir de 2026-12-10 (sin zonas horarias: es una fecha, no un instante). */
export function fechaEnPalabras(iso: string | null | undefined): string {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d || m < 1 || m > 12) return iso;
  return `${d} de ${MESES[m - 1]} de ${y}`;
}

const comillas = (s: string) => `“${s}”`;

/** Qué se le pide en un paso, en palabras para el equipo. */
export function textoDePaso(p: Paso): string {
  switch (p.tipo) {
    case 'foto': {
      const fotos = p.config.max === 1 ? 'Una foto' : `Hasta ${p.config.max} fotos`;
      const pista = p.config.pistaTexto?.trim() ? `: ${comillas(p.config.pistaTexto.trim())}` : '';
      const texto = p.config.texto === 'no' ? 'sin texto' : p.config.texto === 'obligatorio' ? `con una línea de texto obligatoria${pista}` : `línea de texto opcional${pista}`;
      return `${fotos} · ${texto}`;
    }
    case 'voz': return `Nota de voz, hasta ${p.config.maxSegundos} s`;
    case 'video': return `Video, hasta ${p.config.maxSegundos} s`;
    case 'texto': return `Respuesta escrita ${p.config.largo === 'corto' ? 'corta' : 'larga'}${p.config.minPalabras > 0 ? `, mínimo ${p.config.minPalabras} palabras` : ''}`;
    case 'escala': {
      const etiquetas = p.config.etiquetaMin?.trim() || p.config.etiquetaMax?.trim()
        ? `: ${p.config.etiquetaMin?.trim() || '1'} → ${p.config.etiquetaMax?.trim() || String(p.config.max)}`
        : '';
      return `Del 1 al ${p.config.max}${etiquetas}${p.config.porQue ? ' · y por qué' : ''}`;
    }
    case 'opciones': {
      const cuantas = p.config.varias ? `Varias opciones${p.config.max ? ` (hasta ${p.config.max})` : ''}` : 'Una opción';
      return `${cuantas}: ${p.config.opciones.join(', ')}${p.config.otro ? ' · con “Otro”' : ''}`;
    }
    case 'ordenar': return `Ordenar${p.config.cuantas ? ` las ${p.config.cuantas} primeras` : ''}: ${p.config.opciones.join(', ')}`;
  }
}

/** El estímulo en palabras: la imagen no se incrusta (solo su pie o «Imagen»), el texto va tal cual, la liga con su pie. */
export function estimuloDeGuia(e: Estimulo | undefined): EstimuloGuia | undefined {
  if (!e) return undefined;
  if (e.tipo === 'imagen') return { tipo: 'imagen', etiqueta: 'Imagen', texto: e.pie?.trim() || 'Imagen (se ve en el celular, no en esta guía)' };
  if (e.tipo === 'enlace') return { tipo: 'enlace', etiqueta: 'Liga', texto: e.pie?.trim() || e.url, url: e.url };
  return { tipo: 'texto', etiqueta: 'Texto', texto: e.texto };
}

function misionDeGuia(m: MisionParaGuia, numero: number): MisionGuia {
  return {
    numero,
    titulo: m.titulo,
    diario: !!m.permiteVarias,
    instruccion: (m.instruccion ?? '').trim(),
    estimulo: estimuloDeGuia(m.estimulo),
    pasos: m.pasos.map((p, i) => ({
      numero: i + 1,
      tipo: p.tipo,
      titulo: p.titulo,
      pide: textoDePaso(p),
      ...(p.ayuda?.trim() ? { ayuda: p.ayuda.trim() } : {}),
      opcional: !p.obligatorio,
    })),
    minutos: m.pasos.length ? minutosDePasos(m.pasos) : 0,
  };
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** «6 misiones en 3 días · unos 20 min por persona en total». */
export function resumenDeGuia(g: Pick<GuiaPrework, 'totalMisiones' | 'totalDias' | 'minutosTotal'>): string {
  if (g.totalMisiones === 0) return 'Sin misiones';
  return `${plural(g.totalMisiones, 'misión', 'misiones')} en ${plural(g.totalDias, 'día', 'días')} · unos ${g.minutosTotal} min por persona en total`;
}

/**
 * El modelo de la guía: las misiones vivas (las archivadas no van) agrupadas por «Día N» y, al final, las de fecha fija en
 * «Con fecha». Dentro de cada día van por `orden` (y, a igual orden, como llegaron: la base ya las manda por fecha de creación).
 */
export function guiaDePlan(o: { estudio: string; proyecto?: string; cliente?: string; idioma: Idioma; misiones: MisionParaGuia[]; generadaAt: string }): GuiaPrework {
  const vivas = o.misiones.filter((m) => m.estado !== 'archivada');
  const porOrden = (a: MisionParaGuia, b: MisionParaGuia) => (a.orden ?? 0) - (b.orden ?? 0);
  const porDia = new Map<number, MisionParaGuia[]>();
  for (const m of vivas.filter((m) => m.modoProgramacion === 'relativo_inicio')) {
    const dia = m.diaRelativo ?? 1;
    porDia.set(dia, [...(porDia.get(dia) ?? []), m]);
  }
  const dias: DiaGuia[] = [...porDia.entries()].sort((a, b) => a[0] - b[0]).map(([dia, lista]) => {
    const misiones = [...lista].sort(porOrden).map((m, i) => misionDeGuia(m, i + 1));
    return { dia, titulo: `Día ${dia}`, misiones, minutos: misiones.reduce((t, m) => t + m.minutos, 0) };
  });
  const conFecha = vivas
    .filter((m) => m.modoProgramacion === 'fecha_fija')
    .sort((a, b) => (a.fechaLanzamiento ?? '').localeCompare(b.fechaLanzamiento ?? '') || porOrden(a, b))
    .map((m, i) => {
      const fecha = m.fechaLanzamiento?.slice(0, 10) || undefined;
      return { ...misionDeGuia(m, i + 1), ...(fecha ? { fecha, fechaTexto: fechaEnPalabras(fecha) } : {}) };
    });
  const minutosConFecha = conFecha.reduce((t, m) => t + m.minutos, 0);
  const totalMisiones = vivas.length;
  const totalDias = dias.length + new Set(conFecha.map((m) => m.fecha ?? '')).size;
  const minutosTotal = dias.reduce((t, d) => t + d.minutos, 0) + minutosConFecha;
  return {
    estudio: o.estudio,
    ...(o.proyecto ? { proyecto: o.proyecto } : {}),
    ...(o.cliente ? { cliente: o.cliente } : {}),
    idioma: o.idioma,
    idiomaTexto: NOMBRE_IDIOMA[o.idioma],
    generadaAt: o.generadaAt,
    generadaTexto: fechaLargaMx(o.generadaAt, false),
    totalMisiones,
    totalDias,
    minutosTotal,
    resumen: resumenDeGuia({ totalMisiones, totalDias, minutosTotal }),
    dias,
    conFecha,
    minutosConFecha,
  };
}

/** «Prework desayunos - Guía del prework - 2026-12-16.docx». */
export function nombreDeGuia(estudio: string, ext: 'docx' | 'pdf', fecha = hoyMexico()): string {
  return `${nombreSeguro(estudio, 50)} - Guía del prework - ${fecha}.${ext}`;
}

// ── El HTML (para el PDF), con el look de las fichas ────────────────────────────────────────────────────────────────────

const CSS_GUIA = `
@page { size: A4; margin: 1.5cm 1.4cm 1.4cm; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Montserrat, -apple-system, 'Helvetica Neue', Arial, sans-serif; font-size: 9.5pt; line-height: 1.4; color: #1f1f1f; background: #fff; }
.cab { border-bottom: 2pt solid #0F3D4D; padding-bottom: 6pt; margin-bottom: 10pt; }
.cab .sobre { font-size: 8pt; text-transform: uppercase; letter-spacing: .08em; color: #6b7280; }
.cab h1 { margin: 1pt 0 0; font-size: 17pt; line-height: 1.2; color: #0F3D4D; }
.meta { color: #6b7280; font-size: 8.5pt; margin-top: 3pt; }
h2 { font-size: 8.5pt; text-transform: uppercase; letter-spacing: .06em; color: #0F3D4D; margin: 12pt 0 5pt; border-bottom: .5pt solid #d1d5db; padding-bottom: 2pt; }
h2 small { float: right; font-weight: normal; text-transform: none; letter-spacing: 0; color: #6b7280; font-size: 8pt; }
table.plan { width: 100%; border-collapse: collapse; font-size: 8.5pt; margin-top: 2pt; }
table.plan th { text-align: left; color: #0F3D4D; font-size: 7.5pt; text-transform: uppercase; letter-spacing: .04em; border-bottom: 1pt solid #F4C025; padding: 2pt 4pt 3pt; }
table.plan td { vertical-align: top; border-bottom: .5pt solid #e5e7eb; padding: 3pt 4pt; }
table.plan td.dia { white-space: nowrap; font-weight: 700; color: #0F3D4D; }
table.plan td.min { white-space: nowrap; color: #6b7280; }
table.plan tr.total td { border-bottom: 0; font-weight: 700; }
.nota { color: #6b7280; font-style: italic; font-size: 8pt; margin-top: 6pt; }
.mision { page-break-inside: avoid; margin: 0 0 10pt; }
h3 { font-size: 10.5pt; margin: 0 0 2pt; color: #0F3D4D; }
h3 .num { display: inline-block; min-width: 15pt; height: 15pt; line-height: 15pt; border-radius: 8pt; background: #0F3D4D; color: #fff; font-size: 8pt; text-align: center; margin-right: 5pt; }
h3 .chip { display: inline-block; vertical-align: middle; background: #FDF1C7; color: #0A303D; border-radius: 10pt; padding: 0 6pt; font-size: 7pt; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; margin-left: 6pt; }
h3 small { font-weight: normal; color: #6b7280; font-size: 8pt; margin-left: 6pt; }
.fecha { color: #0F3D4D; font-weight: 700; font-size: 8.5pt; margin: 0 0 2pt; }
.instr { margin: 2pt 0 3pt; }
.estimulo { margin: 2pt 0 3pt; font-size: 8.5pt; }
.estimulo b { color: #6b7280; font-weight: 600; font-size: 7.5pt; text-transform: uppercase; letter-spacing: .04em; margin-right: 4pt; }
.estimulo a { color: #0F3D4D; }
ol.pasos { margin: 3pt 0 0; padding-left: 16pt; }
ol.pasos li { margin: 0 0 3pt; }
ol.pasos .pide { color: #374151; }
ol.pasos .opc { color: #6b7280; font-style: italic; font-size: 8pt; margin-left: 4pt; }
ol.pasos .ayuda { color: #6b7280; font-style: italic; font-size: 8pt; }
.vacio { color: #6b7280; font-style: italic; }
.pie { color: #9ca3af; font-size: 7.5pt; margin-top: 12pt; }
`;

const conSaltos = (s: string) => escaparHtml(s).replace(/\r?\n/g, '<br>');

function htmlDeMision(m: MisionGuia): string {
  const pasos = m.pasos.map((p) =>
    `<li><b>${escaparHtml(p.titulo)}</b>${p.opcional ? '<span class="opc">opcional</span>' : ''} <span class="pide">— ${escaparHtml(p.pide)}</span>${p.ayuda ? `<div class="ayuda">Ayuda: ${escaparHtml(p.ayuda)}</div>` : ''}</li>`).join('');
  const estimulo = m.estimulo
    ? `<p class="estimulo"><b>Estímulo · ${escaparHtml(m.estimulo.etiqueta)}</b>${escaparHtml(m.estimulo.texto)}${m.estimulo.url ? ` <a href="${escaparHtml(m.estimulo.url)}">${escaparHtml(m.estimulo.url)}</a>` : ''}</p>`
    : '';
  return `<article class="mision">
  <h3><span class="num">${m.numero}</span>${escaparHtml(m.titulo)}${m.diario ? '<span class="chip">Diario</span>' : ''}<small>unos ${m.minutos} min</small></h3>
  ${m.fechaTexto ? `<div class="fecha">${escaparHtml(m.fechaTexto)}</div>` : ''}
  ${m.instruccion ? `<p class="instr">${conSaltos(m.instruccion)}</p>` : ''}
  ${estimulo}
  ${m.pasos.length ? `<ol class="pasos">${pasos}</ol>` : '<p class="vacio">Sin pasos.</p>'}
</article>`;
}

function filaDelPlan(dia: string, misiones: MisionGuia[], minutos: number): string {
  return `<tr><td class="dia">${escaparHtml(dia)}</td><td>${misiones.map((m) => escaparHtml(m.titulo)).join(' · ')}</td><td class="min">unos ${minutos} min</td></tr>`;
}

/** El documento HTML completo de la guía (el mismo look que las fichas: A4, Montserrat, cabecera teal; el oro solo de acento). */
export function htmlDeGuia(g: GuiaPrework, o: { css?: string } = {}): string {
  const meta = [g.proyecto, g.cliente, `Prework en ${g.idiomaTexto.toLowerCase()}`, g.resumen].filter(Boolean).map((s) => escaparHtml(s!)).join(' · ');
  const fechas = [...new Set(g.conFecha.map((m) => m.fecha ?? ''))];
  const filas = [
    ...g.dias.map((d) => filaDelPlan(d.titulo, d.misiones, d.minutos)),
    ...fechas.map((f) => {
      const lista = g.conFecha.filter((m) => (m.fecha ?? '') === f);
      return filaDelPlan(f ? fechaCorta(f) : 'Con fecha', lista, lista.reduce((t, m) => t + m.minutos, 0));
    }),
  ].join('');
  const plan = g.totalMisiones
    ? `<table class="plan"><thead><tr><th>Día</th><th>Misiones</th><th>Tiempo por persona</th></tr></thead><tbody>${filas}<tr class="total"><td class="dia">Total</td><td>${escaparHtml(plural(g.totalMisiones, 'misión', 'misiones'))}</td><td class="min">unos ${g.minutosTotal} min</td></tr></tbody></table>`
    : '<p class="vacio">Todavía no hay misiones.</p>';
  const dias = g.dias.map((d) => `<section class="dia"><h2>${escaparHtml(d.titulo)}<small>unos ${d.minutos} min por persona</small></h2>${d.misiones.map(htmlDeMision).join('')}</section>`).join('');
  const conFecha = g.conFecha.length
    ? `<section class="dia"><h2>Con fecha<small>unos ${g.minutosConFecha} min por persona</small></h2>${g.conFecha.map(htmlDeMision).join('')}</section>`
    : '';
  const titulo = `Guía del prework «${g.estudio}»`;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${escaparHtml(titulo)}</title><style>${o.css ?? ''}${CSS_GUIA}</style></head><body>
<header class="cab">
  <div class="sobre">Guía del prework</div>
  <h1>${escaparHtml(g.estudio)}</h1>
  <div class="meta">${meta}</div>
  <div class="meta">Generada el ${escaparHtml(g.generadaTexto)}</div>
</header>
<section class="portada">
  <h2>El plan</h2>
  ${plan}
  <p class="nota">Los textos de cada misión van tal cual los ve el participante en el celular, en el idioma del prework; lo que describe cada paso es para el equipo.</p>
</section>
${dias}
${conFecha}
<div class="pie">Prework «${escaparHtml(g.estudio)}»${g.proyecto ? ` · ${escaparHtml(g.proyecto)}` : ''} · guía del ${escaparHtml(g.generadaTexto)}</div>
</body></html>`;
}
