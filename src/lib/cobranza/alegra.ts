// Sincronización de Cobranza con Alegra (donde AGC timbra sus facturas): la parte que decide, sin base ni red, para probarla con datos fijos.
// El servidor (src/serverUtils/cobranza/alegra/) lee Alegra y la base, llama a planearAlegra y aplica el plan. La guía es docs/cobranza.md, «Alegra».
//
// Qué se hace con cada factura de Alegra:
//   - Ya está en Cobranza (mismo folio fiscal, o mismo folio de la empresa de Alegra):
//       · pagada en Alegra y pendiente aquí → se marca cobrada con la fecha del pago que trae Alegra;
//       · anulada en Alegra y pendiente aquí → se cancela; si hay otra factura del mismo cliente y por el mismo total, emitida después y que Cobranza
//         no tiene, se toma como su reemplazo y entra en el mismo deal;
//       · anulada en Alegra y cobrada aquí → «Para revisar» (no cuadra);
//       · si aquí le falta el folio fiscal o la OC, se completan (nunca se pisa lo que ya tiene).
//   - No está en Cobranza:
//       · anulada o borrador → nada;
//       · se le facturó a una empresa del grupo (el RFC es de una empresa operadora del Hub, por ejemplo EME) → no cuenta;
//       · ya se revisó antes («No va en Cobranza» o ya se resolvió) → nada;
//       · emitida antes de DESDE_ALEGRA: si sigue abierta → «Para revisar»; si ya se pagó → nada (es historia);
//       · en otra moneda que pesos o dólares → «Para revisar»;
//       · si se sabe de qué deal es sin dudar → entra sola en ese deal; si no → «Para revisar», con los deals más probables.
//
// «Sin dudar» quiere decir: el cliente se conoce por el RFC (catálogo de clientes) y exactamente un deal de ese cliente cumple una de estas, en este orden:
//   1. su nombre aparece completo en la descripción de la factura (los deals se llaman con su nombre en clave: «AURORA», «DUNA 2») y le cabe la factura;
//   2. la OC de la factura ya está en otra factura de ese deal y le cabe;
//   3. lo que le falta por facturar es exactamente el monto de la factura (y ningún deal aparece por nombre).
// «Le cabe» = lo que le falta por facturar (precio − facturado, sin IVA) alcanza para el monto sin IVA de la factura, con $1 de tolerancia.
import { esFacturaVigente, montoSinIva, type FacturaSuma } from './porDeal';
import { montoEnElDeal } from './resumen';

/** Cobranza lleva el seguimiento de las facturas desde la carga del seguimiento comercial (Excel del 1 de diciembre de 2026). Lo de antes que siga abierto en Alegra se revisa a mano. */
export const DESDE_ALEGRA = '2026-12-01';

/** RFC genéricos del SAT (público en general y extranjeros): no identifican a un cliente. */
export const RFC_GENERICOS = ['XAXX010101000', 'XEXX010101000'];

/** Menos de esto es redondeo. */
const TOLERANCIA = 1;

/** Nombres de deal demasiado comunes para reconocerlos en una descripción. */
const NOMBRES_GENERICOS = new Set([
  'ESTUDIO', 'ESTUDIO DE MERCADO', 'MERCADO', 'PROYECTO', 'EXTRA', 'WORKSHOP', 'CUALI', 'CUANTI', 'CUALITATIVO', 'CUANTITATIVO',
  'INVESTIGACION', 'CONSULTORIA', 'ANALISIS', 'SESIONES', 'FOCUS', 'FOCUS GROUP',
]);

export type EstadoFacturaAlegra = 'abierta' | 'cobrada' | 'anulada' | 'borrador';
export type MonedaAlegra = 'MXN' | 'USD' | 'EUR' | string;

/** Una factura de Alegra, ya en los términos de Cobranza. */
export interface FacturaAlegra {
  /** Id de la factura en Alegra. */
  id: string;
  folio: string;
  /** Folio fiscal (UUID del CFDI), en mayúsculas; null si no está timbrada. */
  uuid: string | null;
  /** Fecha de la factura (YYYY-MM-DD). */
  fecha: string;
  /** Vencimiento que trae Alegra (YYYY-MM-DD). */
  vence: string | null;
  estado: EstadoFacturaAlegra;
  clienteNombre: string;
  /** RFC del cliente, en mayúsculas. */
  rfc: string | null;
  /** Sin IVA. */
  subtotal: number;
  /** Con IVA, lo que paga el cliente antes de retenciones. */
  total: number;
  moneda: MonedaAlegra;
  /** Pesos por unidad, como lo trae Alegra en las facturas en otra moneda que pesos. */
  tipoDeCambio?: number | null;
  /** Las descripciones de los conceptos, juntas (de ahí salen el nombre del deal y la OC). */
  descripcion: string;
  /** OC del cliente, si viene en la descripción («PO 4500009876», «ODC:7000001234»). */
  oc: string | null;
}

/** Lo que hace falta de una factura de Cobranza. */
export interface ProcesoParaAlegra extends FacturaSuma {
  id: string;
  folio?: string | null;
  uuid?: string | null;
  empresaId?: string | null;
  clientPo?: string | null;
  projectCode?: string;
}

export interface DealParaAlegra {
  id: string;
  nombre?: string | null;
  cliente?: string | null;
  clientId?: string | null;
  moneda?: string | null;
  /** Precio al cliente, sin IVA. */
  precio?: number | null;
  fase?: string | null;
  /** Fecha de aprobación (YYYY-MM-DD). */
  aprobado?: string | null;
}

/** Una razón social del catálogo de clientes. */
export interface EntidadParaAlegra {
  id: string;
  rfc: string;
  clientId: string | null;
  clienteNombre?: string | null;
}

export type Pista = 'nombre' | 'oc' | 'monto' | 'cabe';

export interface Candidato {
  dealId: string;
  nombre: string;
  cliente: string | null;
  fase: string | null;
  /** Lo que le falta por facturar, sin IVA, antes de esta factura. */
  falta: number;
  sinPrecio: boolean;
  pistas: Pista[];
}

export type MotivoRevision = 'sin_deal' | 'sin_cliente' | 'no_cabe' | 'anterior' | 'moneda' | 'folio_repetido' | 'sin_timbrar' | 'anulada_cobrada' | 'cerrada_sin_pago';

export interface Revision {
  factura: FacturaAlegra;
  motivo: MotivoRevision;
  /** La frase que se ve en «Para revisar». */
  detalle: string;
  candidatos: Candidato[];
  /** La factura de Cobranza de la que se habla (anulada o cerrada en Alegra). */
  procesoId?: string;
}

export interface Nueva {
  factura: FacturaAlegra;
  dealId: string;
  dealNombre: string;
  /** Por qué se supo el deal. */
  por: 'nombre' | 'oc' | 'monto' | 'reemplazo';
  /** La factura de Cobranza a la que reemplaza (anulada en Alegra). */
  reemplazaA?: { procesoId: string; folio: string };
  /** Etiqueta de proyecto que hereda de la que reemplaza. */
  projectCode?: string | null;
}

export interface Anulada {
  procesoId: string;
  factura: FacturaAlegra;
  /** Su reemplazo, si se encontró sin dudar (entra como Nueva en el mismo deal). */
  reemplazo?: FacturaAlegra;
}

export interface Completar {
  procesoId: string;
  factura: FacturaAlegra;
  campos: { cfdiUuid?: string; clientPo?: string };
}

export interface PlanAlegra {
  nuevas: Nueva[];
  /** Pagadas en Alegra y pendientes en Cobranza (el servidor busca la fecha del pago antes de marcarlas). */
  cobradas: { procesoId: string; factura: FacturaAlegra }[];
  anuladas: Anulada[];
  completar: Completar[];
  revisar: Revision[];
  /** Facturas a empresas del grupo: no cuentan. */
  delGrupo: FacturaAlegra[];
}

export interface EntradaPlan {
  facturas: FacturaAlegra[];
  procesos: ProcesoParaAlegra[];
  deals: DealParaAlegra[];
  entidades: EntidadParaAlegra[];
  /** RFC de las empresas operadoras del Hub (AGC, EME): lo que se les factura a ellas no es cobranza. */
  rfcsDelGrupo: string[];
  /** La empresa operadora de la cuenta de Alegra (para reconocer sus folios en Cobranza). */
  empresaId: string | null;
  /** Ids de Alegra que ya se revisaron («No va en Cobranza» o resueltas): no vuelven. */
  yaRevisadas: Set<string> | string[];
  hoy: string;
  desde?: string;
}

// ── Utilidades ──────────────────────────────────────────────────────────────

const sinAcentos = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** Mayúsculas, sin acentos y sin signos, con un espacio a cada lado: así se busca una frase completa. */
export const textoPlano = (s: string | null | undefined) => ` ${sinAcentos(s ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim()} `;
const redondear = (n: number) => Math.round(n * 100) / 100;
const mismoNombre = (a?: string | null, b?: string | null) => !!a && !!b && textoPlano(a) === textoPlano(b);

/** La moneda de un deal o una factura de Cobranza, sin bandera («MXN 🇲🇽» → MXN). */
export function monedaDe(c?: string | null): string {
  const s = (c ?? '').trim().toUpperCase();
  if (!s) return 'MXN';
  return s.split(/\s+/)[0];
}

/** La OC del cliente en un texto de factura, o null. Reconoce «PO 4500009876», «PO M400000123», «ODC:7000001234», «OC 1866». */
export function ocDeTexto(texto: string | null | undefined): string | null {
  const m = /(?:^|[^A-Z0-9])(?:PO|ODC|OC|O\.\s?C\.|ORDEN DE COMPRA)\s*(?:N[OÚU]\.?|#|:|\.)?\s*([A-Z]{0,3}\d{4,})/i.exec(sinAcentos(texto ?? ''));
  return m ? m[1].toUpperCase() : null;
}

/** Si el nombre del deal aparece completo (como frase) en el texto. Los nombres genéricos o de menos de 3 letras no cuentan. */
export function nombreEnTexto(nombre: string | null | undefined, texto: string | null | undefined): boolean {
  const n = textoPlano(nombre).trim();
  if (n.length < 3 || NOMBRES_GENERICOS.has(n)) return false;
  return textoPlano(texto).includes(` ${n} `);
}

/** Días entre dos fechas YYYY-MM-DD (b − a). */
export function diasEntreFechas(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

const soloFecha = (v: unknown): string | null => {
  const s = String(v ?? '').trim();
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
};

/** Convierte una factura como la manda la API de Alegra (/invoices) a FacturaAlegra. */
export function normalizarFacturaAlegra(raw: Record<string, any>): FacturaAlegra {
  const nt = raw.numberTemplate ?? {};
  const folio = String(nt.fullNumber ?? `${nt.prefix ?? ''}${nt.number ?? ''}`).trim().toUpperCase();
  const estado: EstadoFacturaAlegra = raw.status === 'void' ? 'anulada' : raw.status === 'closed' ? 'cobrada' : raw.status === 'draft' ? 'borrador' : 'abierta';
  const uuid = String(raw.stamp?.uuid ?? '').trim().toUpperCase() || null;
  const conceptos = Array.isArray(raw.items) ? raw.items : [];
  const descripcion = conceptos.map((i: any) => String(i?.description ?? '').trim()).filter(Boolean).join(' · ');
  const subtotal = redondear(Number(raw.subtotal ?? 0) - Number(raw.discount ?? 0));
  const rfc = String(raw.client?.identification ?? '').trim().toUpperCase() || null;
  return {
    id: String(raw.id),
    folio,
    uuid,
    fecha: soloFecha(raw.date) ?? '',
    vence: soloFecha(raw.dueDate),
    estado,
    clienteNombre: String(raw.client?.name ?? '').replace(/\s+/g, ' ').trim(),
    rfc,
    subtotal,
    total: redondear(Number(raw.total ?? 0)),
    moneda: monedaDe(raw.currency?.code ?? 'MXN'),
    tipoDeCambio: Number(raw.currency?.exchangeRate) > 0 ? Number(raw.currency.exchangeRate) : null,
    descripcion,
    oc: ocDeTexto([descripcion, raw.observations, raw.anotation].filter(Boolean).join(' ')),
  };
}

/** La fecha del cobro de una factura de Alegra: la del último pago que trae (GET /invoices/{id}); null si no trae ninguno. */
export function fechaDeCobro(raw: Record<string, any>): string | null {
  const pagos = Array.isArray(raw.payments) ? raw.payments : [];
  const fechas = pagos.filter((p: any) => p?.status !== 'void').map((p: any) => soloFecha(p?.date)).filter((x: string | null): x is string => !!x).sort();
  return fechas.at(-1) ?? null;
}

const estaPagado = (p: ProcesoParaAlegra) => p.status === 'Pagado' || p.phase === 'Pagada' || !!p.paidAt;

// ── El plan ─────────────────────────────────────────────────────────────────

export function planearAlegra(e: EntradaPlan): PlanAlegra {
  const desde = e.desde ?? DESDE_ALEGRA;
  const yaRevisadas = e.yaRevisadas instanceof Set ? e.yaRevisadas : new Set(e.yaRevisadas);
  const grupo = new Set(e.rfcsDelGrupo.map((r) => r.trim().toUpperCase()).filter(Boolean));
  const plan: PlanAlegra = { nuevas: [], cobradas: [], anuladas: [], completar: [], revisar: [], delGrupo: [] };

  // Las facturas de Cobranza por folio fiscal y por folio (de la empresa de Alegra, o sin empresa). Si un folio se repite, manda la vigente.
  const porUuid = new Map<string, ProcesoParaAlegra>();
  const porFolio = new Map<string, ProcesoParaAlegra>();
  for (const p of e.procesos) {
    if (p.uuid) porUuid.set(p.uuid.trim().toUpperCase(), p);
    const folio = (p.folio ?? '').trim().toUpperCase();
    if (!folio) continue;
    if (e.empresaId && p.empresaId && p.empresaId !== e.empresaId) continue;
    const ya = porFolio.get(folio);
    if (!ya || (ya.cancelledAt && !p.cancelledAt)) porFolio.set(folio, p);
  }
  const procesoDe = (f: FacturaAlegra): { p: ProcesoParaAlegra; por: 'uuid' | 'folio' } | null => {
    const u = f.uuid ? porUuid.get(f.uuid) : undefined;
    if (u) return { p: u, por: 'uuid' };
    const fo = f.folio ? porFolio.get(f.folio) : undefined;
    // Por folio solo si no choca el folio fiscal (otra factura con el mismo folio pero timbrada distinto no es la misma).
    if (fo && (!fo.uuid || !f.uuid || fo.uuid.toUpperCase() === f.uuid)) return { p: fo, por: 'folio' };
    return null;
  };

  // Lo que ya está facturado en cada deal (sin IVA, en la moneda del deal); se va ajustando con lo que el plan cancela y agrega.
  const dealPorId = new Map(e.deals.map((d) => [d.id, d]));
  const facturado = new Map<string, number>();
  for (const p of e.procesos) {
    if (!p.dealId || !esFacturaVigente(p, e.hoy)) continue;
    const d = dealPorId.get(p.dealId);
    const suma = d ? montoEnElDeal(p, d.moneda) : null;
    if (suma === null) continue;
    facturado.set(p.dealId, redondear((facturado.get(p.dealId) ?? 0) + suma));
  }
  const faltaDe = (d: DealParaAlegra) => (d.precio && d.precio > 0 ? redondear(d.precio - (facturado.get(d.id) ?? 0)) : 0);
  const sumar = (dealId: string, monto: number) => facturado.set(dealId, redondear((facturado.get(dealId) ?? 0) + monto));

  const entidadPorRfc = new Map<string, EntidadParaAlegra>();
  for (const x of e.entidades) if (x.rfc && !RFC_GENERICOS.includes(x.rfc.toUpperCase())) entidadPorRfc.set(x.rfc.toUpperCase(), x);
  const clienteDe = (f: FacturaAlegra) => (f.rfc && !RFC_GENERICOS.includes(f.rfc) ? entidadPorRfc.get(f.rfc) ?? null : null);

  // ── 1. Las que ya están en Cobranza ──
  const sinProceso: FacturaAlegra[] = [];
  const pendientesAnuladas: { p: ProcesoParaAlegra; f: FacturaAlegra }[] = [];
  for (const f of e.facturas) {
    if (f.estado === 'borrador') continue;
    const hallada = procesoDe(f);
    if (!hallada) { sinProceso.push(f); continue; }
    const { p, por } = hallada;
    if (p.cancelledAt) continue;
    if (f.estado === 'anulada') {
      if (estaPagado(p)) {
        if (yaRevisadas.has(f.id)) continue;
        plan.revisar.push({
          factura: f, motivo: 'anulada_cobrada', procesoId: p.id, candidatos: [],
          detalle: `Se anuló en la facturación de AGC y aquí está como cobrada${p.paidAt ? ` (el ${fechaCorta(p.paidAt)})` : ''}.`,
        });
      } else {
        pendientesAnuladas.push({ p, f });
      }
      continue;
    }
    const campos: Completar['campos'] = {};
    if (por === 'folio' && !p.uuid && f.uuid) campos.cfdiUuid = f.uuid;
    if (!(p.clientPo ?? '').trim() && f.oc) campos.clientPo = f.oc;
    if (campos.cfdiUuid || campos.clientPo) plan.completar.push({ procesoId: p.id, factura: f, campos });
    if (f.estado === 'cobrada' && !estaPagado(p)) plan.cobradas.push({ procesoId: p.id, factura: f });
  }

  // ── 2. Las que no están: quién no entra y quién se revisa ──
  const porAsignar: FacturaAlegra[] = [];
  for (const f of sinProceso) {
    if (f.estado === 'anulada') continue;
    if (f.rfc && grupo.has(f.rfc)) { plan.delGrupo.push(f); continue; }
    if (yaRevisadas.has(f.id)) continue;
    // Sin folio fiscal todavía no es una factura válida: se avisa (si es reciente y sigue abierta) y entra sola cuando se timbre.
    if (!f.uuid) {
      if (f.estado === 'abierta' && f.fecha >= desde) {
        plan.revisar.push({ factura: f, motivo: 'sin_timbrar', candidatos: candidatosDe(f), detalle: 'En la facturación de AGC todavía no está timbrada (no tiene folio fiscal). Entra sola a Cobranza cuando se timbre.' });
      }
      continue;
    }
    // Mismo folio que una factura vigente de Cobranza, pero timbrada con otro folio fiscal: no es la misma, y no se puede agregar sin aclararlo.
    const choca = f.folio ? porFolio.get(f.folio) : undefined;
    if (choca && !choca.cancelledAt) {
      plan.revisar.push({
        factura: f, motivo: 'folio_repetido', procesoId: choca.id, candidatos: [],
        detalle: `En Cobranza ya hay una factura ${f.folio}, pero con otro folio fiscal.`,
      });
      continue;
    }
    if (f.moneda !== 'MXN' && f.moneda !== 'USD') {
      if (f.estado === 'abierta' || f.fecha >= desde) {
        plan.revisar.push({
          factura: f, motivo: 'moneda', candidatos: [],
          detalle: f.moneda === 'EUR' ? 'Está en euros y Cobranza todavía no suma euros.' : `Está en ${f.moneda} y Cobranza solo suma pesos y dólares.`,
        });
      }
      continue;
    }
    if (f.fecha < desde) {
      if (f.estado === 'abierta') {
        plan.revisar.push({
          factura: f, motivo: 'anterior', candidatos: candidatosDe(f),
          detalle: `Es del ${fechaCorta(f.fecha)}, no venía en la carga inicial de Cobranza y en la facturación de AGC sigue sin pagarse.`,
        });
      }
      continue;
    }
    porAsignar.push(f);
  }

  // ── 3. Anuladas pendientes: se cancelan; su reemplazo (mismo cliente y total, emitido después, sin dudas) entra en el mismo deal ──
  const usadas = new Set<string>();
  for (const { p, f } of pendientesAnuladas) {
    const posibles = f.rfc && !RFC_GENERICOS.includes(f.rfc)
      ? porAsignar.filter((r) => !usadas.has(r.id) && r.rfc === f.rfc && Math.abs(r.total - f.total) < TOLERANCIA && r.fecha >= f.fecha && r.moneda === f.moneda)
      : [];
    const reemplazo = posibles.length === 1 && p.dealId ? posibles[0] : undefined;
    plan.anuladas.push({ procesoId: p.id, factura: f, reemplazo });
    // Cancelarla le devuelve al deal lo que tenía facturado con ella.
    const sumaba = p.dealId && esFacturaVigente(p, e.hoy) ? montoEnElDeal(p, dealPorId.get(p.dealId)?.moneda) : null;
    if (p.dealId && sumaba !== null) sumar(p.dealId, -sumaba);
    if (reemplazo && p.dealId) {
      usadas.add(reemplazo.id);
      const d = dealPorId.get(p.dealId);
      plan.nuevas.push({
        factura: reemplazo, dealId: p.dealId, dealNombre: d?.nombre ?? 'el deal', por: 'reemplazo',
        reemplazaA: { procesoId: p.id, folio: f.folio }, projectCode: p.projectCode ?? null,
      });
      if (d && monedaDe(d.moneda) === reemplazo.moneda) sumar(p.dealId, reemplazo.subtotal);
    }
  }

  // ── 4. Las demás: a su deal si no hay duda, o a revisar ──
  for (const f of porAsignar.filter((x) => !usadas.has(x.id)).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.folio.localeCompare(b.folio))) {
    const cliente = clienteDe(f);
    const candidatos = candidatosDe(f);
    const elegido = cliente ? sinDudar(f, candidatos) : null;
    if (elegido) {
      plan.nuevas.push({ factura: f, dealId: elegido.c.dealId, dealNombre: elegido.c.nombre, por: elegido.por });
      sumar(elegido.c.dealId, f.subtotal);
      continue;
    }
    const porNombre = candidatos.find((c) => c.pistas.includes('nombre'));
    const porOc = porNombre ? undefined : candidatos.find((c) => c.pistas.includes('oc'));
    let motivo: MotivoRevision = 'sin_deal';
    let detalle = 'No supe de qué deal es.';
    if (!cliente) {
      motivo = 'sin_cliente';
      detalle = f.rfc && RFC_GENERICOS.includes(f.rfc)
        ? 'Trae el RFC genérico de extranjeros, así que no sé de qué cliente es.'
        : 'Su RFC no está en el catálogo de clientes, así que no sé de qué cliente es.';
    } else if (porNombre && !porNombre.pistas.includes('cabe')) {
      motivo = 'no_cabe';
      detalle = porNombre.sinPrecio
        ? `Parece del deal ${porNombre.nombre}, pero ese deal no tiene precio.`
        : porNombre.falta <= 0
          ? `Parece del deal ${porNombre.nombre}, pero ese deal ya está facturado completo.`
          : `Parece del deal ${porNombre.nombre}, pero a ese deal solo le faltan ${monto(porNombre.falta, f.moneda)} por facturar y la factura es de ${monto(f.subtotal, f.moneda)} sin IVA.`;
    } else if (porOc && !porOc.pistas.includes('cabe')) {
      motivo = 'no_cabe';
      detalle = porOc.sinPrecio
        ? `Su OC es la de otra factura del deal ${porOc.nombre}, pero ese deal no tiene precio.`
        : porOc.falta <= 0
          ? `Su OC es la de otra factura del deal ${porOc.nombre}, pero ese deal ya está facturado completo.`
          : `Su OC es la de otra factura del deal ${porOc.nombre}, pero a ese deal solo le faltan ${monto(porOc.falta, f.moneda)} por facturar y la factura es de ${monto(f.subtotal, f.moneda)} sin IVA.`;
    } else if (candidatos.filter((c) => c.pistas.includes('nombre')).length > 1) {
      detalle = 'Más de un deal coincide por nombre.';
    }
    plan.revisar.push({ factura: f, motivo, detalle, candidatos });
  }

  return plan;

  // Los deals que podrían ser de la factura, del más al menos probable (máximo 5).
  function candidatosDe(f: FacturaAlegra): Candidato[] {
    const cliente = clienteDe(f);
    const delCliente = (d: DealParaAlegra) => !!cliente && (d.clientId ? d.clientId === cliente.clientId : mismoNombre(d.cliente, cliente.clienteNombre));
    const vigente = (d: DealParaAlegra) => (d.fase === 'Ganado' && (d.aprobado ?? '') >= '2026-01-01') || (facturado.get(d.id) ?? 0) > 0;
    const ocsDe = new Map<string, Set<string>>();
    for (const p of e.procesos) {
      if (!p.dealId || !p.clientPo) continue;
      const s = ocsDe.get(p.dealId) ?? new Set<string>();
      for (const oc of p.clientPo.split(/[\/,;]/)) if (oc.trim()) s.add(oc.trim().toUpperCase());
      ocsDe.set(p.dealId, s);
    }
    let lista = e.deals
      .filter((d) => d.fase !== 'Perdido' && monedaDe(d.moneda) === f.moneda)
      .map((d) => {
        const falta = faltaDe(d);
        const sinPrecio = !(d.precio && d.precio > 0);
        const pistas: Pista[] = [];
        if (nombreEnTexto(d.nombre, f.descripcion)) pistas.push('nombre');
        if (f.oc && ocsDe.get(d.id)?.has(f.oc)) pistas.push('oc');
        if (!sinPrecio && Math.abs(falta - f.subtotal) < TOLERANCIA) pistas.push('monto');
        if (!sinPrecio && falta >= f.subtotal - TOLERANCIA) pistas.push('cabe');
        return { d, c: { dealId: d.id, nombre: d.nombre?.trim() || 'Deal sin nombre', cliente: d.cliente ?? null, fase: d.fase ?? null, falta: Math.max(falta, 0), sinPrecio, pistas } };
      })
      // Del cliente: los que aparecen por nombre u OC, y los vigentes a los que les cabe. Sin cliente: solo los que aparecen por nombre.
      .filter(({ d, c }) => (cliente
        ? delCliente(d) && (c.pistas.includes('nombre') || c.pistas.includes('oc') || (vigente(d) && c.pistas.includes('cabe')))
        : c.pistas.includes('nombre')));
    // Si un nombre contiene a otro («DUNA 2» y «DUNA»), manda el más largo.
    const nombres = lista.filter(({ c }) => c.pistas.includes('nombre')).map(({ c }) => textoPlano(c.nombre).trim());
    lista = lista.filter(({ c }) => {
      if (!c.pistas.includes('nombre')) return true;
      const n = textoPlano(c.nombre).trim();
      return !nombres.some((otro) => otro !== n && otro.length > n.length && ` ${otro} `.includes(` ${n} `));
    });
    const puntos = (c: Candidato) => (c.pistas.includes('nombre') ? 8 : 0) + (c.pistas.includes('oc') ? 4 : 0) + (c.pistas.includes('monto') ? 2 : 0) + (c.pistas.includes('cabe') ? 1 : 0);
    return lista.map(({ c }) => c).sort((a, b) => puntos(b) - puntos(a) || b.falta - a.falta).slice(0, 5);
  }
}

/** El deal de una factura cuando no hay duda (ver arriba), o null. */
function sinDudar(f: FacturaAlegra, candidatos: Candidato[]): { c: Candidato; por: 'nombre' | 'oc' | 'monto' } | null {
  const con = (...p: Pista[]) => candidatos.filter((c) => p.every((x) => c.pistas.includes(x)));
  const porNombre = con('nombre', 'cabe');
  if (porNombre.length === 1) return { c: porNombre[0], por: 'nombre' };
  if (porNombre.length > 1 || candidatos.some((c) => c.pistas.includes('nombre'))) return null;
  const porOc = con('oc', 'cabe');
  if (porOc.length === 1) return { c: porOc[0], por: 'oc' };
  if (porOc.length > 1) return null;
  const porMonto = con('monto');
  if (porMonto.length === 1) return { c: porMonto[0], por: 'monto' };
  return null;
}

// ── Textos ──────────────────────────────────────────────────────────────────

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** «9 dic 2026». */
export function fechaCorta(iso: string | null | undefined): string {
  const s = soloFecha(iso);
  if (!s) return '';
  const [a, m, d] = s.split('-').map(Number);
  return `${d} ${MESES[m - 1]} ${a}`;
}

/** «$368,880» o «USD 21,800». */
export function monto(n: number, moneda: string): string {
  const cifra = n.toLocaleString('es-MX', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return moneda === 'MXN' ? `$${cifra}` : `${moneda} ${cifra}`;
}

export interface ResumenSincronizacion {
  nuevas: number;
  cobradas: number;
  anuladas: number;
  completadas: number;
  revisar: number;
  delGrupo: number;
  /** Las que no se pudieron aplicar (se reintentan la siguiente vez). */
  errores: number;
}

/** «2 facturas nuevas, 1 cobrada y 3 para revisar», o «Nada nuevo». */
export function textoDelResumen(r: ResumenSincronizacion): string {
  const partes: string[] = [];
  if (r.nuevas) partes.push(r.nuevas === 1 ? '1 factura nueva' : `${r.nuevas} facturas nuevas`);
  if (r.cobradas) partes.push(r.cobradas === 1 ? '1 cobrada' : `${r.cobradas} cobradas`);
  if (r.anuladas) partes.push(r.anuladas === 1 ? '1 anulada' : `${r.anuladas} anuladas`);
  if (r.completadas) partes.push(r.completadas === 1 ? '1 con datos completados' : `${r.completadas} con datos completados`);
  if (r.revisar) partes.push(`${r.revisar} para revisar`);
  if (r.errores) partes.push(r.errores === 1 ? '1 que no se pudo guardar' : `${r.errores} que no se pudieron guardar`);
  if (partes.length === 0) return 'Nada nuevo';
  return partes.length === 1 ? partes[0] : `${partes.slice(0, -1).join(', ')} y ${partes.at(-1)}`;
}

// ── Lo que ve la pantalla ───────────────────────────────────────────────────

export type AccionRevision = 'asignar' | 'ignorar' | 'cancelar' | 'dejar';

/** Una factura de Alegra «Para revisar», como la ve la pantalla. */
export interface PendienteAlegra {
  /** Pesos por dólar según Alegra (solo facturas en dólares). */
  tipoDeCambio?: number | null;
  alegraId: string;
  folio: string;
  motivo: MotivoRevision;
  detalle: string;
  fecha: string;
  clienteNombre: string;
  subtotal: number;
  total: number;
  moneda: string;
  descripcion: string;
  oc: string | null;
  candidatos: Candidato[];
  clienteConocido: boolean;
  /** La factura de Cobranza de la que se habla (anulada o cerrada en Alegra). */
  procesoId: string | null;
  /** Ya pagada en Alegra: la fecha del pago. */
  fechaCobro: string | null;
}

export interface UltimaLectura {
  inicio: string;
  fin: string;
  origen: string;
  quien: string | null;
  resumen: ResumenSincronizacion | null;
  texto: string | null;
  error: string | null;
}

export interface EstadoAlegra {
  /** Si están las llaves de Alegra en el servidor. */
  conectado: boolean;
  /** Falta correr server/scripts/add-cobranza-alegra.ts. */
  faltaTabla: boolean;
  corriendo: boolean;
  ultima: UltimaLectura | null;
  /** Cuándo terminó la última lectura que salió bien. */
  ultimaBuena: string | null;
  pendientes: PendienteAlegra[];
}

/** Lo que se puede hacer con cada pendiente de «Para revisar». */
export function accionesDe(motivo: MotivoRevision | string, enCobranza: boolean): AccionRevision[] {
  switch (motivo) {
    case 'anulada_cobrada': return ['cancelar', 'dejar'];
    case 'folio_repetido': return ['dejar'];
    case 'moneda': return ['ignorar'];
    case 'sin_timbrar': return [];
    case 'cerrada_sin_pago': return enCobranza ? ['dejar'] : ['asignar', 'ignorar'];
    default: return ['asignar', 'ignorar'];
  }
}

const ZONA = 'America/Mexico_City';
const fechaEnMexico = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: ZONA });

/** «hoy a las 7:02», «ayer a las 7:02» o «el 19 dic a las 7:02», en hora de México. */
export function cuandoFue(iso: string, ahora = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  // «7:05» y «17:30» en cualquier navegador (algunos ponen «07:05» con el formato de 24 horas).
  const partes = new Intl.DateTimeFormat('en-US', { timeZone: ZONA, hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d);
  const hora = `${Number(partes.find(x => x.type === 'hour')?.value ?? 0)}:${partes.find(x => x.type === 'minute')?.value ?? '00'}`;
  const dia = fechaEnMexico(d);
  const hoy = fechaEnMexico(ahora);
  const ayer = fechaEnMexico(new Date(ahora.getTime() - 86_400_000));
  if (dia === hoy) return `hoy a las ${hora}`;
  if (dia === ayer) return `ayer a las ${hora}`;
  const [a, m, n] = dia.split('-').map(Number);
  return `el ${n} ${MESES[m - 1]}${a !== Number(hoy.slice(0, 4)) ? ` ${a}` : ''} a las ${hora}`;
}

/** La línea de Alegra arriba de Cobranza. `aviso` = algo no está bien (se ve en otro color, con su ícono). */
export function lineaDeAlegra(e: EstadoAlegra, ahora = new Date()): { texto: string; aviso: boolean } {
  if (e.faltaTabla) return { texto: 'Facturas de AGC: falta preparar la base para sincronizarlas.', aviso: true };
  if (!e.conectado) return { texto: 'Facturas de AGC: la sincronización no está conectada; faltan sus llaves en el servidor (Render).', aviso: true };
  if (e.corriendo) return { texto: 'Sincronizando facturas de AGC…', aviso: false };
  if (!e.ultima) return { texto: 'Facturas de AGC: todavía no se han sincronizado.', aviso: false };
  if (e.ultima.error) {
    const buena = e.ultimaBuena ? ` La última sincronización buena fue ${cuandoFue(e.ultimaBuena, ahora)}.` : '';
    return { texto: `Facturas de AGC: la sincronización de ${cuandoFue(e.ultima.fin, ahora)} falló. ${e.ultima.error}${buena}`, aviso: true };
  }
  // «Para revisar» cuenta lo que sigue pendiente ahora (lo mismo que la banda), no lo que encontró la lectura: lo ya resuelto deja de contarse.
  const texto = e.ultima.resumen ? textoDelResumen({ ...e.ultima.resumen, revisar: e.pendientes.length }) : e.ultima.texto;
  return { texto: `Facturas de AGC: sincronizadas ${cuandoFue(e.ultima.fin, ahora)} · ${texto ?? 'Nada nuevo'}`, aviso: false };
}

/** Por qué un deal sale como candidato, en palabras: «el nombre viene en la descripción · le faltan $245,000». */
export function textoDePistas(c: Candidato, moneda: string): string {
  const partes: string[] = [];
  if (c.pistas.includes('nombre')) partes.push('el nombre viene en la descripción');
  if (c.pistas.includes('oc')) partes.push('misma OC que otra de sus facturas');
  if (c.pistas.includes('monto')) partes.push('le falta justo eso por facturar');
  else if (c.sinPrecio) partes.push('el deal no tiene precio');
  else if (c.falta <= 0) partes.push('ya está facturado completo');
  else partes.push(`le faltan ${monto(c.falta, moneda)}`);
  return partes.join(' · ');
}
