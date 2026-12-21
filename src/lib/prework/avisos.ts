// Los recordatorios automáticos del Prework: a quién le llega qué cada mañana (docs/prework.md, «Recordatorios automáticos»).
// Lógica pura, sin base ni correo: la usan el envío diario (src/serverUtils/prework/avisos.ts) y Seguimiento, para que lo que ve
// el equipo y lo que se manda salgan de la misma regla. El criterio lo decidió Sergio el 21-dic-2026:
//   - a lo más un correo al día por persona, en la mañana;
//   - al día: solo «hoy se abre…», si ese día se abre algo (no cuenta para el tope);
//   - atrasada: «te falta…», con lo que se abre hoy en el mismo correo;
//   - no ha entrado: «todavía no entras»;
//   - si en dos avisos seguidos no hace nada (no entra, o no entrega), ya no se le manda otro; si vuelve y entrega, la cuenta
//     empieza de cero;
//   - nada a quien está fuera (excluida, pausada, en abandono o completada) ni si el estudio está apagado, y nada cuando ya
//     pasaron 2 días de su último día.
// Las situaciones son las mismas de Seguimiento (armarSeguimiento en panel.ts): la fecha en que se abre cada misión sale de
// fechaDisponible (tipos.ts) y un diario cuenta como entregado con un registro.
import { diasEntre, fechaDisponible, sumarDias, type Programacion } from './tipos';

/** Después de cuántos avisos seguidos sin respuesta ya no se le manda otro. */
export const TOPE_SIN_RESPUESTA = 2;
/** Días después del último día del prework de cada persona en los que todavía se le recuerda lo que le falta. */
export const DIAS_DE_GRACIA = 2;
/**
 * A quien no ha entrado se le recuerda solo en los días siguientes a la invitación: el 1.º y el 2.º, con uno de holgura por si
 * un día no corrió el envío. Así una invitación vieja (los estudios de prueba de septiembre) nunca dispara nada.
 */
export const DIAS_PARA_ENTRAR = 3;
/** La ventana del envío, en hora de México: desde las 9 de la mañana; de las 8 de la noche en adelante ya no sale nada ese día. */
export const HORA_DE_ENVIO = 9;
export const HORA_LIMITE = 20;

export type TipoAviso = 'se_abre' | 'te_falta' | 'no_entra';
export const TIPOS_AVISO = ['se_abre', 'te_falta', 'no_entra'] as const;

export interface MisionDeAviso extends Programacion {
  id: string;
  titulo: string;
  orden?: number | null;
}

/** Un aviso que sí salió (con su hora de envío). */
export interface AvisoEnviado {
  fecha: string;
  tipo: TipoAviso;
  enviadoAt: string;
}

export interface PersonaDeAviso {
  estudioActivo: boolean;
  incluido: boolean;
  estadoParticipacion: string;
  /** El día que entró por primera vez (su «Día 1»), o null si todavía no entra. */
  fechaInicio: string | null;
  /** El día, en hora de México, de su última invitación. */
  invitadoEl: string | null;
  entregas: { misionId: string; at: string }[];
  avisos: AvisoEnviado[];
}

export interface DecisionDeAviso {
  tipo: TipoAviso | null;
  /** Por qué sí o por qué no, en palabras (para el registro del servidor y el simulacro). */
  motivo: string;
  abreHoy: MisionDeAviso[];
  pendientes: MisionDeAviso[];
  /** Avisos que cuentan para el tope, mandados desde su última respuesta. */
  sinRespuesta: number;
  /** Llegó al tope: le falta algo (o no ha entrado) y no hizo nada en los dos últimos avisos. */
  dejoDeContestar: boolean;
}

const FUERA: Record<string, string> = {
  pausado: 'está pausada',
  abandono: 'está en abandono',
  completado: 'la marcaron como completada',
};

const ms = (iso: string) => Date.parse(iso);

/** Lo que se le manda hoy a una persona en un estudio (o por qué no se le manda nada). */
export function decidirAviso(p: PersonaDeAviso, misiones: MisionDeAviso[], hoy: string): DecisionDeAviso {
  const nada = (motivo: string, extra: Partial<DecisionDeAviso> = {}): DecisionDeAviso =>
    ({ tipo: null, motivo, abreHoy: [], pendientes: [], sinRespuesta: 0, dejoDeContestar: false, ...extra });
  if (!p.estudioActivo) return nada('el estudio está apagado');
  if (!p.incluido) return nada('está excluida del estudio');
  if (FUERA[p.estadoParticipacion]) return nada(FUERA[p.estadoParticipacion]);
  if (misiones.length === 0) return nada('el estudio no tiene actividades publicadas');
  const yaHoy = p.avisos.some((a) => a.fecha === hoy);

  // ── Todavía no entra: la respuesta que se espera es que entre ──
  if (!p.fechaInicio) {
    const sinRespuesta = p.avisos.filter((a) => a.tipo === 'no_entra').length;
    const base = { sinRespuesta, dejoDeContestar: sinRespuesta >= TOPE_SIN_RESPUESTA };
    if (!p.invitadoEl) return nada('no tiene invitación', base);
    if (base.dejoDeContestar) return nada(`dejó de contestar: ${sinRespuesta} avisos y no ha entrado`, base);
    // Se cuenta desde la invitación; si todas las actividades tienen fecha fija y la primera se abre después, desde esa fecha.
    const relativas = misiones.some((m) => m.modoProgramacion === 'relativo_inicio');
    const fijas = misiones.map((m) => fechaDisponible(m, null)).filter((f): f is string => !!f).sort();
    const desde = !relativas && fijas.length && fijas[0] > p.invitadoEl ? fijas[0] : p.invitadoEl;
    if (hoy <= desde) return nada('todavía no toca: la invitación es de hoy o la primera actividad no se abre', base);
    if (diasEntre(desde, hoy) > DIAS_PARA_ENTRAR) return nada(`la invitación es de hace más de ${DIAS_PARA_ENTRAR} días`, base);
    if (!relativas && fijas.length && hoy > sumarDias(fijas[fijas.length - 1], DIAS_DE_GRACIA)) {
      return nada(`ya pasaron ${DIAS_DE_GRACIA} días del último día del prework`, base);
    }
    if (yaHoy) return nada('ya se le mandó un aviso hoy', base);
    return { tipo: 'no_entra', motivo: 'no ha entrado', abreHoy: [], pendientes: [], ...base };
  }

  // ── Ya entró: la respuesta que se espera es que entregue algo ──
  const entregadas = new Set(p.entregas.map((e) => e.misionId));
  const conFecha = misiones
    .map((m) => ({ m, abre: fechaDisponible(m, p.fechaInicio) }))
    .filter((x): x is { m: MisionDeAviso; abre: string } => !!x.abre)
    .sort((a, b) => a.abre.localeCompare(b.abre) || (a.m.orden ?? 0) - (b.m.orden ?? 0) || a.m.titulo.localeCompare(b.m.titulo));
  const pendientes = conFecha.filter((x) => x.abre < hoy && !entregadas.has(x.m.id)).map((x) => x.m);
  const abreHoy = conFecha.filter((x) => x.abre === hoy && !entregadas.has(x.m.id)).map((x) => x.m);
  const ultimaEntrega = p.entregas.reduce<number | null>((max, e) => (max === null || ms(e.at) > max ? ms(e.at) : max), null);
  const sinRespuesta = p.avisos.filter((a) => a.tipo === 'te_falta' && (ultimaEntrega === null || ms(a.enviadoAt) > ultimaEntrega)).length;
  const base = { abreHoy, pendientes, sinRespuesta, dejoDeContestar: pendientes.length > 0 && sinRespuesta >= TOPE_SIN_RESPUESTA };

  if (pendientes.length === 0) {
    if (abreHoy.length === 0) {
      const todo = conFecha.length > 0 && conFecha.every((x) => entregadas.has(x.m.id));
      return nada(todo ? 'ya entregó todo' : 'va al día y hoy no se abre nada', base);
    }
    if (yaHoy) return nada('ya se le mandó un aviso hoy', base);
    return { tipo: 'se_abre', motivo: 'va al día y hoy se abre algo', ...base };
  }
  if (base.dejoDeContestar) return nada(`dejó de contestar: ${sinRespuesta} avisos sin entregar nada`, base);
  const ultimoDia = conFecha[conFecha.length - 1].abre;
  if (hoy > sumarDias(ultimoDia, DIAS_DE_GRACIA)) return nada(`ya pasaron ${DIAS_DE_GRACIA} días de su último día`, base);
  if (yaHoy) return nada('ya se le mandó un aviso hoy', base);
  return { tipo: 'te_falta', motivo: 'va atrasada', ...base };
}

// ── Lo que ve el equipo en Seguimiento ──

/** La línea de Seguimiento que explica los recordatorios. */
export const TEXTO_RECORDATORIOS =
  `Cada mañana a las ${HORA_DE_ENVIO} sale un recordatorio por correo a quien se le abre algo, le falta algo o no ha entrado; ` +
  `después de ${TOPE_SIN_RESPUESTA} avisos sin respuesta ya no se le manda otro.`;

/** Cómo van los avisos de una persona en un estudio (lo que manda getPreworkParticipacionStatus). */
export interface EstadoDeAvisos {
  enviados: number;
  ultimoFecha?: string;
  ultimoTipo?: TipoAviso;
  sinRespuesta: number;
  dejoDeContestar: boolean;
}

export function estadoDeAvisos(p: PersonaDeAviso, misiones: MisionDeAviso[], hoy: string): EstadoDeAvisos {
  const d = decidirAviso(p, misiones, hoy);
  const ultimo = [...p.avisos].sort((a, b) => ms(b.enviadoAt) - ms(a.enviadoAt))[0];
  return {
    enviados: p.avisos.length,
    ...(ultimo ? { ultimoFecha: ultimo.fecha, ultimoTipo: ultimo.tipo } : {}),
    sinRespuesta: d.sinRespuesta,
    dejoDeContestar: d.dejoDeContestar,
  };
}

const fechaCorta = (fecha: string) =>
  new Date(`${fecha}T12:00:00Z`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', timeZone: 'UTC' }).replace('.', '');

/** La línea de la fila de Seguimiento, debajo del correo. Nada si no le ha llegado ningún aviso. */
export function textoDeAvisos(a: EstadoDeAvisos | undefined | null): { estado: 'dejo' | 'normal'; texto: string; ayuda: string } | null {
  if (!a) return null;
  if (a.dejoDeContestar) {
    return {
      estado: 'dejo',
      texto: `Dejó de contestar · ${a.sinRespuesta} avisos sin respuesta`,
      ayuda: 'Ya no se le mandan recordatorios. Escríbele por WhatsApp o pásala a abandono. Si vuelve y entrega algo, los avisos siguen solos.',
    };
  }
  if (a.enviados === 0) return null;
  const cuando = a.ultimoFecha ? ` · el último el ${fechaCorta(a.ultimoFecha)}` : '';
  return {
    estado: 'normal',
    texto: `${a.enviados} ${a.enviados === 1 ? 'aviso' : 'avisos'} por correo${cuando}`,
    ayuda: 'Recordatorios automáticos: uno al día como máximo, a las 9 de la mañana.',
  };
}
