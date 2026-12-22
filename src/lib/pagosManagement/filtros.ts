// Pagos de management: recortar lo que se ve por año, por cliente y por persona (Sergio, 2026-12-02: «me das chance de filtrar de otras formas? clientes, años, etc?»).
// El año y el cliente cambian TODO lo de la pantalla (las cifras de arriba, el conteo de las pestañas y lo que acumula cada persona): son un recorte del alcance,
// igual que el periodo, y por eso se calculan aquí, antes de sumar nada. La persona, los estados y la búsqueda recortan la lista; desde el 2026-12-21 las cifras
// de arriba suman solo lo que queda en la lista (Sergio: «ver la suma de lo que está filtrado… para no ver todo»), pero los conteos de las pestañas y los
// acumulados siguen siendo los del alcance. Lógica pura, sin pantalla: la usan la página y sus pruebas.
import type { Periodo } from '../indicadores/reclutamiento';
import { enPeriodo, normalizarNombre, type PersonaReparto, type ProyectoManagement } from './reparto';

/** Sin filtro: vale para el año, el cliente y la persona. */
export const TODOS = '';
/** Lo que no trae cliente. Es una clave reservada: ningún cliente real se escribe así. */
export const SIN_CLIENTE = '__sin_cliente__';
/** Lo que no trae fecha (de inicio del proyecto o de aprobación del deal). */
export const SIN_FECHA = '__sin_fecha__';

const textoDe = (s?: string): string => (s ?? '').replace(/\s+/g, ' ').trim();

// ── Cliente ──────────────────────────────────────────────────────────────────
/**
 * La llave con la que se juntan las distintas formas de escribir un cliente («Marca Ejemplo» y «MARCA EJEMPLO», «Café Ejemplar» y «Cafe Ejemplar»): sin acentos, mayúsculas ni espacios de más.
 * Lo que no trae cliente sale como SIN_CLIENTE.
 */
export const claveDeCliente = (cliente?: string): string => {
  const t = textoDe(cliente);
  return t ? normalizarNombre(t) : SIN_CLIENTE;
};

export interface OpcionCliente { clave: string; nombre: string }

/**
 * Los clientes que hay, uno por llave y ordenados por nombre. El nombre que se ve es la forma que más veces está escrita (si empatan, la primera en orden alfabético).
 * Lo que no trae cliente no cuenta aquí (ver `haySinCliente`).
 */
export function clientesDe(fuentes: ReadonlyArray<{ cliente?: string }>): OpcionCliente[] {
  const formas = new Map<string, Map<string, number>>();
  for (const f of fuentes) {
    const t = textoDe(f.cliente);
    if (!t) continue;
    const clave = normalizarNombre(t);
    const cuenta = formas.get(clave) ?? new Map<string, number>();
    cuenta.set(t, (cuenta.get(t) ?? 0) + 1);
    formas.set(clave, cuenta);
  }
  return [...formas]
    .map(([clave, cuenta]) => ({ clave, nombre: [...cuenta].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'))[0][0] }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }));
}

/** ¿Hay algo sin cliente? (para ofrecer «Sin cliente» solo cuando sirve). */
export const haySinCliente = (fuentes: ReadonlyArray<{ cliente?: string }>): boolean => fuentes.some((f) => !textoDe(f.cliente));

/** Solo lo del cliente elegido (por su llave); TODOS deja pasar todo y SIN_CLIENTE se queda con lo que no trae cliente. */
export function deCliente<T extends { cliente?: string }>(items: T[], clave: string): T[] {
  return clave === TODOS ? items : items.filter((x) => claveDeCliente(x.cliente) === clave);
}

// ── Año ──────────────────────────────────────────────────────────────────────
/** El año de una fecha AAAA-MM-DD; undefined si no hay fecha o no se entiende. */
const anioDe = (fecha?: string): string | undefined => (fecha && /^\d{4}(-|$)/.test(fecha) ? fecha.slice(0, 4) : undefined);

/** Los años en los que empezó algo, del más reciente al más viejo, y si hay algo sin fecha. */
export function aniosDe(fuentes: ReadonlyArray<{ inicio?: string }>): { anios: string[]; haySinFecha: boolean } {
  const anios = new Set<string>();
  let haySinFecha = false;
  for (const f of fuentes) {
    const a = anioDe(f.inicio);
    if (a) anios.add(a);
    else haySinFecha = true;
  }
  return { anios: [...anios].sort((a, b) => b.localeCompare(a)), haySinFecha };
}

/** Solo lo que empezó en ese año (AAAA); TODOS deja pasar todo y SIN_FECHA se queda con lo que no trae fecha. */
export function enAnio<T extends { inicio?: string }>(items: T[], anio: string): T[] {
  if (anio === TODOS) return items;
  return items.filter((x) => anioDe(x.inicio) === (anio === SIN_FECHA ? undefined : anio));
}

// ── Alcance: periodo o año, y cliente ────────────────────────────────────────
export interface Alcance {
  periodo: Periodo;
  /** AAAA, SIN_FECHA o TODOS. Si hay un año elegido, manda sobre el periodo. */
  anio: string;
  /** La llave del cliente, SIN_CLIENTE o TODOS. */
  cliente: string;
  /** AAAA-MM-DD. */
  hoy: string;
}

/** Lo que cuenta en pantalla: lo del año elegido (o, si no hay, el del periodo) y del cliente elegido. */
export function enAlcance<T extends { inicio?: string; cliente?: string }>(items: T[], a: Alcance): T[] {
  return deCliente(a.anio === TODOS ? enPeriodo(items, a.periodo, a.hoy) : enAnio(items, a.anio), a.cliente);
}

// ── Persona ──────────────────────────────────────────────────────────────────
/** La llave de una persona: su usuario si es interna; si no, su nombre normalizado. Es la misma que usa el acumulado por persona. */
export const claveDePersona = (p: Pick<PersonaReparto, 'userId' | 'nombre'>): string => p.userId ?? `ext:${normalizarNombre(p.nombre)}`;

export interface OpcionPersona { clave: string; nombre: string; externo: boolean }

/** Las personas que tienen reparto en algún proyecto, una por llave y ordenadas por nombre. */
export function personasDe(proyectos: ReadonlyArray<Pick<ProyectoManagement, 'personas'>>): OpcionPersona[] {
  const porClave = new Map<string, OpcionPersona>();
  for (const p of proyectos) {
    for (const x of p.personas) {
      const clave = claveDePersona(x);
      if (!porClave.has(clave)) porClave.set(clave, { clave, nombre: x.nombre, externo: x.externo });
    }
  }
  return [...porClave.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }));
}

/** ¿Esta persona participa en el proyecto? TODOS: cualquiera. */
export const conPersona = (p: Pick<ProyectoManagement, 'personas'>, clave: string): boolean => clave === TODOS || p.personas.some((x) => claveDePersona(x) === clave);

// ── Cómo se dice lo que se está viendo ───────────────────────────────────────
/** Lo que se le dice cuando no hay nada en el alcance: qué no hay y qué probar (si eligió año o cliente, cambiarlos; si no, ampliar el periodo). */
export function mensajeSinResultados(o: { vista: 'proyectos' | 'deals' | 'personas'; anio: string; cliente: string }): string {
  const sinFiltros = o.anio === TODOS && o.cliente === TODOS;
  if (o.vista === 'personas' && sinFiltros) return 'Todavía no hay nadie con reparto en este periodo.';
  const sujeto = o.vista === 'deals' ? 'deals con management cotizado' : o.vista === 'personas' ? 'nadie con reparto' : 'proyectos';
  const de = o.cliente === TODOS ? '' : o.cliente === SIN_CLIENTE ? ' sin cliente' : ' de ese cliente';
  const cuando = o.anio === TODOS ? ' en este periodo' : o.anio === SIN_FECHA ? ' sin fecha' : ` en ${o.anio}`;
  const prueba = sinFiltros ? 'Prueba con «Todo».'
    : o.anio !== TODOS && o.cliente !== TODOS ? 'Prueba con otro año o con otro cliente.'
    : o.anio !== TODOS ? 'Prueba con otro año.' : 'Prueba con otro cliente.';
  return `No hay ${sujeto}${de}${cuando}. ${prueba}`;
}

/**
 * La línea de debajo de las cifras cuando un filtro o la búsqueda deja fuera algo de la lista: qué están sumando. Si no queda nada fuera no hace falta
 * (undefined): las cifras ya son las de todo lo que hay.
 */
export function textoDeLoQueSuman(o: { vista: 'proyectos' | 'deals' | 'personas'; quedan: number; total: number }): string | undefined {
  if (o.quedan >= o.total) return undefined;
  const [uno, varios, el, los, ninguno] = o.vista === 'deals' ? ['deal', 'deals', 'el', 'los', 'Ningún deal coincide']
    : o.vista === 'personas' ? ['persona', 'personas', 'la', 'las', 'Ninguna persona coincide']
    : ['proyecto', 'proyectos', 'el', 'los', 'Ningún proyecto coincide'];
  if (o.quedan === 0) return `${ninguno} con los filtros: las cifras quedan en cero.`;
  const que = o.quedan === 1 ? `${el} ${uno} que se ve` : `${los} ${o.quedan} ${varios} que se ven`;
  return `Las cifras suman solo ${que}, de ${o.total}.`;
}

/**
 * La línea de debajo del título: cuántos hay y de qué recorte. Sin año ni cliente queda como siempre («141 proyectos en este periodo»).
 * `nombreCliente` es como se ve el cliente elegido.
 */
export function descripcionDelAlcance(o: { vista: 'proyectos' | 'deals' | 'personas'; cantidad: number; anio: string; cliente: string; nombreCliente?: string }): string {
  const deals = o.vista === 'deals';
  const uno = o.cantidad === 1;
  const que = deals ? (uno ? 'deal' : 'deals') : (uno ? 'proyecto' : 'proyectos');
  const de = o.cliente === TODOS ? '' : o.cliente === SIN_CLIENTE ? ' sin cliente' : ` de ${o.nombreCliente ?? 'este cliente'}`;
  const cuando = o.anio === TODOS ? 'en este periodo'
    : o.anio === SIN_FECHA ? (deals ? 'sin fecha de aprobación' : 'sin fecha de inicio')
    : deals ? `${uno ? 'aprobado' : 'aprobados'} en ${o.anio}` : `${uno ? 'que empezó' : 'que empezaron'} en ${o.anio}`;
  return deals ? `${o.cantidad} ${que}${de} con management cotizado ${cuando}` : `${o.cantidad} ${que}${de} ${cuando}`;
}
