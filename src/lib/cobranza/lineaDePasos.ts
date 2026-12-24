// La columna «Fase» de la lista de Cobranza: una línea de puntos, uno por paso del proceso de ese cliente, siempre del mismo ancho.
// El paso actual va en dorado (en rojo si la factura está atrasada). Pagada: todos los puntos llenos y al final un círculo verde con
// palomita, sin texto. Sergio eligió esta forma (la «B») el 23-dic-2026.
// Debajo va solo a quién le toca («Nos toca» o «Cliente») y qué hacer en una o dos palabras; el nombre del paso queda al pasar el
// mouse y en el detalle. La fecha y los días ya están en la columna «Cobro», aquí no se repiten. Sergio lo pidió así el 23-dic-2026:
// «'que paguen' qué significa?» y, con la primera propuesta, «se va a agregar demasiado texto no?».
import { FASES_DE_FLUJO, pasosDelProceso } from '../clientes/fases';

export type EstadoLinea = 'en_curso' | 'atrasada' | 'pagada';
export type Turno = 'nosotros' | 'cliente';

export interface LineaDePasos {
  pasos: string[];
  /** Índice del paso actual dentro de `pasos` (-1 si no se sabe). */
  actual: number;
  estado: EstadoLinea;
  /** El nombre del paso en que va («Factura enviada»); va al pasar el mouse por los puntos. */
  paso: string;
  /** A quién le toca mover la factura; null en lo pagado. */
  turno: Turno | null;
  /** Qué hacer, en una o dos palabras («Subir al portal», «Dar fecha»); null en lo pagado. */
  accion: string | null;
}

// Lo que hay que hacer para llegar al paso siguiente, y a quién le toca. «Proforma creada» dice «Facturar» porque la proforma es
// opcional: lo que hay que hacer al arrancar es facturar (así lo aprobó Sergio).
const PARA_LLEGAR_A: Record<string, { turno: Turno; accion: string }> = {
  'Proforma creada': { turno: 'nosotros', accion: 'Facturar' },
  'Proforma enviada': { turno: 'nosotros', accion: 'Mandar proforma' },
  'Factura creada': { turno: 'nosotros', accion: 'Facturar' },
  'Factura enviada': { turno: 'nosotros', accion: 'Mandar factura' },
  'Subida al portal': { turno: 'nosotros', accion: 'Subir al portal' },
  'GR / Migo': { turno: 'cliente', accion: 'Dar entrada' },
  'Cobranza programada': { turno: 'cliente', accion: 'Dar fecha' },
  Pagada: { turno: 'cliente', accion: 'Pagar' },
};

export function lineaDePasos(
  p: { phase?: string; applicablePhases?: string[] },
  opciones: { pagada: boolean; atrasada: boolean; fechaConfirmada?: boolean },
): LineaDePasos {
  const pasos = pasosDelProceso(p.phase, p.applicablePhases);
  if (opciones.pagada) return { pasos, actual: pasos.length - 1, estado: 'pagada', paso: 'Pagada', turno: null, accion: null };
  const fase = p.phase ?? 'Por iniciar';
  let actual = pasos.indexOf(fase);
  // «Atrasada» no es un paso: la factura ya estaba esperando el pago, así que se marca el último paso antes de «Pagada».
  if (actual < 0 && fase === 'Atrasada') actual = Math.max(0, pasos.length - 2);
  if (actual < 0 && !(FASES_DE_FLUJO as readonly string[]).includes(fase)) actual = 0;
  if (actual === pasos.length - 1) actual = Math.max(0, pasos.length - 2); // dice «Pagada» pero sin fecha de pago: se queda esperando
  const atrasada = opciones.atrasada || fase === 'Atrasada';
  const siguiente = pasos[actual + 1];
  let sigue: { turno: Turno; accion: string } | null = siguiente
    ? PARA_LLEGAR_A[siguiente] ?? { turno: 'nosotros', accion: siguiente }
    : null;
  // Atrasada y esperando al cliente: ya nos toca a nosotros ir por el pago (o por la fecha, si nunca la confirmó).
  if (atrasada && (!sigue || sigue.turno === 'cliente')) {
    sigue = { turno: 'nosotros', accion: opciones.fechaConfirmada ? 'Cobrar' : 'Pedir fecha' };
  }
  return {
    pasos,
    actual,
    estado: atrasada ? 'atrasada' : 'en_curso',
    paso: pasos[actual] ?? fase,
    turno: sigue?.turno ?? null,
    accion: sigue?.accion ?? null,
  };
}
