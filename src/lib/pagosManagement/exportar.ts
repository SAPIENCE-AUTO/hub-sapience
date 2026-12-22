// Pagos de management: lo que se baja en Excel (Sergio, 2026-12-21: «poder exportar también en excel (lindo) los datos que están filtrados»).
// Aquí solo se arman los renglones de cada hoja a partir de lo que ya se ve en pantalla (con sus filtros puestos), con las mismas reglas que las
// cifras de arriba; cómo se ven en el Excel vive en components/pagosManagement/excel.ts. Lógica pura, sin pantalla: la usan la página y sus pruebas.
import type { Periodo } from '../indicadores/reclutamiento';
import { SIN_FECHA, TODOS, claveDePersona } from './filtros';
import {
  MONEDAS, estadoDeDeal, estadoReparto, etiquetaRubros, montosDe, presupuestoDe, redondear, sumaPorcentajes,
  type AcumuladoPersona, type EstadoDeal, type EstadoReparto, type Moneda, type ProyectoManagement, type ResumenDeal, type UnidadCotizada,
} from './reparto';

export type VistaExcel = 'proyectos' | 'deals' | 'personas';

/** Una persona dentro del renglón de su proyecto. `porcentaje` va como se escribe en pantalla (50 = 50 %). */
export interface PersonaDeFila { nombre: string; externo: boolean; porcentaje: number; monto: number }

/** Un proyecto tal como se ve en la lista: su presupuesto, lo repartido, lo que falta y entre quién. */
export interface FilaProyecto {
  codigo: string;
  nombre?: string;
  cliente?: string;
  deal?: string;
  eliminado: boolean;
  inicio?: string;
  rubros: string;
  moneda: Moneda;
  presupuesto: number;
  repartido: number;
  /** Lo que le falta a este proyecto; 0 si ya está completo o si se pasó (lo de más no le resta a nada). */
  porRepartir: number;
  /** La suma de los porcentajes en fracción, como la lee Excel (1 = 100 %). */
  porcentaje: number;
  estado: EstadoReparto;
  personas: PersonaDeFila[];
}

/** Los proyectos, con las mismas cuentas que las cifras de arriba (`totalesPorMoneda`): un reparto completo no deja resto aunque falten centavos. */
export function filasDeProyectos(proyectos: ProyectoManagement[]): FilaProyecto[] {
  return proyectos.map((p) => {
    const presupuesto = presupuestoDe(p);
    const montos = montosDe(presupuesto, p.personas);
    const repartido = montos.reduce((suma, m) => redondear(suma + m), 0);
    const estado = estadoReparto(p.personas);
    const resto = estado === 'completo' ? 0 : redondear(presupuesto - repartido);
    return {
      codigo: p.codigo, nombre: p.nombre, cliente: p.cliente, deal: p.dealNombre, eliminado: p.eliminado, inicio: p.inicio, rubros: etiquetaRubros(p.rubros), moneda: p.moneda,
      presupuesto, repartido, porRepartir: resto > 0 ? resto : 0, porcentaje: sumaPorcentajes(p.personas) / 100, estado,
      personas: p.personas.map((x, i) => ({ nombre: x.nombre, externo: x.externo, porcentaje: x.porcentaje, monto: montos[i] })),
    };
  });
}

/** Un renglón por persona y proyecto: lo que le toca a cada quien. `porcentaje` en fracción (0.5 = 50 %). */
export interface FilaReparto {
  persona: string;
  externo: boolean;
  codigo: string;
  proyecto?: string;
  cliente?: string;
  deal?: string;
  inicio?: string;
  moneda: Moneda;
  porcentaje: number;
  monto: number;
}

/**
 * Lo que le toca a cada persona en los proyectos que se pasen; con `soloClaves`, solo a esas personas (la elegida en el filtro, o las que se ven en
 * la vista Personas). Por persona en orden alfabético y, dentro de cada una, del proyecto más reciente al más viejo.
 */
export function filasDeReparto(proyectos: ProyectoManagement[], soloClaves?: ReadonlySet<string>): FilaReparto[] {
  const filas: FilaReparto[] = [];
  for (const p of proyectos) {
    const montos = montosDe(presupuestoDe(p), p.personas);
    p.personas.forEach((x, i) => {
      if (soloClaves && !soloClaves.has(claveDePersona(x))) return;
      filas.push({
        persona: x.nombre, externo: x.externo, codigo: p.codigo, proyecto: p.nombre, cliente: p.cliente, deal: p.dealNombre, inicio: p.inicio, moneda: p.moneda,
        porcentaje: x.porcentaje / 100, monto: montos[i],
      });
    });
  }
  return filas.sort((a, b) => a.persona.localeCompare(b.persona, 'es', { sensitivity: 'base' }) || (b.inicio ?? '').localeCompare(a.inicio ?? '') || a.codigo.localeCompare(b.codigo));
}

/** Un deal tal como se ve en la lista: lo cotizado, lo repartido entre sus proyectos y lo que falta. `porcentaje` en fracción. */
export interface FilaDeal {
  nombre: string;
  cliente?: string;
  aprobado?: string;
  moneda: Moneda;
  cotizado: number;
  unidades: UnidadCotizada[];
  repartido: number;
  /** Lo que falta por asignar; 0 si ya está completo o si se pasó. */
  porAsignar: number;
  porcentaje: number;
  estado: EstadoDeal;
  proyectos: string[];
}

/** Los deals, con las mismas cuentas que las cifras de arriba (`totalesDeDeals`). */
export function filasDeDeals(resumenes: ResumenDeal[]): FilaDeal[] {
  return resumenes.map((r) => ({
    nombre: r.deal.nombre, cliente: r.deal.cliente, aprobado: r.deal.inicio, moneda: r.deal.moneda, cotizado: r.deal.cotizado, unidades: r.deal.unidades,
    repartido: r.asignado, porAsignar: r.disponible > 0 ? r.disponible : 0, porcentaje: r.porcentaje / 100, estado: estadoDeDeal(r), proyectos: r.proyectos.map((p) => p.codigo),
  }));
}

/** Un renglón por proyecto de cada deal: lo que se lleva de su Management. */
export interface FilaProyectoDeDeal { deal: string; cliente?: string; codigo: string; inicio?: string; moneda: Moneda; monto: number; estado: EstadoReparto }

export function filasDeProyectosPorDeal(resumenes: ResumenDeal[]): FilaProyectoDeDeal[] {
  return resumenes.flatMap((r) => r.proyectos.map((p) => ({
    deal: r.deal.nombre, cliente: p.cliente ?? r.deal.cliente, codigo: p.codigo, inicio: p.inicio, moneda: r.deal.moneda, monto: p.monto, estado: p.estadoReparto,
  })));
}

/** Las monedas en que alguna de estas personas lleva algo, en el orden de siempre (MXN, USD, EUR). Sin nada, pesos. */
export function monedasDePersonas(personas: AcumuladoPersona[]): Moneda[] {
  const usadas = MONEDAS.filter((m) => personas.some((a) => Math.abs(a.porMoneda[m]) > 0.004));
  return usadas.length ? usadas : ['MXN'];
}

/** Las monedas que aparecen en unos renglones, en el orden de siempre. Sin renglones, pesos. */
export function monedasDe(filas: ReadonlyArray<{ moneda: Moneda }>): Moneda[] {
  const usadas = MONEDAS.filter((m) => filas.some((f) => f.moneda === m));
  return usadas.length ? usadas : ['MXN'];
}

// ── Cómo se dice lo que se exportó ───────────────────────────────────────────
const PERIODO_LARGO: Record<Periodo, string> = { '12m': 'últimos 12 meses', '6m': 'últimos 6 meses', anio: 'este año', todo: 'todas las fechas' };

/** Los filtros puestos al exportar, ya como se ven (el cliente y la persona por su nombre, los estados por su etiqueta). */
export interface FiltrosExcel {
  periodo: Periodo;
  /** AAAA, SIN_FECHA o TODOS (manda el periodo). */
  anio: string;
  cliente?: string;
  persona?: string;
  estado?: string;
  soloSinDeal?: boolean;
  estadoDeal?: string;
  busqueda?: string;
}

/** La línea de filtros de cada hoja: «Periodo: últimos 12 meses · Cliente: Marca Ejemplo · Búsqueda: «abc»». El periodo (o el año) va siempre. */
export function textoDeFiltros(f: FiltrosExcel): string {
  const partes = [f.anio === TODOS ? `Periodo: ${PERIODO_LARGO[f.periodo]}` : f.anio === SIN_FECHA ? 'Año: sin fecha' : `Año: ${f.anio}`];
  if (f.cliente) partes.push(`Cliente: ${f.cliente}`);
  if (f.persona) partes.push(`Persona: ${f.persona}`);
  if (f.estado) partes.push(`Reparto: ${f.estado}`);
  if (f.soloSinDeal) partes.push('Solo proyectos sin deal');
  if (f.estadoDeal) partes.push(`Estado: ${f.estadoDeal}`);
  const busqueda = f.busqueda?.replace(/\s+/g, ' ').trim();
  if (busqueda) partes.push(`Búsqueda: «${busqueda}»`);
  return partes.join(' · ');
}

const NOMBRE_VISTA: Record<VistaExcel, string> = { proyectos: 'Proyectos', deals: 'Deals', personas: 'Personas' };

/** «Pagos de management - Proyectos - 2026-12-21.xlsx». `hoy` es AAAA-MM-DD. */
export const nombreDelExcel = (vista: VistaExcel, hoy: string): string => `Pagos de management - ${NOMBRE_VISTA[vista]} - ${hoy}.xlsx`;
