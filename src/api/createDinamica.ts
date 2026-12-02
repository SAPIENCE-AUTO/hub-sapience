import { z } from 'zod';
import { createEndpoint, pool } from '../../server/compat';
import { armarCodigo } from '../lib/dinamicas/codigo';

/** Crea una dinámica (una sesión de actividades en vivo) y le da su código público: lo que va en el link que se comparte, /d/CODIGO. */
export default createEndpoint({
  authenticated: true,
  description: 'Crea una dinámica de Tools y genera su código público',
  inputSchema: z.object({
    nombre: z.string().trim().min(1).max(120),
    cliente: z.string().trim().max(120).optional(),
    proyectoId: z.string().uuid().optional(),
  }),
  outputSchema: z.object({ id: z.string(), codigo: z.string() }),
  execute: async ({ input, context }) => {
    let codigo = armarCodigo(input.nombre);
    for (let intento = 0; intento < 5; intento++) {
      const existe = await pool.query(`select 1 from dinamicas_sesiones where codigo = $1`, [codigo]);
      if (existe.rows.length === 0) break;
      codigo = armarCodigo(input.nombre);
    }
    const r = await pool.query(
      `insert into dinamicas_sesiones (codigo, nombre, cliente, proyecto_id, created_by) values ($1, $2, $3, $4, $5) returning id`,
      [codigo, input.nombre, input.cliente || null, input.proyectoId ?? null, context.user!.id],
    );
    return { id: r.rows[0].id as string, codigo };
  },
});
