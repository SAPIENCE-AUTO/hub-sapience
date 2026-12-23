// La columna «Fase» de la lista de Cobranza: una línea de puntos, uno por paso del proceso de ese cliente, siempre del mismo ancho.
// El paso actual va en dorado (en rojo si la factura está atrasada) y debajo dice en qué paso va y qué sigue. Pagada: todos los puntos
// llenos y al final un círculo verde con palomita, sin texto. «Atrasada» y «Pagada» no se escriben: ya lo dice el grupo de la lista. Sergio eligió esta forma (la «B») el 23-dic-2026.
import { FASES_DE_FLUJO, pasosDelProceso } from '../clientes/fases';

export type EstadoLinea = 'en_curso' | 'atrasada' | 'pagada';

export interface LineaDePasos {
  pasos: string[];
  /** Índice del paso actual dentro de `pasos` (-1 si no se sabe). */
  actual: number;
  estado: EstadoLinea;
  /** El paso actual, en negritas. null en lo pagado y en «Por iniciar»: el grupo de la lista ya lo dice (no se repite). */
  titulo: string | null;
  /** Lo que sigue, en minúsculas («subir al portal»); null en lo pagado o si no hay siguiente. */
  sigue: string | null;
}

const QUE_SIGUE: Record<string, string> = {
  'Proforma creada': 'crear la proforma',
  'Proforma enviada': 'enviar la proforma',
  'Factura creada': 'crear la factura',
  'Factura enviada': 'enviar la factura',
  'Subida al portal': 'subir al portal',
  'GR / Migo': 'recibir GR / MIGO',
  'Cobranza programada': 'que programen el pago',
  Pagada: 'que paguen',
};

export function lineaDePasos(p: { phase?: string; applicablePhases?: string[] }, opciones: { pagada: boolean; atrasada: boolean }): LineaDePasos {
  const pasos = pasosDelProceso(p.phase, p.applicablePhases);
  if (opciones.pagada) return { pasos, actual: pasos.length - 1, estado: 'pagada', titulo: null, sigue: null };
  const fase = p.phase ?? 'Por iniciar';
  let actual = pasos.indexOf(fase);
  // «Atrasada» no es un paso: la factura ya estaba esperando el pago, así que se marca el último paso antes de «Pagada».
  if (actual < 0 && fase === 'Atrasada') actual = Math.max(0, pasos.length - 2);
  if (actual < 0 && !(FASES_DE_FLUJO as readonly string[]).includes(fase)) actual = 0;
  if (actual === pasos.length - 1) actual = Math.max(0, pasos.length - 2); // dice «Pagada» pero sin fecha de pago: se queda esperando
  const siguiente = pasos[actual + 1];
  return {
    pasos,
    actual,
    estado: opciones.atrasada || fase === 'Atrasada' ? 'atrasada' : 'en_curso',
    titulo: actual === 0 && (pasos[0] ?? fase) === 'Por iniciar' ? null : (pasos[actual] === 'Atrasada' ? null : pasos[actual] ?? null),
    sigue: siguiente ? QUE_SIGUE[siguiente] ?? siguiente.toLowerCase() : null,
  };
}
