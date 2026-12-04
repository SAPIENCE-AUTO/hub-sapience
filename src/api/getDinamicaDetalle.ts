import { z } from 'zod';
import { createEndpoint, pool } from '../../server/compat';

const actividadSchema = z.object({
  id: z.string(),
  orden: z.number(),
  tipo: z.string(),
  titulo: z.string(),
  config: z.any(),
  estado: z.string(),
  respuestas: z.number(),
  /** En cuántas OTRAS dinámicas del mismo proyecto está «la misma» actividad: mismo tipo, mismas opciones y mismo título (para poder ver los resultados por sesión). */
  hermanas: z.number(),
});

export default createEndpoint({
  authenticated: true,
  description: 'Una dinámica con sus actividades (configuración, estado y cuántas respuestas lleva cada una) para el panel del facilitador',
  inputSchema: z.object({ id: z.string().uuid() }),
  outputSchema: z.object({
    found: z.boolean(),
    id: z.string().optional(),
    codigo: z.string().optional(),
    nombre: z.string().optional(),
    cliente: z.string().optional(),
    estado: z.string().optional(),
    participantes: z.number().optional(),
    actividades: z.array(actividadSchema).optional(),
  }),
  execute: async ({ input }) => {
    const s = (await pool.query(`select id, codigo, nombre, cliente, estado, proyecto_id from dinamicas_sesiones where id = $1`, [input.id])).rows[0];
    if (!s) return { found: false };
    const [participantes, actividades] = await Promise.all([
      pool.query(`select count(*) as n from dinamicas_participantes where sesion_id = $1`, [input.id]),
      pool.query(
        `select a.id, a.orden, a.tipo, a.titulo, a.config, a.estado,
                (select count(*) from dinamicas_respuestas r where r.actividad_id = a.id) as respuestas,
                (select count(distinct b.sesion_id) from dinamicas_actividades b join dinamicas_sesiones sb on sb.id = b.sesion_id
                  where sb.proyecto_id = $2::uuid and b.sesion_id <> a.sesion_id and b.tipo = a.tipo and b.config = a.config and lower(b.titulo) = lower(a.titulo)) as hermanas
           from dinamicas_actividades a where a.sesion_id = $1 order by a.orden`,
        [input.id, s.proyecto_id ?? null],
      ),
    ]);
    return {
      found: true,
      id: s.id as string, codigo: s.codigo as string, nombre: s.nombre as string, cliente: (s.cliente ?? undefined) as string | undefined, estado: s.estado as string,
      participantes: Number(participantes.rows[0].n ?? 0),
      actividades: actividades.rows.map((a) => ({ id: a.id as string, orden: Number(a.orden), tipo: a.tipo as string, titulo: a.titulo as string, config: a.config, estado: a.estado as string, respuestas: Number(a.respuestas ?? 0), hermanas: Number(a.hermanas ?? 0) })),
    };
  },
});
