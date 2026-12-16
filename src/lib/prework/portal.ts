// Lo que decide el portal del participante (sharpli.mx/prework) sin React: textos de fechas y de estado, cómo se agrupan las
// misiones de varios estudios, qué formato de grabación usar y cómo leer los errores del servidor. Lo usan las páginas
// src/pages/Prework*.tsx y los componentes de captura (src/components/prework/captura); se prueba sin navegador en
// server/scripts/test-prework-portal.ts.
//
// Idioma (16-dic-2026): todo lo que se lee sale de src/lib/prework/textos.ts en el idioma del estudio (`idioma`, español si no
// se dice; el parámetro va al final para que lo de antes siga igual). Cómo se decide el idioma en el celular: idiomaDeEntrada,
// idiomaDeEstudios y PREWORK_IDIOMA_KEY, abajo.
import { esIdioma, idiomaOEspanol, type Idioma } from './idioma';
import { ES, esYaEntregada, textos } from './textos';
import { agruparMisiones, minutosDePasos, sumarDias, type Archivo, type Estimulo, type Paso, type Programacion, type RespuestaPaso } from './tipos';

export { esYaEntregada };

/** Una misión como la manda preworkGetMisiones. */
export interface MisionPortal extends Programacion {
  id: string;
  estudioId: string;
  estudioNombre: string;
  titulo: string;
  instruccion: string;
  estimulo?: Estimulo;
  /** Liga firmada (10 min) de la imagen del estímulo. */
  estimuloUrl?: string;
  pasos: Paso[];
  permiteVarias: boolean;
  visibilidad: 'privada' | 'social';
  dia: number;
  fechaDisponible?: string;
  disponible: boolean;
  entregas: number;
  ultimaEntregaAt?: string;
}
export interface EstudioPortal { id: string; nombre: string; fechaInicio?: string; dia: { hoy?: number | null; total: number }; /** En qué idioma corre (español si no viene). */ idioma?: Idioma }
/** Un mensaje del equipo (follow-up) como lo manda preworkGetMisiones. */
export interface SeguimientoPortal {
  id: string;
  misionId?: string;
  misionTitulo?: string;
  mensaje: string;
  leido: boolean;
  respuestaParticipante?: string;
  respondidoAt?: string;
  createdAt: string;
}
export interface CargaPortal { participanteNombre: string; hoy: string; estudios: EstudioPortal[]; misiones: MisionPortal[]; seguimientos: SeguimientoPortal[] }

export const primerNombre = (nombre: string) => nombre.trim().split(/\s+/)[0] ?? '';

// ── El idioma en el celular ──────────────────────────────────────────────────────────────────────────────────────────────
// En /prework/login manda el `?idioma=` de la liga (la invitación por correo lo trae cuando el estudio no es en español); si
// no viene, lo que ya se guardó en este celular; si no, el idioma del navegador. Después de entrar, preworkGetMisiones trae el
// idioma de cada estudio y gana el del estudio que corre hoy; se guarda en localStorage (PREWORK_IDIOMA_KEY) para que Entrar,
// Hoy y la actividad compartan el mismo. Sin nada guardado: español.

export const PREWORK_IDIOMA_KEY = 'prework_idioma';

/** El idioma del navegador: en-US → en, pt-BR → pt, lo demás es. */
export function idiomaDeNavegador(lang: string | null | undefined): Idioma {
  const l = (lang ?? '').toLowerCase();
  if (l.startsWith('en')) return 'en';
  if (l.startsWith('pt')) return 'pt';
  return 'es';
}

/** El `?idioma=` de la liga, si trae uno de los tres; null si no. */
export function idiomaDeUrl(search: string): Idioma | null {
  const v = new URLSearchParams(search).get('idioma');
  return esIdioma(v) ? v : null;
}

/** Con qué idioma abre la pantalla de entrada: la liga manda; si no, lo guardado; si no, el navegador. */
export function idiomaDeEntrada(o: { search: string; guardado: string | null | undefined; navegador: string | null | undefined }): Idioma {
  return idiomaDeUrl(o.search) ?? (esIdioma(o.guardado) ? o.guardado : null) ?? idiomaDeNavegador(o.navegador);
}

/** El idioma de los estudios de la persona: el del que corre hoy (dia.hoy definido); si ninguno, el del primero; null sin estudios. */
export function idiomaDeEstudios(estudios: Pick<EstudioPortal, 'idioma' | 'dia'>[]): Idioma | null {
  if (estudios.length === 0) return null;
  const hoy = estudios.find((e) => e.dia.hoy !== null && e.dia.hoy !== undefined) ?? estudios[0];
  return idiomaOEspanol(hoy.idioma);
}

/** «jue 12 dic» (en inglés «Thu, Dec 12»; en portugués «qui, 12 dez») a partir de AAAA-MM-DD, sin tocar la zona horaria del celular. */
export function fechaCorta(fecha: string, idioma: Idioma = 'es'): string {
  const [a, m, d] = fecha.slice(0, 10).split('-').map(Number);
  if (!a || !m || !d) return fecha;
  const dt = new Date(Date.UTC(a, m - 1, d));
  const t = textos(idioma);
  return t.fechaCorta(t.diasCortos[dt.getUTCDay()], d, t.mesesCortos[m - 1]);
}

/** «4 nov 2026, 10:42» en hora de la Ciudad de México (la del estudio), con los nombres del idioma. Vacío sin fecha. */
export function fechaHora(iso: string | null | undefined, idioma: Idioma = 'es'): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(textos(idioma).locale, { timeZone: 'America/Mexico_City', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}

/** Lo que se lee en una misión que todavía no se abre. */
export function textoSeAbre(m: Pick<MisionPortal, 'fechaDisponible' | 'dia'>, hoy: string, idioma: Idioma = 'es'): string {
  const t = textos(idioma);
  if (!m.fechaDisponible) return t.seAbreElDia(m.dia);
  if (m.fechaDisponible === sumarDias(hoy, 1)) return t.seAbreManana;
  return t.seAbreEl(fechaCorta(m.fechaDisponible, idioma));
}

/** «Día 2 de 3» del estudio, o qué pasa si todavía no empieza. */
export function textoDia(dia: { hoy?: number | null; total: number }, idioma: Idioma = 'es'): string {
  const t = textos(idioma);
  if (dia.total === 0) return t.sinActividadesTodavia;
  if (dia.hoy === null || dia.hoy === undefined) return t.empiezaPronto;
  return t.diaDe(dia.hoy, dia.total);
}

export type TonoEstado = 'nueva' | 'diario' | 'lista' | 'proxima';

/** La pastilla de una tarjeta. */
export function estadoTarjeta(m: Pick<MisionPortal, 'entregas' | 'permiteVarias' | 'disponible'>, idioma: Idioma = 'es'): { texto: string; tono: TonoEstado } {
  const t = textos(idioma);
  if (m.entregas > 0 && m.permiteVarias) return { texto: t.llevasRegistros(m.entregas), tono: 'diario' };
  if (m.entregas > 0) return { texto: t.entregada, tono: 'lista' };
  if (!m.disponible) return { texto: t.proxima, tono: 'proxima' };
  return { texto: t.nueva, tono: 'nueva' };
}

/** «Foto y nota de voz»: los tipos de paso de la misión, sin repetir, en el idioma (en español es lo mismo que resumenDePasos de tipos.ts). */
export function resumenDePasosEn(pasos: Pick<Paso, 'tipo'>[], idioma: Idioma = 'es'): string {
  const t = textos(idioma);
  const nombres = [...new Set(pasos.map((p) => t.nombresDePaso[p.tipo]))];
  const texto = nombres.length <= 1 ? nombres[0] ?? '' : `${nombres.slice(0, -1).join(', ')} ${t.y} ${nombres[nombres.length - 1]}`;
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** «Foto y nota de voz · ~3 min». */
export const subtituloTarjeta = (pasos: Paso[], idioma: Idioma = 'es') =>
  (pasos.length ? `${resumenDePasosEn(pasos, idioma)} · ~${minutosDePasos(pasos)} min` : textos(idioma).sinPasosTodavia);

/** Si una misión se puede abrir desde la lista: las de hoy y las pendientes, y un diario aunque ya tenga registros. */
export const sePuedeAbrir = (m: Pick<MisionPortal, 'disponible' | 'entregas' | 'permiteVarias' | 'pasos'>) =>
  m.disponible && m.pasos.length > 0 && (m.entregas === 0 || m.permiteVarias);

/** Las misiones de todos los estudios de la persona, en los cuatro grupos de la pantalla de inicio. */
export function agruparPortal(carga: Pick<CargaPortal, 'estudios' | 'misiones' | 'hoy'>): { hoy: MisionPortal[]; pendientes: MisionPortal[]; proximas: MisionPortal[]; listas: MisionPortal[] } {
  const g = { hoy: [] as MisionPortal[], pendientes: [] as MisionPortal[], proximas: [] as MisionPortal[], listas: [] as MisionPortal[] };
  for (const e of carga.estudios) {
    const propias = carga.misiones.filter((m) => m.estudioId === e.id);
    const r = agruparMisiones(propias, e.fechaInicio ?? null, carga.hoy);
    g.hoy.push(...r.hoy);
    g.pendientes.push(...r.pendientes);
    g.proximas.push(...r.proximas);
    g.listas.push(...r.listas);
  }
  return g;
}

/** Cuántos mensajes del equipo no ha leído. */
export const sinLeer = (seguimientos: Pick<SeguimientoPortal, 'leido'>[]) => seguimientos.filter((s) => !s.leido).length;

// ── Mensajes del equipo (follow-ups) ─────────────────────────────────────────────────────────────
// Un follow-up casi siempre va sobre una misión («¿nos mandas también la foto de la puerta?»). En «Hoy» no se enseña el
// texto: solo que hay un mensaje nuevo en esa actividad, y la persona lo lee al abrirla, junto con lo que ella entregó, para
// saber de qué le hablan. Abrir la misión los marca como leídos; contestar se hace ahí mismo. Un mensaje sin misión (desde la
// ficha de la persona) sí se lee y se contesta en «Hoy».

/** Cuántos mensajes del equipo tiene cada misión y cuántos son nuevos (sin leer). */
export function mensajesPorMision(seguimientos: Pick<SeguimientoPortal, 'misionId' | 'leido'>[]): Map<string, { total: number; nuevos: number }> {
  const porMision = new Map<string, { total: number; nuevos: number }>();
  for (const s of seguimientos) {
    if (!s.misionId) continue;
    const c = porMision.get(s.misionId) ?? { total: 0, nuevos: 0 };
    c.total += 1;
    if (!s.leido) c.nuevos += 1;
    porMision.set(s.misionId, c);
  }
  return porMision;
}

/** Los mensajes de una misión, el más viejo primero: se leen como una conversación. */
export function mensajesDeMision<S extends Pick<SeguimientoPortal, 'misionId' | 'createdAt'>>(seguimientos: S[], misionId: string): S[] {
  return seguimientos.filter((s) => s.misionId === misionId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/**
 * Lo que «Hoy» anuncia arriba: en qué actividades hay mensajes nuevos (en el orden de la lista: hoy, pendientes, próximas,
 * entregadas) y los mensajes nuevos que no son sobre una misión, que se leen y contestan ahí mismo.
 */
export function avisoDeMensajes(carga: Pick<CargaPortal, 'estudios' | 'misiones' | 'hoy' | 'seguimientos'>): { actividades: { mision: MisionPortal; nuevos: number }[]; generales: SeguimientoPortal[] } {
  const porMision = mensajesPorMision(carga.seguimientos);
  const g = agruparPortal(carga);
  const actividades = [...g.hoy, ...g.pendientes, ...g.proximas, ...g.listas].flatMap((m) => {
    const c = porMision.get(m.id);
    return c && c.nuevos > 0 ? [{ mision: m, nuevos: c.nuevos }] : [];
  });
  const generales = carga.seguimientos.filter((s) => !s.misionId && !s.leido).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return { actividades, generales };
}

/** La pastilla de la tarjeta: «1 mensaje nuevo», «2 mensajes nuevos» o, ya leídos, «Mensaje del equipo». Vacía si no hay. */
export function textoDeMensajes(c: { total: number; nuevos: number } | undefined, idioma: Idioma = 'es'): string {
  const t = textos(idioma);
  if (!c || c.total === 0) return '';
  if (c.nuevos === 1) return t.mensajeNuevo;
  if (c.nuevos > 1) return t.mensajesNuevos(c.nuevos);
  return c.total === 1 ? t.mensajeDelEquipo : t.mensajesDelEquipo;
}

/** Bajo el nombre de la actividad en el aviso de «Hoy»: «1 mensaje nuevo · Ábrela para leerlo y contestar». */
export const textoDeAvisoActividad = (nuevos: number, idioma: Idioma = 'es') => {
  const t = textos(idioma);
  return `${nuevos === 1 ? t.mensajeNuevo : t.mensajesNuevos(nuevos)} · ${t.abrelaParaLeer(nuevos)}`;
};

/** Si una tarjeta se abre: para contestar (sePuedeAbrir) o para leer un mensaje del equipo, aunque ya esté entregada o todavía no se abra. */
export const seAbre = (m: Pick<MisionPortal, 'disponible' | 'entregas' | 'permiteVarias' | 'pasos'>, mensajes?: { total: number }) =>
  sePuedeAbrir(m) || !!(mensajes && mensajes.total > 0);

/** Con 1 o 2 pasos se contesta todo en una pantalla; con más, un paso por pantalla. */
export const modoDePasos = (pasos: { length: number }): 'todos' | 'uno' => (pasos.length <= 2 ? 'todos' : 'uno');

/** El formato de grabación que entiende este navegador: webm/opus en Chrome y Android, mp4 en iPhone. */
export function elegirMimeAudio(soporta: (mime: string) => boolean): { mime?: string; extension: string } {
  const candidatos: [string, string][] = [
    ['audio/webm;codecs=opus', 'webm'],
    ['audio/webm', 'webm'],
    ['audio/mp4', 'm4a'],
    ['audio/ogg;codecs=opus', 'ogg'],
  ];
  for (const [mime, extension] of candidatos) {
    try { if (soporta(mime)) return { mime, extension }; } catch { /* un navegador raro: se prueba el siguiente */ }
  }
  return { extension: 'webm' };
}

/** «1:05». */
export function formatearSegundos(total: number): string {
  const s = Math.max(0, Math.floor(total));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ── Nota de voz: ¿se escuchó algo? ─────────────────────────────────────────────────────────────────────────────────────
// Mientras graba, Voz.tsx lee cada 250 ms una ventana de muestras del micrófono y se queda con el nivel más alto de toda la
// grabación. Al parar, si ese máximo no llega al umbral, la nota se toma como muda y la persona puede repetirla antes de
// subirla. En la primera prueba real una nota sin sonido se aceptó sin avisar y el transcriptor inventó texto.

/**
 * Por debajo de este nivel la grabación se toma como muda. El nivel va de 0 (silencio absoluto) a 1 (tope del micrófono):
 * un micrófono tapado o silenciado da menos de 0.01; el ruido de un cuarto, 0.01 a 0.02; una voz normal, 0.1 a 0.3, y una
 * voz bajita llega a 0.03 a 0.05 en algunas ventanas. Como se compara el MÁXIMO de todas las ventanas de la grabación,
 * basta con que la persona hable un momento para pasar: no hace falta que hable todo el tiempo.
 */
export const UMBRAL_VOZ = 0.02;

/**
 * Nivel 0–1 de una ventana de muestras tal como las da AnalyserNode.getByteTimeDomainData: bytes de 0 a 255 con el silencio
 * en 128. Es la raíz de la media de los cuadrados de cada muestra llevada a −1…1 (`(b − 128) / 128`); sin muestras es 0.
 */
export function nivelDeMuestras(muestras: Uint8Array): number {
  if (muestras.length === 0) return 0;
  let suma = 0;
  for (let i = 0; i < muestras.length; i++) {
    const x = (muestras[i] - 128) / 128;
    suma += x * x;
  }
  return Math.sqrt(suma / muestras.length);
}

/** Si en la grabación se escuchó algo: el nivel más alto de todas sus ventanas contra el umbral. */
export const hayVoz = (nivelMaximo: number, umbral = UMBRAL_VOZ): boolean => nivelMaximo >= umbral;

/** Los niveles en que prende cada barrita del medidor: la primera justo en el umbral, para que la persona vea lo mismo que se revisa. */
const TOPES_BARRAS = [UMBRAL_VOZ, 0.05, 0.1, 0.2, 0.35];
export const BARRAS_DEL_MEDIDOR = TOPES_BARRAS.length;

/** Cuántas barritas del medidor se encienden con un nivel (0 a BARRAS_DEL_MEDIDOR). */
export const barrasDeNivel = (nivel: number): number => TOPES_BARRAS.filter((t) => nivel >= t).length;

/** En español; en otro idioma, textos(idioma).avisoSinVoz. */
export const AVISO_SIN_VOZ = ES.avisoSinVoz;

export const palabras = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;

/** «12 de 40 palabras» debajo de un texto con mínimo. */
export const textoDePalabras = (t: string, minimo: number, idioma: Idioma = 'es') => textos(idioma).palabrasDe(palabras(t), minimo);

/** En español; el servidor contesta en el idioma que se le pidió, por eso la pantalla compara con esYaEntregada. */
export const YA_ENTREGADA = ES.yaEntregada;

/** Un error del servidor que quiere decir «vuelve a entrar»: la sesión del celular venció o no existe. */
export function esNoAutorizado(e: unknown): boolean {
  const x = e as { status?: number; code?: string } | null;
  return !!x && (x.status === 401 || x.code === 'UNAUTHORIZED');
}

/** El mensaje que se le enseña a la persona: el del servidor si lo hay, si no uno general. */
export function mensajeDeError(e: unknown, general: string): string {
  const m = (e as { message?: string } | null)?.message;
  return m && !/^[a-zA-Z]+ falló \(\d+\)$/.test(m) && !/^Failed to fetch/i.test(m) ? m : general;
}

/** Cuántas fotos faltan por subir en un paso de foto. */
export const fotosQueFaltan = (max: number, actuales: number) => Math.max(0, max - actuales);

// ── Fotos que salieron casi negras ─────────────────────────────────────────────────────────────────────────────────────
// El servidor mide cada foto al subirla (uploadFile devuelve aviso: 'oscura'). Foto.tsx la guarda con ese aviso y le pone un
// aviso debajo de la cuadrícula hasta que la persona decide: la toma otra vez o la deja así (y el aviso se queda en la
// respuesta para que el equipo lo vea).

/** En español; en otro idioma, textos(idioma).avisoFotoOscura. */
export const AVISO_FOTO_OSCURA = ES.avisoFotoOscura;

/** Cuántas fotos de un paso salieron casi negras según el servidor. */
export const fotosOscuras = (fotos: Pick<Archivo, 'aviso'>[]): number => fotos.filter((f) => f.aviso === 'oscura').length;

/**
 * Las fotos oscuras que todavía esperan una decisión, en el orden de la cuadrícula: cada una lleva su aviso hasta que la
 * persona la toma otra vez (sale de la respuesta) o la deja así (su ruta entra en `dejadas`). Subir otra foto normal no
 * borra el aviso de la anterior.
 */
export function fotosPorRevisar<F extends Pick<Archivo, 'ruta' | 'aviso'>>(fotos: F[], dejadas: Iterable<string>): F[] {
  const d = new Set(dejadas);
  return fotos.filter((f) => f.aviso === 'oscura' && !d.has(f.ruta));
}

/** La respuesta de un paso, leída con su forma (para dibujarla en el feed social o en un resumen). */
export function describirRespuesta(paso: Paso, r: RespuestaPaso | undefined, idioma: Idioma = 'es'): string {
  const t = textos(idioma);
  if (!r) return '';
  if ('fotos' in r) return `${t.nFotos(r.fotos.length)}${r.texto ? ` · ${r.texto}` : ''}`;
  if ('audio' in r) return t.notaDeVoz;
  if ('video' in r) return t.video;
  if ('texto' in r) return r.texto;
  if ('valor' in r) return `${t.valorDe(r.valor, paso.tipo === 'escala' ? paso.config.max : '')}${r.porQue ? ` · ${r.porQue}` : ''}`.trim();
  if ('elegidas' in r) return [...r.elegidas, ...(r.otro ? [t.otroFue(r.otro)] : [])].join(', ');
  if ('orden' in r) return r.orden.map((o, i) => `${i + 1}. ${o}`).join(' · ');
  return '';
}
