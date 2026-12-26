// «Mis pagos», moderaciones desde el calendario (25-dic-2026): cada sesión del calendario de un proyecto lleva su moderador y, cuando pasa,
// cuenta sola en la cuenta de quien moderó; si el moderador se puso tarde, espera visto bueno. Sergio: «mi idea es que para moderaciones, se lleve
// un control desde el calendario de cada proyecto... si condiciono el pago de moderaciones a haberlas registrado en tiempo, pues se van a
// disciplinar a irlo llenando», y sobre la columna «Responsable» de los calendarios: «Sí, que se llame Moderador». Ver docs/mis-pagos.md.
//
// Tres cosas, idempotentes:
//   1. La tabla `moderador_asignaciones` (quién y cuándo puso al moderador de cada sesión; la hora de la celda no sirve porque cambia también al
//      renombrar o mover el tablero) y la columna `moderaciones.event_id` (la sesión de la que salió una moderación, única).
//   2. En los calendarios, la columna de persona «Responsable» pasa a llamarse «Moderador». No toca a nadie de lo ya puesto, ni las columnas
//      «Responsable» de los timelines.
//   3. Anota a los moderadores que ya están puestos hoy, con la hora de su celda.
// No se ejecuta solo y va antes de subir el código que lo usa.
//
// Uso: cd server && npx tsx --env-file=../.env scripts/add-moderador-calendario.ts
import { pool } from '../compat/db';

interface Consulta { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }> }

/** Las tablas (varias sentencias: en producción va en un solo query; las pruebas lo corren con exec). */
export const DDL_MODERADOR_CALENDARIO = `
    create table if not exists moderador_asignaciones (
      event_id      text primary key,
      user_id       uuid not null references users(id) on delete cascade,
      asignado_at   timestamptz not null default now(),
      asignado_por  uuid references users(id) on delete set null
    );
    alter table moderaciones add column if not exists event_id text;
    create unique index if not exists moderaciones_event_idx on moderaciones (event_id) where event_id is not null;
`;
async function crearTablas(db: Consulta = pool) {
  await db.query(DDL_MODERADOR_CALENDARIO);
}

/** «Responsable» → «Moderador» en los calendarios (los de tablero borrado también, por si se restauran). Devuelve cuántas columnas cambió. */
async function renombrarColumnas(db: Consulta = pool): Promise<number> {
  const r = await db.query(`
    update board_columns bc set column_name = 'Moderador'
     where bc.column_name = 'Responsable' and bc.column_type = 'Persona' and coalesce(bc.deleted_at, '') = ''
       and (bc.board_id like 'cal-%' or exists (select 1 from boards b where b.id::text = bc.board_id and b.board_type = 'calendar'))
       and not exists (select 1 from board_columns o where o.board_id = bc.board_id and o.column_name = 'Moderador' and coalesce(o.deleted_at, '') = '')
  `);
  return r.rowCount ?? 0;
}

/** Los moderadores que ya están puestos, con la hora de su celda. Devuelve cuántos anotó. */
async function anotarLosDeHoy(db: Consulta = pool): Promise<number> {
  const r = await db.query(`
    insert into moderador_asignaciones (event_id, user_id, asignado_at)
    select distinct on (cv.row_id) cv.row_id, u.id, cv.updated_at
      from cell_values cv
      join board_columns bc on bc.id::text = cv.column_id and bc.column_name = 'Moderador' and bc.column_type = 'Persona' and coalesce(bc.deleted_at, '') = ''
      join users u on u.id::text = lower(trim(cv.text_value))
     where coalesce(cv.deleted_at, '') = '' and exists (select 1 from calendar_events e where e.id::text = cv.row_id)
     order by cv.row_id, cv.updated_at desc
    on conflict (event_id) do nothing
  `);
  return r.rowCount ?? 0;
}

async function main(db: Consulta = pool) {
  await crearTablas(db);
  const renombradas = await renombrarColumnas(db);
  const anotados = await anotarLosDeHoy(db);
  return { renombradas, anotados };
}

const esPrincipal = process.argv[1]?.endsWith('add-moderador-calendario.ts');
if (esPrincipal) {
  main()
    .then(async (r) => {
      console.log(`Moderadores en el calendario: ${r.renombradas} columnas «Responsable» ahora se llaman «Moderador»; ${r.anotados} moderadores ya puestos quedaron anotados.`);
      await pool.end();
    })
    .catch(async (e) => {
      console.error('No se pudo preparar el calendario:', (e as Error).message);
      await pool.end();
      process.exit(1);
    });
}

export { crearTablas as crearTablasModeradorCalendario, renombrarColumnas, anotarLosDeHoy, main as prepararModeradorCalendario };
