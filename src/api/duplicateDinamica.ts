import { z } from 'zod';
import { createEndpoint, pool, ZiteError } from '../../server/compat';
import { armarCodigo } from '../lib/dinamicas/codigo';
import { nombreDeCopia } from '../lib/dinamicas/copiar';

/**
 * Copia una dinámica completa: mismas actividades (en el mismo orden, sin abrir y con la misma configuración) con un código nuevo para su link. NO se copian las personas que
 * entraron ni sus respuestas, y la copia empieza como borrador. Sin nombre, se llama «X (copia)» (o «X (copia 2)»…) entre las dinámicas de su proyecto.
 */
export default createEndpoint({
  authenticated: true,
  description: 'Duplica una dinámica con todas sus actividades, sin personas ni respuestas',
  inputSchema: z.object({ id: z.string().uuid(), nombre: z.string().trim().min(1).max(120).optional() }),
  outputSchema: z.object({ id: z.string(), codigo: z.string(), nombre: z.string(), actividades: z.number() }),
  execute: async ({ input, context }) => {
    const origen = (await pool.query(`select id, nombre, proyecto_id from dinamicas_sesiones where id = $1`, [input.id])).rows[0];
    if (!origen) throw new ZiteError({ code: 'NOT_FOUND', message: 'La dinámica no existe.' });
    const nombre = input.nombre
      ?? nombreDeCopia(
        origen.nombre as string,
        (await pool.query(`select nombre from dinamicas_sesiones where proyecto_id is not distinct from $1::uuid`, [origen.proyecto_id ?? null])).rows.map((r) => r.nombre as string),
        120,
      );
    let codigo = armarCodigo(nombre);
    for (let intento = 0; intento < 5; intento++) {
      const existe = await pool.query(`select 1 from dinamicas_sesiones where codigo = $1`, [codigo]);
      if (existe.rows.length === 0) break;
      codigo = armarCodigo(nombre);
    }
    // Un solo enunciado: la dinámica nueva y todas sus actividades, o nada.
    const r = await pool.query(
      `with nueva as (
         insert into dinamicas_sesiones (codigo, nombre, cliente, proyecto_id, created_by)
         select $2::text, $3::text, cliente, proyecto_id, $4::uuid from dinamicas_sesiones where id = $1
         returning id
       ), copias as (
         insert into dinamicas_actividades (sesion_id, orden, tipo, titulo, config)
         select (select id from nueva), orden, tipo, titulo, config from dinamicas_actividades where sesion_id = $1
         returning id
       )
       select (select id from nueva) as id, (select count(*) from copias)::int as actividades`,
      [input.id, codigo, nombre, context.user!.id],
    );
    const fila = r.rows[0];
    if (!fila?.id) throw new ZiteError({ code: 'NOT_FOUND', message: 'La dinámica ya no existe.' });
    return { id: fila.id as string, codigo, nombre, actividades: Number(fila.actividades ?? 0) };
  },
});
