import { z } from 'zod';
import { createEndpoint, Suppliers, pool } from '../../server/compat';

const DECIDEN_EQUIPO = ['Owner', 'Socio'];

export default createEndpoint({
  authenticated: true,
  description: 'Create or update a supplier',
  inputSchema: z.object({
    id: z.string().optional(),
    supplierName: z.string().optional(),
    identifier: z.string().optional(),
    taxId: z.string().optional(),
    taxRegime: z.string().optional(),
    personType: z.string().optional(),
    address: z.string().optional(),
    country: z.string().optional(),
    contactName: z.string().optional(),
    email: z.string().optional(),
    phone: z.string().optional(),
    bankName: z.string().optional(),
    bankAccount: z.string().optional(),
    notes: z.string().optional(),
    categories: z.array(z.string()).optional(),
    /** «Es del equipo»: el usuario que recibe el dinero cuando se le paga a este proveedor. null = no es del equipo. */
    userId: z.string().nullable().optional(),
  }),
  outputSchema: z.object({ success: z.boolean(), id: z.string() }),
  execute: async ({ input, context }) => {
    const { id, userId, ...fields } = input;
    if (userId !== undefined) {
      // Marcarlo como del equipo solo hace más estricta la aprobación: lo puede hacer cualquiera. Quitarlo o cambiar a la
      // persona deja que alguien apruebe una ODC donde recibe el dinero: eso solo un Owner o un Socio.
      const antes = id ? ((await pool.query(`select user_id from suppliers where id = $1`, [id])).rows[0]?.user_id ?? null) : null;
      if (antes && antes !== userId && !DECIDEN_EQUIPO.includes(String(context.user.role ?? ''))) {
        throw new Error('Quitar o cambiar a la persona del equipo de un proveedor lo hace un Owner o un Socio.');
      }
      if (userId && (await pool.query(`select 1 from users where id = $1`, [userId])).rows.length === 0) {
        throw new Error('Esa persona no está en el Hub.');
      }
    }
    let supplierId = id;
    if (id) {
      if (Object.keys(fields).length) await Suppliers.update({ id, record: fields });
    } else {
      supplierId = (await Suppliers.create({ record: fields })).id;
    }
    if (userId !== undefined) await pool.query(`update suppliers set user_id = $2 where id = $1`, [supplierId, userId]);
    return { success: true, id: supplierId! };
  },
});
