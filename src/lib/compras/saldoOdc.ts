// Cuánto se debe y cuánto falta pagar de una ODC (D1, 24-dic-2026; Sergio aprobó en el documento «La factura y los pagos
// dentro de la ODC, con el saldo por pagar»).
//
// Lo que se debe es la factura del proveedor, neta de retenciones, cuando hay factura; si no hay, el total de la ODC.
// Revisado contra producción el 24-dic-2026: de 840 ODC con algún pago hecho, 146 se habían hecho sin IVA y su factura
// de honorarios sumaba el IVA y restaba retenciones (se pagó el 95.3 % de la ODC, igual a la factura), y 13 tenían la
// factura guardada con IVA antes de retenciones sin anotarlas (se pagó el 82 % de la factura). Todas estaban pagadas
// completas. Por eso una diferencia que coincide con una retención conocida cuenta como pagada, con su nota.
// Solo una (la mitad pagada) quedaba a medias de verdad.
//
// Sin React ni base: la usan el servidor (lista de ODC y la ventana de cada una) y las pruebas.

export interface FacturaParaSaldo {
  status?: string | null;
  amount?: number | null;
  subtotal?: number | null;
  ivaAmount?: number | null;
  retencionIsr?: number | null;
  retencionIva?: number | null;
}
export interface PagoParaSaldo { status?: string | null; amount?: number | null }

const n = (v: unknown) => (v == null || Number.isNaN(Number(v)) ? 0 : Number(v));
const cerca = (x: number, y: number) => Math.abs(x - y) <= Math.max(1, Math.abs(y) * 0.005);

/**
 * Lo que de verdad se le paga al proveedor por una factura. Hay facturas guardadas ya netas (el monto ya trae las
 * retenciones restadas) y otras con IVA antes de retenciones: si el desglose cuadra con la segunda forma, se restan.
 */
export function netoDeFactura(f: FacturaParaSaldo): { neto: number; retenciones: number; guardada: 'neta' | 'antes_de_retenciones' | 'sin_desglose' } {
  const monto = n(f.amount);
  const retenciones = n(f.retencionIsr) + n(f.retencionIva);
  if (f.subtotal == null || f.ivaAmount == null) return { neto: monto, retenciones, guardada: 'sin_desglose' };
  const conIva = n(f.subtotal) + n(f.ivaAmount);
  if (retenciones > 0 && cerca(monto, conIva - retenciones)) return { neto: monto, retenciones, guardada: 'neta' };
  if (retenciones > 0 && cerca(monto, conIva)) return { neto: monto - retenciones, retenciones, guardada: 'antes_de_retenciones' };
  return { neto: monto, retenciones, guardada: 'sin_desglose' };
}

/**
 * Lo pagado entre lo facturado cuando la factura se guardó con IVA y el pago llegó neto de una retención que no se anotó:
 * honorarios (ISR 10 % y dos tercios del IVA), RESICO con IVA retenido, flete (4 % de IVA) y RESICO solo con ISR.
 */
export const PROPORCIONES_DE_RETENCION = [
  { proporcion: 0.9533 / 1.16, nombre: 'honorarios' },
  { proporcion: 1.0408 / 1.16, nombre: 'RESICO con IVA retenido' },
  { proporcion: 1.12 / 1.16, nombre: 'flete' },
  { proporcion: 1.1475 / 1.16, nombre: 'RESICO' },
] as const;

export type EstadoSaldo = 'sin_pagos' | 'parcial' | 'pagada';
export interface SaldoOdc {
  /** Lo que se debe: la factura neta si hay factura (sin contar las rechazadas); si no, el total de la ODC. */
  seDebe: number;
  base: 'factura' | 'odc';
  pagado: number;
  programado: number;
  /** Lo que falta pagar (0 si ya está pagada, aunque sea con una retención sin anotar). */
  falta: number;
  estado: EstadoSaldo;
  /** Si se dio por pagada con una diferencia que parece retención sin anotar en la factura: cuánto y de qué tipo. */
  retencionSinAnotar?: { monto: number; tipo: string };
}

export function saldoDeOdc(o: { totalOdc?: number | null; facturas: FacturaParaSaldo[]; pagos: PagoParaSaldo[] }): SaldoOdc {
  const vivas = o.facturas.filter((f) => f.status !== 'Rechazada');
  const base: 'factura' | 'odc' = vivas.length > 0 ? 'factura' : 'odc';
  const seDebe = base === 'factura' ? vivas.reduce((s, f) => s + netoDeFactura(f).neto, 0) : n(o.totalOdc);
  const pagado = o.pagos.filter((p) => p.status === 'Realizado').reduce((s, p) => s + n(p.amount), 0);
  const programado = o.pagos.filter((p) => p.status === 'Programado').reduce((s, p) => s + n(p.amount), 0);
  const redondo = (x: number) => Math.round(x * 100) / 100;
  // Un pago hecho sin monto capturado: se respeta que se pagó (así lo marcaba la lista de antes).
  if (pagado <= 0 && o.pagos.some((p) => p.status === 'Realizado')) {
    return { seDebe: redondo(seDebe), base, pagado: 0, programado: redondo(programado), falta: 0, estado: 'pagada' };
  }
  if (pagado <= 0) return { seDebe: redondo(seDebe), base, pagado: 0, programado: redondo(programado), falta: redondo(Math.max(0, seDebe)), estado: 'sin_pagos' };
  const diferencia = seDebe - pagado;
  // Redondeos, comisiones y facturas capturadas con centavos de diferencia: hasta 5 % o un peso.
  if (diferencia <= Math.max(1, seDebe * 0.05)) {
    return { seDebe: redondo(seDebe), base, pagado: redondo(pagado), programado: redondo(programado), falta: 0, estado: 'pagada' };
  }
  if (programado <= 0 && seDebe > 0) {
    const r = PROPORCIONES_DE_RETENCION.find((x) => Math.abs(pagado / seDebe - x.proporcion) <= 0.004);
    if (r) {
      return { seDebe: redondo(seDebe), base, pagado: redondo(pagado), programado: 0, falta: 0, estado: 'pagada', retencionSinAnotar: { monto: redondo(diferencia), tipo: r.nombre } };
    }
  }
  return { seDebe: redondo(seDebe), base, pagado: redondo(pagado), programado: redondo(programado), falta: redondo(diferencia), estado: 'parcial' };
}
