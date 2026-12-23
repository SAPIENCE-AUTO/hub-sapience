// La lista de facturas de Cobranza, agrupada por estado (Sergio, 23-dic-2026): Atrasadas, Programadas, Por programar, Por facturar y Cobradas.
// El estado lo dice el encabezado del grupo; cada fila solo dice quién, en qué paso va, cuándo se cobra y cuánto.
// Una fecha de pago solo cuenta como confirmada si el cliente ya programó el pago (fase «Cobranza programada» o posterior). La fecha calculada
// (factura + días de crédito) no se enseña como fecha: «Por programar» dice cuánto lleva facturada. Si ya se pasó del crédito y nadie la programó,
// va a Atrasadas (opción A que eligió Sergio), igual que la cuentan el banner y la gráfica.
import { diasDeCobro, diasEntre, ordenarFacturas, soloFecha, tramoDe, type Orden, type ProcesoOrdenable } from './resumen';

export type Grupo = 'atrasadas' | 'programadas' | 'por_programar' | 'por_facturar' | 'cobradas';

export const GRUPOS: Grupo[] = ['atrasadas', 'programadas', 'por_programar', 'por_facturar', 'cobradas'];

export const TEXTO_GRUPO: Record<Grupo, string> = {
  atrasadas: 'Atrasadas',
  programadas: 'Programadas',
  por_programar: 'Por programar',
  por_facturar: 'Por facturar',
  cobradas: 'Cobradas',
};

/** Lo que aclara cada encabezado, en letra chica. */
export const AYUDA_GRUPO: Record<Grupo, string> = {
  atrasadas: 'ya debieron pagarse',
  programadas: 'el cliente ya confirmó la fecha',
  por_programar: 'sin fecha de pago confirmada',
  por_facturar: 'todavía sin factura',
  cobradas: 'ya se cobraron',
};

const FASES_CONFIRMADAS = ['Cobranza programada', 'Atrasada', 'Pagada'];

/** El cliente ya programó el pago: la fecha que hay es una fecha confirmada, no la del crédito. */
export function fechaConfirmada(p: { phase?: string; scheduledPaymentDate?: string }): boolean {
  return !!soloFecha(p.scheduledPaymentDate) && FASES_CONFIRMADAS.includes(p.phase ?? '');
}

export function grupoDe(p: ProcesoOrdenable, hoy: string): Grupo {
  const { tramo } = tramoDe(p, hoy);
  if (tramo === 'cobrado') return 'cobradas';
  if (tramo === 'por_iniciar') return 'por_facturar';
  if (tramo === 'atrasado') return 'atrasadas';
  return fechaConfirmada(p) ? 'programadas' : 'por_programar';
}

export interface FechaDeFila {
  /** Lo grande: «Paga 15 ene», «Venció 30 nov», «Sin fecha», «2 dic». */
  principal: string;
  /** Lo chico de abajo: «en 23 días», «hace 23 días», «facturada hace 12 días», «tardó 22 días». */
  detalle?: string;
  /** Cómo se pinta: rojo, en negritas (confirmada), gris. */
  tono: 'rojo' | 'firme' | 'gris';
  /** Para el ícono de calendario con palomita. */
  confirmada?: boolean;
}

const dias = (n: number) => (n === 1 ? '1 día' : `${n} días`);

/** `fechaCorta` llega de fuera (la de la pantalla) para que aquí no haya formato de fechas del navegador. */
export function fechaDeFila(p: ProcesoOrdenable, hoy: string, fechaCorta: (iso?: string) => string): FechaDeFila {
  const g = grupoDe(p, hoy);
  const fecha = soloFecha(p.scheduledPaymentDate);
  switch (g) {
    case 'cobradas': {
      const tardo = diasDeCobro(p);
      return { principal: fechaCorta(p.paidAt) || 'Cobrada', detalle: tardo != null ? `tardó ${dias(tardo)}` : 'cobrada', tono: 'gris' };
    }
    case 'por_facturar':
      return { principal: 'Sin factura', tono: 'gris' };
    case 'atrasadas': {
      const atraso = fecha ? diasEntre(fecha, hoy) : 0;
      return fechaConfirmada(p)
        ? { principal: `Venció ${fechaCorta(fecha)}`, detalle: `hace ${dias(atraso)}`, tono: 'rojo', confirmada: true }
        : { principal: 'Sin fecha de pago', detalle: `se pasó del crédito hace ${dias(atraso)}`, tono: 'rojo' };
    }
    case 'programadas': {
      const faltan = diasEntre(hoy, fecha!);
      return { principal: `Paga ${fechaCorta(fecha)}`, detalle: faltan === 0 ? 'hoy' : faltan === 1 ? 'mañana' : `en ${dias(faltan)}`, tono: 'firme', confirmada: true };
    }
    case 'por_programar': {
      const factura = soloFecha(p.invoiceCreatedAt);
      const lleva = factura ? diasEntre(factura, hoy) : null;
      return { principal: 'Sin fecha', detalle: lleva == null || lleva < 0 ? undefined : lleva === 0 ? 'facturada hoy' : `facturada hace ${dias(lleva)}`, tono: 'gris' };
    }
  }
}

export interface GrupoDeLista<T> {
  grupo: Grupo;
  procesos: T[];
  /** Suma de lo que se cobra (con IVA) por moneda, en el orden en que aparecen las monedas. */
  totales: { currency: string; monto: number }[];
}

/**
 * Parte la lista en sus grupos (solo los que traen algo), en el orden de GRUPOS. Sin orden elegido: atrasadas de la más vieja a la más reciente,
 * programadas por fecha de pago, por programar de la que lleva más tiempo facturada, por facturar de mayor monto y cobradas de la más reciente.
 * Con un orden elegido en los encabezados, ese orden manda dentro de cada grupo y los grupos se quedan.
 */
export function agruparFacturas<T extends ProcesoOrdenable>(procesos: T[], hoy: string, orden: Orden | null): GrupoDeLista<T>[] {
  const por = new Map<Grupo, T[]>();
  for (const p of procesos) {
    const g = grupoDe(p, hoy);
    if (!por.has(g)) por.set(g, []);
    por.get(g)!.push(p);
  }
  const fecha = (p: T, campo: 'scheduledPaymentDate' | 'invoiceCreatedAt' | 'paidAt') => soloFecha(p[campo]) ?? '';
  const desempate = (a: T, b: T) => (a.projectCode ?? '').localeCompare(b.projectCode ?? '');
  const porDefecto: Record<Grupo, (a: T, b: T) => number> = {
    atrasadas: (a, b) => fecha(a, 'scheduledPaymentDate').localeCompare(fecha(b, 'scheduledPaymentDate')) || desempate(a, b),
    programadas: (a, b) => fecha(a, 'scheduledPaymentDate').localeCompare(fecha(b, 'scheduledPaymentDate')) || desempate(a, b),
    por_programar: (a, b) => (fecha(a, 'invoiceCreatedAt') || '9999').localeCompare(fecha(b, 'invoiceCreatedAt') || '9999') || desempate(a, b),
    por_facturar: (a, b) => (b.collectionAmount ?? 0) - (a.collectionAmount ?? 0) || desempate(a, b),
    cobradas: (a, b) => fecha(b, 'paidAt').localeCompare(fecha(a, 'paidAt')) || desempate(a, b),
  };
  return GRUPOS.filter(g => por.has(g)).map(g => {
    const lista = orden ? ordenarFacturas(por.get(g)!, hoy, orden) : [...por.get(g)!].sort(porDefecto[g]);
    const totales: { currency: string; monto: number }[] = [];
    for (const p of lista) {
      const c = (p.currency ?? 'MXN').trim() || 'MXN';
      const t = totales.find(x => x.currency === c);
      if (t) t.monto += p.collectionAmount ?? 0; else totales.push({ currency: c, monto: p.collectionAmount ?? 0 });
    }
    return { grupo: g, procesos: lista, totales };
  });
}
