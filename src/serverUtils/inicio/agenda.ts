// Las sesiones del Hub de una persona para «Mi agenda» del Inicio (docs/inicio.md): las del calendario de cualquier proyecto donde está invitada
// (su correo en la lista de invitados que manda el Hub por Outlook) o donde aparece como «Responsable» (columna de persona del calendario).
//
// Una sola consulta. Las columnas de persona se buscan por la fila del evento (índice de cell_values por row_id), nunca recorriendo cell_values por
// su valor: esa tabla tiene millones de filas.
import { pool } from '../../../server/compat';
import type { SesionDelHub } from '../../lib/agenda';

const HORA_MS = 60 * 60 * 1000;

export async function sesionesDelHub(email: string, userId: string, desde: Date, hasta: Date): Promise<SesionDelHub[]> {
  const { rows } = await pool.query(
    `select e.id::text as id, e.event_name, e.project_code, e.event_date, e.duration_hours, e.location, p.full_name
       from calendar_events e
       left join lateral (
         select full_name from projects where project_code = e.project_code order by created_at desc nulls last limit 1
       ) p on true
      where e.event_date >= $1 and e.event_date < $2
        and not exists (select 1 from boards b where b.id::text = e.board_id and b.deleted_at is not null)
        and (
          lower($3) = any(regexp_split_to_array(lower(coalesce(e.invite_emails, '')), '\\s*[,;]\\s*'))
          or exists (
            select 1 from cell_values cv
              join board_columns bc on bc.id::text = cv.column_id and bc.column_type = 'Persona' and coalesce(bc.deleted_at, '') = ''
             where cv.row_id = e.id::text and cv.text_value = $4 and coalesce(cv.deleted_at, '') = ''
          )
        )
      order by e.event_date
      limit 200`,
    [desde, hasta, email.trim(), userId],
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
    };
  });
}
