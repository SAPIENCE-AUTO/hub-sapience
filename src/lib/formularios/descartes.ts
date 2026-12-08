import type { SeccionPlan } from './generador';
import type { Opcion, Pregunta, Seccion } from './tipos';

/**
 * Los «no califica» que escribe la IA (pedido de Sergio, 2026-12-08): por defecto el
 * único descarte de un filtro es el aviso de privacidad y la identificación de
 * «Antes de empezar», que pone el Hub. En lo demás, quien arma el filtro lo pide
 * con palabras (en el pedido, en las notas o comentando una pregunta) o lo marca
 * a mano en el editor.
 *
 * La skill se lo dice a la IA, pero un modelo se puede pasar. Este es el seguro
 * del servidor: al escribir una sección, a cada pregunta que la estructura aprobada
 * no marca con un «no califica» en su lógica se le quitan los que haya puesto la IA.
 * La estructura es el contrato: la persona la revisa antes de que se escriban las preguntas.
 */

const sinAcentos = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** «No se descarta», «sin descartar», «no corta»: lo contrario de pedir un descarte. */
const NEGADO = /\b(no|sin|ni)\s+(se\s+)?(descart\w*|deja\w*\s+fuera|corta\w*|termina\w*|exclu\w*|elimina\w*)/g;
const PIDE = /\b(no califica\w*|descart\w*|termina\w*|queda\w* fuera|dej\w+ fuera|fuera del? (filtro|estudio|muestra)|se corta\w*|cort\w+ el filtro|excluy\w+|exclui\w*|no entra\w*|no pasa\w*|elimina\w*)\b/;

/** ¿La lógica que la estructura le da a una pregunta dice que alguna respuesta deja fuera a la persona? */
export function pideDescartar(logica?: string): boolean {
  if (!logica?.trim()) return false;
  return PIDE.test(sinAcentos(logica).replace(NEGADO, ' '));
}

const sinMarca = (o: Opcion): Opcion => {
  const { termina: _t, cortar: _c, ...resto } = o;
  return resto;
};

/** La pregunta sin ningún «no califica» (la pregunta, sus opciones y las reglas de su matriz). Lo demás de la lógica no se toca. */
function sinDescartes(p: Pregunta): { pregunta: Pregunta; quitados: number } {
  let quitados = 0;
  const { terminaFuera, terminaSi, reglasMatriz, ...resto } = p;
  if (terminaFuera) quitados++;
  if (terminaSi) quitados++;
  const opciones = (lista?: Opcion[]) => lista?.map((o) => { if (o.termina || o.cortar) quitados++; return sinMarca(o); });
  const reglas = reglasMatriz
    ?.map((r) => { if (r.termina || r.cortar) quitados++; const { termina: _t, cortar: _c, ...regla } = r; return regla; })
    // Una regla que solo descartaba ya no hace nada; la que además deja fuera de un perfil (excluyeGrupos) se queda.
    .filter((r) => r.excluyeGrupos?.length);
  const pregunta: Pregunta = {
    ...resto,
    ...(p.opciones ? { opciones: opciones(p.opciones) } : {}),
    ...(p.opcionesExtra ? { opcionesExtra: opciones(p.opcionesExtra) } : {}),
    ...(reglas?.length ? { reglasMatriz: reglas } : {}),
  };
  return { pregunta, quitados };
}

/**
 * La sección que escribió la IA sin los «no califica» que el equipo no pidió: se quedan solo en las preguntas cuya
 * lógica, en la estructura, lo dice. Una pregunta que la IA agregó por su cuenta (sin lugar en la estructura) no lo pidió.
 * `descarta` (el bloque que no cuenta en una sección que se repite) y `excluyeGrupos` (fuera de un perfil) no son «no califica»: se quedan.
 */
export function sinDescartesNoPedidos(seccion: Seccion, plan: Pick<SeccionPlan, 'preguntas'>): { seccion: Seccion; quitados: number } {
  const pedidas = new Set(plan.preguntas.filter((p) => pideDescartar(p.logica)).map((p) => p.id));
  let quitados = 0;
  const preguntas = seccion.preguntas.map((p) => {
    if (pedidas.has(p.id)) return p;
    const r = sinDescartes(p);
    quitados += r.quitados;
    return r.quitados ? r.pregunta : p;
  });
  return { seccion: quitados ? { ...seccion, preguntas } : seccion, quitados };
}

/** Qué preguntas de un plan pueden llevar «no califica» (las que la estructura dice). */
export const preguntasConDescarte = (plan: Pick<SeccionPlan, 'preguntas'>): string[] => plan.preguntas.filter((p) => pideDescartar(p.logica)).map((p) => p.id);
