import { pool } from '../../../server/compat';
import { PREFIJO_SECCION_PROYECTO, type ProyectoDelInicio } from '../../lib/inicio';

// Las tarjetas del home (docs/inicio.md): los proyectos en curso (estado «En curso» o sin estado, la misma regla que
// isActiveProjectStatus) donde la persona está en el equipo o que abrió en los últimos 30 días, el último que abrió
// primero. La última visita sale del registro de uso (user_activity: una fila por persona, día y sección; la sección de
// un proyecto es «Proyecto · <código>»). Una sola consulta.
export async function proyectosDelInicio(userId: string): Promise<ProyectoDelInicio[]> {
  const { rows } = await pool.query(
    `with equipo as (
        select id as project_id, 'Líder' as papel, 1 as orden from projects where lider_id = $1
        union all select project_id, 'Analista', 2 from projects_analistas where user_id = $1
        union all select project_id, 'Moderador', 3 from projects_moderadores where user_id = $1
        union all select project_id, 'Asistente', 4 from projects_asistentes where user_id = $1
      ),
      papel as (
        select distinct on (project_id) project_id, papel from equipo order by project_id, orden
      ),
      visitas as (
        select substring(section from char_length($2::text) + 1) as codigo, max(updated_at) as ultima
          from user_activity
         where user_id = $1 and section like $2::text || '%' and day >= current_date - 30
         group by 1
      )
      select p.id, p.project_code, p.full_name, p.client, pa.papel, v.ultima, s.event_date as proxima, s.event_name as proxima_nombre
        from projects p
        left join papel pa on pa.project_id = p.id
        left join visitas v on v.codigo = p.project_code
        left join lateral (
          select e.event_date, e.event_name from calendar_events e
           where e.project_code = p.project_code and e.event_date >= now() and e.event_date < now() + interval '14 days'
           order by e.event_date limit 1
        ) s on true
       where coalesce(p.status, '') in ('', 'En curso')
         and coalesce(p.project_code, '') <> ''
         and (pa.project_id is not null or v.codigo is not null)
       order by v.ultima desc nulls last, p.start_date desc nulls last, p.project_code`,
    [userId, PREFIJO_SECCION_PROYECTO],
  );
  const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : d ? String(d) : undefined);
  return rows.map((r: any) => ({
    id: r.id,
    projectCode: r.project_code,
    fullName: r.full_name ?? undefined,
    client: r.client ?? undefined,
    miPapel: r.papel ?? undefined,
    ultimaVisita: iso(r.ultima),
    proximaSesion: iso(r.proxima),
    proximaSesionNombre: r.proxima_nombre ?? undefined,
  }));
}
