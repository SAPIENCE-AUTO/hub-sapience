import { z } from 'zod';
import { createEndpoint, ZiteError } from '../../server/compat';
import { ADMIN_CUENTAS, INICIO_CUENTAS, TIPOS } from '../lib/cuentas/reglas';
import {
  cuentaDe, hayTablasCuentas, hoyEnMexico, personasParaVerComo, porValidarDe, proyectosParaRegistrar, quienEs, sesionesDelCalendario,
} from '../serverUtils/cuentas/servicio';
import { CuentaSchema, PorValidarSchema } from '../serverUtils/cuentas/esquemas';

/**
 * «Mis pagos» (dic 2026): el estado de cuenta de moderaciones y management de quien entra, lo que le toca validar como líder de proyecto, y lo
 * que necesita para registrar una moderación. Ricardo, Luis y Sergio pueden pedir la de otra persona con `userId` y la ven como la ve ella
 * («Ver como»: también lo que a esa persona le toca validar); para eso reciben `personas`. Ver docs/mis-pagos.md.
 */
export default createEndpoint({
  authenticated: true,
  description: 'Mis pagos: el estado de cuenta de moderaciones y management de una persona y lo que le toca validar',
  inputSchema: z.object({ userId: z.string().uuid().optional() }),
  outputSchema: z.object({
    sinTablas: z.boolean(),
    hoy: z.string(),
    inicio: z.string(),
    esAdmin: z.boolean(),
    esYo: z.boolean(),
    cuenta: CuentaSchema.nullable(),
    porValidar: z.array(PorValidarSchema),
    proyectos: z.array(z.object({
      id: z.string(), codigo: z.string(), nombre: z.string().optional(), estado: z.string().optional(), liderId: z.string().nullable(), lider: z.string().optional(),
    })),
    sesiones: z.array(z.object({ codigo: z.string(), fecha: z.string(), cuantas: z.number() })),
    tipos: z.array(z.string()),
    personas: z.array(z.object({ id: z.string(), nombre: z.string(), configurada: z.boolean() })),
  }),
  execute: async ({ input, context }) => {
    const yo = quienEs(context);
    const userId = input.userId ?? yo.id;
    const esYo = userId === yo.id;
    if (!esYo && !yo.esAdmin) throw new ZiteError({ code: 'FORBIDDEN', message: 'Solo puedes ver tu propia cuenta.' });
    const base = { hoy: hoyEnMexico(), inicio: INICIO_CUENTAS, esAdmin: yo.esAdmin, esYo, tipos: [...TIPOS] };
    if (!(await hayTablasCuentas())) return { ...base, sinTablas: true, cuenta: null, porValidar: [], proyectos: [], sesiones: [], personas: [] };
    const personas = yo.esAdmin ? await personasParaVerComo() : [];
    // «Ver como»: lo que esa persona vería, con sus propios permisos para validar (sin el candado de «todavía no está abierto»).
    const mirada = esYo ? yo : { id: userId, esAdmin: ADMIN_CUENTAS.includes(personas.find((p) => p.id === userId)?.email ?? '') };
    const [cuenta, porValidar, proyectos, sesiones] = await Promise.all([
      cuentaDe(userId),
      porValidarDe(mirada),
      esYo ? proyectosParaRegistrar() : Promise.resolve([]),
      esYo ? sesionesDelCalendario() : Promise.resolve([]),
    ]);
    return {
      ...base, sinTablas: false, cuenta, porValidar: porValidar.filter((m) => m.puedo), proyectos, sesiones,
      personas: personas.map(({ id, nombre, configurada }) => ({ id, nombre, configurada })),
    };
  },
});
