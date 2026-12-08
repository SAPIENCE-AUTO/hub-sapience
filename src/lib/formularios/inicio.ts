import type { Definicion, Pregunta, Seccion } from './tipos';

/**
 * «Antes de empezar»: con lo que arranca todo filtro (pedido de Sergio,
 * 2026-10-23). El aviso de privacidad (con el enlace para leerlo), el nombre
 * y la identificación oficial: quien no acepta el aviso o no quiere dar su
 * identificación termina ahí; sin la foto no puede seguir. La pone el Hub
 * (como las preguntas del NSE): la IA no la escribe y en el editor queda fija.
 *
 * El celular y el correo también van aquí por defecto (pedido de Sergio,
 * 2026-10-26), pero son preguntas normales: el analista las puede corregir o
 * quitar. Con nombre, celular y correo la búsqueda de duplicados (2 de 3) sirve.
 *
 * Y «quién te invitó» (pedido de Sergio, 2026-10-30, con la que ya había puesto
 * a mano en SCREENER V1, FILTRO V1 y RESPUESTAS NINJA 2): el nombre de la
 * persona que mandó el enlace, para saber quién trajo a cada participante.
 * Su columna en el tablero se llama «NR», como en los tableros de siempre.
 * También es una pregunta normal: se puede corregir, hacer opcional o quitar.
 *
 * Y la dirección completa (pedido de Sergio, 2026-12-08): título «Dirección» y la
 * pregunta «Por favor escribe tu dirección completa». Es de tipo dirección (con
 * «Busca tu dirección» de Google), así que el tablero recibe una sola columna
 * «Dirección» y la revisión de la identificación compara con ella la ciudad y el
 * estado. Igual que las demás: se puede corregir o quitar.
 */
export const SECCION_INICIO = 'hub_inicio';
export const ID_AVISO = 'hub_aviso';
export const ID_NOMBRE = 'hub_nombre';
export const ID_ACEPTA_IDENTIFICACION = 'hub_id_acepta';
export const ID_FOTO_IDENTIFICACION = 'hub_id_foto';
// Sin «hub_»: no quedan fijas ni cortan el filtro.
export const ID_CELULAR = 'contacto_celular';
export const ID_CORREO = 'contacto_correo';
export const ID_INVITO = 'contacto_invito';
export const ID_DIRECCION = 'contacto_direccion';

export const esDelInicio = (preguntaId: string) => preguntaId.startsWith('hub_');

/** Lo que dice la hoja del aviso de privacidad (pedido de Sergio, 2026-11-06: el aviso ya incluye las condiciones de participación). */
export const AYUDA_AVISO = 'Te invitamos a revisar nuestro aviso de privacidad, donde encontrarás cómo cuidamos tus datos personales y las condiciones de participación.';

/**
 * La pregunta del aviso lleva siempre el texto vigente del Hub, aunque el filtro se haya creado antes de que cambiara la redacción: es una pregunta fija, la pone el Hub y nadie la edita.
 * Así un cambio de redacción llega a todos los filtros (también a los que ya están en vivo) sin tocar lo guardado; se aplica al leer la definición (`leerDefinicion`).
 * Si el texto ya es el vigente devuelve la misma definición.
 */
export function conTextosDelInicio<T extends { secciones: Seccion[] }>(def: T): T {
  if (!def.secciones?.some((s) => s.preguntas.some((p) => p.id === ID_AVISO && p.ayuda !== AYUDA_AVISO))) return def;
  return { ...def, secciones: def.secciones.map((s) => ({ ...s, preguntas: s.preguntas.map((p) => (p.id === ID_AVISO ? { ...p, ayuda: AYUDA_AVISO } : p)) })) };
}

const sinAcentos = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const QUIEN_INVITO = /\bquien te (invito|refirio)\b|\bpersona que te (invito|refirio|mando (el|la) (enlace|link|formulario|cuestionario))\b|\bnombre de(l| la persona| quien).{0,30}\b(reclutador|invito)\b/;
const NOMBRE_DE_COLUMNA = /^(nr|reclutador|nombre (del )?reclutador)$/;

/**
 * ¿Esta pregunta ya es «quién te invitó»? La que puso el analista, la IA, una plantilla o un filtro anterior, con sus
 * palabras («¿Quién te invitó…?», «Nombre del reclutador») o con el nombre de columna de siempre («NR», «Reclutador»).
 * Solo cuenta el texto de la pregunta: «¿Te han invitado antes a un estudio?» no es esta.
 */
export const preguntaQuienInvito = (p: Pregunta): boolean =>
  p.tipo !== 'contenido' && (QUIEN_INVITO.test(sinAcentos(p.texto ?? '')) || NOMBRE_DE_COLUMNA.test(sinAcentos(p.nombre ?? '').trim()));

/** Como las demás de «Antes de empezar»: aparece cuando ya aceptó el aviso. */
export function preguntaInvito(): Pregunta {
  return {
    id: ID_INVITO, tipo: 'texto', nombre: 'NR', texto: 'Escribe el nombre de la persona que te invitó a llenar este filtro',
    nota: 'Solo se registra, no filtra.', mostrarSi: { pregunta: ID_AVISO, incluye: ['acepto'] },
  };
}

/** La dirección completa, con «Busca tu dirección» y los campos del país (tipo dirección). Aparece cuando ya aceptó el aviso. */
export function preguntaDireccion(): Pregunta {
  return {
    id: ID_DIRECCION, tipo: 'direccion', nombre: 'Dirección', texto: 'Por favor escribe tu dirección completa',
    mostrarSi: { pregunta: ID_AVISO, incluye: ['acepto'] },
  };
}

/** Los datos de «Antes de empezar» que no son el aviso, el nombre ni la identificación: cuáles se ponen (los que el filtro todavía no pide). */
export interface DatosDeInicio { celular?: boolean; correo?: boolean; invito?: boolean; direccion?: boolean }

/** `contacto`: qué datos se ponen además del nombre. */
export function seccionInicio(contacto: DatosDeInicio = { celular: true, correo: true, invito: true, direccion: true }): Seccion {
  const acepto = { pregunta: ID_AVISO, incluye: ['acepto'] };
  return {
    id: SECCION_INICIO,
    titulo: 'Antes de empezar',
    preguntas: [
      {
        id: ID_AVISO, tipo: 'unica', nombre: 'Aviso de privacidad', texto: 'Aviso de privacidad', enlaceAviso: true,
        ayuda: AYUDA_AVISO,
        opciones: [
          { id: 'acepto', label: 'He leído y acepto el aviso de privacidad' },
          { id: 'no_acepto', label: 'No acepto', termina: 'No aceptó el aviso de privacidad', cortar: true },
        ],
      },
      { id: ID_NOMBRE, tipo: 'texto', nombre: 'Nombre', texto: 'Nombre', ayuda: 'Escribe tu nombre completo.', mostrarSi: acepto },
      ...(contacto.celular ? [{ id: ID_CELULAR, tipo: 'telefono', nombre: 'Celular', texto: 'Celular', ayuda: 'Para contactarte si quedas en el estudio.', mostrarSi: acepto } satisfies Pregunta] : []),
      ...(contacto.correo ? [{ id: ID_CORREO, tipo: 'correo', nombre: 'Correo', texto: 'Correo electrónico', mostrarSi: acepto } satisfies Pregunta] : []),
      ...(contacto.invito ? [preguntaInvito()] : []),
      ...(contacto.direccion ? [preguntaDireccion()] : []),
      {
        id: ID_ACEPTA_IDENTIFICACION, tipo: 'unica', nombre: 'Acepta dar identificación', texto: 'Identificación', mostrarSi: acepto,
        ayuda: 'Para llenar este cuestionario y poder participar necesitamos una foto de una identificación oficial vigente (INE, pasaporte, etc.). ¿Estás de acuerdo?',
        opciones: [{ id: 'si', label: 'Sí' }, { id: 'no', label: 'No', termina: 'No quiso dar su identificación', cortar: true }],
      },
      {
        id: ID_FOTO_IDENTIFICACION, tipo: 'foto', nombre: 'Identificación', texto: 'Sube una foto de tu identificación oficial',
        ayuda: 'Que se vean claramente tu nombre completo, tu edad y la ciudad donde vives. Puedes tapar datos sensibles como tu dirección completa y el folio.',
        mostrarSi: { todas: [acepto, { pregunta: ID_ACEPTA_IDENTIFICACION, incluye: ['si'] }] },
      },
    ],
  };
}

/** Lo que el filtro ya preguntaba y ahora pregunta «Antes de empezar» (de una plantilla o de un filtro anterior). */
const repetida = (p: Pregunta) => p.id === 'aviso' || p.id === 'nombre';

/**
 * El filtro con «Antes de empezar» al principio (si no lo tenía). Quita su
 * propio aviso y su nombre, que ahora van ahí, y el nombre para el panel pasa
 * a ser el de «Antes de empezar». El celular, el correo, «quién te invitó» y la
 * dirección solo se agregan si el filtro no los pide ya (una plantilla o un filtro anterior).
 */
export function conInicio(def: Definicion): Definicion {
  if (def.secciones.some((s) => s.id === SECCION_INICIO)) return def;
  const quitadas = new Set(def.secciones.flatMap((s) => s.preguntas).filter(repetida).map((p) => p.id));
  const titulo = seccionInicio().titulo!.toLowerCase();
  const secciones = def.secciones
    .map((s) => ({ ...s, preguntas: s.preguntas.filter((p) => !quitadas.has(p.id)) }))
    .filter((s) => s.preguntas.length > 0)
    // La que se llamaba igual (las indicaciones de una plantilla) cambia de nombre: dos «Antes de empezar» seguidas confunden.
    .map((s) => (s.titulo?.trim().toLowerCase() === titulo ? { ...s, titulo: 'Indicaciones' } : s));
  const nombre = def.claves?.nombre && !quitadas.has(def.claves.nombre) ? def.claves.nombre : ID_NOMBRE;
  const tiene = (tipo: Pregunta['tipo']) => secciones.some((s) => s.preguntas.some((p) => p.tipo === tipo));
  const contacto: DatosDeInicio = { celular: !tiene('telefono'), correo: !tiene('correo'), invito: !secciones.some((s) => s.preguntas.some(preguntaQuienInvito)), direccion: !tiene('direccion') };
  return {
    ...def,
    secciones: [seccionInicio(contacto), ...secciones],
    claves: { ...def.claves, nombre, ...(contacto.celular ? { telefono: ID_CELULAR } : {}) },
  };
}

/**
 * Un filtro que ya tenía «Antes de empezar» (de antes de que «quién te invitó» y la dirección fueran de siempre, como al
 * duplicarlo) y no los pregunta: se agregan después de sus datos de contacto, antes de la identificación (primero «quién te
 * invitó», que es corta, y después la dirección). Lo que ya pregunta se queda igual; si ya trae todo, devuelve la misma definición.
 */
export function conDatosDeInicio(def: Definicion): Definicion {
  const i = def.secciones.findIndex((s) => s.id === SECCION_INICIO);
  if (i < 0) return def;
  const hay = (f: (p: Pregunta) => boolean) => def.secciones.some((s) => s.preguntas.some(f));
  const faltan = [
    ...(hay(preguntaQuienInvito) ? [] : [preguntaInvito()]),
    ...(hay((p) => p.tipo === 'direccion') ? [] : [preguntaDireccion()]),
  ];
  if (!faltan.length) return def;
  const { preguntas } = def.secciones[i];
  const antes = preguntas.findIndex((p) => p.id === ID_ACEPTA_IDENTIFICACION);
  const lugar = antes >= 0 ? antes : preguntas.length;
  const secciones = def.secciones.map((s, k) => (k === i ? { ...s, preguntas: [...preguntas.slice(0, lugar), ...faltan, ...preguntas.slice(lugar)] } : s));
  return { ...def, secciones };
}

/** «Antes de empezar» siempre primero, aunque se reordene lo demás. */
export function inicioPrimero(secciones: Seccion[]): Seccion[] {
  const inicio = secciones.find((s) => s.id === SECCION_INICIO);
  return inicio ? [inicio, ...secciones.filter((s) => s !== inicio)] : secciones;
}
