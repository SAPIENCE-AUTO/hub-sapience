// Cobranza: lo que se baja en Excel de lo que se ve, con los filtros puestos (vista «Por factura» o «Por deal»).
// Aquí solo se arman los renglones de cada hoja, con las mismas cuentas de la pantalla (resumen.ts y porDeal.ts); cómo se ven en el Excel vive en
// components/cobranza/excel.ts. Lógica pura, sin pantalla: la usan la página y sus pruebas (server/scripts/test-cobranza-excel.ts).
import { TEXTO_PERIODO, claveCliente, rangoDelPeriodo, type Filtros } from './filtros';
import { esFacturaVigente, type FiltroDeals, type ResumenDeal } from './porDeal';
import {
  TEXTO_ANTIGUEDAD, TRAMOS_POR_COBRAR, diasDeCobro, medianaDiasDeCobro, montoEnElDeal, montoSinIva, normalizarMoneda, soloFecha, tramoDe,
  vencimientoParaLista, type Antiguedad, type Moneda, type ProcesoResumen, type Tramo,
} from './resumen';

export type VistaCobranza = 'factura' | 'deal';

/** Una factura como llega de `getCollectionProcesses` (la lista de la pantalla trae estos campos aunque su tipo no los nombre todos). */
export interface FacturaExportable extends ProcesoResumen {
  id: string;
  client?: string;
  legalName?: string;
  dealId?: string;
  dealName?: string;
  invoiceNumber?: string;
  /** Folio fiscal (UUID) del CFDI. */
  cfdiUuid?: string;
  /** OC del cliente. */
  clientPo?: string;
  /** Empresa operadora que emitió la factura. */
  billingEntityName?: string;
  cancelledAt?: string;
}

const redondear = (n: number): number => Math.round(n * 100) / 100;

/** La clave de la moneda tal como se escribe en la hoja: MXN, USD o la que traiga (EUR). Sin moneda, pesos (como en la pantalla). */
export function codigoMoneda(c?: string | null): string {
  const m = normalizarMoneda(c);
  if (m !== 'OTRA') return m;
  return (c ?? '').trim().toUpperCase().slice(0, 3) || 'MXN';
}

const rangoMoneda = (m: string): number => (m === 'MXN' ? 0 : m === 'USD' ? 1 : 2);

/** Las monedas que aparecen, en el orden de siempre: pesos, dólares y luego las demás. Sin ninguna, pesos. */
export function ordenarMonedas(codigos: Iterable<string>): string[] {
  const unicas = [...new Set(codigos)].sort((a, b) => rangoMoneda(a) - rangoMoneda(b) || a.localeCompare(b));
  return unicas.length ? unicas : ['MXN'];
}

/** El cliente como lo dice la lista: el nombre del cliente o, si no lo trae, la razón social. */
const clienteDe = (f: FacturaExportable): string | undefined => f.client?.trim() || f.legalName?.trim() || undefined;
const texto = (s?: string | null): string | undefined => s?.trim() || undefined;

// ── Hoja «Facturas» ──────────────────────────────────────────────────────────
export type EstadoFactura = Tramo | 'cancelada';

/** Una factura tal como se ve en la lista, más los datos que la lista no enseña (folio fiscal, OC, empresa que factura). */
export interface FilaFactura {
  id: string;
  cliente?: string;
  razonSocial?: string;
  deal?: string;
  proyecto?: string;
  folio?: string;
  folioFiscal?: string;
  oc?: string;
  empresa?: string;
  /** MXN, USD o la clave que traiga la factura. */
  moneda: string;
  /** Sin IVA; una factura heredada sin desglose usa su monto con IVA, igual que las cifras de la pantalla (`montoSinIva`). */
  sinIva: number;
  conIva: number;
  /** No trae el monto sin IVA (heredada de Zite): «Monto sin IVA» repite el monto con IVA. */
  sinDesgloseIva: boolean;
  fechaFactura?: string;
  /** La fecha de pago prevista. */
  vence?: string;
  estado: EstadoFactura;
  /** Lo que dice la pastilla de la lista: «20 días de atraso», «Vence en 5 días», «Pagada»; o «Cancelada». */
  textoEstado: string;
  /** Solo si está atrasada. */
  diasDeAtraso?: number;
  /** Solo si ya se cobró. */
  cobradaEl?: string;
  /** De la fecha de la factura al cobro; solo si ya se cobró y trae las dos fechas. */
  diasEnPagar?: number;
  fase: string;
}

export function filaDeFactura(f: FacturaExportable, hoy: string): FilaFactura {
  const cancelada = !!f.cancelledAt;
  const t = tramoDe(f, hoy);
  const v = vencimientoParaLista(f, hoy);
  const cobrada = t.tramo === 'cobrado';
  const dias = cobrada ? diasDeCobro(f) : null;
  return {
    id: f.id,
    cliente: clienteDe(f),
    razonSocial: texto(f.legalName),
    deal: texto(f.dealName),
    proyecto: texto(f.projectCode),
    folio: texto(f.invoiceNumber),
    folioFiscal: texto(f.cfdiUuid),
    oc: texto(f.clientPo),
    empresa: texto(f.billingEntityName),
    moneda: codigoMoneda(f.currency),
    sinIva: montoSinIva(f),
    conIva: f.collectionAmount ?? 0,
    sinDesgloseIva: f.subtotal == null && (f.collectionAmount ?? 0) !== 0,
    fechaFactura: soloFecha(f.invoiceCreatedAt),
    vence: soloFecha(f.scheduledPaymentDate),
    estado: cancelada ? 'cancelada' : v.tramo,
    textoEstado: cancelada ? 'Cancelada' : v.texto,
    ...(!cancelada && t.tramo === 'atrasado' && t.dias != null ? { diasDeAtraso: -t.dias } : {}),
    ...(cobrada && soloFecha(f.paidAt) ? { cobradaEl: soloFecha(f.paidAt) } : {}),
    ...(dias != null ? { diasEnPagar: dias } : {}),
    fase: texto(f.phase) ?? 'Por iniciar',
  };
}

/** Las facturas en el mismo orden en que se ven en la lista. */
export const filasDeFacturas = (facturas: FacturaExportable[], hoy: string): FilaFactura[] => facturas.map((f) => filaDeFactura(f, hoy));

// ── Hoja «Por cliente» ───────────────────────────────────────────────────────
/** Lo de un cliente en una moneda, dentro de las facturas exportadas. Montos con IVA salvo `porCobrarSinIva`. */
export interface FilaCliente {
  cliente: string;
  moneda: string;
  /** Las facturas exportadas de ese cliente en esa moneda (las canceladas no cuentan). */
  facturas: number;
  /** Lo que falta cobrar (atrasado, esta semana, por vencer y sin fecha), como la tarjeta «Por cobrar» de la pantalla. */
  porCobrar: number;
  porCobrarSinIva: number;
  facturasPorCobrar: number;
  atrasado: number;
  facturasAtrasadas: number;
  /** La fecha de pago de su factura atrasada más vieja, y cuántos días lleva vencida. */
  masViejaVencida?: string;
  diasDeAtraso?: number;
  cobrado: number;
  facturasCobradas: number;
  /** Mediana de días de la factura al cobro, entre sus facturas pagadas que traen las dos fechas. */
  medianaDiasEnPagar?: number;
}

/**
 * Lo que debe y lo que ha pagado cada cliente en las facturas que se pasen, una fila por cliente y moneda (el mismo cliente escrito con o sin acentos
 * es uno solo). Las cuentas son las de `resumenPorCobrar`. Van los pesos primero y luego los dólares; dentro de cada moneda, lo más atrasado arriba.
 */
export function filasPorCliente(facturas: FacturaExportable[], hoy: string): FilaCliente[] {
  const grupos = new Map<string, { fila: FilaCliente; cobradas: FacturaExportable[] }>();
  for (const f of facturas) {
    if (f.cancelledAt) continue;
    const nombre = clienteDe(f) ?? 'Sin cliente';
    const moneda = codigoMoneda(f.currency);
    const clave = `${moneda}|${claveCliente(nombre)}`;
    let g = grupos.get(clave);
    if (!g) {
      g = {
        fila: { cliente: nombre, moneda, facturas: 0, porCobrar: 0, porCobrarSinIva: 0, facturasPorCobrar: 0, atrasado: 0, facturasAtrasadas: 0, cobrado: 0, facturasCobradas: 0 },
        cobradas: [],
      };
      grupos.set(clave, g);
    }
    const { fila } = g;
    const { tramo, dias } = tramoDe(f, hoy);
    const monto = f.collectionAmount ?? 0;
    fila.facturas += 1;
    if (TRAMOS_POR_COBRAR.includes(tramo)) {
      fila.porCobrar += monto;
      fila.porCobrarSinIva += montoSinIva(f);
      fila.facturasPorCobrar += 1;
    }
    if (tramo === 'atrasado' && dias != null) {
      fila.atrasado += monto;
      fila.facturasAtrasadas += 1;
      const vence = soloFecha(f.scheduledPaymentDate)!;
      if (!fila.masViejaVencida || vence < fila.masViejaVencida) {
        fila.masViejaVencida = vence;
        fila.diasDeAtraso = -dias;
      }
    }
    if (tramo === 'cobrado') {
      fila.cobrado += monto;
      fila.facturasCobradas += 1;
      g.cobradas.push(f);
    }
  }
  const filas = [...grupos.values()].map(({ fila, cobradas }) => {
    const mediana = medianaDiasDeCobro(cobradas);
    return {
      ...fila,
      porCobrar: redondear(fila.porCobrar), porCobrarSinIva: redondear(fila.porCobrarSinIva), atrasado: redondear(fila.atrasado), cobrado: redondear(fila.cobrado),
      ...(mediana ? { medianaDiasEnPagar: mediana.mediana } : {}),
    };
  });
  return filas.sort((a, b) => rangoMoneda(a.moneda) - rangoMoneda(b.moneda) || a.moneda.localeCompare(b.moneda)
    || b.atrasado - a.atrasado || b.porCobrar - a.porCobrar || b.cobrado - a.cobrado
    || a.cliente.localeCompare(b.cliente, 'es', { sensitivity: 'base' }));
}

// ── Hoja «Deals» ─────────────────────────────────────────────────────────────
/** Un deal tal como se ve en la lista «Por deal». Montos sin IVA, en la moneda del deal. */
export interface FilaDeal {
  id: string;
  cliente?: string;
  deal: string;
  /** Los códigos de sus proyectos, separados por coma. */
  proyectos: string;
  fase?: string;
  moneda: string;
  /** Sin precio: undefined (la pantalla dice «Sin precio»). */
  precio?: number;
  facturado: number;
  cobrado: number;
  porCobrar: number;
  atrasado: number;
  porFacturar: number;
  /** Qué parte del precio ya se facturó (0 a 1, con tope en 1 como la pantalla); sin precio, undefined. */
  pctFacturado?: number;
  /** Facturas vigentes (sin canceladas ni «Por iniciar»). */
  facturas: number;
  /** Sus proyectos ya terminaron y todavía falta facturar: la pastilla «Terminado» de la pantalla. */
  terminadoConFalta: boolean;
  /** Lo que la pantalla avisa de ese deal, en una línea. */
  avisos: string;
}

/** La moneda del deal como se escribe en la hoja. */
const monedaDelDeal = (r: ResumenDeal): string => (r.moneda === 'OTRA' ? codigoMoneda(r.deal.currency) : r.moneda);

/** Los deals en el orden en que se ven, con las mismas cuentas de `agruparPorDeal` (y, sumados, las de `resumenGlobalDeals`). */
export function filasDeDeals(resumenes: ResumenDeal[]): FilaDeal[] {
  return resumenes.map((r) => {
    const terminadoConFalta = r.terminado && r.porFacturar > 0;
    const avisos = [
      terminadoConFalta && 'Sus proyectos ya terminaron y falta facturar',
      r.sobrefacturado && 'Lo facturado pasa el precio',
      r.mezclaMonedas && 'Tiene facturas en otra moneda sin su valor en el deal: no suman',
      r.moneda === 'OTRA' && 'Deal en otra moneda: la pantalla no lo suma',
    ].filter(Boolean).join('; ');
    const precio = r.deal.price ?? 0;
    return {
      id: r.deal.id,
      cliente: texto(r.deal.client),
      deal: texto(r.deal.name) ?? 'Deal sin nombre',
      proyectos: r.deal.projects.map((p) => p.projectCode.trim()).filter(Boolean).join(', '),
      fase: texto(r.deal.phase),
      moneda: monedaDelDeal(r),
      ...(r.sinPrecio ? {} : { precio, pctFacturado: Math.min(r.facturado / precio, 1) }),
      facturado: r.facturado,
      cobrado: r.cobrado,
      porCobrar: r.porCobrar,
      atrasado: r.atrasado,
      porFacturar: r.porFacturar,
      facturas: r.facturas,
      terminadoConFalta,
      avisos,
    };
  });
}

// ── Hoja «Facturas de estos deals» ───────────────────────────────────────────
/** Una factura de uno de los deals exportados: lo de la lista más lo que suma a su deal. */
export interface FilaFacturaDeDeal extends FilaFactura {
  deal: string;
  /** La moneda del deal: la de «Suma al deal». */
  monedaDeal: string;
  /** Lo que esta factura suma a lo facturado de su deal (sin IVA, en la moneda del deal); undefined si no suma. */
  sumaAlDeal?: number;
  /** Por qué no suma, cuando no suma. */
  porQueNoSuma?: string;
}

/**
 * Las facturas de los deals que se pasen, deal por deal en el orden en que se ven y, dentro de cada uno, como en la pestaña Facturación: de la más vieja
 * a la más reciente y las que no traen fecha al final. Las de otros deals se ignoran. «Suma al deal» de cada deal da su «Facturado».
 */
export function filasDeFacturasDeDeals(deals: ResumenDeal[], facturas: FacturaExportable[], hoy: string): FilaFacturaDeDeal[] {
  const porDeal = new Map<string, FacturaExportable[]>();
  for (const f of facturas) {
    if (!f.dealId) continue;
    const lista = porDeal.get(f.dealId);
    if (lista) lista.push(f); else porDeal.set(f.dealId, [f]);
  }
  const vistos = new Set<string>();
  return deals.flatMap((r) => {
    if (vistos.has(r.deal.id)) return [];
    vistos.add(r.deal.id);
    const ordenadas = [...(porDeal.get(r.deal.id) ?? [])].sort((a, b) => {
      const fa = soloFecha(a.invoiceCreatedAt) ?? '9999', fb = soloFecha(b.invoiceCreatedAt) ?? '9999';
      return fa.localeCompare(fb) || (a.invoiceNumber ?? '').localeCompare(b.invoiceNumber ?? '', 'es', { numeric: true });
    });
    return ordenadas.map((f): FilaFacturaDeDeal => {
      const base = filaDeFactura(f, hoy);
      const monto = esFacturaVigente(f, hoy) ? montoEnElDeal(f, r.deal.currency) : null;
      const porQueNoSuma = f.cancelledAt ? 'Cancelada: no suma en ningún total.'
        : monto === null && tramoDe(f, hoy).tramo === 'por_iniciar' ? 'Por iniciar: todavía no se factura.'
        : monto === null ? 'Está en otra moneda que el deal y no tiene anotado su valor en la moneda del deal.'
        : undefined;
      return {
        ...base,
        deal: texto(r.deal.name) ?? base.deal ?? 'Deal sin nombre',
        cliente: base.cliente ?? texto(r.deal.client),
        monedaDeal: monedaDelDeal(r),
        ...(monto !== null ? { sumaAlDeal: monto } : {}),
        ...(porQueNoSuma ? { porQueNoSuma } : {}),
      };
    });
  });
}

// ── Cómo se dice lo que se exportó ───────────────────────────────────────────
/** La ficha de la lista de facturas: 'todos' son las pendientes, 'cobrado' las pagadas, un tramo es esa ficha. */
export type FichaFacturas = 'todos' | Tramo;

/** Los filtros puestos al exportar, como los tiene la pantalla; los clientes y la empresa se dicen por su nombre con los catálogos de la pantalla. */
export interface FiltrosParaTexto {
  vista: VistaCobranza;
  /** Por factura: la pestaña y la ficha de la lista. */
  ficha?: FichaFacturas;
  /** Por factura: el grupo de antigüedad dentro de «Atrasadas». */
  antiguedad?: Antiguedad | null;
  /** Por factura: el mes tocado en la gráfica ('YYYY-MM'). */
  mes?: string | null;
  /** Por deal: la ficha de la lista. */
  fichaDeal?: FiltroDeals;
  /** La barra de filtros. En «Por deal» solo cuentan clientes y moneda, como en la pantalla. */
  filtros?: Filtros;
  moneda?: Moneda | null;
  busqueda?: string;
  /** Para decir los clientes elegidos (`filtros.clientes` trae claves) y la empresa (`filtros.empresa` trae su id) por su nombre. */
  clientes?: ReadonlyArray<{ clave: string; nombre: string }>;
  empresas?: ReadonlyArray<{ id: string; name: string }>;
  /** Con «hoy», un periodo como «Este año» dice también sus fechas. */
  hoy?: string;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** 'YYYY-MM' → «diciembre de 2026». */
const mesLargo = (mes: string): string => `${MESES[Number(mes.slice(5, 7)) - 1] ?? mes} de ${mes.slice(0, 4)}`;
/** 'YYYY-MM-DD' → «01/12/2026». */
const fechaCorta = (iso: string): string => iso.slice(0, 10).split('-').reverse().join('/');
const minuscula = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);

const TEXTO_FICHA: Record<FichaFacturas, string> = {
  todos: 'Pendientes', cobrado: 'Pagadas', atrasado: 'Atrasadas', semana: 'Vencen esta semana', por_vencer: 'Por vencer', sin_fecha: 'Sin fecha de pago', por_iniciar: 'Por iniciar',
};
const TEXTO_FICHA_DEAL: Record<FiltroDeals, string> = {
  todos: 'Todos los deals', falta_facturar: 'Deals a los que falta facturar', terminados: 'Deals terminados por facturar', con_atraso: 'Deals con atraso',
  completos: 'Deals completos',
};

/** «A», «A y B», «A, B y C». */
const enLista = (nombres: string[]): string => (nombres.length <= 1 ? nombres.join('') : `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`);

function textoDelPeriodo(f: Filtros, hoy?: string): string | null {
  if (f.periodo === 'todo') return null;
  const base = f.fecha === 'factura' ? 'fecha de factura' : 'fecha de pago';
  if (f.periodo === 'rango') {
    const desde = f.desde || undefined, hasta = f.hasta || undefined;
    if (!desde && !hasta) return null;
    const cuando = desde && hasta ? `del ${fechaCorta(desde)} al ${fechaCorta(hasta)}` : desde ? `desde el ${fechaCorta(desde)}` : `hasta el ${fechaCorta(hasta!)}`;
    return `Por ${base}: ${cuando}`;
  }
  const nombre = minuscula(TEXTO_PERIODO[f.periodo]);
  if (!hoy) return `Por ${base}: ${nombre}`;
  const { desde, hasta } = rangoDelPeriodo(f, hoy);
  return `Por ${base}: ${nombre}, del ${fechaCorta(desde!)} al ${fechaCorta(hasta!)}`;
}

/**
 * La línea de filtros de cada hoja, en el orden de la pantalla: qué lista (la pestaña y la ficha), el mes de la gráfica, el periodo, los clientes,
 * la empresa, la moneda y la búsqueda; solo lo que está puesto, separado con «; ». Por ejemplo «Atrasadas; Cliente: Marca Ejemplo; Solo en pesos».
 */
export function textoDeFiltros(f: FiltrosParaTexto): string {
  const partes: string[] = [];
  const porFactura = f.vista === 'factura';
  if (porFactura) {
    const ficha = f.ficha ?? 'todos';
    if (ficha === 'todos' && f.mes) partes.push('Pendientes y pagadas');
    else if (ficha === 'atrasado' && f.antiguedad) partes.push(`Atrasadas de ${minuscula(TEXTO_ANTIGUEDAD[f.antiguedad])}`);
    else partes.push(TEXTO_FICHA[ficha]);
    if (f.mes) partes.push(`Pago en ${mesLargo(f.mes)}`);
  } else {
    partes.push(TEXTO_FICHA_DEAL[f.fichaDeal ?? 'todos']);
  }
  const filtros = f.filtros;
  if (filtros && porFactura) {
    const periodo = textoDelPeriodo(filtros, f.hoy);
    if (periodo) partes.push(periodo);
  }
  if (filtros?.clientes.length) {
    const nombres = filtros.clientes.map((c) => f.clientes?.find((x) => x.clave === c)?.nombre ?? c);
    partes.push(`${nombres.length === 1 ? 'Cliente' : 'Clientes'}: ${enLista(nombres)}`);
  }
  if (filtros?.empresa && porFactura) partes.push(`Empresa que factura: ${f.empresas?.find((e) => e.id === filtros.empresa)?.name ?? filtros.empresa}`);
  if (f.moneda) partes.push(f.moneda === 'USD' ? 'Solo en dólares' : 'Solo en pesos');
  const busqueda = f.busqueda?.replace(/\s+/g, ' ').trim();
  if (busqueda) partes.push(`Búsqueda: «${busqueda}»`);
  return partes.join('; ');
}

/** «Cobranza - Por factura - 2026-12-22.xlsx». `hoy` es AAAA-MM-DD. */
export const nombreDeArchivo = (vista: VistaCobranza, hoy: string): string => `Cobranza - ${vista === 'deal' ? 'Por deal' : 'Por factura'} - ${hoy}.xlsx`;
