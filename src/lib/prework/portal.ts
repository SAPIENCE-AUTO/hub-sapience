// Lo que decide el portal del participante (sharpli.mx/prework) sin React: textos de fechas y de estado, cómo se agrupan las
// misiones de varios estudios, qué formato de grabación usar y cómo leer los errores del servidor. Lo usan las páginas
// src/pages/Prework*.tsx y los componentes de captura (src/components/prework/captura); se prueba sin navegador en
// server/scripts/test-prework-portal.ts.
import { agruparMisiones, minutosDePasos, resumenDePasos, sumarDias, type Archivo, type Estimulo, type Paso, type Programacion, type RespuestaPaso } from './tipos';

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
export interface EstudioPortal { id: string; nombre: string; fechaInicio?: string; dia: { hoy?: number | null; total: number } }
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

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** «jue 12 dic» a partir de AAAA-MM-DD (sin tocar la zona horaria del celular). */
export function fechaCorta(fecha: string): string {
  const [a, m, d] = fecha.slice(0, 10).split('-').map(Number);
  if (!a || !m || !d) return fecha;
  const dt = new Date(Date.UTC(a, m - 1, d));
  return `${DIAS[dt.getUTCDay()]} ${d} ${MESES[m - 1]}`;
}

/** Lo que se lee en una misión que todavía no se abre. */
export function textoSeAbre(m: Pick<MisionPortal, 'fechaDisponible' | 'dia'>, hoy: string): string {
  if (!m.fechaDisponible) return `Se abre el día ${m.dia}`;
  if (m.fechaDisponible === sumarDias(hoy, 1)) return 'Se abre mañana';
  return `Se abre el ${fechaCorta(m.fechaDisponible)}`;
}

/** «Día 2 de 3» del estudio, o qué pasa si todavía no empieza. */
export function textoDia(dia: { hoy?: number | null; total: number }): string {
  if (dia.total === 0) return 'Sin actividades todavía';
  if (dia.hoy === null || dia.hoy === undefined) return 'Empieza pronto';
  return `Día ${dia.hoy} de ${dia.total}`;
}

export type TonoEstado = 'nueva' | 'diario' | 'lista' | 'proxima';

/** La pastilla de una tarjeta. */
export function estadoTarjeta(m: Pick<MisionPortal, 'entregas' | 'permiteVarias' | 'disponible'>): { texto: string; tono: TonoEstado } {
  if (m.entregas > 0 && m.permiteVarias) return { texto: m.entregas === 1 ? 'Llevas 1 registro' : `Llevas ${m.entregas} registros`, tono: 'diario' };
  if (m.entregas > 0) return { texto: 'Entregada', tono: 'lista' };
  if (!m.disponible) return { texto: 'Próxima', tono: 'proxima' };
  return { texto: 'Nueva', tono: 'nueva' };
}

/** «Foto y nota de voz · ~3 min». */
export const subtituloTarjeta = (pasos: Paso[]) => (pasos.length ? `${resumenDePasos(pasos)} · ~${minutosDePasos(pasos)} min` : 'Sin pasos todavía');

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
export function textoDeMensajes(c: { total: number; nuevos: number } | undefined): string {
  if (!c || c.total === 0) return '';
  if (c.nuevos === 1) return '1 mensaje nuevo';
  if (c.nuevos > 1) return `${c.nuevos} mensajes nuevos`;
  return c.total === 1 ? 'Mensaje del equipo' : 'Mensajes del equipo';
}

/** Bajo el nombre de la actividad en el aviso de «Hoy»: «1 mensaje nuevo · Ábrela para leerlo y contestar». */
export const textoDeAvisoActividad = (nuevos: number) =>
  `${nuevos === 1 ? '1 mensaje nuevo' : `${nuevos} mensajes nuevos`} · Ábrela para leerlo${nuevos === 1 ? '' : 's'} y contestar`;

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

export const AVISO_SIN_VOZ = 'No se escuchó nada en la grabación. Revisa que el micrófono no esté tapado y graba de nuevo.';

export const palabras = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;

/** «12 de 40 palabras» debajo de un texto con mínimo. */
export const textoDePalabras = (t: string, minimo: number) => `${palabras(t)} de ${minimo} palabras`;

export const YA_ENTREGADA = 'Ya entregaste esta actividad.';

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

export const AVISO_FOTO_OSCURA = 'Esta foto salió muy oscura y no se distingue nada. ¿La tomas otra vez?';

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
export function describirRespuesta(paso: Paso, r: RespuestaPaso | undefined): string {
  if (!r) return '';
  if ('fotos' in r) return `${r.fotos.length} foto${r.fotos.length === 1 ? '' : 's'}${r.texto ? ` · ${r.texto}` : ''}`;
  if ('audio' in r) return 'Nota de voz';
  if ('video' in r) return 'Video';
  if ('texto' in r) return r.texto;
  if ('valor' in r) return `${r.valor} de ${paso.tipo === 'escala' ? paso.config.max : ''}${r.porQue ? ` · ${r.porQue}` : ''}`.trim();
  if ('elegidas' in r) return [...r.elegidas, ...(r.otro ? [`Otro: ${r.otro}`] : [])].join(', ');
  if ('orden' in r) return r.orden.map((o, i) => `${i + 1}. ${o}`).join(' · ');
  return '';
}
