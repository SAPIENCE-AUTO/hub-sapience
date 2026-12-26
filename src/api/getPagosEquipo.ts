import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { INICIO_CUENTAS, REGISTRO_DESDE, TIPOS, TIPOS_PAGO } from '../lib/cuentas/reglas';
import { EquipoSchema, PorAprobarSchema } from '../serverUtils/cuentas/esquemas';
import { sincronizarSinTronar } from '../serverUtils/cuentas/calendario';
import { porAprobar as leerPorAprobar } from '../serverUtils/cuentas/aprobaciones';
import {
  equipo, exigirAdminCuentas, hayTablasCuentas, hoyEnMexico, leerNiveles, managementParaCerrar, pagosRecientes, proyectosParaRegistrar, quienEs,
} from '../serverUtils/cuentas/servicio';

/**
 * «Pagos del equipo» (dic 2026), solo Ricardo, Luis y Sergio: la cuenta de pagos adicionales de cada persona del equipo, los pagos directos
 * (Producción, Bono, Extra, Otro), el management por cerrar, el tarifario por nivel y «Por aprobar»: las moderaciones del calendario con el
 * moderador puesto tarde y lo que mandan quienes lideran (moderaciones a mano y pagos sin monto). Ver docs/mis-pagos.md.
 */
export default createEndpoint({
  authenticated: true,
  description: 'Pagos del equipo: cuentas de todos, pagos directos, management por cerrar y tarifas',
  inputSchema: z.object({}),
  outputSchema: z.object({
    sinTablas: z.boolean(), hoy: z.string(), inicio: z.string(), registroDesde: z.string(), tipos: z.array(z.string()), tiposPago: z.array(z.string()), yoId: z.string(),
    porAprobar: z.array(PorAprobarSchema).optional(),
  }).merge(EquipoSchema.partial()),
  execute: async ({ context }) => {
    exigirAdminCuentas(context);
    const yo = quienEs(context);
    const base = { hoy: hoyEnMexico(), inicio: INICIO_CUENTAS, registroDesde: REGISTRO_DESDE, tipos: [...TIPOS], tiposPago: [...TIPOS_PAGO], yoId: yo.id };
    if (!(await hayTablasCuentas())) return { ...base, sinTablas: true };
    await sincronizarSinTronar();
    const [{ filas, usuarios }, pagos, niveles, { porCerrar, cerrados }, proyectos, porAprobar] = await Promise.all([
      equipo(), pagosRecientes(), leerNiveles(), managementParaCerrar(), proyectosParaRegistrar({ id: yo.id, esAdmin: true }), leerPorAprobar(),
    ]);
    return { ...base, sinTablas: false, filas, usuarios, pagos, niveles, porCerrar, cerrados, proyectos, porAprobar };
  },
});
