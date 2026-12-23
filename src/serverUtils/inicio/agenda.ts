// Las sesiones del Hub de una persona para «Mi agenda» del Inicio (docs/inicio.md): las del calendario de cualquier proyecto donde está invitada
// (su correo en la lista de invitados que manda el Hub por Outlook, también escrito como «Nombre <correo>») o donde aparece como «Responsable»
// (columna de persona del calendario).
//
// Con `equipo` (el interruptor «Ver las de mis proyectos»; Sergio, 23 dic 2026: «A con opción de ver las del equipo») también salen las demás
// sesiones de los proyectos donde está en el equipo (líder, analista, moderador o asistente, como en las tarjetas del Inicio), marcadas `delEquipo`.
//
// De cada sesión se trae también su «Perfil» (columna de texto del calendario; Sergio: «debe decir nombre del proyecto, nombre del evento y perfil»).
//
// Una sola consulta. Las columnas de persona y el perfil se buscan por la fila del evento (índice de cell_values por row_id), nunca recorriendo cell_values por
// su valor: esa tabla tiene millones de filas.
import { pool } from '../../../server/compat';
import type { SesionDelHub } from '../../lib/agenda';

const HORA_MS = 60 * 60 * 1000;

export async function sesionesDelHub(
  email: string, userId: string, desde: Date, hasta: Date, { equipo = false }: { equipo?: boolean } = {},
): Promise<SesionDelHub[]> {
  const { rows } = await pool.query(
    `with mis_proyectos as (
        select project_code from projects where $5::boolean and lider_id::text = $4
        union select p.project_code from projects p join projects_analistas x on x.project_id = p.id where $5::boolean and x.user_id::text = $4
        union select p.project_code from projects p join projects_moderadores x on x.project_id = p.id where $5::boolean and x.user_id::text = $4
        union select p.project_code from projects p join projects_asistentes x on x.project_id = p.id where $5::boolean and x.user_id::text = $4
      )
      select e.id::text as id, e.event_name, e.project_code, e.event_date, e.duration_hours, e.location, p.full_name, a.asignada, pf.perfil
       from calendar_events e
       left join lateral (
         select full_name from projects where project_code = e.project_code order by created_at desc nulls last limit 1
       ) p on true
       left join lateral (
         select cv.text_value as perfil from cell_values cv
           join board_columns bc on bc.id::text = cv.column_id and bc.column_name = 'Perfil' and coalesce(bc.deleted_at, '') = ''
          where cv.row_id = e.id::text and coalesce(cv.deleted_at, '') = '' and coalesce(trim(cv.text_value), '') <> ''
          limit 1
       ) pf on true
       cross join lateral (
         select (
           -- Cada correo de la lista, como venga escrito («a@x, b@y», «Nombre <a@x>», con punto y coma o saltos de línea), comparado completo:
           -- «mariana@» no es «ana@».
           exists (
             select 1 from regexp_matches(lower(coalesce(e.invite_emails, '')), '[^\\s<>,;"()]+@[^\\s<>,;"()]+', 'g') as m(correo)
              where m.correo[1] = lower($3)
           )
           or exists (
             select 1 from cell_values cv
               join board_columns bc on bc.id::text = cv.column_id and bc.column_type = 'Persona' and coalesce(bc.deleted_at, '') = ''
              where cv.row_id = e.id::text and cv.text_value = $4 and coalesce(cv.deleted_at, '') = ''
           )
         ) as asignada
       ) a
      where e.event_date >= $1 and e.event_date < $2
        and not exists (select 1 from boards b where b.id::text = e.board_id and b.deleted_at is not null)
        and (a.asignada or e.project_code in (select project_code from mis_proyectos))
      order by e.event_date
      limit 200`,
    [desde, hasta, email.trim(), userId, equipo],
  );
  return rows.map((r: any): SesionDelHub => {
    const inicio = new Date(r.event_date);
    const horas = Number(r.duration_hours) > 0 ? Number(r.duration_hours) : 1;
    return {
      id: r.id,
      nombre: (r.event_name ?? '').trim() || 'Sesión',
      inicio: inicio.toISOString(),
      fin: new Date(inicio.getTime() + horas * HORA_MS).toISOString(),
      ...(r.project_code ? { projectCode: r.project_code } : {}),
      ...(r.full_name ? { proyecto: r.full_name } : {}),
      ...(r.location?.trim() ? { lugar: r.location.trim() } : {}),
      ...(r.perfil?.trim() ? { perfil: r.perfil.trim() } : {}),
      ...(r.asignada ? {} : { delEquipo: true }),
    };
  });
}
