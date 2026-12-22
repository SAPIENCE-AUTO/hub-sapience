// Qué pasa con una factura cuando se pasa de un deal a otro: qué se queda, qué cambia y qué hay que avisar. Pura (sin React ni servidor): el diálogo la usa para avisar ANTES
// de mover y el servidor para mover, así los dos dicen y hacen lo mismo. Los montos, el folio, el folio fiscal, las fechas, la fase, la moneda y la empresa operadora de la
// factura nunca cambian al moverla; lo que sí sigue al deal es el cliente, y con él la razón social y la etiqueta de proyecto.
import { normalizarMoneda } from './resumen';

/** Lo que la factura es hoy. */
export interface FacturaPorMover {
  invoiceNumber?: string;
  /** Moneda de la factura (no cambia al mover). */
  currency?: string;
  /** Valor anotado en la otra moneda, si lo tiene (para contar en un deal de otra moneda). */
  dealSubtotal?: number;
  /** Etiqueta de proyecto que trae hoy. */
  projectCode?: string;
  dealId?: string;
  dealName?: string;
  /** Cliente de la factura: su id en el catálogo, si se conoce, y su nombre. */
  clientId?: string;
  client?: string;
  /** Razón social asignada y el cliente al que pertenece. */
  razonSocial?: { id: string; name?: string; clientId?: string };
}

/** El deal al que se quiere pasar. */
export interface DealDestino {
  id: string;
  name?: string;
  client?: string;
  /** Cliente del deal en el catálogo; el servidor manda el ya resuelto por nombre si el deal no lo trae ligado. */
  clientId?: string;
  currency?: string;
  /** Proyectos que cuelgan del deal (vinculados o asignados). */
  projects: { projectCode: string }[];
}

export interface PlanMovimiento {
  /** La factura ya está en ese deal: no hay nada que mover. */
  mismoDeal: boolean;
  /** Etiqueta de proyecto con la que queda; null = sin etiqueta. */
  projectCode: string | null;
  /** Traía etiqueta de un proyecto que no es del deal de destino: se le quita. */
  quitaProyecto: boolean;
  /** El deal es de otro cliente: la factura pasa a ser de ese cliente. */
  cambiaCliente: boolean;
  /** La razón social era de otro cliente que el del deal: se le quita (y con ella los pasos que le tocaban). */
  quitaRazonSocial: boolean;
  /** La factura está en otra moneda que el deal: no suma en lo facturado de ese deal. */
  monedaDistinta: boolean;
  /** Frases llanas, para mostrar antes de confirmar y para dejar en la bitácora. Vacío = solo cambia el deal. */
  avisos: string[];
}

const plano = (s?: string | null) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** true = el mismo cliente, false = otro, null = no hay con qué saberlo (a la factura o al deal le falta el cliente). */
function mismoCliente(f: FacturaPorMover, d: DealDestino): boolean | null {
  if (f.clientId && d.clientId) return f.clientId === d.clientId;
  const a = plano(f.client), b = plano(d.client);
  if (a && b) return a === b;
  return null;
}

/** Lo que hace falta de un deal para ofrecerlo en la lista de destinos. */
export interface DealDeLista { id: string; name?: string; client?: string; phase?: string; projects: { projectCode: string }[] }

/**
 * Los deals a los que se puede pasar una factura: sin el deal en el que ya está, los ganados primero y luego por nombre.
 * La búsqueda mira el nombre del deal, el cliente y los códigos de sus proyectos, sin acentos ni mayúsculas.
 */
export function destinosPosibles<T extends DealDeLista>(deals: T[], dealActualId: string | undefined, busqueda: string): T[] {
  const q = plano(busqueda);
  return deals
    .filter(d => d.id !== dealActualId && (!q || plano(`${d.name ?? ''} ${d.client ?? ''} ${d.projects.map(p => p.projectCode).join(' ')}`).includes(q)))
    .sort((a, b) => (a.phase === 'Ganado' ? 0 : 1) - (b.phase === 'Ganado' ? 0 : 1) || (a.name ?? '').localeCompare(b.name ?? '', 'es'));
}

export function planearMovimiento(f: FacturaPorMover, d: DealDestino): PlanMovimiento {
  const mismoDeal = !!f.dealId && f.dealId === d.id;

  const etiqueta = f.projectCode?.trim() || undefined;
  const quitaProyecto = !!etiqueta && !d.projects.some(p => p.projectCode.trim() === etiqueta);

  const cambiaCliente = mismoCliente(f, d) === false;
  // Una razón social es de un cliente: si el deal es de otro, no se queda. Con los dos ids conocidos manda la comparación exacta; si no, se sigue al cambio de cliente.
  const quitaRazonSocial = !!f.razonSocial && (f.razonSocial.clientId && d.clientId ? f.razonSocial.clientId !== d.clientId : cambiaCliente);

  const monedaDeFactura = normalizarMoneda(f.currency);
  const monedaDelDeal = normalizarMoneda(d.currency);
  const monedaDistinta = monedaDeFactura !== monedaDelDeal;

  const avisos: string[] = [];
  if (quitaProyecto) avisos.push(`Traía la etiqueta del proyecto ${etiqueta}, que no es de este deal: se le quita.`);
  if (cambiaCliente) avisos.push(`El deal es de otro cliente (${f.client?.trim() || 'sin cliente'} → ${d.client?.trim() || 'sin cliente'}): la factura pasa a ser de ese cliente.`);
  if (quitaRazonSocial) avisos.push(`Se le quita la razón social${f.razonSocial?.name ? ` (${f.razonSocial.name})` : ''}, porque es de otro cliente.`);
  if (monedaDistinta && !(f.dealSubtotal && f.dealSubtotal > 0)) avisos.push(`La factura está en ${monedaDeFactura === 'OTRA' ? 'otra moneda' : monedaDeFactura} y el deal en ${monedaDelDeal === 'OTRA' ? 'otra moneda' : monedaDelDeal}: no suma en lo facturado de ese deal hasta que le anotes su valor en la moneda del deal.`);

  return { mismoDeal, projectCode: etiqueta && !quitaProyecto ? etiqueta : null, quitaProyecto, cambiaCliente, quitaRazonSocial, monedaDistinta, avisos };
}
