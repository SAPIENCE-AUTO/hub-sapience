// Las formas que salen de los endpoints de «Mis pagos» y «Pagos del equipo». OJO: z.object recorta en silencio lo que no conoce, así que todo lo
// que use la pantalla tiene que estar aquí.
import { z } from 'zod';
import { ESTADOS_MODERACION, MONEDAS } from '../../lib/cuentas/reglas';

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
  liderId: z.string().nullable(),
  lider: z.string().optional(),
  validadaPor: z.string().optional(),
  validadaAt: z.string().optional(),
  motivo: z.string().optional(),
  persona: z.string().optional(),
});

export const PorValidarSchema = ModeracionSchema.extend({ monto: z.number().nullable(), precioVigente: z.number().nullable(), puedo: z.boolean() });

const MovimientoSchema = z.object({
  id: z.string(),
  fecha: z.string(),
  tipo: z.enum(['moderacion', 'management', 'fijo', 'saldoInicial']),
  titulo: z.string(),
  detalle: z.string().optional(),
  monto: z.number().nullable(),
  lado: z.enum(['ganado', 'recibido']),
  moneda: Moneda,
  estado: Estado.optional(),
  moderacion: ModeracionSchema.optional(),
});

export const ResumenSchema = z.object({
  acumulado: z.number(),
  pagado: z.number(),
  saldoInicial: z.number(),
  saldo: z.number(),
  porValidar: z.object({ cuantas: z.number(), monto: z.number(), sinPrecio: z.number() }),
  rechazadas: z.number(),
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
  recibeManagement: z.boolean(),
  saldoInicial: z.number(),
  configurada: z.boolean(),
});

const FijoSchema = z.object({ monto: z.number(), desde: z.string() });
const EnCaminoSchema = z.object({
  repartoId: z.string(), codigo: z.string(), proyecto: z.string().optional(), estado: z.string().optional(), porcentaje: z.number(), monto: z.number(), moneda: Moneda,
});

export const CuentaSchema = z.object({
  persona: PersonaSchema,
  tarifa: z.record(z.string(), z.number()),
  fijos: z.array(FijoSchema),
  cuenta: ResumenSchema.extend({ movimientos: z.array(MovimientoSchema) }),
  enCamino: z.array(EnCaminoSchema),
});

const PersonaCierreSchema = z.object({
  userId: z.string().nullable(), nombre: z.string(), porcentaje: z.number(), monto: z.number(), cuenta: z.boolean(), motivo: z.string().optional(),
});

export const EquipoSchema = z.object({
  filas: z.array(z.object({ persona: PersonaSchema, fijoActual: z.number(), fijos: z.array(FijoSchema), cuenta: ResumenSchema })),
  usuarios: z.array(z.object({ id: z.string(), nombre: z.string(), email: z.string() })),
  porValidar: z.array(PorValidarSchema),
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
