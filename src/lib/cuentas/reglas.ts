// Reglas de «Mis pagos» y «Pagos del equipo» (dic 2026), sin React ni base de datos: la cuenta de pagos adicionales de cada persona.
// Ver docs/mis-pagos.md.
//
// Lo que decidió Sergio (25-dic-2026):
// - Todos pueden recibir pagos adicionales, y llegan de distintos lados: moderaciones (las registra el líder de cada proyecto y cuentan en ese
//   momento; las del propio líder, o de un proyecto sin líder, las registran Ricardo, Luis o Sergio; nadie registra las suyas), management (lo
//   cierran Ricardo, Luis o Sergio proyecto por proyecto) y pagos directos (Producción, Bono, Extra, Otro), que capturan ellos tres.
// - El precio de una moderación sale de un tarifario por nivel (el nivel es de quien moderó) y por tipo de dinámica.
// - El fijo mensual es a cuenta de todos los pagos adicionales juntos.
// - La cuenta corre sin parar: el trimestre es solo un corte y si alguien lleva adelantado no regresa nada.
// - Arranca en enero de 2027. Lo de antes va en el saldo inicial de cada quien. Los externos siguen con orden de compra.

export const INICIO_CUENTAS = '2027-01-01';
/**
 * Desde qué día se registra, se manda a aprobación y cuentan las sesiones del calendario. Sergio, 26-dic-2026: «el 1 de enero es simbólico...
 * debería funcionar desde ahora porque necesito hacer pruebas», y eligió «En todos los proyectos desde hoy». Los fijos, el saldo inicial y el
 * primer corte siguen con INICIO_CUENTAS. Lo que se registre antes de abrirlo a la gente se borra antes de abrirlo (docs/mis-pagos.md).
 */
export const REGISTRO_DESDE = '2026-12-26';
const REGISTRO_DESDE_TEXTO = '26 de diciembre de 2026';

/** Ven las cuentas de todos, configuran niveles, fijos y tarifas, cierran el management, capturan pagos directos y registran moderaciones sin líder. */
export const ADMIN_CUENTAS: readonly string[] = ['sergio@sapience.com.mx', 'luis@sapience.com.mx', 'ricardo.romero@sapience.com.mx'];

/**
 * Mientras no sea null, solo estas personas entran a «Mis pagos» y «Pagos del equipo», reciben sus avisos y las ven en el menú (Sergio,
 * 25-dic-2026: «de momento solo visible para mí»). En null se abre: cada quien ve la suya y Ricardo, Luis y Sergio, la de todos.
 */
export const CUENTAS_SOLO_PARA: readonly string[] | null = ['sergio@sapience.com.mx'];
let soloPara: readonly string[] | null = CUENTAS_SOLO_PARA;
/** Solo para pruebas: abre o cierra el acceso sin tocar la lista de arriba. */
export function _fijarSoloParaPruebas(lista: readonly string[] | null) { soloPara = lista; }
const normal = (email?: string | null) => (email ?? '').trim().toLowerCase();
export const puedeEntrarACuentas = (email?: string | null): boolean => !!normal(email) && (!soloPara || soloPara.includes(normal(email)));
export const esAdminCuentas = (email?: string | null): boolean => puedeEntrarACuentas(email) && ADMIN_CUENTAS.includes(normal(email));
/** Ven la nómina de todos y suben los recibos (Sergio, 25-dic-2026: «Ricardo, Luis, admin y yo»). */
export const ADMIN_NOMINA: readonly string[] = [...ADMIN_CUENTAS, 'admin@sapience.com.mx'];
export const esAdminNomina = (email?: string | null): boolean => puedeEntrarACuentas(email) && ADMIN_NOMINA.includes(normal(email));
/** A quién sí se le manda un aviso: mientras esté cerrado, solo a quien puede entrar. */
export const soloQuienPuedeEntrar = (correos: string[]): string[] => correos.filter(puedeEntrarACuentas);
/** Para el menú: quién ve cada página hoy. */
export const VEN_MIS_PAGOS: string[] | undefined = CUENTAS_SOLO_PARA ? [...CUENTAS_SOLO_PARA] : undefined;
export const VEN_PAGOS_EQUIPO: string[] = ADMIN_NOMINA.filter((c) => !CUENTAS_SOLO_PARA || CUENTAS_SOLO_PARA.includes(c));

export const TIPOS_MODERACION = [
  { tipo: 'Sesión de grupo', una: 'sesión de grupo', varias: 'sesiones de grupo' },
  { tipo: 'Entrevista', una: 'entrevista', varias: 'entrevistas' },
  { tipo: 'Tríada o díada', una: 'tríada o díada', varias: 'tríadas o díadas' },
  { tipo: 'Etnografía o acompañamiento', una: 'etnografía o acompañamiento', varias: 'etnografías o acompañamientos' },
  { tipo: 'Seguimiento', una: 'seguimiento', varias: 'seguimientos' },
  { tipo: 'Comunidad online o prework', una: 'comunidad online o prework', varias: 'comunidades online o preworks' },
  { tipo: 'Otro', una: 'otra actividad', varias: 'otras actividades' },
] as const;
export type TipoModeracion = (typeof TIPOS_MODERACION)[number]['tipo'];
export const TIPOS: readonly TipoModeracion[] = TIPOS_MODERACION.map((t) => t.tipo);
/** «Otro» no está en el tarifario: el precio lo escribe quien la registra y lo ve quien la valida. */
export const TIPO_A_MANO: TipoModeracion = 'Otro';
export const esTipo = (t: string): t is TipoModeracion => (TIPOS as readonly string[]).includes(t);

export const ESTADOS_MODERACION = ['Por validar', 'Validada', 'Rechazada'] as const;
export type EstadoModeracion = (typeof ESTADOS_MODERACION)[number];

export const MAX_CANTIDAD = 500;
export const MAX_NOTA = 500;

export const redondear = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/** «3 sesiones de grupo», «1 entrevista», «2.5 seguimientos». */
export function cuantasDe(tipo: string, cantidad: number): string {
  const t = TIPOS_MODERACION.find((x) => x.tipo === tipo);
  const n = Number.isInteger(cantidad) ? String(cantidad) : String(redondear(cantidad));
  if (!t) return `${n} × ${tipo}`;
  return `${n} ${cantidad === 1 ? t.una : t.varias}`;
}

// ── fechas ──────────────────────────────────────────────────────────────────
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const esFecha = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
export const mesDe = (fecha: string): string => fecha.slice(0, 7);
export const primerDia = (fecha: string): string => `${fecha.slice(0, 7)}-01`;
export const nombreDelMes = (mes: string): string => `${MESES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(0, 4)}`;

/** Los meses de `desde` a `hasta` (AAAA-MM), los dos incluidos. */
export function mesesEntre(desde: string, hasta: string): string[] {
  const salida: string[] = [];
  let [a, m] = [Number(desde.slice(0, 4)), Number(desde.slice(5, 7))];
  const [af, mf] = [Number(hasta.slice(0, 4)), Number(hasta.slice(5, 7))];
  while (a < af || (a === af && m <= mf)) {
    salida.push(`${a}-${String(m).padStart(2, '0')}`);
    m++;
    if (m > 12) { m = 1; a++; }
    if (salida.length > 600) break;
  }
  return salida;
}

export interface Trimestre { clave: string; inicio: string; fin: string; etiqueta: string }
/** El trimestre de una fecha: «2027-T1», del 1 de enero al 31 de marzo. */
export function trimestreDe(fecha: string): Trimestre {
  const a = Number(fecha.slice(0, 4));
  const t = Math.floor((Number(fecha.slice(5, 7)) - 1) / 3) + 1;
  const mesInicio = (t - 1) * 3 + 1;
  const mesFin = mesInicio + 2;
  const ultimo = new Date(Date.UTC(a, mesFin, 0)).getUTCDate();
  return {
    clave: `${a}-T${t}`,
    inicio: `${a}-${String(mesInicio).padStart(2, '0')}-01`,
    fin: `${a}-${String(mesFin).padStart(2, '0')}-${String(ultimo).padStart(2, '0')}`,
    etiqueta: `${MESES[mesInicio - 1][0].toUpperCase()}${MESES[mesInicio - 1].slice(1)} a ${MESES[mesFin - 1]} ${a}`,
  };
}

// ── tarifas y validación ────────────────────────────────────────────────────
/** Precio por tipo de dinámica para un nivel. Lo que no está es que todavía no tiene precio. */
export type Tarifa = Partial<Record<TipoModeracion, number>>;

/** El precio que vale una moderación: el fijado (al validarla, o escrito en «Otro») o, si no, el de la tarifa de la persona hoy. null: por definir. */
export function precioDe(m: { tipo: string; precio: number | null }, tarifa: Tarifa): number | null {
  if (m.precio != null) return m.precio;
  if (!esTipo(m.tipo) || m.tipo === TIPO_A_MANO) return null;
  return tarifa[m.tipo] ?? null;
}
export function montoDe(m: { tipo: string; precio: number | null; cantidad: number }, tarifa: Tarifa): number | null {
  const p = precioDe(m, tarifa);
  return p == null ? null : redondear(p * m.cantidad);
}

export interface EntradaModeracion { userId: string; projectId: string; fecha: string; tipo: string; cantidad: number; precio?: number | null; nota?: string | null }

/**
 * Lo que tiene de malo una moderación antes de guardarla, en español llano; null si está bien. `paraAprobar`: la manda quien lidera y el precio
 * lo ponen Ricardo, Luis o Sergio al aprobar, así que en «Otro» no se pide.
 */
export function errorDeModeracion(e: EntradaModeracion, hoy: string, paraAprobar = false): string | null {
  if (!e.userId) return 'Elige quién moderó.';
  if (!e.projectId) return 'Elige el proyecto.';
  if (!esFecha(e.fecha)) return 'Pon la fecha en que se moderó.';
  if (e.fecha < REGISTRO_DESDE) return `Las moderaciones se registran a partir del ${REGISTRO_DESDE_TEXTO}. Las de antes se pagan como siempre.`;
  if (e.fecha > hoy) return 'La fecha no puede ser después de hoy: registra la moderación cuando ya se hizo.';
  if (!esTipo(e.tipo)) return 'Elige qué tipo de dinámica se moderó.';
  if (!Number.isFinite(e.cantidad) || e.cantidad <= 0) return 'Pon cuántas se moderaron.';
  if (e.cantidad > MAX_CANTIDAD) return `Son muchas para un solo registro (máximo ${MAX_CANTIDAD}).`;
  if (redondear(e.cantidad) !== e.cantidad) return 'La cantidad lleva como máximo dos decimales.';
  if (e.tipo === TIPO_A_MANO) {
    if (!paraAprobar || e.precio != null) {
      if (e.precio == null || !Number.isFinite(e.precio) || e.precio <= 0) return 'En «Otro» escribe cuánto vale cada una.';
      if (redondear(e.precio) !== e.precio) return 'El precio lleva como máximo dos decimales.';
      if (e.precio > 1_000_000) return 'El precio es demasiado alto.';
    }
    if (!e.nota?.trim()) return 'En «Otro» explica en la nota qué se moderó.';
  } else if (e.precio != null) {
    return 'El precio sale del nivel de quien moderó: solo se escribe en «Otro».';
  }
  if ((e.nota ?? '').length > MAX_NOTA) return `La nota es muy larga (máximo ${MAX_NOTA} letras).`;
  return null;
}

/**
 * ¿Puede esta persona registrar (o corregir, o borrar) esta moderación? Nadie registra las suyas. El líder del proyecto registra las de su
 * proyecto; las de un proyecto sin líder, o las del propio líder, las registran Ricardo, Luis o Sergio (que además pueden registrar cualquiera).
 */
export function puedeRegistrar(quien: { id: string; esAdmin: boolean }, m: { userId: string; liderId: string | null }): boolean {
  if (m.userId === quien.id) return false;
  if (quien.esAdmin) return true;
  return !!m.liderId && m.liderId === quien.id;
}

// ── pagos directos (los capturan Ricardo, Luis o Sergio) ────────────────────
export const TIPOS_PAGO = ['Producción', 'Bono', 'Extra', 'Otro'] as const;
export type TipoPago = (typeof TIPOS_PAGO)[number];
export const esTipoPago = (t: string): t is TipoPago => (TIPOS_PAGO as readonly string[]).includes(t);
export interface EntradaPago { userId: string; tipo: string; fecha: string; monto: number; projectId?: string | null; nota?: string | null }

/** Lo que tiene de malo un pago directo antes de guardarlo, en español llano; null si está bien. */
export function errorDePago(e: EntradaPago, hoy: string): string | null {
  if (!e.userId) return 'Elige a quién es el pago.';
  if (!esTipoPago(e.tipo)) return 'Elige qué tipo de pago es.';
  if (!esFecha(e.fecha)) return 'Pon la fecha del pago.';
  if (e.fecha < REGISTRO_DESDE) return `Los pagos se registran a partir del ${REGISTRO_DESDE_TEXTO}. Lo de antes va en el saldo inicial.`;
  if (e.fecha > hoy) return 'La fecha no puede ser después de hoy.';
  if (!Number.isFinite(e.monto) || e.monto <= 0) return 'Pon el monto.';
  if (redondear(e.monto) !== e.monto) return 'El monto lleva como máximo dos decimales.';
  if (e.monto > 1_000_000) return 'El monto es demasiado alto.';
  if (e.tipo === 'Otro' && !e.nota?.trim()) return 'En «Otro» explica en la nota de qué es el pago.';
  if ((e.nota ?? '').length > MAX_NOTA) return `La nota es muy larga (máximo ${MAX_NOTA} letras).`;
  return null;
}
/** Un pago que quien lidera manda a aprobación, sin monto: lo ponen Ricardo, Luis o Sergio al aprobar. */
export interface EntradaPedido { userId: string; tipo: string; fecha: string; projectId: string; nota?: string | null }
export const ESTADOS_PEDIDO = ['Por aprobar', 'Aprobado', 'Rechazado'] as const;
export type EstadoPedido = (typeof ESTADOS_PEDIDO)[number];

/** Lo que tiene de malo un pago mandado a aprobación, en español llano; null si está bien. */
export function errorDePedido(e: EntradaPedido, hoy: string): string | null {
  if (!e.projectId) return 'Elige el proyecto.';
  if (!e.userId) return 'Elige a quién es el pago.';
  if (!esTipoPago(e.tipo)) return 'Elige qué tipo de pago es.';
  if (!esFecha(e.fecha)) return 'Pon la fecha.';
  if (e.fecha < REGISTRO_DESDE) return `Los pagos se mandan a partir del ${REGISTRO_DESDE_TEXTO}. Lo de antes va en el saldo inicial.`;
  if (e.fecha > hoy) return 'La fecha no puede ser después de hoy: mándalo cuando ya se hizo.';
  if (!e.nota?.trim()) return 'Cuenta qué hizo: con eso deciden el monto.';
  if ((e.nota ?? '').length > MAX_NOTA) return `La nota es muy larga (máximo ${MAX_NOTA} letras).`;
  return null;
}

export interface PagoCuenta { id: string; userId: string; tipo: TipoPago; fecha: string; monto: number; projectId: string | null; codigo?: string; proyecto?: string; nota?: string; registradoPor?: string }

// ── el estado de cuenta ─────────────────────────────────────────────────────
export const MONEDAS = ['MXN', 'USD', 'EUR'] as const;
export type Moneda = (typeof MONEDAS)[number];

export interface ModeracionCuenta {
  id: string;
  userId: string;
  projectId: string | null;
  codigo: string;
  proyecto?: string;
  fecha: string;
  tipo: string;
  cantidad: number;
  precio: number | null;
  nota?: string;
  estado: EstadoModeracion;
  /** Si salió de una sesión del calendario (docs/mis-pagos.md): esas se corrigen en el calendario, no a mano. */
  eventId?: string;
  liderId: string | null;
  lider?: string;
  validadaPor?: string;
  validadaAt?: string;
  motivo?: string;
}
export interface ManagementCerrado { repartoId: string; codigo: string; proyecto?: string; cerradoAt: string; porcentaje: number; monto: number; moneda: Moneda }
export interface ManagementEnCamino { repartoId: string; codigo: string; proyecto?: string; estado?: string; porcentaje: number; monto: number; moneda: Moneda }
export interface Fijo { monto: number; desde: string }

export interface DatosCuenta {
  saldoInicial: number;
  moderaciones: ModeracionCuenta[];
  pagos: PagoCuenta[];
  management: ManagementCerrado[];
  enCamino: ManagementEnCamino[];
  fijos: Fijo[];
  tarifa: Tarifa;
}

export type TipoMovimiento = 'moderacion' | 'management' | 'pago' | 'fijo' | 'saldoInicial';
export interface Movimiento {
  id: string;
  fecha: string;
  tipo: TipoMovimiento;
  titulo: string;
  detalle?: string;
  monto: number;
  /** ganado: suma a lo acumulado; recibido: a lo pagado. */
  lado: 'ganado' | 'recibido';
  moneda: Moneda;
  moderacion?: ModeracionCuenta;
  pago?: PagoCuenta;
}

export interface ResumenCuenta {
  /** Lo ganado desde que arrancaron las cuentas, en pesos: moderaciones, management cerrado y pagos directos. */
  acumulado: number;
  /** Lo ganado por cada origen, en pesos. */
  porOrigen: { moderacion: number; management: number; pago: number };
  /** Lo recibido a cuenta: los fijos mensuales (y, cuando existan, las liquidaciones). */
  pagado: number;
  saldoInicial: number;
  /** saldoInicial + acumulado − pagado. Positivo: por pagar. Negativo: lleva adelantado (no se descuenta). */
  saldo: number;
  /** Management de proyectos todavía sin cerrar, en pesos (se ve, pero no cuenta hasta cerrarlo). */
  enCamino: number;
  /** Management cerrado en otra moneda: no se mezcla con los pesos. */
  otrasMonedas: { moneda: Moneda; acumulado: number }[];
  trimestre: Trimestre & { acumulado: number; pagado: number };
  fijoDelMes: number;
  movimientos: Movimiento[];
}

/** El fijo que vale en un mes: el último que empezó en ese mes o antes. */
export function fijoDelMes(fijos: Fijo[], mes: string): number {
  let vale: Fijo | null = null;
  for (const f of fijos) if (mesDe(f.desde) <= mes && (!vale || f.desde > vale.desde)) vale = f;
  return vale?.monto ?? 0;
}

/** El estado de cuenta de una persona hasta `hoy` (AAAA-MM-DD). Los fijos se anotan el día 1 de cada mes, desde que arrancan las cuentas. */
export function calcularCuenta(d: DatosCuenta, hoy: string): ResumenCuenta {
  const movimientos: Movimiento[] = [];
  const trimestre = trimestreDe(hoy < INICIO_CUENTAS ? INICIO_CUENTAS : hoy);
  let acumulado = 0, pagado = 0, enTrimestreGanado = 0, enTrimestrePagado = 0;
  const porOrigen = { moderacion: 0, management: 0, pago: 0 };
  const otras = new Map<Moneda, number>();
  const enTrimestre = (f: string) => f >= trimestre.inicio && f <= trimestre.fin;

  if (d.saldoInicial !== 0) {
    movimientos.push({
      id: 'saldo-inicial', fecha: INICIO_CUENTAS, tipo: 'saldoInicial', moneda: 'MXN',
      titulo: d.saldoInicial > 0 ? 'Saldo a tu favor al arrancar' : 'Adelantado al arrancar',
      detalle: 'Lo que venía de antes de enero de 2027',
      monto: Math.abs(d.saldoInicial), lado: d.saldoInicial > 0 ? 'ganado' : 'recibido',
    });
  }

  // Una moderación cuenta desde que el líder la registra (su precio queda fijo en ese momento). Las de antes de este cambio que se quedaron
  // «Por validar» o «Rechazada» no cuentan.
  for (const m of d.moderaciones) {
    const monto = montoDe(m, d.tarifa);
    if (m.estado !== 'Validada' || monto == null) continue;
    movimientos.push({
      id: `m-${m.id}`, fecha: m.fecha, tipo: 'moderacion', moneda: 'MXN', lado: 'ganado', moderacion: m, monto,
      titulo: cuantasDe(m.tipo, m.cantidad), detalle: [m.codigo, m.proyecto].filter(Boolean).join(' ') + (m.eventId ? ', del calendario' : ''),
    });
    acumulado += monto;
    porOrigen.moderacion += monto;
    if (enTrimestre(m.fecha)) enTrimestreGanado += monto;
  }

  for (const g of d.management) {
    const fecha = g.cerradoAt.slice(0, 10);
    movimientos.push({
      id: `g-${g.repartoId}`, fecha, tipo: 'management', moneda: g.moneda, lado: 'ganado', monto: g.monto,
      titulo: `Management ${g.codigo}`, detalle: [g.proyecto, `${redondear(g.porcentaje)} %`].filter(Boolean).join(', '),
    });
    if (g.moneda === 'MXN') {
      acumulado += g.monto;
      porOrigen.management += g.monto;
      if (enTrimestre(fecha)) enTrimestreGanado += g.monto;
    } else {
      otras.set(g.moneda, (otras.get(g.moneda) ?? 0) + g.monto);
    }
  }

  for (const g of d.pagos) {
    movimientos.push({
      id: `p-${g.id}`, fecha: g.fecha, tipo: 'pago', moneda: 'MXN', lado: 'ganado', monto: g.monto, pago: g,
      titulo: g.tipo, detalle: [[g.codigo, g.proyecto].filter(Boolean).join(' '), g.nota].filter(Boolean).join(', '),
    });
    acumulado += g.monto;
    porOrigen.pago += g.monto;
    if (enTrimestre(g.fecha)) enTrimestreGanado += g.monto;
  }

  if (hoy >= INICIO_CUENTAS) {
    for (const mes of mesesEntre(mesDe(INICIO_CUENTAS), mesDe(hoy))) {
      const monto = fijoDelMes(d.fijos, mes);
      if (monto <= 0) continue;
      const fecha = `${mes}-01`;
      movimientos.push({ id: `f-${mes}`, fecha, tipo: 'fijo', moneda: 'MXN', lado: 'recibido', monto, titulo: `Fijo de ${nombreDelMes(mes)}`, detalle: 'A cuenta de tus pagos adicionales' });
      pagado += monto;
      if (enTrimestre(fecha)) enTrimestrePagado += monto;
    }
  }

  const orden: Record<TipoMovimiento, number> = { saldoInicial: 0, fijo: 1, management: 2, pago: 3, moderacion: 4 };
  movimientos.sort((a, b) => b.fecha.localeCompare(a.fecha) || orden[b.tipo] - orden[a.tipo] || a.id.localeCompare(b.id));

  acumulado = redondear(acumulado);
  pagado = redondear(pagado);
  return {
    acumulado,
    porOrigen: { moderacion: redondear(porOrigen.moderacion), management: redondear(porOrigen.management), pago: redondear(porOrigen.pago) },
    pagado,
    saldoInicial: d.saldoInicial,
    saldo: redondear(d.saldoInicial + acumulado - pagado),
    enCamino: redondear(d.enCamino.filter((g) => g.moneda === 'MXN').reduce((s, g) => s + g.monto, 0)),
    otrasMonedas: [...otras].map(([moneda, a]) => ({ moneda, acumulado: redondear(a) })),
    trimestre: { ...trimestre, acumulado: redondear(enTrimestreGanado), pagado: redondear(enTrimestrePagado) },
    fijoDelMes: fijoDelMes(d.fijos, mesDe(hoy < INICIO_CUENTAS ? INICIO_CUENTAS : hoy)),
    movimientos,
  };
}

/** Para el cierre de un reparto: qué parte cuenta en la cuenta de cada quien. Todas las personas del equipo; las externas van con orden de compra. */
export interface PersonaDelCierre { userId: string | null; nombre: string; porcentaje: number; monto: number; cuenta: boolean; motivo?: string }
export function personasDelCierre(personas: { userId: string | null; nombre: string; externo: boolean; porcentaje: number }[], montos: number[]): PersonaDelCierre[] {
  return personas.map((p, i) => {
    const base = { userId: p.userId, nombre: p.nombre, porcentaje: p.porcentaje, monto: montos[i] ?? 0 };
    if (p.externo || !p.userId) return { ...base, cuenta: false, motivo: 'Externa: se paga con orden de compra' };
    return { ...base, cuenta: true };
  });
}
