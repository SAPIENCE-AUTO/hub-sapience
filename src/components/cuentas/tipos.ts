// Lo que llega de los endpoints de «Mis pagos» y «Pagos del equipo», tal como lo usa la pantalla (ver src/serverUtils/cuentas/esquemas.ts).
import type { EstadoModeracion, Moneda, ModeracionCuenta, Movimiento, PagoCuenta, ResumenCuenta, Tarifa } from '@/lib/cuentas/reglas';
import type { MotivoPendiente } from '@/lib/cuentas/calendario';

export interface PersonaCuenta {
  id: string;
  nombre: string;
  email: string;
  nivelId: string | null;
  nivel?: string;
  saldoInicial: number;
  configurada: boolean;
}
export interface Fijo { monto: number; desde: string }
export interface EnCamino { repartoId: string; codigo: string; proyecto?: string; estado?: string; porcentaje: number; monto: number; moneda: Moneda }
export interface CuentaDePersona {
  persona: PersonaCuenta;
  tarifa: Tarifa;
  fijos: Fijo[];
  cuenta: ResumenCuenta & { movimientos: Movimiento[] };
  enCamino: EnCamino[];
  /** Del calendario, con el moderador puesto tarde: esperan visto bueno. */
  enEspera: ModeracionCuenta[];
  /** Las próximas sesiones del calendario que va a moderar. */
  proximas?: ProximaSesion[];
}
export interface ProximaSesion { eventId: string; codigo: string; proyecto?: string; nombre?: string; inicio: string; tipo?: string; monto?: number }
/** Una sesión del calendario que necesita algo, para quien lidera. */
export interface SesionPendiente {
  eventId: string; codigo: string; proyecto?: string; nombre?: string; inicio: string; limite: string; dinamica?: string; moderador?: string;
  motivo: MotivoPendiente; monto?: number; moderacionId?: string;
}
/** Del calendario, con el moderador puesto tarde: Ricardo, Luis o Sergio la aprueban o no. */
export interface PorAprobar {
  id: string; userId: string; persona: string; codigo: string; proyecto?: string; nombre?: string; tipo: string; monto: number;
  inicio: string; limite: string; puestoAt?: string;
}
/** Una moderación de los proyectos que lidera quien entra: `puedo` dice si la puede corregir o borrar. */
export interface DeMisProyectos extends ModeracionCuenta { persona?: string; monto: number | null; puedo: boolean }
export interface QuienModera { id: string; nombre: string; nivel?: string; tarifa: Tarifa }
export interface ProyectoParaRegistrar { id: string; codigo: string; nombre?: string; estado?: string; liderId: string | null; lider?: string }
export interface SesionesDelDia { codigo: string; fecha: string; cuantas: number }

export interface MisPagos {
  sinTablas: boolean;
  hoy: string;
  inicio: string;
  esAdmin: boolean;
  esYo: boolean;
  cuenta: CuentaDePersona | null;
  /** Para registrar moderaciones. Vacío si no lidera ningún proyecto. */
  registro: { proyectos: ProyectoParaRegistrar[]; equipo: QuienModera[]; recientes: DeMisProyectos[]; sesiones: SesionesDelDia[]; pendientes: SesionPendiente[] };
  /** El plazo para poner al moderador en el calendario: el de hoy y sus etapas. */
  plazo: { hoy: string; etapas: { desde: string; texto: string }[] };
  tipos: string[];
  tiposPago: string[];
  /** Solo para Ricardo, Luis y Sergio: a quién pueden mirar con «Ver como». */
  personas: { id: string; nombre: string; configurada: boolean }[];
}

export interface PersonaDelCierre { userId: string | null; nombre: string; porcentaje: number; monto: number; cuenta: boolean; motivo?: string }
export interface FilaEquipo { persona: PersonaCuenta; fijoActual: number; fijos: Fijo[]; cuenta: Omit<ResumenCuenta, 'movimientos'> }
export interface Nivel { id: string; nombre: string; orden: number; precios: Tarifa; personas: number }
export interface ManagementPorCerrar {
  repartoId: string; codigo: string; nombre?: string; estado?: string; moneda: Moneda; presupuesto: number; personas: PersonaDelCierre[];
}
export interface ManagementCerrado {
  repartoId: string; codigo: string; nombre?: string; cerradoAt: string; cerradoPor?: string; cuenta: boolean; moneda?: Moneda; personas: PersonaDelCierre[];
}
export interface PagosEquipo {
  sinTablas: boolean;
  hoy: string;
  inicio: string;
  tipos: string[];
  tiposPago: string[];
  yoId: string;
  filas?: FilaEquipo[];
  usuarios?: { id: string; nombre: string; email: string }[];
  pagos?: (PagoCuenta & { persona: string })[];
  proyectos?: ProyectoParaRegistrar[];
  niveles?: Nivel[];
  porCerrar?: ManagementPorCerrar[];
  cerrados?: ManagementCerrado[];
  porAprobar?: PorAprobar[];
}

export type { EstadoModeracion, Moneda, ModeracionCuenta, Movimiento, PagoCuenta };
