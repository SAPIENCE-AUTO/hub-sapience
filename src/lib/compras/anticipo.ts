// Anticipos que se descuentan (D6, dic 2026; Sergio aprobó en el documento «Ligar el anticipo con su cierre, para que el
// cierre descuente solo lo ya pagado», y luego: «cualquier odc que no sea anticipo debería poder restar anticipos»).
// Cada ODC de anticipo dice en qué ODC se descuenta (`purchase_orders.descuenta_en`): un cierre o una normal. Una ODC puede
// descontar varios anticipos; cada anticipo se descuenta en una sola. Así se ve el servicio completo y, al armar la orden,
// cuánto se pagó de verdad de los anticipos.
//
// Revisado en producción el 24-dic-2026: 1,220 anticipos y 1,155 cierres; el cierre casi siempre es «lo que resta» (50 %
// o 60 % del total). 252 cierres tienen dos o más anticipos posibles del mismo proveedor y proyecto, por eso las ODC de
// antes no se ligan solas: se liga al crear o editar la orden.
//
// Sin React ni base: la usan el servidor, la pantalla y las pruebas.

export interface AnticipoParaLigar {
  existe: boolean;
  poNumber?: string | null;
  tipo?: string | null;
  status?: string | null;
  supplierName?: string | null;
}

const mismo = (a?: string | null, b?: string | null) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();

/** Una ODC de anticipo no descuenta otros anticipos. */
export const puedeDescontarAnticipos = (tipo?: string | null) => tipo !== 'Anticipo';

/**
 * Por qué no se puede descontar este anticipo en la orden (null si sí se puede). `yaEnOtra` es el número de la otra orden
 * (viva, no cancelada) donde ya se descuenta.
 */
export function motivoNoSeLiga(anticipo: AnticipoParaLigar, orden: { supplierName?: string | null }, yaEnOtra?: string | null): string | null {
  const cual = anticipo.poNumber ? `El anticipo ${anticipo.poNumber}` : 'Ese anticipo';
  if (!anticipo.existe) return 'Ese anticipo ya no existe.';
  if (anticipo.tipo !== 'Anticipo') return `${anticipo.poNumber ? `La ODC ${anticipo.poNumber}` : 'Esa ODC'} no es un anticipo.`;
  if (anticipo.status === 'Cancelada') return `${cual} está cancelado.`;
  if (!mismo(anticipo.supplierName, orden.supplierName)) return `${cual} es de otro proveedor.`;
  if (yaEnOtra) return `${cual} ya se descuenta en otra orden (${yaEnOtra}).`;
  return null;
}

export interface LadoDelServicio { seDebe: number; pagado: number; falta: number }

/** El servicio completo: lo de los anticipos más lo de la orden. */
export function servicioCompleto(lados: LadoDelServicio[]): LadoDelServicio {
  const r = (x: number) => Math.round(x * 100) / 100;
  return lados.reduce((t, l) => ({ seDebe: r(t.seDebe + l.seDebe), pagado: r(t.pagado + l.pagado), falta: r(t.falta + l.falta) }), { seDebe: 0, pagado: 0, falta: 0 });
}
