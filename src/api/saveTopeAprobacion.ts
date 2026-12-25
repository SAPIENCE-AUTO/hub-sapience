import { z } from 'zod';
import { createEndpoint, pool, ZiteError } from '../../server/compat';
import { AREAS_ODC, ROLES_ODC } from '../lib/compras/topes';

// Cambia un tope de la tabla de aprobación de ODC (A1). Solo Owner o Socio: es la regla de cuánto dinero aprueba cada quien.
export default createEndpoint({
  authenticated: true,
  description: 'Cambia el tope de aprobación de ODC de un nivel en un área',
  inputSchema: z.object({
    area: z.enum(AREAS_ODC),
    rol: z.enum(ROLES_ODC),
    /** En pesos. null = sin límite; 0 = no aprueba. */
    monto: z.number().min(0).max(1_000_000_000).nullable(),
  }),
  outputSchema: z.object({ success: z.boolean() }),
  execute: async ({ input, context }) => {
    const rol = context.user!.role;
    if (rol !== 'Owner' && rol !== 'Socio') {
      throw new ZiteError({ code: 'FORBIDDEN', message: 'Los topes de aprobación los cambia un Owner o un Socio.' });
    }
    const monto = input.monto == null ? null : Math.round(input.monto * 100) / 100;
    await pool.query(
      `insert into topes_aprobacion (area, rol, monto, updated_by) values ($1, $2, $3, $4)
       on conflict (area, rol) do update set monto = excluded.monto, updated_by = excluded.updated_by`,
      [input.area, input.rol, monto, context.user!.email],
    );
    return { success: true };
  },
});
