// Órdenes de compra por lo que les falta (Sergio, 24-dic-2026: «Me sigue pareciendo confuso o poco fácil de usar/ navegar
// (sobre todo en movil)»; con el dibujo de la propuesta, «Sí»). Cada ODC va en un solo paso, el que le falta para terminar:
// borrador, por aprobar, por mandar al proveedor, enviadas pendientes de pago y pagada. Las que no siguen el camino del
// proveedor (moderación, alguien del equipo, lo traído de Monday) y las canceladas van aparte.
// «Enviadas, pendientes de pago» junta lo que antes eran tres pasos (esperando factura, factura por revisar y por pagar):
// Sergio, 24-dic-2026, «no es suficiente con tener las enviadas a proveedor pendientes de pago... y las pagadas?»; la factura
// y el pago los trabaja Administración en sus pantallas. Adentro se separan en «Sin factura» y «Con factura».
// Reglas puras: las usan el servidor (src/serverUtils/compras/lista.ts) y la pantalla (PurchasesPage). Sin React ni base.

// Colores de la paleta del Hub (src/lib/toolColors.tsx); aquí van como texto porque este archivo también lo usa el servidor.
export const PASOS = [
  { clave: 'borrador', nombre: 'Borradores', color: '#8B93A1' },
  { clave: 'por_aprobar', nombre: 'Por aprobar', color: '#1795D3' },
  { clave: 'por_mandar', nombre: 'Por mandar al proveedor', color: '#F4C025' },
  { clave: 'enviadas', nombre: 'Enviadas, pendientes de pago', color: '#DC7A09' },
  { clave: 'pagada', nombre: 'Pagadas', color: '#257E55' },
] as const;

/** Las tres partes de «Enviadas, pendientes de pago»: se ven como una barra de colores en la entrada. */
export const PARTES_ENVIADAS = [
  { clave: 'sin_factura', nombre: 'Sin factura', color: '#DC7A09' },
  { clave: 'por_revisar', nombre: 'Factura por revisar', color: '#7A5CC2' },
  { clave: 'por_pagar', nombre: 'Por pagar', color: '#0F3D4D' },
] as const;
export type ParteEnviada = (typeof PARTES_ENVIADAS)[number]['clave'];
/** El filtro de adentro del paso: todas, sin factura o con factura (por revisar o por pagar). */
export const FILTROS_ENVIADAS = [
  { clave: 'todas', nombre: 'Todas' },
  { clave: 'sin_factura', nombre: 'Sin factura' },
  { clave: 'con_factura', nombre: 'Con factura' },
] as const;
export type FiltroEnviadas = (typeof FILTROS_ENVIADAS)[number]['clave'];

export const APARTE = [
  { clave: 'moderacion', nombre: 'Moderación', explica: 'Se pagan de otra forma; no se mandan al proveedor.' },
  { clave: 'equipo', nombre: 'Para alguien del equipo', explica: 'Se le paga a alguien de la casa; no se manda.' },
  { clave: 'monday', nombre: 'Traídas de Monday', explica: 'Historial que se manejó en Monday; no se mandan.' },
  { clave: 'cancelada', nombre: 'Canceladas', explica: '' },
] as const;

export type ClavePaso = (typeof PASOS)[number]['clave'] | (typeof APARTE)[number]['clave'];
export const CLAVES_PASO = [...PASOS.map((p) => p.clave), ...APARTE.map((p) => p.clave)] as ClavePaso[];

export function nombreDelPaso(clave: ClavePaso): string {
  return [...PASOS, ...APARTE].find((p) => p.clave === clave)?.nombre ?? clave;
}

/** Una línea que dice qué hay en cada paso, arriba de su lista. */
export function explicaPaso(clave: ClavePaso | 'todas'): string {
  switch (clave) {
    case 'borrador': return 'Falta mandarlas a aprobación. Las devueltas traen el comentario de quien las regresó.';
    case 'por_aprobar': return 'Esperan que alguien con tope suficiente las apruebe. Primero salen las que tú puedes aprobar.';
    case 'por_mandar': return 'Ya están aprobadas; falta mandarlas al proveedor con su PDF.';
    case 'enviadas': return `Ya las tiene el proveedor; falta su factura o el pago. En rojo, más de ${DIAS_SIN_FACTURA} días sin factura o el pago ya pasó su fecha.`;
    case 'pagada': return 'Con su pago hecho.';
    case 'cancelada': return 'Ya no van.';
    case 'todas': return '';
    default: return APARTE.find((p) => p.clave === clave)?.explica ?? '';
  }
}

/** Los pasos donde alguien tiene que hacer algo: ahí la lista sale con las más viejas primero. */
const PASOS_DE_ACCION: ClavePaso[] = ['por_aprobar', 'por_mandar', 'enviadas'];

/** Días sin factura después de mandarla al proveedor para marcarla en rojo. */
export const DIAS_SIN_FACTURA = 10;
/** Días aprobada sin mandarse para marcarla en rojo. */
export const DIAS_SIN_MANDAR = 3;

export interface OdcParaPaso {
  status?: string;
  enrichedStatus?: string;
  emailSentAt?: string;
  category?: string;
  origen?: string;
  /** Nombre de la persona del equipo que recibe el dinero, si es para alguien del equipo. */
  paraEquipo?: string;
  /** La mejor factura que tiene en el Hub (Validada, En revisión, Pendiente, Rechazada). */
  invoiceStatus?: string;
  /** El mejor pago que tiene en el Hub (Realizado, Programado, Cancelado). */
  paymentStatus?: string;
}

/** En qué paso va una ODC. */
export function pasoDeOdc(o: OdcParaPaso): ClavePaso {
  const status = o.status || 'Borrador';
  if (status === 'Cancelada') return 'cancelada';
  if (status === 'Borrador') return 'borrador';
  if (status === 'Enviada a aprobación') return 'por_aprobar';
  // De aprobada en adelante. Lo que no se manda al proveedor va aparte (igual que en la lista de antes, bb125f2).
  if (!o.emailSentAt) {
    if (o.category === 'Moderaciones') return 'moderacion';
    if (o.origen === 'Migrada') return 'monday';
    if (o.paraEquipo) return 'equipo';
  }
  // Lo traído de Monday sin factura ni pago en el Hub es historia: su estatus lo dejó Monday («Factura recibida», «Pagada»)
  // y nadie lo va a mover aquí. Con 184 de esas, «Factura por revisar» tenía una sola de verdad.
  if (o.origen === 'Migrada' && !o.invoiceStatus && !o.paymentStatus) return 'monday';
  const e = o.enrichedStatus || status;
  if (e === 'Pagada') return 'pagada';
  if (e === 'Pago programado' || e === 'Pago parcial' || e === 'Factura validada' || e === 'Factura recibida') return 'enviadas';
  return o.emailSentAt ? 'enviadas' : 'por_mandar';
}

/** En qué parte de «Enviadas» va: sin factura, con factura por revisar o por pagar. */
export function parteDeEnviada(o: OdcParaPaso): ParteEnviada {
  const e = o.enrichedStatus || o.status || '';
  if (e === 'Pago programado' || e === 'Pago parcial' || e === 'Factura validada') return 'por_pagar';
  if (e === 'Factura recibida') return 'por_revisar';
  return 'sin_factura';
}
export const pasaFiltroEnviadas = (o: OdcParaPaso, f: FiltroEnviadas | undefined): boolean =>
  !f || f === 'todas' || (f === 'sin_factura' ? parteDeEnviada(o) === 'sin_factura' : parteDeEnviada(o) !== 'sin_factura');

// ── Fechas ───────────────────────────────────────────────────────────────────
const FORMATO_DIA = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' });

/** AAAA-MM-DD en hora de México. Una fecha sola (sin hora) se deja como viene. */
export function diaLocal(fecha?: string | null): string | undefined {
  if (!fecha) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return fecha;
  const d = new Date(fecha);
  if (Number.isNaN(d.getTime())) return undefined;
  return FORMATO_DIA.format(d);
}

/** Hoy en México, AAAA-MM-DD. */
export const hoyLocal = (ahora: Date = new Date()): string => FORMATO_DIA.format(ahora);

/** Días de `desde` a `hasta` (AAAA-MM-DD). */
export function diasEntre(desde: string, hasta: string): number {
  const [a, b] = [desde, hasta].map((s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); });
  return Math.round((b - a) / 86_400_000);
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** «4 dic» o, si es de otro año, «4 dic 2025». */
export function fechaCorta(dia: string | undefined, hoy: string): string {
  if (!dia) return '';
  const [y, m, d] = dia.split('-').map(Number);
  return `${d} ${MESES[m - 1]}${String(y) !== hoy.slice(0, 4) ? ` ${y}` : ''}`;
}

/** «hoy», «ayer» o «hace 5 días». */
export function hace(dia: string | undefined, hoy: string): string {
  if (!dia) return '';
  const n = diasEntre(dia, hoy);
  if (n <= 0) return 'hoy';
  if (n === 1) return 'ayer';
  return `hace ${n} días`;
}

// ── Qué le falta (la línea de abajo de cada tarjeta) ────────────────────────
export interface OdcConFechas extends OdcParaPaso {
  rejectionReason?: string;
  issueDate?: string;
  createdAt?: string;
  /** Cuándo se mandó a aprobación por última vez (bitácora). */
  enviadaAprobacionAt?: string;
  /** Cuándo se aprobó (bitácora). */
  aprobadaAt?: string;
  /** Cuándo llegó la factura que falta revisar. */
  facturaAt?: string;
  /** Para cuándo está programado el pago. */
  pagoProgramadoPara?: string;
  /** Cuándo se pagó (el último pago hecho). */
  pagadaAt?: string;
  /** D1: lo que falta pagar cuando ya se pagó una parte («Pago parcial»). */
  faltaPorPagar?: number;
  currency?: string;
  aprobacion?: { puedo: boolean; motivo?: string; aprueban: string[] };
}

export type Tono = 'normal' | 'alerta' | 'bien';
export interface Falta { texto: string; tono: Tono }

const yOtro = (nombres: string[]): string =>
  nombres.length <= 1 ? (nombres[0] ?? '') : `${nombres.slice(0, -1).join(', ')} o ${nombres[nombres.length - 1]}`;

/** Lo que le falta a la ODC, en una línea, y si ya se atrasó. */
export function queLeFalta(o: OdcConFechas, hoy: string, paso: ClavePaso = pasoDeOdc(o)): Falta {
  const dia = (f?: string) => diaLocal(f);
  switch (paso) {
    case 'borrador': {
      if (o.rejectionReason) return { texto: `Te la regresaron: ${o.rejectionReason}`, tono: 'alerta' };
      const desde = dia(o.createdAt) ?? dia(o.issueDate);
      return { texto: desde ? `Borrador desde ${hace(desde, hoy)}; falta mandarla a aprobación` : 'Borrador; falta mandarla a aprobación', tono: 'normal' };
    }
    case 'por_aprobar': {
      const desde = dia(o.enviadaAprobacionAt);
      const cuando = desde ? ` desde ${hace(desde, hoy)}` : '';
      if (o.aprobacion?.puedo) return { texto: `Te toca aprobarla${cuando}`, tono: 'normal' };
      if (o.aprobacion?.aprueban?.length) return { texto: `La aprueba ${yOtro(o.aprobacion.aprueban.slice(0, 3))}`, tono: 'normal' };
      return { texto: `Espera aprobación${cuando}`, tono: 'normal' };
    }
    case 'por_mandar': {
      const desde = dia(o.aprobadaAt);
      if (!desde) return { texto: 'Aprobada; falta mandarla al proveedor', tono: 'normal' };
      return { texto: `Aprobada ${hace(desde, hoy)}; falta mandarla al proveedor`, tono: diasEntre(desde, hoy) > DIAS_SIN_MANDAR ? 'alerta' : 'normal' };
    }
    case 'enviadas': {
      const parte = parteDeEnviada(o);
      if (parte === 'por_revisar') {
        const desde = dia(o.facturaAt);
        return { texto: desde ? `Llegó la factura ${hace(desde, hoy)}; falta revisarla` : 'Llegó la factura; falta revisarla', tono: 'normal' };
      }
      if (parte === 'por_pagar') {
        const para = dia(o.pagoProgramadoPara);
        if ((o.enrichedStatus || '') === 'Pago parcial') {
          const falta = o.faltaPorPagar ? ` ${textoMontos([{ moneda: o.currency || 'MXN', total: o.faltaPorPagar }])}` : '';
          // pagoProgramadoPara solo sale de pagos programados (con un pago hecho, paymentStatus dice «Realizado»).
          if (para) return { texto: `Se pagó una parte; falta${falta}, programado para el ${fechaCorta(para, hoy)}`, tono: para < hoy ? 'alerta' : 'normal' };
          return { texto: `Se pagó una parte; falta${falta}`, tono: 'normal' };
        }
        if (o.paymentStatus === 'Programado' && para) {
          if (para < hoy) return { texto: `El pago era para el ${fechaCorta(para, hoy)}`, tono: 'alerta' };
          return { texto: `Pago programado para el ${fechaCorta(para, hoy)}`, tono: 'normal' };
        }
        if (o.paymentStatus === 'Programado') return { texto: 'Pago programado', tono: 'normal' };
        return { texto: 'Factura revisada; falta pagar', tono: 'normal' };
      }
      if (o.invoiceStatus === 'Rechazada') return { texto: 'Se rechazó su factura; falta la correcta', tono: 'alerta' };
      const desde = dia(o.emailSentAt);
      if (!desde) return { texto: 'Falta la factura del proveedor', tono: 'normal' };
      const atrasada = diasEntre(desde, hoy) > DIAS_SIN_FACTURA;
      return { texto: `Se mandó ${hace(desde, hoy)}${atrasada ? ', sin factura' : ''}`, tono: atrasada ? 'alerta' : 'normal' };
    }
    case 'pagada': {
      const cuando = dia(o.pagadaAt);
      return { texto: cuando ? `Pagada el ${fechaCorta(cuando, hoy)}` : 'Pagada', tono: 'bien' };
    }
    case 'cancelada':
      return { texto: 'Cancelada', tono: 'normal' };
    default: {
      // Moderación, equipo y Monday: cómo va, sin pedir nada.
      const e = o.enrichedStatus || o.status || '';
      if (e === 'Pagada') {
        const cuando = dia(o.pagadaAt);
        return { texto: cuando ? `Pagada el ${fechaCorta(cuando, hoy)}` : 'Pagada', tono: 'bien' };
      }
      return { texto: e || 'Aprobada', tono: 'normal' };
    }
  }
}

/** La fecha que manda en cada paso: con ella se ordena la lista. */
export function fechaDelPaso(o: OdcConFechas, paso: ClavePaso = pasoDeOdc(o)): string {
  const f = (() => {
    switch (paso) {
      case 'por_aprobar': return o.enviadaAprobacionAt;
      case 'por_mandar': return o.aprobadaAt;
      // En «Enviadas», la fecha que importa en cada parte: cuándo se mandó (sin factura), cuándo llegó la factura (por revisar)
      // o para cuándo es el pago (por pagar). Así «Más viejas primero» pone arriba lo atrasado y al final los pagos que vienen.
      case 'enviadas': {
        const parte = parteDeEnviada(o);
        if (parte === 'por_pagar') return o.pagoProgramadoPara ?? o.facturaAt ?? o.emailSentAt;
        if (parte === 'por_revisar') return o.facturaAt ?? o.emailSentAt;
        return o.emailSentAt ?? o.aprobadaAt;
      }
      case 'pagada': return o.pagadaAt;
      default: return undefined;
    }
  })();
  return diaLocal(f) ?? diaLocal(o.issueDate) ?? diaLocal(o.createdAt) ?? '';
}

// ── Filtros, búsqueda y orden ────────────────────────────────────────────────
export interface FiltrosOdc {
  /** Claves de proyecto. */
  proyectos?: string[];
  rubro?: string;
  proveedor?: string;
  /** Fecha de la ODC, AAAA-MM-DD, incluidas. */
  desde?: string;
  hasta?: string;
}

export interface OdcFiltrable extends OdcConFechas {
  poNumber?: string;
  projectCode?: string;
  supplierName?: string;
  serviceDescription?: string;
  totalAmount?: number;
  currency?: string;
}

export function pasaFiltros(o: OdcFiltrable, f: FiltrosOdc | undefined): boolean {
  if (!f) return true;
  if (f.proyectos?.length && !f.proyectos.includes(o.projectCode ?? '')) return false;
  if (f.rubro && o.category !== f.rubro) return false;
  if (f.proveedor && (o.supplierName ?? '').trim().toLowerCase() !== f.proveedor.trim().toLowerCase()) return false;
  const dia = diaLocal(o.issueDate) ?? diaLocal(o.createdAt);
  if (f.desde && (!dia || dia < f.desde)) return false;
  if (f.hasta && (!dia || dia > f.hasta)) return false;
  return true;
}

/**
 * Busca por número, proveedor, proyecto, rubro o concepto. El número lleva prefijo y ceros («RI-03293»): buscar «3293» o
 * «RI-3293» también la encuentra, porque se comparan solo los dígitos.
 */
export function coincideBusqueda(o: OdcFiltrable, buscar: string | undefined): boolean {
  const q = (buscar ?? '').trim().toLowerCase();
  if (!q) return true;
  const numero = String(o.poNumber ?? '').toLowerCase();
  if (numero.includes(q)) return true;
  // Solo si lo que se escribió parece un número de ODC («3293», «RI-3293», «#3293»): así «Café 2» no trae todas las que llevan un 2.
  const pareceNumero = /^[a-z]{0,4}[\s#-]*\d+$/.test(q);
  // Los ceros de la izquierda no cuentan en ningún lado: «03293», «3293» y «RI-3293» encuentran «RI-03293».
  const digitos = (t: string) => t.replace(/\D/g, '').replace(/^0+/, '');
  if (pareceNumero && digitos(q) && digitos(numero).includes(digitos(q))) return true;
  return [o.supplierName, o.projectCode, o.category, o.serviceDescription].some((t) => (t ?? '').toLowerCase().includes(q));
}

export const ORDENES = [
  { clave: 'antiguas', nombre: 'Más viejas primero' },
  { clave: 'recientes', nombre: 'Más nuevas primero' },
  { clave: 'monto_mayor', nombre: 'Monto mayor' },
  { clave: 'monto_menor', nombre: 'Monto menor' },
  { clave: 'proveedor', nombre: 'Proveedor, de la A a la Z' },
] as const;
export type OrdenOdc = (typeof ORDENES)[number]['clave'];

/** Lo que alguien tiene que hacer sale con lo más viejo primero; lo demás, con lo más nuevo. */
export const ordenDeOmision = (paso: ClavePaso | 'todas'): OrdenOdc =>
  paso !== 'todas' && PASOS_DE_ACCION.includes(paso) ? 'antiguas' : 'recientes';

/** Ordena una copia. En «Por aprobar» van primero las que tú puedes aprobar. */
export function ordenarOdc<T extends OdcFiltrable & { paso?: ClavePaso; id?: string }>(lista: T[], orden: OrdenOdc, agruparPorProyecto = false): T[] {
  const fecha = (o: T) => fechaDelPaso(o, o.paso ?? pasoDeOdc(o));
  const comparar = (a: T, b: T): number => {
    switch (orden) {
      case 'antiguas': return fecha(a).localeCompare(fecha(b));
      case 'monto_mayor': return (b.totalAmount ?? 0) - (a.totalAmount ?? 0);
      case 'monto_menor': return (a.totalAmount ?? 0) - (b.totalAmount ?? 0);
      case 'proveedor': return (a.supplierName ?? '').localeCompare(b.supplierName ?? '', 'es', { sensitivity: 'base' });
      default: return fecha(b).localeCompare(fecha(a));
    }
  };
  return [...lista].sort((a, b) =>
    (agruparPorProyecto ? (a.projectCode ?? '~').localeCompare(b.projectCode ?? '~', 'es') : 0)
    || Number(b.aprobacion?.puedo === true) - Number(a.aprobacion?.puedo === true)
    || comparar(a, b)
    || String(b.poNumber ?? '').localeCompare(String(a.poNumber ?? '')));
}

// ── Totales ──────────────────────────────────────────────────────────────────
export interface MontoMoneda { moneda: string; total: number }

/** Suma por moneda (pesos primero): nunca se suman pesos con dólares. */
export function sumarPorMoneda(lista: { totalAmount?: number; currency?: string }[]): MontoMoneda[] {
  const m = new Map<string, number>();
  for (const o of lista) {
    const moneda = o.currency || 'MXN';
    m.set(moneda, (m.get(moneda) ?? 0) + (o.totalAmount ?? 0));
  }
  return [...m.entries()].map(([moneda, total]) => ({ moneda, total: Math.round(total * 100) / 100 }))
    .sort((a, b) => (a.moneda === 'MXN' ? -1 : b.moneda === 'MXN' ? 1 : a.moneda.localeCompare(b.moneda)));
}

/** «$140,200 y USD 3,000». */
export function textoMontos(montos: MontoMoneda[]): string {
  const uno = (m: MontoMoneda) => (m.moneda === 'MXN'
    ? `$${Math.round(m.total).toLocaleString('es-MX')}`
    : `${m.moneda} ${Math.round(m.total).toLocaleString('es-MX')}`);
  const partes = montos.filter((m) => m.total !== 0).map(uno);
  if (partes.length === 0) return '$0';
  return partes.length === 1 ? partes[0] : `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}`;
}

// ── Pagadas: por periodo ─────────────────────────────────────────────────────
export const PERIODOS_PAGADAS = [
  { clave: 'mes', nombre: 'Este mes' },
  { clave: 'mes_pasado', nombre: 'Mes pasado' },
  { clave: 'todas', nombre: 'Todas' },
] as const;
export type PeriodoPagadas = (typeof PERIODOS_PAGADAS)[number]['clave'];

/** Si la fecha de pago cae en el periodo (hoy en AAAA-MM-DD). */
export function enPeriodo(pagadaAt: string | undefined, periodo: PeriodoPagadas, hoy: string): boolean {
  if (periodo === 'todas') return true;
  const dia = diaLocal(pagadaAt);
  if (!dia) return false;
  const [y, m] = hoy.split('-').map(Number);
  const mes = periodo === 'mes' ? `${y}-${String(m).padStart(2, '0')}` : (m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`);
  return dia.slice(0, 7) === mes;
}

// ── Resumen de la pantalla de entrada ────────────────────────────────────────
export interface ResumenPaso {
  clave: ClavePaso;
  cantidad: number;
  montos: MontoMoneda[];
  /** Cuántas ya se atrasaron (en rojo). */
  atrasadas: number;
  /** Solo en «Enviadas»: cuántas van sin factura, con factura por revisar y por pagar, y cuántas de cada una en rojo. */
  partes?: { clave: ParteEnviada; cantidad: number; atrasadas: number }[];
}

/** Cuántas hay en cada paso y cuánto suman. «Pagadas» cuenta solo las de este mes. */
export function resumirPasos<T extends OdcFiltrable & { paso: ClavePaso }>(lista: T[], hoy: string): ResumenPaso[] {
  return CLAVES_PASO.map((clave) => {
    const delPaso = lista.filter((o) => o.paso === clave && (clave !== 'pagada' || enPeriodo(o.pagadaAt, 'mes', hoy)));
    const enRojo = (o: T) => queLeFalta(o, hoy, clave).tono === 'alerta';
    return {
      clave,
      cantidad: delPaso.length,
      montos: sumarPorMoneda(delPaso),
      atrasadas: delPaso.filter(enRojo).length,
      ...(clave === 'enviadas' ? {
        partes: PARTES_ENVIADAS.map((p) => {
          const deParte = delPaso.filter((o) => parteDeEnviada(o) === p.clave);
          return { clave: p.clave, cantidad: deParte.length, atrasadas: deParte.filter(enRojo).length };
        }),
      } : {}),
    };
  });
}

// ── La línea de puntos de cada ODC (como la de Cobranza, que Sergio eligió el 23-dic-2026) ─────────────────────────────
/** Los momentos de una ODC, de izquierda a derecha. */
export const HITOS_ODC = ['Creada', 'Aprobada', 'Mandada al proveedor', 'Con factura', 'Pagada'] as const;
export interface LineaOdc {
  /** Índice del último momento al que llegó (-1 si no aplica, como en las canceladas). */
  actual: number;
  estado: 'en_curso' | 'atrasada' | 'pagada';
  /** Para leer en voz alta o al pasar el mouse: «Va en: Mandada al proveedor». */
  texto: string;
}
export function lineaDeOdc(o: OdcConFechas, hoy: string, paso: ClavePaso = pasoDeOdc(o)): LineaOdc | null {
  const status = o.status || 'Borrador';
  if (status === 'Cancelada') return null;
  const e = o.enrichedStatus || status;
  if (e === 'Pagada') return { actual: HITOS_ODC.length - 1, estado: 'pagada', texto: 'Pagada' };
  let actual = 1;
  if (status === 'Borrador' || status === 'Enviada a aprobación') actual = 0;
  else if (e === 'Pago programado' || e === 'Pago parcial' || e === 'Factura validada' || e === 'Factura recibida') actual = 3;
  else if (o.emailSentAt) actual = 2;
  const atrasada = queLeFalta(o, hoy, paso).tono === 'alerta';
  return { actual, estado: atrasada ? 'atrasada' : 'en_curso', texto: `Va en: ${HITOS_ODC[actual]}` };
}

export interface TeToca {
  /** Las que tú puedes aprobar. */
  porAprobar: number;
  montosPorAprobar: MontoMoneda[];
  /** Tuyas que te regresaron para corregir. */
  devueltas: number;
  /** Tus borradores sin mandar a aprobación (sin contar devueltas). */
  borradores: number;
}

export function queTeToca<T extends OdcFiltrable & { paso: ClavePaso; createdBy?: string; readOnly?: boolean }>(lista: T[], email: string): TeToca {
  const yo = email.trim().toLowerCase();
  const mias = (o: T) => (o.createdBy ?? '').trim().toLowerCase() === yo;
  const porAprobar = lista.filter((o) => o.paso === 'por_aprobar' && o.aprobacion?.puedo === true);
  return {
    porAprobar: porAprobar.length,
    montosPorAprobar: sumarPorMoneda(porAprobar),
    devueltas: lista.filter((o) => o.paso === 'borrador' && mias(o) && !!o.rejectionReason).length,
    borradores: lista.filter((o) => o.paso === 'borrador' && mias(o) && !o.rejectionReason).length,
  };
}
