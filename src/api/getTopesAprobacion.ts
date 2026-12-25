import { z } from 'zod';
import { createEndpoint, Users } from '../../server/compat';
import { AREAS_ODC, ROLES_ODC } from '../lib/compras/topes';
import { leerTablaTopes } from '../serverUtils/compras/aprobacion';

// La tabla de topes de aprobación de ODC por área y nivel (A1) y las excepciones personales con su motivo (A2), para
// Configuración. La ve cualquiera con sesión (es la regla de la casa); la cambia solo Owner o Socio (saveTopeAprobacion.ts).
export default createEndpoint({
  authenticated: true,
  description: 'Tabla de topes de aprobación de ODC por área y nivel, con las excepciones personales',
  inputSchema: z.object({}),
  outputSchema: z.object({
    areas: z.array(z.string()),
    roles: z.array(z.string()),
    /** monto en pesos; null = sin límite; 0 = no aprueba. */
    topes: z.array(z.object({ area: z.string(), rol: z.string(), monto: z.number().nullable() })),
    excepciones: z.array(z.object({ nombre: z.string(), monto: z.number(), motivo: z.string() })),
    puedeEditar: z.boolean(),
  }),
  execute: async ({ context }) => {
    const tabla = await leerTablaTopes();
    const topes = ROLES_ODC.flatMap((rol) => AREAS_ODC.map((area) => ({ area, rol, monto: tabla[rol][area] })));
    const { records } = await Users.findAll({ fields: ['firstName', 'lastName', 'email', 'maxApprovalAmount', 'topeMotivo'] as never, limit: 2000 });
    const excepciones = (records as unknown as Record<string, unknown>[])
      .filter((u) => u.maxApprovalAmount != null && typeof u.topeMotivo === 'string' && u.topeMotivo.trim())
      .map((u) => ({
        nombre: [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || String(u.email ?? ''),
        monto: Number(u.maxApprovalAmount),
        motivo: String(u.topeMotivo).trim(),
      }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    const rol = context.user!.role;
    return { areas: [...AREAS_ODC], roles: [...ROLES_ODC], topes, excepciones, puedeEditar: rol === 'Owner' || rol === 'Socio' };
  },
});
