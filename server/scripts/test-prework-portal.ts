// Pruebas de la lógica pura del portal del participante del Prework (src/lib/prework/portal.ts): los textos de fecha y de
// estado, cómo se agrupan las misiones de varios estudios, el formato de grabación según el navegador y cómo se leen los
// errores del servidor. Sin navegador y sin base; todo con datos inventados.
// uso: node server/node_modules/.bin/tsx server/scripts/test-prework-portal.ts
import assert from 'node:assert/strict';
import {
  agruparPortal, AVISO_FOTO_OSCURA, AVISO_SIN_VOZ, avisoDeMensajes, BARRAS_DEL_MEDIDOR, barrasDeNivel, describirRespuesta, elegirMimeAudio, esNoAutorizado, estadoTarjeta,
  fechaCorta, formatearSegundos, fotosOscuras, fotosPorRevisar, hayVoz, mensajeDeError, mensajesDeMision, mensajesPorMision, modoDePasos, nivelDeMuestras, primerNombre,
  seAbre, sePuedeAbrir, sinLeer, subtituloTarjeta, textoDeAvisoActividad, textoDeMensajes, textoDePalabras, textoDia, textoSeAbre, UMBRAL_VOZ,
  esYaEntregada, fechaHora, idiomaDeEntrada, idiomaDeEstudios, idiomaDeNavegador, idiomaDeUrl, resumenDePasosEn,
  type MisionPortal, type SeguimientoPortal,
} from '../../src/lib/prework/portal';
import { pasoNuevo, validarEntrega, type PasoDe } from '../../src/lib/prework/tipos';
import { plantilla } from '../../src/lib/prework/plantillas';
import { EN, ES, PT, textos } from '../../src/lib/prework/textos';

let n = 0;
let fallas = 0;
function prueba(nombre: string, fn: () => void) {
  n++;
  try { fn(); console.log(`ok   ${nombre}`); } catch (e) { fallas++; console.log(`FALLA ${nombre}: ${(e as Error).message.split('\n')[0]}`); }
}

const base = (extra: Partial<MisionPortal>): MisionPortal => ({
  id: 'm', estudioId: 'e1', estudioNombre: 'Prework', titulo: 'Misión', instruccion: '', pasos: plantilla('refri')!.mision.pasos, permiteVarias: false,
  visibilidad: 'privada', modoProgramacion: 'relativo_inicio', diaRelativo: 1, dia: 1, fechaDisponible: '2026-12-10', disponible: true, entregas: 0, ...extra,
});

prueba('fechaCorta: «jue 10 dic» sin que la zona horaria del celular mueva el día', () => {
  assert.equal(fechaCorta('2026-12-10'), 'jue 10 dic');
  assert.equal(fechaCorta('2027-01-01'), 'vie 1 ene');
  assert.equal(fechaCorta('2026-12-10T00:00:00Z'), 'jue 10 dic');
  assert.equal(fechaCorta('raro'), 'raro');
});

prueba('textoSeAbre: mañana, una fecha, o el día N si la persona todavía no entra', () => {
  assert.equal(textoSeAbre({ fechaDisponible: '2026-12-11', dia: 2 }, '2026-12-10'), 'Se abre mañana');
  assert.equal(textoSeAbre({ fechaDisponible: '2026-12-13', dia: 4 }, '2026-12-10'), 'Se abre el dom 13 dic');
  assert.equal(textoSeAbre({ fechaDisponible: undefined, dia: 3 }, '2026-12-10'), 'Se abre el día 3');
});

prueba('textoDia: «Día 2 de 3», sin actividades, o empieza pronto', () => {
  assert.equal(textoDia({ hoy: 2, total: 3 }), 'Día 2 de 3');
  assert.equal(textoDia({ hoy: null, total: 3 }), 'Empieza pronto');
  assert.equal(textoDia({ total: 3 }), 'Empieza pronto');
  assert.equal(textoDia({ hoy: null, total: 0 }), 'Sin actividades todavía');
});

prueba('estadoTarjeta: nueva, próxima, entregada, y un diario cuenta sus registros', () => {
  assert.deepEqual(estadoTarjeta({ entregas: 0, permiteVarias: false, disponible: true }), { texto: 'Nueva', tono: 'nueva' });
  assert.deepEqual(estadoTarjeta({ entregas: 0, permiteVarias: false, disponible: false }), { texto: 'Próxima', tono: 'proxima' });
  assert.deepEqual(estadoTarjeta({ entregas: 1, permiteVarias: false, disponible: true }), { texto: 'Entregada', tono: 'lista' });
  assert.deepEqual(estadoTarjeta({ entregas: 1, permiteVarias: true, disponible: true }), { texto: 'Llevas 1 registro', tono: 'diario' });
  assert.deepEqual(estadoTarjeta({ entregas: 3, permiteVarias: true, disponible: true }), { texto: 'Llevas 3 registros', tono: 'diario' });
});

prueba('subtituloTarjeta y sePuedeAbrir', () => {
  assert.match(subtituloTarjeta(plantilla('momento')!.mision.pasos), /^Foto y nota de voz · ~\d+ min$/);
  assert.equal(subtituloTarjeta([]), 'Sin pasos todavía');
  assert.equal(sePuedeAbrir(base({})), true);
  assert.equal(sePuedeAbrir(base({ disponible: false })), false);
  assert.equal(sePuedeAbrir(base({ entregas: 1 })), false);
  assert.equal(sePuedeAbrir(base({ entregas: 1, permiteVarias: true })), true);
  assert.equal(sePuedeAbrir(base({ pasos: [] })), false);
});

prueba('agruparPortal junta los grupos de varios estudios, cada uno con su propia fecha de inicio', () => {
  const carga = {
    hoy: '2026-12-11',
    estudios: [
      { id: 'e1', nombre: 'Uno', fechaInicio: '2026-12-10', dia: { hoy: 2, total: 3 } },
      { id: 'e2', nombre: 'Dos', fechaInicio: '2026-12-11', dia: { hoy: 1, total: 2 } },
    ],
    misiones: [
      base({ id: 'a', estudioId: 'e1', diaRelativo: 2, dia: 2, fechaDisponible: '2026-12-11' }),
      base({ id: 'b', estudioId: 'e1', diaRelativo: 1, dia: 1, fechaDisponible: '2026-12-10' }),
      base({ id: 'c', estudioId: 'e1', diaRelativo: 1, dia: 1, fechaDisponible: '2026-12-10', entregas: 1 }),
      base({ id: 'd', estudioId: 'e1', diaRelativo: 3, dia: 3, fechaDisponible: '2026-12-12', disponible: false }),
      base({ id: 'e', estudioId: 'e2', diaRelativo: 1, dia: 1, fechaDisponible: '2026-12-11' }),
      base({ id: 'f', estudioId: 'e2', diaRelativo: 2, dia: 2, fechaDisponible: '2026-12-12', disponible: false }),
      base({ id: 'g', estudioId: 'e1', diaRelativo: 1, dia: 1, fechaDisponible: '2026-12-10', entregas: 2, permiteVarias: true }),
    ],
  };
  const g = agruparPortal(carga);
  assert.deepEqual(g.hoy.map((m) => m.id), ['a', 'g', 'e']);
  assert.deepEqual(g.pendientes.map((m) => m.id), ['b']);
  assert.deepEqual(g.proximas.map((m) => m.id), ['d', 'f']);
  assert.deepEqual(g.listas.map((m) => m.id), ['c']);
});

prueba('sinLeer y primerNombre', () => {
  assert.equal(sinLeer([{ leido: true }, { leido: false }, { leido: false }]), 2);
  assert.equal(primerNombre('  Mariana Pérez López '), 'Mariana');
  assert.equal(primerNombre(''), '');
});

prueba('modoDePasos: hasta 2 pasos en una pantalla, de 3 en adelante uno por uno', () => {
  assert.equal(modoDePasos([1]), 'todos');
  assert.equal(modoDePasos([1, 2]), 'todos');
  assert.equal(modoDePasos([1, 2, 3]), 'uno');
});

prueba('elegirMimeAudio: webm/opus en Chrome, mp4 en iPhone, y sin tipo si el navegador no sabe', () => {
  assert.deepEqual(elegirMimeAudio((m) => m.startsWith('audio/webm')), { mime: 'audio/webm;codecs=opus', extension: 'webm' });
  assert.deepEqual(elegirMimeAudio((m) => m === 'audio/mp4'), { mime: 'audio/mp4', extension: 'm4a' });
  assert.deepEqual(elegirMimeAudio(() => false), { extension: 'webm' });
  assert.deepEqual(elegirMimeAudio(() => { throw new Error('no existe'); }), { extension: 'webm' });
});

prueba('formatearSegundos y textoDePalabras', () => {
  assert.equal(formatearSegundos(0), '0:00');
  assert.equal(formatearSegundos(65), '1:05');
  assert.equal(formatearSegundos(90.7), '1:30');
  assert.equal(textoDePalabras('uno dos  tres', 40), '3 de 40 palabras');
  assert.equal(textoDePalabras('   ', 10), '0 de 10 palabras');
});

prueba('esNoAutorizado y mensajeDeError: el del servidor se enseña tal cual; los técnicos se cambian por uno en claro', () => {
  assert.equal(esNoAutorizado({ status: 401 }), true);
  assert.equal(esNoAutorizado({ code: 'UNAUTHORIZED' }), true);
  assert.equal(esNoAutorizado({ status: 404 }), false);
  assert.equal(esNoAutorizado(null), false);
  assert.equal(mensajeDeError({ message: 'El código no coincide. Te quedan 4 intentos.' }, 'general'), 'El código no coincide. Te quedan 4 intentos.');
  assert.equal(mensajeDeError({ message: 'preworkPedirCodigo falló (500)' }, 'general'), 'general');
  assert.equal(mensajeDeError({ message: 'Failed to fetch' }, 'general'), 'general');
  assert.equal(mensajeDeError(undefined, 'general'), 'general');
});

prueba('describirRespuesta: cada tipo en una línea', () => {
  const escala: PasoDe<'escala'> = { id: 'p1', tipo: 'escala', titulo: '¿Qué tanto?', obligatorio: true, config: { max: 5, porQue: true } };
  assert.equal(describirRespuesta(escala, { valor: 4, porQue: 'rico' }), '4 de 5 · rico');
  assert.equal(describirRespuesta(pasoNuevo('foto', 'p1'), { fotos: [{ ruta: 'a' }, { ruta: 'b' }], texto: 'la puerta' }), '2 fotos · la puerta');
  assert.equal(describirRespuesta(pasoNuevo('texto', 'p1'), { texto: 'hola' }), 'hola');
  assert.equal(describirRespuesta(pasoNuevo('voz', 'p1'), { audio: { ruta: 'a' } }), 'Nota de voz');
  assert.equal(describirRespuesta(pasoNuevo('ordenar', 'p1'), { orden: ['B', 'A'] }), '1. B · 2. A');
  assert.equal(describirRespuesta(pasoNuevo('opciones', 'p1'), { elegidas: ['Súper'], otro: 'tianguis' }), 'Súper, Otro: tianguis');
  assert.equal(describirRespuesta(pasoNuevo('texto', 'p1'), undefined), '');
});

// ── Nota de voz sin sonido ──────────────────────────────────────────────────────────────────────────────────────────────

/** Una ventana de muestras como la da el micrófono: bytes 0–255 con el silencio en 128. */
const ventana = (valor: (i: number) => number, largo = 1024) => Uint8Array.from({ length: largo }, (_, i) => valor(i));

prueba('nivelDeMuestras: el silencio (todo 128) da 0, el tope del micrófono casi 1, ±13 alrededor de 128 cerca de 0.1 y sin muestras 0', () => {
  assert.equal(nivelDeMuestras(ventana(() => 128)), 0);
  const tope = nivelDeMuestras(ventana((i) => (i % 2 ? 255 : 0)));
  assert.ok(tope > 0.99 && tope <= 1, `tope ${tope}`);
  const bajito = nivelDeMuestras(ventana((i) => (i % 2 ? 141 : 115)));
  assert.ok(Math.abs(bajito - 0.1) < 0.005, `bajito ${bajito}`);
  assert.equal(nivelDeMuestras(new Uint8Array(0)), 0);
  // El zumbido de un cuarto (±2 alrededor de 128, unos 0.016) se queda debajo del umbral; ±3 (unos 0.023) ya cuenta como algo.
  assert.equal(hayVoz(nivelDeMuestras(ventana((i) => (i % 2 ? 130 : 126)))), false);
  assert.equal(hayVoz(nivelDeMuestras(ventana((i) => (i % 2 ? 131 : 125)))), true);
});

prueba('hayVoz: un micrófono tapado o el ruido del cuarto no pasan, una voz bajita sí, y el umbral se puede cambiar', () => {
  assert.equal(UMBRAL_VOZ, 0.02);
  assert.equal(hayVoz(0), false);
  assert.equal(hayVoz(0.005), false);
  assert.equal(hayVoz(0.019), false);
  assert.equal(hayVoz(0.02), true);
  assert.equal(hayVoz(0.2), true);
  assert.equal(hayVoz(0.03, 0.05), false);
  assert.equal(hayVoz(0.05, 0.05), true);
});

prueba('barrasDeNivel: la primera barrita prende justo en el umbral y las cinco con una voz fuerte', () => {
  assert.equal(BARRAS_DEL_MEDIDOR, 5);
  assert.equal(barrasDeNivel(0), 0);
  assert.equal(barrasDeNivel(0.019), 0);
  assert.equal(barrasDeNivel(UMBRAL_VOZ), 1);
  assert.equal(barrasDeNivel(0.05), 2);
  assert.equal(barrasDeNivel(0.1), 3);
  assert.equal(barrasDeNivel(0.2), 4);
  assert.equal(barrasDeNivel(0.35), 5);
  assert.equal(barrasDeNivel(1), 5);
});

// ── Fotos que salieron casi negras ──────────────────────────────────────────────────────────────────────────────────────

prueba('fotosOscuras y fotosPorRevisar: cada foto oscura lleva su aviso hasta que la persona la toma otra vez o la deja así', () => {
  const fotos = [{ ruta: 'a', aviso: 'oscura' as const }, { ruta: 'b', nombre: 'refri.jpg' }, { ruta: 'c', aviso: 'oscura' as const }];
  assert.equal(fotosOscuras(fotos), 2);
  assert.equal(fotosOscuras([]), 0);
  assert.deepEqual(fotosPorRevisar(fotos, []).map((f) => f.ruta), ['a', 'c']);
  // «Dejarla así» esconde solo ese aviso; la foto sigue en la respuesta con su marca.
  assert.deepEqual(fotosPorRevisar(fotos, ['a']).map((f) => f.ruta), ['c']);
  assert.equal(fotosOscuras(fotos), 2);
  // Subir otra foto normal no borra el aviso pendiente.
  assert.deepEqual(fotosPorRevisar([...fotos, { ruta: 'd' }], ['a']).map((f) => f.ruta), ['c']);
  // «Tomar otra» la quita de la respuesta y con ella se va el aviso.
  assert.deepEqual(fotosPorRevisar(fotos.filter((f) => f.ruta !== 'c'), ['a']), []);
  assert.deepEqual(fotosPorRevisar(fotos, new Set(['a', 'c'])), []);
  assert.deepEqual(fotosPorRevisar([{ ruta: 'x' }, { ruta: 'y' }], []), []);
});

prueba('los avisos al participante son cortos, de tú y sin tecnicismos', () => {
  for (const t of [AVISO_SIN_VOZ, AVISO_FOTO_OSCURA]) {
    assert.ok(t.length < 120, t);
    assert.doesNotMatch(t, /RMS|AudioContext|MediaRecorder|umbral|nivel|servidor|usted/i);
  }
  assert.match(AVISO_SIN_VOZ, /graba de nuevo\.$/);
  assert.match(AVISO_FOTO_OSCURA, /¿La tomas otra vez\?$/);
});


// ── Mensajes del equipo (follow-ups) en el celular ──
const msg = (extra: Partial<SeguimientoPortal>): SeguimientoPortal => ({ id: 'x', mensaje: 'm', leido: false, createdAt: '2026-12-16T10:00:00Z', ...extra });

prueba('mensajesPorMision cuenta los mensajes y los nuevos de cada misión, y deja fuera los que no son sobre una misión', () => {
  const m = mensajesPorMision([
    msg({ id: 'a', misionId: 'm1' }), msg({ id: 'b', misionId: 'm1', leido: true }), msg({ id: 'c', misionId: 'm2', leido: true }), msg({ id: 'd' }),
  ]);
  assert.deepEqual(m.get('m1'), { total: 2, nuevos: 1 });
  assert.deepEqual(m.get('m2'), { total: 1, nuevos: 0 });
  assert.equal(m.get('m3'), undefined);
  assert.equal(m.size, 2);
});

prueba('mensajesDeMision: solo los de esa misión, el más viejo primero (se leen como conversación)', () => {
  const lista = [msg({ id: 'b', misionId: 'm1', createdAt: '2026-12-16T12:00:00Z' }), msg({ id: 'c', misionId: 'm2' }), msg({ id: 'a', misionId: 'm1', createdAt: '2026-12-15T12:00:00Z' })];
  assert.deepEqual(mensajesDeMision(lista, 'm1').map((s) => s.id), ['a', 'b']);
  assert.deepEqual(mensajesDeMision(lista, 'm9'), []);
});

prueba('avisoDeMensajes: en qué actividades hay mensajes nuevos (en el orden de la lista) y los generales sin leer, los leídos no', () => {
  const carga = {
    hoy: '2026-12-11',
    estudios: [{ id: 'e1', nombre: 'Uno', fechaInicio: '2026-12-10', dia: { hoy: 2, total: 3 } }],
    misiones: [
      base({ id: 'entregada', estudioId: 'e1', diaRelativo: 1, dia: 1, fechaDisponible: '2026-12-10', entregas: 1 }),
      base({ id: 'proxima', estudioId: 'e1', diaRelativo: 3, dia: 3, fechaDisponible: '2026-12-12', disponible: false }),
      base({ id: 'hoy', estudioId: 'e1', diaRelativo: 2, dia: 2, fechaDisponible: '2026-12-11' }),
      base({ id: 'pendiente', estudioId: 'e1', diaRelativo: 1, dia: 1, fechaDisponible: '2026-12-10' }),
    ],
    seguimientos: [
      msg({ id: 'a', misionId: 'entregada' }),
      msg({ id: 'b', misionId: 'entregada' }),
      msg({ id: 'c', misionId: 'proxima' }),
      msg({ id: 'd', misionId: 'hoy', leido: true }),
      msg({ id: 'e', createdAt: '2026-12-16T12:00:00Z' }),
      msg({ id: 'f', createdAt: '2026-12-15T12:00:00Z' }),
      msg({ id: 'g', leido: true }),
    ],
  };
  const aviso = avisoDeMensajes(carga);
  assert.deepEqual(aviso.actividades.map((a) => [a.mision.id, a.nuevos]), [['proxima', 1], ['entregada', 2]], 'hoy ya leído no sale; próximas antes que entregadas');
  assert.deepEqual(aviso.generales.map((s) => s.id), ['f', 'e'], 'el más viejo primero; el leído no');
  assert.deepEqual(avisoDeMensajes({ ...carga, seguimientos: [] }), { actividades: [], generales: [] });
});

prueba('la pastilla de la tarjeta y el aviso: «1 mensaje nuevo», «2 mensajes nuevos», «Mensaje del equipo» ya leídos, nada si no hay', () => {
  assert.equal(textoDeMensajes(undefined), '');
  assert.equal(textoDeMensajes({ total: 0, nuevos: 0 }), '');
  assert.equal(textoDeMensajes({ total: 1, nuevos: 1 }), '1 mensaje nuevo');
  assert.equal(textoDeMensajes({ total: 3, nuevos: 2 }), '2 mensajes nuevos');
  assert.equal(textoDeMensajes({ total: 1, nuevos: 0 }), 'Mensaje del equipo');
  assert.equal(textoDeMensajes({ total: 2, nuevos: 0 }), 'Mensajes del equipo');
  assert.equal(textoDeAvisoActividad(1), '1 mensaje nuevo · Ábrela para leerlo y contestar');
  assert.equal(textoDeAvisoActividad(2), '2 mensajes nuevos · Ábrela para leerlos y contestar');
});

prueba('seAbre: una misión entregada o que todavía no se abre se puede tocar si tiene un mensaje del equipo; sin mensaje, igual que antes', () => {
  const entregada = base({ entregas: 1 });
  const proxima = base({ disponible: false });
  assert.equal(sePuedeAbrir(entregada), false);
  assert.equal(seAbre(entregada), false);
  assert.equal(seAbre(entregada, { total: 1 }), true);
  assert.equal(seAbre(proxima, { total: 2 }), true);
  assert.equal(seAbre(proxima, { total: 0 }), false);
  assert.equal(seAbre(base({}), undefined), true, 'una de hoy se abre como siempre');
});

// ═══ El idioma del portal: español, inglés o portugués (src/lib/prework/textos.ts, docs/prework.md) ═══════════════════
console.log('\n— idioma —');

/** La «forma» de un diccionario: las llaves (anidadas) y si cada una es texto, función o lista; sirve para comparar los tres idiomas. */
const forma = (o: unknown): unknown => {
  if (typeof o === 'function') return 'función';
  if (Array.isArray(o)) return `lista de ${o.length}`;
  if (o && typeof o === 'object') return Object.fromEntries(Object.keys(o as object).sort().map((k) => [k, forma((o as Record<string, unknown>)[k])]));
  return typeof o;
};
const textosPlanos = (t: typeof ES): string[] => Object.values(t).flatMap((v) => (typeof v === 'string' ? [v] : typeof v === 'object' && v && !Array.isArray(v) ? Object.values(v as Record<string, string>) : []));

prueba('los tres idiomas tienen exactamente las mismas llaves, del mismo tipo, y ningún texto vacío', () => {
  assert.deepEqual(forma(EN), forma(ES), 'inglés = español');
  assert.deepEqual(forma(PT), forma(ES), 'portugués = español');
  for (const [nombre, t] of [['es', ES], ['en', EN], ['pt', PT]] as const) {
    assert.ok(Object.keys(t).length > 150, `${nombre}: ${Object.keys(t).length} llaves`);
    assert.equal(t.diasCortos.length, 7, nombre);
    assert.equal(t.mesesCortos.length, 12, nombre);
    for (const v of textosPlanos(t)) assert.ok(v.trim().length > 0, `${nombre}: texto vacío`);
    assert.ok(!textosPlanos(t).some((v) => /[\u{1F300}-\u{1FAFF}]/u.test(v)), `${nombre}: sin emojis`);
  }
  assert.equal(textos('es'), ES);
  assert.equal(textos('en'), EN);
  assert.equal(textos('pt'), PT);
  // El inglés y el portugués son de verdad otro idioma: los textos de la entrada no son los de español.
  for (const k of ['entradaIntro', 'mandarmeCodigo', 'tuCorreo', 'yaEntregada', 'faltaFoto', 'seAbreManana', 'entregada'] as const) {
    assert.notEqual(EN[k], ES[k], `en.${k}`);
    assert.notEqual(PT[k], ES[k], `pt.${k}`);
  }
});

prueba('los textos con número o nombre en inglés y portugués: día, intentos, mensajes, fotos, palabras, registros, ordinales', () => {
  assert.equal(EN.diaDe(2, 3), 'Day 2 of 3');
  assert.equal(PT.diaDe(2, 3), 'Dia 2 de 3');
  assert.equal(EN.teQuedanIntentos(1), 'You have 1 attempt left.');
  assert.equal(EN.teQuedanIntentos(4), 'You have 4 attempts left.');
  assert.equal(PT.teQuedanIntentos(1), 'Você ainda tem 1 tentativa.');
  assert.equal(PT.teQuedanIntentos(4), 'Você ainda tem 4 tentativas.');
  assert.equal(EN.mensajesNuevos(2), '2 new messages');
  assert.equal(PT.mensajesNuevos(2), '2 mensagens novas');
  assert.equal(EN.hastaNFotos(3), 'You can upload up to 3 photos');
  assert.equal(PT.hastaNFotos(3), 'Dá para enviar até 3 fotos');
  assert.equal(EN.cuentanosMas(15), 'Tell us a bit more (at least 15 words)');
  assert.equal(PT.cuentanosMas(15), 'Conte um pouco mais (pelo menos 15 palavras)');
  assert.equal(EN.eligeTusPrimeras(3), 'Pick your top 3, in order');
  assert.equal(PT.eligeTusPrimeras(3), 'Escolha suas 3 primeiras, em ordem');
  assert.equal(EN.llevasRegistros(1), '1 entry so far');
  assert.equal(EN.llevasRegistros(3), '3 entries so far');
  assert.equal(PT.llevasRegistros(1), 'Você já fez 1 registro');
  assert.equal(PT.llevasRegistros(3), 'Você já fez 3 registros');
  assert.equal(EN.pasoDe(1, 3), 'Step 1 of 3');
  assert.equal(PT.pasoDe(1, 3), 'Etapa 1 de 3');
  assert.equal(EN.hola('Ana'), 'Hi Ana');
  assert.equal(EN.hola(''), 'Hi');
  assert.equal(PT.hola('Ana'), 'Oi, Ana');
  assert.equal(ES.hola('Ana'), 'Hola, Ana');
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23].map(EN.ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd']);
  assert.equal(PT.ordinal(2), '2.º');
  assert.equal(EN.respuestaMuyLarga(2000), 'Your reply is too long: the limit is 2,000 characters.');
  assert.equal(PT.respuestaMuyLarga(2000), 'Sua resposta é longa demais: o limite é 2.000 letras.');
  assert.equal(EN.correoCodigoAsunto('123456'), 'Your sign-in code: 123456');
  assert.equal(PT.correoCodigoAsunto('123456'), 'Seu código para entrar: 123456');
  assert.equal(EN.correoInvitacionAsunto('Prework'), "You're invited to Prework");
  assert.equal(PT.avisoTeFaltaAsunto('Prework', 2), 'Faltam 2 atividades — Prework');
  assert.equal(EN.correoCodigoVale(15), "It's valid for 15 minutes. If you didn't request it, you can ignore this email.");
});

prueba('validarEntrega habla el idioma que se le pide: inglés y portugués; sin idioma, español como hoy', () => {
  const pasos = plantilla('refri')!.mision.pasos; // hasta 3 fotos + texto largo de 15 palabras
  const en = validarEntrega({ pasos }, { pasos: { p1: { fotos: [] }, p2: { texto: 'short' } } }, 'en');
  assert.equal(en.ok, false);
  if (!en.ok) {
    assert.equal(en.errores.p1, 'The photo is missing');
    assert.equal(en.errores.p2, 'Tell us a bit more (at least 15 words)');
  }
  const pt = validarEntrega({ pasos }, { pasos: { p1: { fotos: [] } } }, 'pt');
  assert.equal(pt.ok, false);
  if (!pt.ok) {
    assert.equal(pt.errores.p1, 'Falta a foto');
    assert.equal(pt.errores.p2, 'Falta responder esta etapa');
  }
  const es = validarEntrega({ pasos }, { pasos: { p1: { fotos: [] } } });
  assert.equal(es.ok, false);
  if (!es.ok) assert.equal(es.errores.p1, 'Falta la foto');
  const muchas = validarEntrega({ pasos }, { pasos: { p1: { fotos: [1, 2, 3, 4].map((i) => ({ ruta: `prework/x/${i}.jpg` })) } } }, 'en');
  if (!muchas.ok) assert.equal(muchas.errores.p1, 'You can upload up to 3 photos');
  const ordenar = pasoNuevo('ordenar', 'o1') as PasoDe<'ordenar'>;
  ordenar.config = { ...ordenar.config, opciones: ['A', 'B', 'C', 'D'], cuantas: 2 };
  const top = validarEntrega({ pasos: [ordenar] }, { pasos: { o1: { orden: ['A'] } } }, 'en');
  if (!top.ok) assert.equal(top.errores.o1, 'Pick your top 2, in order');
});

prueba('cómo se decide el idioma al entrar: la liga manda, luego lo guardado, luego el navegador; lo raro cae a español', () => {
  assert.equal(idiomaDeUrl('?idioma=en'), 'en');
  assert.equal(idiomaDeUrl('?x=1&idioma=pt'), 'pt');
  assert.equal(idiomaDeUrl('?idioma=fr'), null);
  assert.equal(idiomaDeUrl(''), null);
  assert.equal(idiomaDeNavegador('en-US'), 'en');
  assert.equal(idiomaDeNavegador('pt-BR'), 'pt');
  assert.equal(idiomaDeNavegador('es-MX'), 'es');
  assert.equal(idiomaDeNavegador('fr'), 'es');
  assert.equal(idiomaDeNavegador(undefined), 'es');
  assert.equal(idiomaDeEntrada({ search: '?idioma=pt', guardado: 'en', navegador: 'en-US' }), 'pt');
  assert.equal(idiomaDeEntrada({ search: '', guardado: 'en', navegador: 'pt-BR' }), 'en');
  assert.equal(idiomaDeEntrada({ search: '', guardado: 'raro', navegador: 'pt-BR' }), 'pt');
  assert.equal(idiomaDeEntrada({ search: '', guardado: null, navegador: 'de-DE' }), 'es');
});

prueba('idiomaDeEstudios: manda el estudio que corre hoy; si ninguno corre, el primero; sin estudios, nada', () => {
  const a = { dia: { total: 3 }, idioma: 'en' as const };
  const b = { dia: { hoy: 2, total: 3 }, idioma: 'pt' as const };
  assert.equal(idiomaDeEstudios([a, b]), 'pt');
  assert.equal(idiomaDeEstudios([a, { dia: { total: 2 }, idioma: 'pt' }]), 'en');
  assert.equal(idiomaDeEstudios([{ dia: { hoy: 1, total: 2 } }]), 'es', 'un estudio sin idioma (servidor viejo) es español');
  assert.equal(idiomaDeEstudios([]), null);
});

prueba('la lista en inglés y portugués: «Día N de M», «se abre», las pastillas, el resumen de pasos y los mensajes', () => {
  assert.equal(textoDia({ hoy: 2, total: 3 }, 'en'), 'Day 2 of 3');
  assert.equal(textoDia({ total: 0 }, 'pt'), 'Ainda sem atividades');
  assert.equal(textoDia({ hoy: null, total: 3 }, 'en'), 'Starting soon');
  assert.equal(textoSeAbre({ fechaDisponible: '2026-12-11', dia: 2 }, '2026-12-10', 'en'), 'Opens tomorrow');
  assert.equal(textoSeAbre({ fechaDisponible: '2026-12-13', dia: 4 }, '2026-12-10', 'en'), 'Opens Sun, Dec 13');
  assert.equal(textoSeAbre({ fechaDisponible: '2026-12-13', dia: 4 }, '2026-12-10', 'pt'), 'Abre dom, 13 dez');
  assert.equal(textoSeAbre({ fechaDisponible: undefined, dia: 3 }, '2026-12-10', 'pt'), 'Abre no dia 3');
  assert.equal(fechaCorta('2027-01-01', 'en'), 'Fri, Jan 1');
  assert.equal(fechaCorta('2027-01-01', 'pt'), 'sex, 1 jan');
  assert.equal(fechaCorta('2027-01-01'), 'vie 1 ene', 'sin idioma, igual que hoy');
  assert.deepEqual(estadoTarjeta(base({ entregas: 1 }), 'en'), { texto: 'Completed', tono: 'lista' });
  assert.deepEqual(estadoTarjeta(base({ disponible: false }), 'pt'), { texto: 'Em breve', tono: 'proxima' });
  assert.equal(estadoTarjeta(base({}), 'en').texto, 'New');
  const pasos = plantilla('momento')!.mision.pasos; // foto + nota de voz
  assert.equal(resumenDePasosEn(pasos, 'en'), 'Photo and voice note');
  assert.equal(resumenDePasosEn(pasos, 'pt'), 'Foto e nota de voz');
  assert.equal(resumenDePasosEn(pasos), 'Foto y nota de voz');
  assert.ok(subtituloTarjeta(pasos, 'en').startsWith('Photo and voice note · ~'));
  assert.equal(subtituloTarjeta([], 'en'), EN.sinPasosTodavia);
  assert.equal(textoDeMensajes({ total: 1, nuevos: 1 }, 'en'), '1 new message');
  assert.equal(textoDeMensajes({ total: 3, nuevos: 2 }, 'pt'), '2 mensagens novas');
  assert.equal(textoDeMensajes({ total: 1, nuevos: 0 }, 'en'), 'Message from the team');
  assert.equal(textoDeAvisoActividad(2, 'en'), '2 new messages · Open it to read and reply');
  assert.equal(textoDePalabras('one two three', 15, 'en'), '3 of 15 words');
  assert.equal(textoDePalabras('uma duas três', 15, 'pt'), '3 de 15 palavras');
});

prueba('describirRespuesta en inglés: fotos, nota de voz, video, escala y el «otro»', () => {
  const foto = pasoNuevo('foto', 'f') as PasoDe<'foto'>;
  assert.equal(describirRespuesta(foto, { fotos: [{ ruta: 'a' }, { ruta: 'b' }] }, 'en'), EN.nFotos(2));
  assert.notEqual(EN.nFotos(2), ES.nFotos(2));
  const voz = pasoNuevo('voz', 'v') as PasoDe<'voz'>;
  assert.equal(describirRespuesta(voz, { audio: { ruta: 'a' } }, 'en'), EN.notaDeVoz);
  assert.equal(describirRespuesta(voz, { audio: { ruta: 'a' } }, 'pt'), PT.notaDeVoz);
  const escala = pasoNuevo('escala', 'e') as PasoDe<'escala'>;
  assert.equal(describirRespuesta(escala, { valor: 4 }, 'en'), EN.valorDe(4, escala.config.max));
  const opciones = pasoNuevo('opciones', 'o') as PasoDe<'opciones'>;
  assert.equal(describirRespuesta(opciones, { elegidas: ['A'], otro: 'tea' }, 'en'), 'A, Other: tea');
  assert.equal(describirRespuesta(opciones, undefined, 'en'), '');
});

prueba('esYaEntregada reconoce «ya entregaste esta actividad» en los tres idiomas (así el celular no lo enseña como error)', () => {
  assert.equal(esYaEntregada('Ya entregaste esta actividad.'), true);
  assert.equal(esYaEntregada(EN.yaEntregada), true);
  assert.equal(esYaEntregada(PT.yaEntregada), true);
  assert.equal(esYaEntregada('Esta actividad no está disponible.'), false);
});

prueba('fechaHora: la hora de México en el idioma que toque; vacío si no hay fecha', () => {
  const iso = '2026-12-10T15:05:00Z'; // 09:05 en la Ciudad de México
  const es = fechaHora(iso);
  const en = fechaHora(iso, 'en');
  const pt = fechaHora(iso, 'pt');
  for (const v of [es, en, pt]) { assert.ok(v.includes('2026'), v); assert.ok(v.includes('09:05') || v.includes('9:05'), v); }
  assert.ok(en.includes('Dec'), en);
  assert.ok(pt.includes('dez'), pt);
  assert.ok(es.includes('dic'), es);
  assert.equal(fechaHora(null), '');
  assert.equal(fechaHora('raro', 'en'), '');
});

console.log(`\n${n - fallas} de ${n} pruebas pasaron${fallas ? `, ${fallas} FALLARON` : ''}`);
process.exit(fallas ? 1 : 0);
