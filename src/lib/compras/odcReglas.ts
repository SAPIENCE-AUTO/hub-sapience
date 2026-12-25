// Reglas de las órdenes de compra (ODC) que comparten la pantalla y el servidor.
// Sin React y sin base: solo decide. Pruebas en server/scripts/test-odc-candados.ts.
//
// Etapa 1 del documento «Órdenes de compra: cambios propuestos» (24-dic-2026):
//   E2  una ODC con un pago hecho no se cancela; los pagos programados se cancelan con ella.
//   E3  solo quien puede editar la ODC la cancela, y se avisa si se le va a escribir al proveedor.
//   E4  el correo y la liga del portal van al proveedor exacto.
//   E5  el servidor frena mandar correos, cambiar la liga del portal y programar pagos a ODC sin aprobar.
//   E7  el formulario dice lo que falta antes de guardar.
//   E8  no se borra una ODC con factura, con pago o ya mandada; lo que sí se borra va a la papelera
//       (src/serverUtils/compras/papelera.ts) y de ahí se puede regresar.
//   D7  quien la creó la retira de aprobación para corregirla.

import { fmtCurrency } from '../format';

export type NivelCompra = 'Visor' | 'Creador' | 'Aprobador' | 'Finanzas' | 'Socios' | string;

/** Estatus guardados de una ODC ya aprobada: a esas sí se les puede programar un pago. */
export const ESTATUS_APROBADA = ['Aprobada', 'Factura recibida', 'Factura validada', 'Pago programado', 'Pagada'] as const;

export function estaAprobada(status: string | null | undefined): boolean {
  return (ESTATUS_APROBADA as readonly string[]).includes(status ?? '');
}

/** E5: por qué no se le puede programar un pago a esta ODC (null = sí se puede). */
export function motivoNoSePuedePagar(status: string | null | undefined): string | null {
  if (estaAprobada(status)) return null;
  if (status === 'Cancelada') return 'Esta ODC está cancelada: ya no se le pueden programar pagos.';
  return `Esta ODC todavía no está aprobada (está en «${status || 'Borrador'}»). Primero se aprueba y después se programa su pago.`;
}

export interface PagoDeOdc { status?: string | null; amount?: number | null; currency?: string | null; dueDate?: string | null; paymentDate?: string | null }

/** Nivel con permiso amplio sobre las ODC de otros. */
export function esNivelQueAprueba(nivel: unknown): boolean {
  return nivel === 'Aprobador' || nivel === 'Finanzas' || nivel === 'Socios';
}

/**
 * E3 y E5: quién puede actuar sobre una ODC (cancelarla, mandarla al proveedor): quien la creó, alguien de su
 * área o quien aprueba (Aprobador, Finanzas, Socios). Quien solo puede consultar (nivel Visor o la ODC llega
 * como solo lectura) nunca.
 */
export function puedeActuarSobreOdc(o: {
  nivel: unknown;
  soloLectura?: boolean;
  esCreador: boolean;
  categoria?: string | null;
  areasDelUsuario: string[];
}): boolean {
  if (o.soloLectura || o.nivel === 'Visor') return false;
  const mismaArea = !!o.categoria && o.areasDelUsuario.includes(o.categoria);
  return o.esCreador || mismaArea || esNivelQueAprueba(o.nivel);
}

function sumaPorMoneda(pagos: PagoDeOdc[]): string {
  const porMoneda = new Map<string, number>();
  for (const p of pagos) {
    const m = p.currency || 'MXN';
    porMoneda.set(m, (porMoneda.get(m) ?? 0) + (Number(p.amount) || 0));
  }
  return [...porMoneda].map(([m, v]) => fmtCurrency(v, m)).join(' y ');
}

/** E2: por qué no se puede cancelar (null = sí se puede). */
export function motivoNoSePuedeCancelar(status: string | null | undefined, pagos: PagoDeOdc[]): string | null {
  if (status === 'Cancelada') return 'Esta ODC ya está cancelada.';
  const hechos = pagos.filter((p) => p.status === 'Realizado');
  if (hechos.length > 0) {
    return `Esta ODC ya tiene ${hechos.length === 1 ? 'un pago hecho' : `${hechos.length} pagos hechos`} por ${sumaPorMoneda(hechos)}. `
      + 'Una ODC pagada no se cancela; si hay que recuperar el dinero, eso se arregla con el proveedor y en Pagos.';
  }
  return null;
}

/** E2: lo que la ventana de cancelar le dice sobre los pagos programados (null = no hay). */
export function avisoPagosProgramados(pagos: PagoDeOdc[]): string | null {
  const prog = pagos.filter((p) => p.status === 'Programado');
  if (prog.length === 0) return null;
  const uno = prog.length === 1;
  return `Tiene ${uno ? 'un pago programado' : `${prog.length} pagos programados`} por ${sumaPorMoneda(prog)}. `
    + `Al cancelar la ODC, ${uno ? 'ese pago también se cancela' : 'esos pagos también se cancelan'}.`;
}

/** E3: a quién se le escribe al cancelar (el mismo correo al que se le mandó la ODC). */
export function correoDeCancelacion(o: { emailSentAt?: string | null; emailSentTo?: string | null; correoDelCatalogo?: string | null }): string | null {
  if (!o.emailSentAt) return null;
  return (o.emailSentTo || o.correoDelCatalogo || '').trim() || null;
}

/** E8: por qué no se puede mandar a la papelera (null = sí se puede, si el nivel lo deja). Lo demás se cancela. */
export function motivoNoSePuedeBorrar(o: { emailSentAt?: string | null; tieneFacturas: boolean; tienePagos: boolean }): string | null {
  if (o.tieneFacturas || o.tienePagos) {
    const que = o.tieneFacturas && o.tienePagos ? 'facturas y pagos' : o.tieneFacturas ? 'una factura' : 'pagos';
    return `Esta ODC ya tiene ${que}. Si ya no va, cancélala: así su historia y lo que cuelga de ella no se pierden.`;
  }
  if (o.emailSentAt) return 'Esta ODC ya se le mandó al proveedor. Si ya no va, cancélala: así le llega el aviso de que se canceló.';
  return null;
}

/** D7: por qué no se puede retirar de aprobación (null = sí se puede). La retira quien la creó, o alguien de Socios. */
export function motivoNoSePuedeRetirar(o: { status?: string | null; createdBy?: string | null; email: string; nivel: unknown }): string | null {
  if (o.status !== 'Enviada a aprobación') return 'Solo se retira una ODC que está esperando aprobación.';
  const esCreador = (o.createdBy ?? '').trim().toLowerCase() === o.email.trim().toLowerCase();
  if (!esCreador && o.nivel !== 'Socios') return 'Solo la retira quien la creó.';
  return null;
}

// ── E4: el proveedor exacto ──────────────────────────────────────────────────

const normalizar = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

export type ComoSeEncontro = 'exacto' | 'parecido' | 'ninguno';

/**
 * Busca en el catálogo el proveedor de la ODC. Primero el nombre exacto (sin importar mayúsculas ni espacios).
 * Si no hay, acepta un nombre del catálogo que contenga el de la ODC, pero solo si es uno: con dos o más no se
 * adivina. Antes se tomaba el primero que contuviera el pedazo, y el correo podía irse a otro proveedor.
 */
export function elegirProveedor<T extends { supplierName?: string | null }>(nombreOdc: string | null | undefined, catalogo: T[]): { proveedor: T | null; como: ComoSeEncontro } {
  const n = normalizar(nombreOdc);
  if (!n) return { proveedor: null, como: 'ninguno' };
  const exactos = catalogo.filter((s) => normalizar(s.supplierName) === n);
  if (exactos.length === 1) return { proveedor: exactos[0], como: 'exacto' };
  if (exactos.length > 1) return { proveedor: null, como: 'ninguno' };
  const parecidos = catalogo.filter((s) => normalizar(s.supplierName).includes(n));
  if (parecidos.length === 1) return { proveedor: parecidos[0], como: 'parecido' };
  return { proveedor: null, como: 'ninguno' };
}

// ── E7: lo que le falta al formulario ────────────────────────────────────────

export interface LineaOdc { description?: string; quantity?: number; unitPrice?: number; total?: number }

export function lineaVacia(l: LineaOdc): boolean {
  return !(l.description ?? '').trim() && !Number(l.unitPrice);
}

/** E7: lo que falta para guardar la ODC, en palabras de quien la llena. Vacío = se puede guardar. */
export function faltantesOdc(form: { supplierName?: string; category?: string }, lineas: LineaOdc[]): string[] {
  const falta: string[] = [];
  if (!(form.supplierName ?? '').trim()) falta.push('Elige el proveedor.');
  if (!(form.category ?? '').trim()) falta.push('Elige el rubro o centro de costos.');
  const conDatos = lineas.filter((l) => !lineaVacia(l));
  if (conDatos.length === 0) falta.push('Agrega al menos una línea con descripción y precio.');
  lineas.forEach((l, i) => {
    if (lineaVacia(l)) return;
    const n = i + 1;
    if (!(l.description ?? '').trim()) falta.push(`A la línea ${n} le falta la descripción.`);
    if (!Number(l.quantity)) falta.push(`A la línea ${n} le falta la cantidad.`);
    if (!Number(l.unitPrice)) falta.push(`A la línea ${n} le falta el precio.`);
  });
  const total = lineas.reduce((s, l) => s + (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0), 0);
  if (conDatos.length > 0 && total <= 0) falta.push('El total tiene que ser mayor a cero.');
  return falta;
}
