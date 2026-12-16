// Pruebas de la lógica pura del portal del participante del Prework (src/lib/prework/portal.ts): los textos de fecha y de
// estado, cómo se agrupan las misiones de varios estudios, el formato de grabación según el navegador y cómo se leen los
// errores del servidor. Sin navegador y sin base; todo con datos inventados.
// uso: node server/node_modules/.bin/tsx server/scripts/test-prework-portal.ts
import assert from 'node:assert/strict';
import {
  agruparPortal, AVISO_FOTO_OSCURA, AVISO_SIN_VOZ, avisoDeMensajes, BARRAS_DEL_MEDIDOR, barrasDeNivel, describirRespuesta, elegirMimeAudio, esNoAutorizado, estadoTarjeta,
  fechaCorta, formatearSegundos, fotosOscuras, fotosPorRevisar, hayVoz, mensajeDeError, mensajesDeMision, mensajesPorMision, modoDePasos, nivelDeMuestras, primerNombre,
  seAbre, sePuedeAbrir, sinLeer, subtituloTarjeta, textoDeAvisoActividad, textoDeMensajes, textoDePalabras, textoDia, textoSeAbre, UMBRAL_VOZ,
  type MisionPortal, type SeguimientoPortal,
} from '../../src/lib/prework/portal';
import { pasoNuevo, type PasoDe } from '../../src/lib/prework/tipos';
import { plantilla } from '../../src/lib/prework/plantillas';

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

console.log(`\n${n - fallas} de ${n} pruebas pasaron${fallas ? `, ${fallas} FALLARON` : ''}`);
process.exit(fallas ? 1 : 0);
