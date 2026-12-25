import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { INICIO_CUENTAS, TIPOS } from '../lib/cuentas/reglas';
import { EquipoSchema } from '../serverUtils/cuentas/esquemas';
import {
  equipo, exigirAdminCuentas, hayTablasCuentas, hoyEnMexico, leerNiveles, managementParaCerrar, porValidarDe, quienEs,
} from '../serverUtils/cuentas/servicio';

/**
 * «Pagos del equipo» (dic 2026), solo Ricardo, Luis y Sergio: la cuenta de cada persona, las moderaciones por validar, el management por cerrar
 * y el tarifario por nivel. Ver docs/mis-pagos.md.
 */
export default createEndpoint({
  authenticated: true,
  description: 'Pagos del equipo: cuentas de todos, moderaciones por validar, management por cerrar y tarifas',
  inputSchema: z.object({}),
  outputSchema: z.object({ sinTablas: z.boolean(), hoy: z.string(), inicio: z.string(), tipos: z.array(z.string()), yoId: z.string() })
    .merge(EquipoSchema.partial()),
  execute: async ({ context }) => {
    exigirAdminCuentas(context);
    const yo = quienEs(context);
    const base = { hoy: hoyEnMexico(), inicio: INICIO_CUENTAS, tipos: [...TIPOS], yoId: yo.id };
    if (!(await hayTablasCuentas())) return { ...base, sinTablas: true };
    const [{ filas, usuarios }, porValidar, niveles, { porCerrar, cerrados }] = await Promise.all([
      equipo(), porValidarDe(yo), leerNiveles(), managementParaCerrar(),
    ]);
    return { ...base, sinTablas: false, filas, usuarios, porValidar, niveles, porCerrar, cerrados };
  },
});
