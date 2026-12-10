// Las misiones de siempre de Sapience, listas para agregar con un clic y corregir después (el equipo cambia títulos, opciones y
// pasos a su gusto). Salen de cómo la agencia vende el prework (ver src/serverUtils/propuestas/skill/references/metodos.md:
// tareas cortas por tres días: la foto del refri, del desayuno, del anaquel, del momento de consumo; y la misión de compra).
// Cuando haya preworks reales que hayan salido bien, de ahí se afinan estas plantillas.
import type { MisionBase, Paso } from './tipos';

export interface Plantilla {
  clave: string;
  nombre: string;
  /** Para qué sirve, en una línea, como se lee en el menú. */
  para: string;
  mision: MisionBase;
}

const foto = (id: string, titulo: string, max: number, texto: 'no' | 'opcional' | 'obligatorio', pistaTexto?: string, ayuda?: string): Paso =>
  ({ id, tipo: 'foto', titulo, ayuda, obligatorio: true, config: { max, texto, pistaTexto } });
const voz = (id: string, titulo: string, maxSegundos = 90, ayuda?: string): Paso => ({ id, tipo: 'voz', titulo, ayuda, obligatorio: true, config: { maxSegundos } });
const texto = (id: string, titulo: string, largo: 'corto' | 'largo' = 'largo', minPalabras = 0, obligatorio = true): Paso =>
  ({ id, tipo: 'texto', titulo, obligatorio, config: { largo, minPalabras } });
const escala = (id: string, titulo: string, etiquetaMin: string, etiquetaMax: string, porQue = true): Paso =>
  ({ id, tipo: 'escala', titulo, obligatorio: true, config: { max: 5, etiquetaMin, etiquetaMax, porQue } });
const opciones = (id: string, titulo: string, lista: string[], varias = false, otro = true): Paso =>
  ({ id, tipo: 'opciones', titulo, obligatorio: true, config: { opciones: lista, varias, otro } });

export const PLANTILLAS: Plantilla[] = [
  {
    clave: 'refri',
    nombre: 'Tu refri por dentro',
    para: 'Qué hay en casa de verdad y qué nunca falta',
    mision: {
      titulo: 'Tu refri por dentro',
      instruccion: 'Abre tu refri tal como está ahorita, sin acomodar nada, y tómale fotos. No hay respuestas buenas ni malas: nos interesa cómo es tu casa.',
      pasos: [
        foto('p1', 'Fotos de tu refri abierto', 3, 'no', undefined, 'Una de cada parte: arriba, en medio y la puerta'),
        texto('p2', '¿Qué es lo que nunca falta en tu refri y por qué?', 'largo', 15),
      ],
      permiteVarias: false,
      visibilidad: 'privada',
    },
  },
  {
    clave: 'desayuno',
    nombre: 'Tu desayuno de hoy',
    para: 'Una ocasión de consumo real, con su contexto',
    mision: {
      titulo: 'Tu desayuno de hoy',
      instruccion: 'Antes de empezar a comer, tómale una foto a tu desayuno donde se vea dónde estás.',
      pasos: [
        foto('p1', 'Foto de tu desayuno', 2, 'obligatorio', '¿Dónde estás y con quién?'),
        opciones('p2', '¿Cómo fue hoy?', ['Con calma', 'A las carreras', 'En el camino', 'Me lo salté casi']),
      ],
      permiteVarias: false,
      visibilidad: 'privada',
    },
  },
  {
    clave: 'momento',
    nombre: 'Un momento de consumo',
    para: 'Contar con voz propia qué estaba pasando alrededor',
    mision: {
      titulo: 'Un momento de consumo',
      instruccion: 'La próxima vez que lo consumas, tómale una foto en ese momento y cuéntanos qué estaba pasando.',
      pasos: [
        foto('p1', 'Foto del momento', 1, 'no'),
        voz('p2', 'Cuéntanos: ¿qué estaba pasando, con quién estabas y cómo te sentías?', 90, 'Habla como si se lo contaras a una amiga'),
      ],
      permiteVarias: true,
      visibilidad: 'privada',
    },
  },
  {
    clave: 'anaquel',
    nombre: 'El anaquel donde compras',
    para: 'Cómo se ve la categoría en el punto de venta y cómo elige',
    mision: {
      titulo: 'El anaquel donde compras',
      instruccion: 'La próxima vez que vayas a la tienda, tómale fotos al anaquel donde está esta categoría.',
      pasos: [
        foto('p1', 'Fotos del anaquel', 3, 'no'),
        opciones('p2', '¿Dónde fue?', ['Súper', 'Tienda de la esquina', 'Oxxo o similar', 'Mercado', 'En línea']),
        voz('p3', '¿Cómo eliges cuál llevarte? ¿Qué ves primero?', 60),
      ],
      permiteVarias: false,
      visibilidad: 'privada',
    },
  },
  {
    clave: 'compra',
    nombre: 'Misión de compra',
    para: 'Una compra real de principio a fin: qué buscó, qué llevó y por qué',
    mision: {
      titulo: 'Misión de compra',
      instruccion: 'Cuando compres esta categoría, registra la compra en tres pasos.',
      pasos: [
        foto('p1', 'Foto de lo que compraste, con el ticket si lo tienes', 2, 'no'),
        opciones('p2', '¿Era lo que ibas a comprar?', ['Sí, justo eso', 'Cambié de marca', 'Cambié de tamaño o presentación', 'No había y llevé otra cosa']),
        voz('p3', '¿Por qué esa y no otra? ¿Qué habrías hecho si no la encuentras?', 90),
      ],
      permiteVarias: false,
      visibilidad: 'privada',
    },
  },
  {
    clave: 'diario',
    nombre: 'Diario de consumo',
    para: 'Registrar cada vez que lo consume durante el estudio',
    mision: {
      titulo: 'Diario: cada vez que lo consumas',
      instruccion: 'Cada vez que lo consumas durante estos días, registra el momento. Puedes hacerlo las veces que quieras.',
      pasos: [
        foto('p1', 'Foto del momento', 1, 'opcional', '¿Dónde y con quién?'),
        escala('p2', '¿Qué tanto lo disfrutaste?', 'Nada', 'Muchísimo'),
      ],
      permiteVarias: true,
      visibilidad: 'privada',
    },
  },
  {
    clave: 'quien-vive',
    nombre: 'Quién vive contigo',
    para: 'Presentar su casa y su gente con voz propia, al arrancar',
    mision: {
      titulo: 'Preséntanos tu casa',
      instruccion: 'Para conocerte, cuéntanos con una nota de voz quién vive contigo y cómo es un día normal en tu casa.',
      pasos: [voz('p1', '¿Quién vive contigo y cómo es un día normal en tu casa?', 120)],
      permiteVarias: false,
      visibilidad: 'privada',
    },
  },
  {
    clave: 'no-puede-faltar',
    nombre: 'Lo que no puede faltar',
    para: 'Lo indispensable de la categoría, dicho en sus palabras',
    mision: {
      titulo: 'Lo que no puede faltar',
      instruccion: 'Piensa en esta categoría. Cuéntanos con una nota de voz qué es lo que no puede faltar en tu casa y qué pasa si falta.',
      pasos: [voz('p1', '¿Qué no puede faltar y qué pasa cuando falta?', 90)],
      permiteVarias: false,
      visibilidad: 'privada',
    },
  },
  {
    clave: 'ultima-vez',
    nombre: 'La última vez que…',
    para: 'Una historia concreta, escrita, para llevar a la sesión',
    mision: {
      titulo: 'La última vez que…',
      instruccion: 'Cuéntanos por escrito la última vez que pasó: cuándo fue, dónde estabas, con quién y qué hiciste.',
      pasos: [texto('p1', 'Cuéntanos la última vez', 'largo', 40)],
      permiteVarias: false,
      visibilidad: 'privada',
    },
  },
  {
    clave: 'concepto',
    nombre: 'Reacción a un concepto',
    para: 'Mostrar una idea, un empaque o un anuncio y leer la primera reacción',
    mision: {
      titulo: '¿Qué te parece esto?',
      instruccion: 'Mira esto con calma y contesta con lo primero que te venga a la cabeza.',
      estimulo: { tipo: 'texto', texto: 'Aquí va el concepto, el empaque o el anuncio (cámbialo por una imagen si lo tienes).' },
      pasos: [
        escala('p1', '¿Qué tanto te llama la atención?', 'Nada', 'Muchísimo', false),
        texto('p2', '¿Qué fue lo primero que pensaste?', 'largo', 10),
        opciones('p3', '¿Para quién crees que es?', ['Para alguien como yo', 'Para alguien parecido a mí', 'Para alguien muy distinto'], false, false),
      ],
      permiteVarias: false,
      visibilidad: 'privada',
    },
  },
  {
    clave: 'ranking',
    nombre: 'Ordena estas marcas',
    para: 'El orden de preferencia o de cercanía, de lo que más a lo que menos',
    mision: {
      titulo: 'Ordena estas marcas',
      instruccion: 'Acomoda estas marcas de la que más te gusta a la que menos.',
      pasos: [
        { id: 'p1', tipo: 'ordenar', titulo: 'De la que más te gusta a la que menos', obligatorio: true, config: { opciones: ['Marca A', 'Marca B', 'Marca C', 'Marca D'] } },
        texto('p2', '¿Qué tiene la primera que no tiene la última?', 'corto', 0, false),
      ],
      permiteVarias: false,
      visibilidad: 'privada',
    },
  },
  {
    clave: 'semana',
    nombre: 'Mi semana en 3 fotos',
    para: 'Un retrato rápido de su vida para abrir la conversación',
    mision: {
      titulo: 'Tu semana en 3 fotos',
      instruccion: 'Elige tres fotos de tu celular que cuenten cómo fue tu semana, o tómalas hoy.',
      pasos: [foto('p1', 'Tres fotos de tu semana', 3, 'opcional', 'Una línea sobre cada una')],
      permiteVarias: false,
      visibilidad: 'privada',
    },
  },
];

export const plantilla = (clave: string): Plantilla | undefined => PLANTILLAS.find((p) => p.clave === clave);

/** El prework de tres días de siempre: con qué misiones arranca cada día. Se crean como borrador, para revisar antes de publicar. */
export const PLAN_TRES_DIAS: { dia: number; claves: string[] }[] = [
  { dia: 1, claves: ['quien-vive', 'refri'] },
  { dia: 2, claves: ['desayuno', 'momento'] },
  { dia: 3, claves: ['anaquel', 'no-puede-faltar'] },
];
