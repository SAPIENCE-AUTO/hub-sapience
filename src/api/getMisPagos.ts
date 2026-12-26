import { z } from 'zod';
import { createEndpoint, ZiteError } from '../../server/compat';
import { ADMIN_CUENTAS, REGISTRO_DESDE, TIPOS, TIPOS_PAGO } from '../lib/cuentas/reglas';
import {
  cuentaDe, equipoParaRegistrar, hayTablasCuentas, hoyEnMexico, moderacionesDeMisProyectos, pedidosDeMisProyectos, personasParaVerComo,
  proyectosParaRegistrar, quienEs, sesionesDelCalendario,
} from '../serverUtils/cuentas/servicio';
import { CuentaSchema, DeMisProyectosSchema, PedidoSchema, SesionPendienteSchema } from '../serverUtils/cuentas/esquemas';
import { pendientesDelCalendario, proximasDe, sincronizarSinTronar } from '../serverUtils/cuentas/calendario';
import { PLAZOS, TEXTO_PLAZO, reglaDelDia } from '../lib/cuentas/calendario';

/**
 * «Mis pagos» (dic 2026): la cuenta de pagos adicionales de quien entra (moderaciones, management y pagos directos) y, si lidera proyectos, lo
 * que necesita para registrar las moderaciones de su equipo. Ricardo, Luis y Sergio pueden pedir la de otra persona con `userId` y la ven como
 * la ve ella («Ver como»: también lo que esa persona podría registrar); para eso reciben `personas`. Antes de leer, pone al día las moderaciones
 * que salen de las sesiones del calendario (src/serverUtils/cuentas/calendario.ts). Ver docs/mis-pagos.md.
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
      /** Las sesiones del calendario de sus proyectos que necesitan algo (moderador, dinámica, precio o visto bueno). */
      pendientes: z.array(SesionPendienteSchema),
      /** Los pagos que mandó a aprobación (Producción, Extra, Bono, Otro), con cómo van. */
      pedidos: z.array(PedidoSchema),
    }),
    /** El plazo para poner al moderador: el de hoy y las etapas (se aprieta poco a poco). */
    plazo: z.object({ hoy: z.string(), etapas: z.array(z.object({ desde: z.string(), texto: z.string() })) }),
    tipos: z.array(z.string()),
    tiposPago: z.array(z.string()),
    personas: z.array(z.object({ id: z.string(), nombre: z.string(), configurada: z.boolean() })),
  }),
  execute: async ({ input, context }) => {
    const yo = quienEs(context);
    const userId = input.userId ?? yo.id;
    const esYo = userId === yo.id;
    if (!esYo && !yo.esAdmin) throw new ZiteError({ code: 'FORBIDDEN', message: 'Solo puedes ver tu propia cuenta.' });
    const hoy = hoyEnMexico();
    const plazo = { hoy: TEXTO_PLAZO[reglaDelDia(hoy < REGISTRO_DESDE ? REGISTRO_DESDE : hoy)], etapas: PLAZOS.map((p) => ({ desde: p.desde, texto: TEXTO_PLAZO[p.regla] })) };
    const base = { hoy, inicio: REGISTRO_DESDE, esAdmin: yo.esAdmin, esYo, tipos: [...TIPOS], tiposPago: [...TIPOS_PAGO], plazo };
    const sinRegistro = { proyectos: [], equipo: [], recientes: [], sesiones: [], pendientes: [], pedidos: [] };
    if (!(await hayTablasCuentas())) return { ...base, sinTablas: true, cuenta: null, registro: sinRegistro, personas: [] };
    const personas = yo.esAdmin ? await personasParaVerComo() : [];
    // «Ver como»: lo que esa persona vería, con sus propios permisos para registrar (sin el candado de «todavía no está abierto»).
    const mirada = esYo ? yo : { id: userId, esAdmin: ADMIN_CUENTAS.includes(personas.find((p) => p.id === userId)?.email ?? '') };
    await sincronizarSinTronar();
    const [laCuenta, proximas, proyectos] = await Promise.all([cuentaDe(userId), proximasDe(userId), proyectosParaRegistrar(mirada)]);
    const cuenta = { ...laCuenta, proximas };
    // Quien no lidera ningún proyecto no registra: no hace falta traer lo demás.
    const registro = proyectos.length === 0 ? sinRegistro : await (async () => {
      const [equipo, recientes, sesiones, pendientes, pedidos] = await Promise.all([
        equipoParaRegistrar(), moderacionesDeMisProyectos(mirada), sesionesDelCalendario(), pendientesDelCalendario(mirada), pedidosDeMisProyectos(mirada),
      ]);
      return { proyectos, equipo, recientes, sesiones, pendientes, pedidos };
    })();
    return { ...base, sinTablas: false, cuenta, registro, personas: personas.map(({ id, nombre, configurada }) => ({ id, nombre, configurada })) };
  },
});
