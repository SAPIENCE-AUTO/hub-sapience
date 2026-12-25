import { z } from 'zod';
import { createEndpoint, Suppliers, ZiteError } from '../../server/compat';
import { esNivelQueAprueba } from '../lib/compras/odcReglas';

function randomAlphanumeric(length: number): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

function generateUUID(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

export default createEndpoint({
  description: 'Generate or regenerate portal access token and password for a supplier',
  authenticated: true,
  inputSchema: z.object({ supplierId: z.string() }),
  outputSchema: z.object({
    token: z.string(),
    password: z.string(),
    portalUrl: z.string(),
  }),
  execute: async ({ input, context }) => {
    // E5: cambiar una liga que ya existe deja sin acceso al proveedor con la que tenía. Darle su primera liga
    // lo puede hacer quien ve Proveedores (hoy, coordinadores incluidos); cambiarla, solo quien aprueba.
    const actual = await Suppliers.findOne({ id: input.supplierId, fields: ['accessToken'] });
    if (!actual) throw new ZiteError({ code: 'NOT_FOUND', message: 'Proveedor no encontrado.' });
    if (actual.accessToken && !esNivelQueAprueba(context.user!.purchaseLevel)) {
      throw new ZiteError({ code: 'FORBIDDEN', message: 'Este proveedor ya tiene liga del portal. Cambiarla lo hace quien aprueba ODC, porque la liga vieja deja de servir.' });
    }

    const token = generateUUID();
    const password = randomAlphanumeric(8);
    const appUrl = process.env.ZITE_APP_URL ?? '';

    await Suppliers.update({
      id: input.supplierId,
      record: { accessToken: token, portalPassword: password },
    });

    return {
      token,
      password,
      portalUrl: `${appUrl}/portal/${token}`,
    };
  },
});
