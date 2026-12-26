// Las formas que salen de los endpoints de «Mis pagos» y «Pagos del equipo». OJO: z.object recorta en silencio lo que no conoce, así que todo lo
// que use la pantalla tiene que estar aquí.
import { z } from 'zod';
import { ESTADOS_MODERACION, ESTADOS_PEDIDO, MONEDAS, TIPOS_PAGO } from '../../lib/cuentas/reglas';

const Moneda = z.enum(MONEDAS);
const Estado = z.enum(ESTADOS_MODERACION);

export const ModeracionSchema = z.object({
  id: z.string(),
  userId: z.string(),
  projectId: z.string().nullable(),
  codigo: z.string(),
  proyecto: z.string().optional(),
  fecha: z.string(),
  tipo: z.string(),
  cantidad: z.number(),
  precio: z.number().nullable(),
  nota: z.string().optional(),
  estado: Estado,
  eventId: z.string().optional(),
  liderId: z.string().nullable(),
  lider: z.string().optional(),
  validadaPor: z.string().optional(),
  validadaAt: z.string().optional(),
  motivo: z.string().optional(),
  persona: z.string().optional(),
  mandadaPor: z.string().optional(),
});

/** Una moderación de los proyectos que lidera quien entra, con su monto y si la puede corregir. */
export const DeMisProyectosSchema = ModeracionSchema.extend({ monto: z.number().nullable(), puedo: z.boolean() });

/** Un pago que quien lidera mandó a aprobación (sin monto hasta que lo aprueban), con cómo va. */
export const PedidoSchema = z.object({
  id: z.string(), userId: z.string(), persona: z.string().optional(), tipo: z.enum(TIPOS_PAGO), fecha: z.string(), monto: z.number().nullable(),
  estado: z.enum(ESTADOS_PEDIDO), projectId: z.string().nullable(), codigo: z.string().optional(), proyecto: z.string().optional(),
  nota: z.string().optional(), liderId: z.string().nullable(), mandadoPor: z.string().optional(), resueltoPor: z.string().optional(), puedo: z.boolean(),
});

/** Lo que espera visto bueno en la cuenta de una persona (del calendario puesto tarde, o mandado por quien lidera). */
export const EnEsperaSchema = z.object({
  id: z.string(), origen: z.enum(['moderacion', 'pago']), titulo: z.string(), codigo: z.string().optional(), fecha: z.string(),
  monto: z.number().nullable(), motivo: z.enum(['tarde', 'aprobacion']), eventId: z.string().optional(), nota: z.string().optional(),
});

export const PagoSchema = z.object({
  id: z.string(),
  userId: z.string(),
  tipo: z.enum(TIPOS_PAGO),
  fecha: z.string(),
  monto: z.number(),
  projectId: z.string().nullable(),
  codigo: z.string().optional(),
  proyecto: z.string().optional(),
  nota: z.string().optional(),
  registradoPor: z.string().optional(),
});

const MovimientoSchema = z.object({
  id: z.string(),
  fecha: z.string(),
  tipo: z.enum(['moderacion', 'management', 'pago', 'fijo', 'saldoInicial']),
  titulo: z.string(),
  detalle: z.string().optional(),
  monto: z.number(),
  lado: z.enum(['ganado', 'recibido']),
  moneda: Moneda,
  moderacion: ModeracionSchema.optional(),
  pago: PagoSchema.optional(),
});

export const ResumenSchema = z.object({
  acumulado: z.number(),
  porOrigen: z.object({ moderacion: z.number(), management: z.number(), pago: z.number() }),
  pagado: z.number(),
  saldoInicial: z.number(),
  saldo: z.number(),
  enCamino: z.number(),
  otrasMonedas: z.array(z.object({ moneda: Moneda, acumulado: z.number() })),
  trimestre: z.object({ clave: z.string(), inicio: z.string(), fin: z.string(), etiqueta: z.string(), acumulado: z.number(), pagado: z.number() }),
  fijoDelMes: z.number(),
});

export const PersonaSchema = z.object({
  id: z.string(),
  nombre: z.string(),
  email: z.string(),
  nivelId: z.string().nullable(),
  nivel: z.string().optional(),
  saldoInicial: z.number(),
  configurada: z.boolean(),
});

const FijoSchema = z.object({ monto: z.number(), desde: z.string() });
const EnCaminoSchema = z.object({
  repartoId: z.string(), codigo: z.string(), proyecto: z.string().optional(), estado: z.string().optional(), porcentaje: z.number(), monto: z.number(), moneda: Moneda,
});

export const ProximaSchema = z.object({
  eventId: z.string(), codigo: z.string(), proyecto: z.string().optional(), nombre: z.string().optional(), inicio: z.string(),
  tipo: z.string().optional(), monto: z.number().optional(),
});

export const CuentaSchema = z.object({
  persona: PersonaSchema,
  tarifa: z.record(z.string(), z.number()),
  fijos: z.array(FijoSchema),
  cuenta: ResumenSchema.extend({ movimientos: z.array(MovimientoSchema) }),
  enCamino: z.array(EnCaminoSchema),
  /** Lo que espera visto bueno de Ricardo, Luis o Sergio. */
  enEspera: z.array(EnEsperaSchema),
  /** Las próximas sesiones del calendario que va a moderar. */
  proximas: z.array(ProximaSchema).optional(),
});

/** Una sesión del calendario que necesita algo (para quien lidera). */
export const SesionPendienteSchema = z.object({
  eventId: z.string(), codigo: z.string(), proyecto: z.string().optional(), nombre: z.string().optional(), inicio: z.string(), limite: z.string(),
  dinamica: z.string().optional(), moderador: z.string().optional(), motivo: z.enum(['sin-moderador', 'sin-tipo', 'sin-precio', 'tarde']),
  monto: z.number().optional(), moderacionId: z.string().optional(),
});
/** Algo que espera visto bueno de Ricardo, Luis o Sergio: del calendario puesto tarde, o mandado por quien lidera (moderación o pago). */
export const PorAprobarSchema = z.object({
  id: z.string(), origen: z.enum(['moderacion', 'pago']), motivo: z.enum(['tarde', 'aprobacion']), userId: z.string(), persona: z.string(),
  codigo: z.string().optional(), proyecto: z.string().optional(), titulo: z.string(), tipo: z.string(), cantidad: z.number(),
  precio: z.number().nullable(), monto: z.number().nullable(), fijo: z.boolean(), fecha: z.string(), nota: z.string().optional(),
  mandadoPor: z.string().optional(), nombre: z.string().optional(), inicio: z.string().optional(), limite: z.string().optional(),
  puestoAt: z.string().optional(),
});

const PersonaCierreSchema = z.object({
  userId: z.string().nullable(), nombre: z.string(), porcentaje: z.number(), monto: z.number(), cuenta: z.boolean(), motivo: z.string().optional(),
});

export const EquipoSchema = z.object({
  filas: z.array(z.object({ persona: PersonaSchema, fijoActual: z.number(), fijos: z.array(FijoSchema), cuenta: ResumenSchema })),
  usuarios: z.array(z.object({ id: z.string(), nombre: z.string(), email: z.string() })),
  pagos: z.array(PagoSchema.extend({ persona: z.string() })),
  proyectos: z.array(z.object({
    id: z.string(), codigo: z.string(), nombre: z.string().optional(), estado: z.string().optional(), liderId: z.string().nullable(), lider: z.string().optional(),
  })),
  niveles: z.array(z.object({ id: z.string(), nombre: z.string(), orden: z.number(), precios: z.record(z.string(), z.number()), personas: z.number() })),
  porCerrar: z.array(z.object({
    repartoId: z.string(), codigo: z.string(), nombre: z.string().optional(), estado: z.string().optional(), moneda: Moneda, presupuesto: z.number(),
    personas: z.array(PersonaCierreSchema),
  })),
  cerrados: z.array(z.object({
    repartoId: z.string(), codigo: z.string(), nombre: z.string().optional(), cerradoAt: z.string(), cerradoPor: z.string().optional(), cuenta: z.boolean(),
    moneda: Moneda.optional(), personas: z.array(PersonaCierreSchema),
  })),
});
