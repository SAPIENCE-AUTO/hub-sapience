import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { INICIO_CUENTAS, TIPOS, TIPOS_PAGO } from '../lib/cuentas/reglas';
import { EquipoSchema } from '../serverUtils/cuentas/esquemas';
import {
  equipo, exigirAdminCuentas, hayTablasCuentas, hoyEnMexico, leerNiveles, managementParaCerrar, pagosRecientes, proyectosParaRegistrar, quienEs,
} from '../serverUtils/cuentas/servicio';

/**
 * «Pagos del equipo» (dic 2026), solo Ricardo, Luis y Sergio: la cuenta de pagos adicionales de cada persona del equipo, los pagos directos
 * (Producción, Bono, Extra, Otro), el management por cerrar y el tarifario por nivel. Ver docs/mis-pagos.md.
 */
export default createEndpoint({
  authenticated: true,
  description: 'Pagos del equipo: cuentas de todos, pagos directos, management por cerrar y tarifas',
  inputSchema: z.object({}),
  outputSchema: z.object({
    sinTablas: z.boolean(), hoy: z.string(), inicio: z.string(), tipos: z.array(z.string()), tiposPago: z.array(z.string()), yoId: z.string(),
  }).merge(EquipoSchema.partial()),
  execute: async ({ context }) => {
    exigirAdminCuentas(context);
    const yo = quienEs(context);
    const base = { hoy: hoyEnMexico(), inicio: INICIO_CUENTAS, tipos: [...TIPOS], tiposPago: [...TIPOS_PAGO], yoId: yo.id };
    if (!(await hayTablasCuentas())) return { ...base, sinTablas: true };
    const [{ filas, usuarios }, pagos, niveles, { porCerrar, cerrados }, proyectos] = await Promise.all([
      equipo(), pagosRecientes(), leerNiveles(), managementParaCerrar(), proyectosParaRegistrar({ id: yo.id, esAdmin: true }),
    ]);
    return { ...base, sinTablas: false, filas, usuarios, pagos, niveles, porCerrar, cerrados, proyectos };
  },
});
