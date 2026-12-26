// «Mis pagos», pagos adicionales (25-dic-2026): los pagos que Ricardo, Luis o Sergio meten directo a la cuenta de alguien (Producción, Bono,
// Extra, Otro). Sergio: «todos son susceptibles a pagos adicionales que pueden ser management, moderaciones, producción, pagos extras... esos
// pagos adicionales debe jalarlos desde distintas áreas... ej desde el registro de management, desde el módulo de moderaciones o directamente
// meterlo ahí». Ver docs/mis-pagos.md.
//
// Como las demás tablas de cuentas, vive fuera de generate.py: los endpoints le hablan con `pool.query`. Solo agrega una tabla: no borra ni
// cambia nada de lo que ya existe (la columna cuentas_personas.recibe_management se queda, ya sin uso). Idempotente. No se ejecuta solo y va
// antes de subir el código que la usa.
//
// Uso: cd server && npx tsx --env-file=../.env scripts/add-cuentas-pagos.ts
import { pool } from '../compat/db';

async function main() {
  await pool.query(`
    create table if not exists cuentas_pagos (
      id              uuid primary key default gen_random_uuid(),
      user_id         uuid not null references users(id) on delete cascade,
      tipo            text not null,
      fecha           date not null,
      monto           numeric(12,2) not null,
      project_id      uuid references projects(id) on delete set null,
      project_codigo  text,
      nota            text,
      registrado_por  uuid references users(id) on delete set null,
      created_at      timestamptz not null default now(),
      updated_at      timestamptz not null default now(),
      constraint cuentas_pagos_tipo_chk check (tipo in ('Producción', 'Bono', 'Extra', 'Otro')),
      constraint cuentas_pagos_monto_chk check (monto > 0),
      constraint cuentas_pagos_otro_chk check (tipo <> 'Otro' or length(trim(coalesce(nota, ''))) > 0)
    );
    create index if not exists cuentas_pagos_user_fecha_idx on cuentas_pagos (user_id, fecha);
    create index if not exists cuentas_pagos_fecha_idx on cuentas_pagos (fecha desc);
  `);
}

const esPrincipal = process.argv[1]?.endsWith('add-cuentas-pagos.ts');
if (esPrincipal) {
  main()
    .then(async () => {
      const r = await pool.query(`select (select count(*) from cuentas_pagos)::int as pagos`);
      console.log('Tabla de pagos adicionales lista:', r.rows[0]);
      await pool.end();
    })
    .catch(async (e) => {
      console.error('No se pudo crear la tabla:', (e as Error).message);
      await pool.end();
      process.exit(1);
    });
}

export { main as crearTablaPagos };
