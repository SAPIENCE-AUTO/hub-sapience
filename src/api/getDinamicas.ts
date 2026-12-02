import { z } from 'zod';
import { createEndpoint, pool } from '../../server/compat';

const sesionSchema = z.object({
  id: z.string(),
  codigo: z.string(),
  nombre: z.string(),
  cliente: z.string().optional(),
  estado: z.string(),
  actividades: z.number(),
  participantes: z.number(),
  createdAt: z.string(),
});

export default createEndpoint({
  authenticated: true,
  description: 'Lista las dinámicas de Tools (las más nuevas primero), opcionalmente las de un proyecto',
  inputSchema: z.object({ proyectoId: z.string().uuid().optional() }),
  outputSchema: z.object({ sesiones: z.array(sesionSchema) }),
  execute: async ({ input }) => {
    const r = await pool.query(
      `select s.id, s.codigo, s.nombre, s.cliente, s.estado, s.created_at,
              (select count(*) from dinamicas_actividades a where a.sesion_id = s.id) as actividades,
              (select count(*) from dinamicas_participantes p where p.sesion_id = s.id) as participantes
         from dinamicas_sesiones s
        where $1::uuid is null or s.proyecto_id = $1
        order by s.created_at desc`,
      [input.proyectoId ?? null],
    );
    return {
      sesiones: r.rows.map((x) => ({
        id: x.id as string, codigo: x.codigo as string, nombre: x.nombre as string, cliente: (x.cliente ?? undefined) as string | undefined, estado: x.estado as string,
        actividades: Number(x.actividades ?? 0), participantes: Number(x.participantes ?? 0), createdAt: new Date(x.created_at).toISOString(),
      })),
    };
  },
});
