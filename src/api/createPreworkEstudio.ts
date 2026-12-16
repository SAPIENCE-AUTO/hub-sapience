import { z } from 'zod';
import { createEndpoint, ZiteError, Projects, pool } from '../../server/compat';
import { IdiomaZ } from '../lib/prework/idioma';

export default createEndpoint({
  authenticated: true,
  description: 'Crea un nuevo estudio de Prework dentro de un proyecto (con su idioma: español, inglés o portugués)',
  inputSchema: z.object({ proyectoId: z.string(), nombre: z.string().min(1), idioma: IdiomaZ.default('es') }),
  outputSchema: z.object({ id: z.string() }),
  execute: async ({ input, context }) => {
    const proyecto = await Projects.findOne({ id: input.proyectoId, fields: ['id'] });
    if (!proyecto) throw new ZiteError({ code: 'NOT_FOUND', message: 'Proyecto no encontrado' });

    const { rows } = await pool.query<{ id: string }>(
      `insert into prework_estudios (proyecto_id, nombre, activo, created_by, idioma)
       values ($1, $2, true, $3, $4)
       returning id`,
      [input.proyectoId, input.nombre.trim(), context.user!.id, input.idioma],
    );

    return { id: rows[0].id };
  },
});
