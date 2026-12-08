// Carga única del histórico de pagos de management (2024 y 2025, de los Excel de Monday) al módulo «Pagos de management». Recibe, por proyecto del Hub, cuánto fue
// el presupuesto y cuánto se le pagó a cada persona (montos en pesos, sin IVA), y deja un reparto por proyecto: el rubro Management con el monto a mano (para que
// el histórico no cambie si cambia el deal) y cada persona con su porcentaje. Los montos que muestra el Hub salen del porcentaje, así que aquí se comprueba que
// vuelvan a dar EXACTAMENTE los del Excel (al centavo) antes de guardar nada.
//
// Tres pasos separados: `planearCarga` (solo lee: resuelve proyectos y personas y dice qué se cargaría, qué se salta y qué está mal), `aplicarCarga` (guarda con el
// mismo `guardarReparto` de la pantalla; nunca pisa un reparto que ya exista) y `verificarCarga` (vuelve a leer la base y compara con el plan). El que corre todo es
// server/scripts/cargar-historico-management.ts; sin `--aplicar` no escribe nada.
import { pool } from '../../../server/compat';
import { MAX_PERSONAS, estadoReparto, montosDe, normalizarNombre, porcentajeDeMonto, redondear, sumaPorcentajes, type EstadoReparto } from '../../lib/pagosManagement/reparto';
import { faltaLaTabla, guardarReparto, MENSAJE_SIN_TABLAS, type BaseDeDatos, type Consulta } from './servicio';

/** Cuánto se le pagó a una persona de un proyecto (en pesos, sin IVA). `externo`: no es usuario del Hub, se guarda por nombre. */
export interface PersonaHistorica { nombre: string; externo: boolean; monto: number }
/** Un proyecto del Hub con su presupuesto y sus pagos. Si dos proyectos del Excel son uno solo en el Hub, aquí ya vienen juntos (presupuestos y montos sumados). */
export interface RepartoHistorico {
  /** El código del proyecto en el Hub (`projects.project_code`; sin importar mayúsculas, acentos ni espacios de más). */
  proyectoHub: string;
  /** De qué proyectos del Excel sale (solo para mostrarlo): «2025 ESFÉRICO». */
  origen: string[];
  presupuesto: number;
  /** Puede venir vacío: un presupuesto del que no se sabe a quién se le pagó queda «sin repartir». */
  personas: PersonaHistorica[];
}
export interface ArchivoHistorico { repartos: RepartoHistorico[] }

export interface PersonaPlaneada {
  nombre: string;
  externo: boolean;
  userId: string | null;
  porcentaje: number;
  /** Lo que dice el Excel. */
  montoExcel: number;
  /** Lo que mostrará el Hub con ese porcentaje. */
  montoHub: number;
}
export type AccionCarga = 'cargar' | 'saltar' | 'error';
export interface RepartoPlaneado {
  proyectoHub: string;
  origen: string[];
  projectId: string | null;
  cliente?: string;
  /** Inicio del proyecto en el Hub (AAAA-MM-DD): con él se ubica en el periodo de la pantalla. */
  inicio?: string;
  presupuesto: number;
  personas: PersonaPlaneada[];
  sumaPorcentaje: number;
  estado: EstadoReparto;
  accion: AccionCarga;
  /** Por qué se salta o por qué está mal. */
  motivo?: string;
}

/** Lo que se tolera de diferencia entre el monto del Excel y el que calcula el Hub: un centavo. */
const TOLERANCIA_CENTAVO = 0.0101;

/** Cómo se anota en la base quién hizo la carga (`actualizado_por`). */
export const QUIEN_HISTORICO = 'Carga del histórico 2024 y 2025 (Excel de Monday)';

const nombreCompleto = (u: { first_name?: string | null; last_name?: string | null }) => [u.first_name, u.last_name].filter(Boolean).join(' ').trim();
const fechaCorta = (v: unknown): string | undefined => (v == null ? undefined : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

/** Mira todos los repartos del archivo contra la base y dice qué pasaría. No escribe nada. */
export async function planearCarga(archivo: ArchivoHistorico, db: Consulta = pool): Promise<RepartoPlaneado[]> {
  let existentes: Set<string>;
  try {
    existentes = new Set((await db.query(`select project_id::text as project_id from pagos_management_proyectos where project_id is not null`)).rows.map((r) => r.project_id as string));
  } catch (e) {
    if (faltaLaTabla(e)) throw new Error(MENSAJE_SIN_TABLAS);
    throw e;
  }
  const usuarios = new Map<string, string[]>();
  for (const u of (await db.query(`select id::text as id, first_name, last_name from users`)).rows) {
    const clave = normalizarNombre(nombreCompleto(u));
    if (clave) usuarios.set(clave, [...(usuarios.get(clave) ?? []), u.id as string]);
  }
  const proyectos = new Map<string, Array<{ id: string; cliente?: string; inicio?: string }>>();
  for (const p of (await db.query(`select id::text as id, project_code, client, start_date from projects`)).rows) {
    const clave = normalizarNombre(p.project_code ?? '');
    if (clave) proyectos.set(clave, [...(proyectos.get(clave) ?? []), { id: p.id as string, cliente: p.client ?? undefined, inicio: fechaCorta(p.start_date) }]);
  }

  const vistos = new Set<string>();
  return archivo.repartos.map((r): RepartoPlaneado => {
    const base: RepartoPlaneado = {
      proyectoHub: r.proyectoHub, origen: r.origen, projectId: null, presupuesto: r.presupuesto, personas: [], sumaPorcentaje: 0, estado: 'sinRepartir', accion: 'error',
    };
    const falla = (motivo: string): RepartoPlaneado => ({ ...base, motivo });

    const claveProyecto = normalizarNombre(r.proyectoHub);
    if (!claveProyecto) return falla('Falta el proyecto del Hub.');
    if (vistos.has(claveProyecto)) return falla('El proyecto aparece dos veces en el archivo (hay que juntarlo en un solo renglón).');
    vistos.add(claveProyecto);
    const candidatos = proyectos.get(claveProyecto) ?? [];
    if (candidatos.length === 0) return falla('No hay un proyecto con ese nombre en el Hub.');
    if (candidatos.length > 1) return falla('Hay más de un proyecto con ese nombre en el Hub.');
    const proyecto = candidatos[0];
    Object.assign(base, { projectId: proyecto.id, cliente: proyecto.cliente, inicio: proyecto.inicio });

    if (!(r.presupuesto > 0) || !Number.isFinite(r.presupuesto)) return falla('El presupuesto tiene que ser mayor a cero.');
    if (r.personas.length > MAX_PERSONAS) return falla(`Un reparto no puede tener más de ${MAX_PERSONAS} personas.`);

    const personas: PersonaPlaneada[] = [];
    const nombresVistos = new Set<string>();
    for (const p of r.personas) {
      const nombre = p.nombre.trim();
      if (!nombre) return falla('Hay una persona sin nombre.');
      if (!(p.monto > 0) || !Number.isFinite(p.monto)) return falla(`El monto de ${nombre} tiene que ser mayor a cero.`);
      const clave = normalizarNombre(nombre);
      if (nombresVistos.has(clave)) return falla(`${nombre} aparece dos veces (hay que sumar sus montos en un solo renglón).`);
      nombresVistos.add(clave);
      let userId: string | null = null;
      if (!p.externo) {
        const ids = usuarios.get(clave) ?? [];
        if (ids.length === 0) return falla(`${nombre} no es usuario del Hub.`);
        if (ids.length > 1) return falla(`Hay más de un usuario del Hub que se llama ${nombre}.`);
        userId = ids[0];
      }
      personas.push({ nombre, externo: p.externo, userId, porcentaje: porcentajeDeMonto(r.presupuesto, p.monto), montoExcel: redondear(p.monto), montoHub: 0 });
    }
    const montos = montosDe(r.presupuesto, personas);
    personas.forEach((p, i) => { p.montoHub = montos[i]; });
    const desviada = personas.find((p) => Math.abs(p.montoHub - p.montoExcel) > TOLERANCIA_CENTAVO);
    const suma = sumaPorcentajes(personas);
    const planeado: RepartoPlaneado = { ...base, personas, sumaPorcentaje: suma, estado: estadoReparto(personas) };
    if (desviada) return { ...planeado, motivo: `Con ese porcentaje el Hub mostraría ${desviada.montoHub} para ${desviada.nombre} y el Excel dice ${desviada.montoExcel}.` };
    if (existentes.has(proyecto.id)) return { ...planeado, accion: 'saltar', motivo: 'El proyecto ya tiene un reparto: no se toca.' };
    return { ...planeado, accion: 'cargar' };
  });
}

/**
 * Guarda los repartos del plan que se pueden cargar, de uno en uno y con el mismo `guardarReparto` de la pantalla (un reparto por proyecto: Management con el monto
 * a mano en pesos y cada persona con su porcentaje). Un proyecto que ya tenga reparto nunca se pisa, aunque haya aparecido después de planear. Si algo falla se
 * detiene y dice cuántos ya quedaron guardados (volver a correrlo continúa con los que faltan, porque los ya cargados se saltan).
 */
export async function aplicarCarga(plan: RepartoPlaneado[], quien: string = QUIEN_HISTORICO, db: BaseDeDatos = pool): Promise<{ cargados: number; saltados: number }> {
  const malos = plan.filter((p) => p.accion === 'error');
  if (malos.length) throw new Error(`El plan trae ${malos.length} proyecto(s) con problemas (${malos.slice(0, 3).map((m) => m.proyectoHub).join(', ')}…): no se carga nada.`);
  let cargados = 0;
  let saltados = 0;
  for (const p of plan) {
    if (p.accion !== 'cargar' || !p.projectId) { saltados++; continue; }
    const ya = (await db.query(`select 1 from pagos_management_proyectos where project_id = $1`, [p.projectId])).rows.length > 0;
    if (ya) { saltados++; continue; }
    try {
      await guardarReparto(
        {
          projectId: p.projectId,
          rubros: [{ rubro: 'Management', monto: p.presupuesto }],
          moneda: 'MXN',
          personas: p.personas.map((x) => ({ userId: x.userId, nombre: x.nombre, externo: x.externo, porcentaje: x.porcentaje })),
        },
        quien,
        db,
      );
      cargados++;
    } catch (e) {
      throw new Error(`Se detuvo en «${p.proyectoHub}» (ya se habían guardado ${cargados}): ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { cargados, saltados };
}

/** Vuelve a leer la base y compara con el plan: presupuesto, personas, porcentajes y montos. Devuelve lo que no coincide (vacío = todo bien). */
export async function verificarCarga(plan: RepartoPlaneado[], db: Consulta = pool): Promise<string[]> {
  const diferencias: string[] = [];
  for (const p of plan.filter((x) => x.accion === 'cargar' && x.projectId)) {
    const reparto = (await db.query(`select id::text as id, moneda from pagos_management_proyectos where project_id = $1`, [p.projectId])).rows[0];
    if (!reparto) { diferencias.push(`${p.proyectoHub}: no quedó guardado.`); continue; }
    if (reparto.moneda !== 'MXN') diferencias.push(`${p.proyectoHub}: la moneda quedó ${reparto.moneda ?? 'sin moneda'}.`);
    const rubros = (await db.query(`select rubro, monto from pagos_management_rubros where reparto_id = $1`, [reparto.id])).rows;
    if (rubros.length !== 1 || rubros[0].rubro !== 'Management' || Math.abs(Number(rubros[0].monto) - p.presupuesto) > 0.004) {
      diferencias.push(`${p.proyectoHub}: el presupuesto guardado no es Management ${p.presupuesto}.`);
    }
    const guardadas = (await db.query(`select user_id::text as user_id, nombre, externo, porcentaje from pagos_management_personas where reparto_id = $1 order by orden`, [reparto.id])).rows;
    if (guardadas.length !== p.personas.length) { diferencias.push(`${p.proyectoHub}: quedaron ${guardadas.length} personas y el plan dice ${p.personas.length}.`); continue; }
    const montos = montosDe(p.presupuesto, guardadas.map((g) => ({ porcentaje: Number(g.porcentaje) })));
    guardadas.forEach((g, i) => {
      const esperada = p.personas[i];
      if (normalizarNombre(g.nombre) !== normalizarNombre(esperada.nombre) || Boolean(g.externo) !== esperada.externo || (g.user_id ?? null) !== esperada.userId) {
        diferencias.push(`${p.proyectoHub}: la persona ${i + 1} no es la del plan (${esperada.nombre}).`);
      } else if (Math.abs(montos[i] - esperada.montoExcel) > TOLERANCIA_CENTAVO) {
        diferencias.push(`${p.proyectoHub}: ${esperada.nombre} quedó con ${montos[i]} y el Excel dice ${esperada.montoExcel}.`);
      }
    });
  }
  return diferencias;
}
