// Las misiones de siempre de Sapience, listas para agregar con un clic y corregir después (el equipo cambia títulos, opciones y
// pasos a su gusto). Salen de cómo la agencia vende el prework (ver src/serverUtils/propuestas/skill/references/metodos.md:
// tareas cortas por tres días: la foto del refri, del desayuno, del anaquel, del momento de consumo; y la misión de compra).
// Cuando haya preworks reales que hayan salido bien, de ahí se afinan estas plantillas.
import type { MisionBase, Paso } from './tipos';
import type { Idioma } from './idioma';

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

// ── Las mismas 12 en inglés y portugués ───────────────────────────────────────────────────────────
// Cuando el estudio corre en otro idioma (prework_estudios.idioma), la misión de la plantilla sale en ese idioma: cada texto que
// ve el participante (título, instrucción, pregunta y ayuda de cada paso, pista del cuadro de texto, opciones, etiquetas de la
// escala y estímulo) se traduce con este diccionario; el nombre y el «para qué» del menú siguen en español porque los lee el
// equipo. La prueba comprueba que ningún texto de las plantillas se quede sin traducción.
const EN: Record<string, string> = {
  'Tu refri por dentro': 'Inside your fridge',
  'Abre tu refri tal como está ahorita, sin acomodar nada, y tómale fotos. No hay respuestas buenas ni malas: nos interesa cómo es tu casa.':
    'Open your fridge just as it is right now, without tidying anything, and take some photos. There are no right or wrong answers: we just want to see what your home is really like.',
  'Fotos de tu refri abierto': 'Photos of your open fridge',
  'Una de cada parte: arriba, en medio y la puerta': 'One of each part: the top, the middle and the door',
  '¿Qué es lo que nunca falta en tu refri y por qué?': 'What is never missing from your fridge, and why?',
  'Tu desayuno de hoy': 'Your breakfast today',
  'Antes de empezar a comer, tómale una foto a tu desayuno donde se vea dónde estás.': 'Before you start eating, take a photo of your breakfast that shows where you are.',
  'Foto de tu desayuno': 'A photo of your breakfast',
  '¿Dónde estás y con quién?': 'Where are you, and who are you with?',
  '¿Cómo fue hoy?': 'How was it today?',
  'Con calma': 'Relaxed',
  'A las carreras': 'In a rush',
  'En el camino': 'On the go',
  'Me lo salté casi': 'I almost skipped it',
  'Un momento de consumo': 'The next time you have it',
  'La próxima vez que lo consumas, tómale una foto en ese momento y cuéntanos qué estaba pasando.': 'The next time you have it, take a photo right then and tell us what was going on.',
  'Foto del momento': 'A photo of the moment',
  'Cuéntanos: ¿qué estaba pasando, con quién estabas y cómo te sentías?': 'Tell us: what was going on, who were you with, and how did you feel?',
  'Habla como si se lo contaras a una amiga': 'Talk as if you were telling a friend',
  'El anaquel donde compras': 'The shelf where you buy it',
  'La próxima vez que vayas a la tienda, tómale fotos al anaquel donde está esta categoría.': 'The next time you go to the store, take photos of the shelf where these products are.',
  'Fotos del anaquel': 'Photos of the shelf',
  '¿Dónde fue?': 'Where was it?',
  'Súper': 'Supermarket',
  'Tienda de la esquina': 'Corner store',
  'Oxxo o similar': 'Convenience store',
  'Mercado': 'Market',
  'En línea': 'Online',
  '¿Cómo eliges cuál llevarte? ¿Qué ves primero?': 'How do you choose which one to take? What do you look at first?',
  'Misión de compra': 'Shopping mission',
  'Cuando compres esta categoría, registra la compra en tres pasos.': 'When you buy one of these products, record the purchase in three steps.',
  'Foto de lo que compraste, con el ticket si lo tienes': 'A photo of what you bought, with the receipt if you have it',
  '¿Era lo que ibas a comprar?': 'Was it what you set out to buy?',
  'Sí, justo eso': 'Yes, exactly that',
  'Cambié de marca': 'I switched brands',
  'Cambié de tamaño o presentación': 'I switched size or format',
  'No había y llevé otra cosa': 'They were out, so I took something else',
  '¿Por qué esa y no otra? ¿Qué habrías hecho si no la encuentras?': "Why that one and not another? What would you have done if you couldn't find it?",
  'Diario: cada vez que lo consumas': 'Diary: every time you have it',
  'Cada vez que lo consumas durante estos días, registra el momento. Puedes hacerlo las veces que quieras.': 'Every time you have it over these days, record the moment. You can do it as many times as you like.',
  '¿Dónde y con quién?': 'Where, and who with?',
  '¿Qué tanto lo disfrutaste?': 'How much did you enjoy it?',
  'Nada': 'Not at all',
  'Muchísimo': 'A lot',
  'Preséntanos tu casa': 'Show us your home',
  'Para conocerte, cuéntanos con una nota de voz quién vive contigo y cómo es un día normal en tu casa.': 'To get to know you, tell us in a voice note who lives with you and what a normal day at home is like.',
  '¿Quién vive contigo y cómo es un día normal en tu casa?': 'Who lives with you, and what is a normal day at home like?',
  'Lo que no puede faltar': "What can't be missing",
  'Piensa en esta categoría. Cuéntanos con una nota de voz qué es lo que no puede faltar en tu casa y qué pasa si falta.': 'Think about these products. Tell us in a voice note what can never be missing from your home, and what happens when it is.',
  '¿Qué no puede faltar y qué pasa cuando falta?': "What can't be missing, and what happens when it is?",
  'La última vez que…': 'The last time…',
  'Cuéntanos por escrito la última vez que pasó: cuándo fue, dónde estabas, con quién y qué hiciste.': 'Write about the last time it happened: when it was, where you were, who you were with and what you did.',
  'Cuéntanos la última vez': 'Tell us about the last time',
  '¿Qué te parece esto?': 'What do you think of this?',
  'Mira esto con calma y contesta con lo primero que te venga a la cabeza.': 'Take a good look at this and answer with the first thing that comes to mind.',
  'Aquí va el concepto, el empaque o el anuncio (cámbialo por una imagen si lo tienes).': 'The concept, the pack or the ad goes here (replace it with an image if you have one).',
  '¿Qué tanto te llama la atención?': 'How much does it catch your attention?',
  '¿Qué fue lo primero que pensaste?': 'What was the first thing you thought?',
  '¿Para quién crees que es?': 'Who do you think it is for?',
  'Para alguien como yo': 'For someone like me',
  'Para alguien parecido a mí': 'For someone a bit like me',
  'Para alguien muy distinto': 'For someone very different from me',
  'Ordena estas marcas': 'Rank these brands',
  'Acomoda estas marcas de la que más te gusta a la que menos.': 'Put these brands in order, from the one you like most to the one you like least.',
  'De la que más te gusta a la que menos': 'From the one you like most to the one you like least',
  'Marca A': 'Brand A',
  'Marca B': 'Brand B',
  'Marca C': 'Brand C',
  'Marca D': 'Brand D',
  '¿Qué tiene la primera que no tiene la última?': "What does the first one have that the last one doesn't?",
  'Tu semana en 3 fotos': 'Your week in 3 photos',
  'Elige tres fotos de tu celular que cuenten cómo fue tu semana, o tómalas hoy.': 'Choose three photos from your phone that tell how your week went, or take them today.',
  'Tres fotos de tu semana': 'Three photos of your week',
  'Una línea sobre cada una': 'A line about each one',
};

const PT: Record<string, string> = {
  'Tu refri por dentro': 'Sua geladeira por dentro',
  'Abre tu refri tal como está ahorita, sin acomodar nada, y tómale fotos. No hay respuestas buenas ni malas: nos interesa cómo es tu casa.':
    'Abra sua geladeira do jeito que está agora, sem arrumar nada, e tire fotos. Não existe resposta certa ou errada: queremos conhecer sua casa como ela é.',
  'Fotos de tu refri abierto': 'Fotos da sua geladeira aberta',
  'Una de cada parte: arriba, en medio y la puerta': 'Uma de cada parte: em cima, no meio e a porta',
  '¿Qué es lo que nunca falta en tu refri y por qué?': 'O que nunca falta na sua geladeira, e por quê?',
  'Tu desayuno de hoy': 'Seu café da manhã de hoje',
  'Antes de empezar a comer, tómale una foto a tu desayuno donde se vea dónde estás.': 'Antes de começar a comer, tire uma foto do seu café da manhã em que dê para ver onde você está.',
  'Foto de tu desayuno': 'Foto do seu café da manhã',
  '¿Dónde estás y con quién?': 'Onde você está e com quem?',
  '¿Cómo fue hoy?': 'Como foi hoje?',
  'Con calma': 'Com calma',
  'A las carreras': 'Na correria',
  'En el camino': 'No caminho',
  'Me lo salté casi': 'Quase pulei',
  'Un momento de consumo': 'Um momento de consumo',
  'La próxima vez que lo consumas, tómale una foto en ese momento y cuéntanos qué estaba pasando.': 'Na próxima vez que você consumir, tire uma foto nesse momento e conte pra gente o que estava acontecendo.',
  'Foto del momento': 'Foto do momento',
  'Cuéntanos: ¿qué estaba pasando, con quién estabas y cómo te sentías?': 'Conta pra gente: o que estava acontecendo, com quem você estava e como se sentia?',
  'Habla como si se lo contaras a una amiga': 'Fale como se estivesse contando para uma amiga',
  'El anaquel donde compras': 'A prateleira onde você compra',
  'La próxima vez que vayas a la tienda, tómale fotos al anaquel donde está esta categoría.': 'Na próxima vez que for à loja, tire fotos da prateleira onde ficam esses produtos.',
  'Fotos del anaquel': 'Fotos da prateleira',
  '¿Dónde fue?': 'Onde foi?',
  'Súper': 'Supermercado',
  'Tienda de la esquina': 'Mercadinho do bairro',
  'Oxxo o similar': 'Loja de conveniência',
  'Mercado': 'Feira ou mercado',
  'En línea': 'Online',
  '¿Cómo eliges cuál llevarte? ¿Qué ves primero?': 'Como você escolhe qual levar? O que olha primeiro?',
  'Misión de compra': 'Missão de compra',
  'Cuando compres esta categoría, registra la compra en tres pasos.': 'Quando comprar um desses produtos, registre a compra em três passos.',
  'Foto de lo que compraste, con el ticket si lo tienes': 'Foto do que você comprou, com a nota fiscal se tiver',
  '¿Era lo que ibas a comprar?': 'Era o que você ia comprar?',
  'Sí, justo eso': 'Sim, exatamente isso',
  'Cambié de marca': 'Troquei de marca',
  'Cambié de tamaño o presentación': 'Troquei de tamanho ou embalagem',
  'No había y llevé otra cosa': 'Não tinha e levei outra coisa',
  '¿Por qué esa y no otra? ¿Qué habrías hecho si no la encuentras?': 'Por que essa e não outra? O que você teria feito se não encontrasse?',
  'Diario: cada vez que lo consumas': 'Diário: toda vez que consumir',
  'Cada vez que lo consumas durante estos días, registra el momento. Puedes hacerlo las veces que quieras.': 'Toda vez que consumir durante esses dias, registre o momento. Pode fazer quantas vezes quiser.',
  '¿Dónde y con quién?': 'Onde e com quem?',
  '¿Qué tanto lo disfrutaste?': 'O quanto você curtiu?',
  'Nada': 'Nada',
  'Muchísimo': 'Muito',
  'Preséntanos tu casa': 'Apresente a sua casa',
  'Para conocerte, cuéntanos con una nota de voz quién vive contigo y cómo es un día normal en tu casa.': 'Para a gente te conhecer, conte em um áudio quem mora com você e como é um dia normal na sua casa.',
  '¿Quién vive contigo y cómo es un día normal en tu casa?': 'Quem mora com você e como é um dia normal na sua casa?',
  'Lo que no puede faltar': 'O que não pode faltar',
  'Piensa en esta categoría. Cuéntanos con una nota de voz qué es lo que no puede faltar en tu casa y qué pasa si falta.': 'Pense nesses produtos. Conte em um áudio o que não pode faltar na sua casa e o que acontece quando falta.',
  '¿Qué no puede faltar y qué pasa cuando falta?': 'O que não pode faltar e o que acontece quando falta?',
  'La última vez que…': 'A última vez que…',
  'Cuéntanos por escrito la última vez que pasó: cuándo fue, dónde estabas, con quién y qué hiciste.': 'Escreva sobre a última vez que aconteceu: quando foi, onde você estava, com quem e o que fez.',
  'Cuéntanos la última vez': 'Conte sobre a última vez',
  '¿Qué te parece esto?': 'O que você acha disto?',
  'Mira esto con calma y contesta con lo primero que te venga a la cabeza.': 'Olhe isto com calma e responda com a primeira coisa que vier à cabeça.',
  'Aquí va el concepto, el empaque o el anuncio (cámbialo por una imagen si lo tienes).': 'Aqui vai o conceito, a embalagem ou o anúncio (troque por uma imagem se tiver).',
  '¿Qué tanto te llama la atención?': 'O quanto chama a sua atenção?',
  '¿Qué fue lo primero que pensaste?': 'Qual foi a primeira coisa que você pensou?',
  '¿Para quién crees que es?': 'Para quem você acha que é?',
  'Para alguien como yo': 'Para alguém como eu',
  'Para alguien parecido a mí': 'Para alguém parecido comigo',
  'Para alguien muy distinto': 'Para alguém bem diferente de mim',
  'Ordena estas marcas': 'Ordene estas marcas',
  'Acomoda estas marcas de la que más te gusta a la que menos.': 'Coloque estas marcas em ordem, da que você mais gosta para a que menos gosta.',
  'De la que más te gusta a la que menos': 'Da que você mais gosta para a que menos gosta',
  'Marca A': 'Marca A',
  'Marca B': 'Marca B',
  'Marca C': 'Marca C',
  'Marca D': 'Marca D',
  '¿Qué tiene la primera que no tiene la última?': 'O que a primeira tem que a última não tem?',
  'Tu semana en 3 fotos': 'Sua semana em 3 fotos',
  'Elige tres fotos de tu celular que cuenten cómo fue tu semana, o tómalas hoy.': 'Escolha três fotos do seu celular que contem como foi a sua semana, ou tire hoje.',
  'Tres fotos de tu semana': 'Três fotos da sua semana',
  'Una línea sobre cada una': 'Uma linha sobre cada uma',
};

const DICCIONARIO: Record<Exclude<Idioma, 'es'>, Record<string, string>> = { en: EN, pt: PT };

/** Todos los textos que ve el participante en una misión (para traducirlos y para comprobar que ninguno falte en el diccionario). */
export function textosDeMision(m: MisionBase): string[] {
  const out: string[] = [m.titulo];
  if (m.instruccion) out.push(m.instruccion);
  if (m.estimulo?.tipo === 'texto') out.push(m.estimulo.texto);
  if (m.estimulo && m.estimulo.tipo !== 'texto' && m.estimulo.pie) out.push(m.estimulo.pie);
  for (const p of m.pasos) {
    out.push(p.titulo);
    if (p.ayuda) out.push(p.ayuda);
    if (p.tipo === 'foto' && p.config.pistaTexto) out.push(p.config.pistaTexto);
    if (p.tipo === 'escala') { if (p.config.etiquetaMin) out.push(p.config.etiquetaMin); if (p.config.etiquetaMax) out.push(p.config.etiquetaMax); }
    if (p.tipo === 'opciones' || p.tipo === 'ordenar') out.push(...p.config.opciones);
  }
  return out;
}

/** Los textos de la plantilla que el diccionario de ese idioma no trae (vacío = todo traducido). */
export function sinTraducir(m: MisionBase, idioma: Idioma): string[] {
  if (idioma === 'es') return [];
  const d = DICCIONARIO[idioma];
  return textosDeMision(m).filter((t) => !(t in d));
}

/** La misión con cada texto del participante en el idioma pedido; lo que no esté en el diccionario se queda en español. */
export function traducirMision(m: MisionBase, idioma: Idioma): MisionBase {
  if (idioma === 'es') return m;
  const d = DICCIONARIO[idioma];
  const t = (s: string) => d[s] ?? s;
  const pasos: Paso[] = m.pasos.map((p) => {
    const base = { ...p, titulo: t(p.titulo), ...(p.ayuda ? { ayuda: t(p.ayuda) } : {}) };
    switch (p.tipo) {
      case 'foto': return { ...base, tipo: p.tipo, config: { ...p.config, ...(p.config.pistaTexto ? { pistaTexto: t(p.config.pistaTexto) } : {}) } };
      case 'escala': return { ...base, tipo: p.tipo, config: { ...p.config, ...(p.config.etiquetaMin ? { etiquetaMin: t(p.config.etiquetaMin) } : {}), ...(p.config.etiquetaMax ? { etiquetaMax: t(p.config.etiquetaMax) } : {}) } };
      case 'opciones': return { ...base, tipo: p.tipo, config: { ...p.config, opciones: p.config.opciones.map(t) } };
      case 'ordenar': return { ...base, tipo: p.tipo, config: { ...p.config, opciones: p.config.opciones.map(t) } };
      default: return { ...base, tipo: p.tipo, config: p.config } as Paso;
    }
  });
  const estimulo = m.estimulo?.tipo === 'texto'
    ? { ...m.estimulo, texto: t(m.estimulo.texto) }
    : m.estimulo && m.estimulo.pie ? { ...m.estimulo, pie: t(m.estimulo.pie) } : m.estimulo;
  return { ...m, titulo: t(m.titulo), instruccion: t(m.instruccion), ...(estimulo ? { estimulo } : {}), pasos };
}

/** Las 12 plantillas con la misión en el idioma del estudio (el nombre y el «para qué» del menú siguen en español). */
export const plantillas = (idioma: Idioma = 'es'): Plantilla[] =>
  idioma === 'es' ? PLANTILLAS : PLANTILLAS.map((p) => ({ ...p, mision: traducirMision(p.mision, idioma) }));

export const plantilla = (clave: string, idioma: Idioma = 'es'): Plantilla | undefined => plantillas(idioma).find((p) => p.clave === clave);

/** El prework de tres días de siempre: con qué misiones arranca cada día. Se crean como borrador, para revisar antes de publicar. */
export const PLAN_TRES_DIAS: { dia: number; claves: string[] }[] = [
  { dia: 1, claves: ['quien-vive', 'refri'] },
  { dia: 2, claves: ['desayuno', 'momento'] },
  { dia: 3, claves: ['anaquel', 'no-puede-faltar'] },
];
