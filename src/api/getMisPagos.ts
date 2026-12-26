import { z } from 'zod';
import { createEndpoint, ZiteError } from '../../server/compat';
import { ADMIN_CUENTAS, INICIO_CUENTAS, TIPOS, TIPOS_PAGO } from '../lib/cuentas/reglas';
import {
  cuentaDe, equipoParaRegistrar, hayTablasCuentas, hoyEnMexico, moderacionesDeMisProyectos, personasParaVerComo, proyectosParaRegistrar, quienEs,
  sesionesDelCalendario,
} from '../serverUtils/cuentas/servicio';
import { CuentaSchema, DeMisProyectosSchema } from '../serverUtils/cuentas/esquemas';

/**
 * «Mis pagos» (dic 2026): la cuenta de pagos adicionales de quien entra (moderaciones, management y pagos directos) y, si lidera proyectos, lo
 * que necesita para registrar las moderaciones de su equipo. Ricardo, Luis y Sergio pueden pedir la de otra persona con `userId` y la ven como
 * la ve ella («Ver como»: también lo que esa persona podría registrar); para eso reciben `personas`. Ver docs/mis-pagos.md.
 */
export default createEndpoint({
  authenticated: true,
  description: 'Mis pagos: la cuenta de pagos adicionales de una persona y las moderaciones de los proyectos que lidera',
  inputSchema: z.object({ userId: z.string().uuid().optional() }),
  outputSchema: z.object({
    sinTablas: z.boolean(),
    hoy: z.string(),
    inicio: z.string(),
    esAdmin: z.boolean(),
    esYo: z.boolean(),
    cuenta: CuentaSchema.nullable(),
    /** Para registrar moderaciones: los proyectos que lidera (todos, si es Ricardo, Luis o Sergio), a quién y lo ya registrado. */
    registro: z.object({
      proyectos: z.array(z.object({
        id: z.string(), codigo: z.string(), nombre: z.string().optional(), estado: z.string().optional(), liderId: z.string().nullable(), lider: z.string().optional(),
      })),
      equipo: z.array(z.object({ id: z.string(), nombre: z.string(), nivel: z.string().optional(), tarifa: z.record(z.string(), z.number()) })),
      recientes: z.array(DeMisProyectosSchema),
      sesiones: z.array(z.object({ codigo: z.string(), fecha: z.string(), cuantas: z.number() })),
    }),
    tipos: z.array(z.string()),
    tiposPago: z.array(z.string()),
    personas: z.array(z.object({ id: z.string(), nombre: z.string(), configurada: z.boolean() })),
  }),
  execute: async ({ input, context }) => {
    const yo = quienEs(context);
    const userId = input.userId ?? yo.id;
    const esYo = userId === yo.id;
    if (!esYo && !yo.esAdmin) throw new ZiteError({ code: 'FORBIDDEN', message: 'Solo puedes ver tu propia cuenta.' });
    const base = { hoy: hoyEnMexico(), inicio: INICIO_CUENTAS, esAdmin: yo.esAdmin, esYo, tipos: [...TIPOS], tiposPago: [...TIPOS_PAGO] };
    const sinRegistro = { proyectos: [], equipo: [], recientes: [], sesiones: [] };
    if (!(await hayTablasCuentas())) return { ...base, sinTablas: true, cuenta: null, registro: sinRegistro, personas: [] };
    const personas = yo.esAdmin ? await personasParaVerComo() : [];
    // «Ver como»: lo que esa persona vería, con sus propios permisos para registrar (sin el candado de «todavía no está abierto»).
    const mirada = esYo ? yo : { id: userId, esAdmin: ADMIN_CUENTAS.includes(personas.find((p) => p.id === userId)?.email ?? '') };
    const [cuenta, proyectos] = await Promise.all([cuentaDe(userId), proyectosParaRegistrar(mirada)]);
    // Quien no lidera ningún proyecto no registra: no hace falta traer lo demás.
    const registro = proyectos.length === 0 ? sinRegistro : await (async () => {
      const [equipo, recientes, sesiones] = await Promise.all([equipoParaRegistrar(), moderacionesDeMisProyectos(mirada), sesionesDelCalendario()]);
      return { proyectos, equipo, recientes, sesiones };
    })();
    return { ...base, sinTablas: false, cuenta, registro, personas: personas.map(({ id, nombre, configurada }) => ({ id, nombre, configurada })) };
  },
});
