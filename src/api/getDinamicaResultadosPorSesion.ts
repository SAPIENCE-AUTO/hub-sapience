import { z } from 'zod';
import { createEndpoint, pool } from '../../server/compat';
import { resumir } from '../lib/dinamicas/resumen';
import type { Valor } from '../lib/dinamicas/tipos';
import { actividadPorId } from '../serverUtils/dinamicas/datos';

/**
 * Los resultados de una actividad puestos junto a los de «la misma» actividad en las otras dinámicas del proyecto (mismo tipo, mismas opciones y mismo título, sin importar
 * mayúsculas): una columna por dinámica, de la más vieja a la más nueva, y el total de todas juntas. Las respuestas se juntan para el total porque las opciones son idénticas
 * (el total sale de las respuestas, no de promediar los promedios). Si una dinámica tiene varias con el mismo título y las mismas opciones, entra la de menor orden. Una
 * dinámica sin proyecto no tiene con quién compararse: sale sola.
 */
export default createEndpoint({
  authenticated: true,
  description: 'Los resultados de una actividad comparados con la misma actividad en las otras dinámicas del proyecto, con el total',
  inputSchema: z.object({ actividadId: z.string().uuid() }),
  outputSchema: z.object({
    found: z.boolean(),
    actividad: z.object({ id: z.string(), orden: z.number(), tipo: z.string(), titulo: z.string(), estado: z.string() }).optional(),
    grupos: z.array(z.object({
      sesionId: z.string(),
      nombre: z.string(),
      codigo: z.string(),
      /** La dinámica de la que se partió. */
      actual: z.boolean(),
      actividadId: z.string(),
      resumen: z.any(),
    })).optional(),
    total: z.any().optional(),
  }),
  execute: async ({ input }) => {
    const a = await actividadPorId(input.actividadId);
    if (!a) return { found: false };
    const propia = (await pool.query(`select id, nombre, codigo, proyecto_id, created_at from dinamicas_sesiones where id = $1`, [a.sesion_id])).rows[0];

    // Una por dinámica: la de menor orden. La igualdad de configuración es la de jsonb (no importa el orden de las llaves); misma regla que el conteo de getDinamicaDetalle.
    const otras = propia.proyecto_id
      ? (await pool.query(
          `select distinct on (b.sesion_id) b.id as actividad_id, b.sesion_id, s.nombre, s.codigo, s.created_at
             from dinamicas_actividades b join dinamicas_sesiones s on s.id = b.sesion_id
            where s.proyecto_id = $1::uuid and b.sesion_id <> $2::uuid and b.tipo = $3::text and b.config = $4::jsonb and lower(b.titulo) = lower($5::text)
            order by b.sesion_id, b.orden`,
          [propia.proyecto_id, a.sesion_id, a.tipo, JSON.stringify(a.config), a.titulo],
        )).rows
      : [];

    const columnas = [
      { sesionId: a.sesion_id, nombre: propia.nombre as string, codigo: propia.codigo as string, actual: true, actividadId: a.id, creada: new Date(propia.created_at).getTime() },
      ...otras.map((o) => ({ sesionId: o.sesion_id as string, nombre: o.nombre as string, codigo: o.codigo as string, actual: false, actividadId: o.actividad_id as string, creada: new Date(o.created_at).getTime() })),
    ].sort((x, y) => x.creada - y.creada || (x.actual ? -1 : 0) - (y.actual ? -1 : 0) || x.sesionId.localeCompare(y.sesionId));

    // Todas las respuestas de una vez, repartidas por actividad.
    const r = await pool.query(`select actividad_id, valor from dinamicas_respuestas where actividad_id = any($1::uuid[])`, [columnas.map((c) => c.actividadId)]);
    const porActividad = new Map<string, Valor[]>();
    for (const x of r.rows) {
      const lista = porActividad.get(x.actividad_id as string) ?? [];
      lista.push(x.valor as Valor);
      porActividad.set(x.actividad_id as string, lista);
    }
    return {
      found: true,
      actividad: { id: a.id, orden: Number(a.orden), tipo: a.tipo, titulo: a.titulo, estado: a.estado },
      grupos: columnas.map(({ creada: _creada, ...c }) => ({ ...c, resumen: resumir(a.tipo, a.config, porActividad.get(c.actividadId) ?? []) })),
      total: resumir(a.tipo, a.config, columnas.flatMap((c) => porActividad.get(c.actividadId) ?? [])),
    };
  },
});
