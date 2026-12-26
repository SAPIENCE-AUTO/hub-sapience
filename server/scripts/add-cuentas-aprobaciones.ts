// «Mis pagos», mandar a aprobación (25-dic-2026): lo que quien lidera un proyecto manda a mano (moderaciones que no viven en el calendario y
// Producción, Extra, Bono u Otro) espera a que Ricardo, Luis o Sergio lo aprueben; en los pagos, sin monto: lo ponen al aprobar. Sergio: «en ese
// modulo de mandar a aprobación, a lo mejor tener la posibilidad de mandar mas cosas a aprobación y ya yo les pongo el monto cuando me llegue».
// Ver docs/mis-pagos.md.
//
// Solo agrega columnas y cambia reglas de `cuentas_pagos` y `moderaciones`; no borra nada. Los pagos que ya existen quedan «Aprobado» (así se
// metían: directo y con monto). Idempotente. No se ejecuta solo y va antes de subir el código que lo usa.
//
// Uso: cd server && npx tsx --env-file=../.env scripts/add-cuentas-aprobaciones.ts
import { pool } from '../compat/db';

interface Consulta { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }> }

export const DDL_CUENTAS_APROBACIONES = `
    alter table moderaciones add column if not exists registrada_por uuid references users(id) on delete set null;

    alter table cuentas_pagos add column if not exists estado text not null default 'Aprobado';
    alter table cuentas_pagos add column if not exists resuelto_por uuid references users(id) on delete set null;
    alter table cuentas_pagos add column if not exists resuelto_at timestamptz;
    alter table cuentas_pagos alter column monto drop not null;
    alter table cuentas_pagos drop constraint if exists cuentas_pagos_monto_chk;
    alter table cuentas_pagos add constraint cuentas_pagos_monto_chk check (monto is null or monto > 0);
    alter table cuentas_pagos drop constraint if exists cuentas_pagos_estado_chk;
    alter table cuentas_pagos add constraint cuentas_pagos_estado_chk check (estado in ('Por aprobar', 'Aprobado', 'Rechazado'));
    alter table cuentas_pagos drop constraint if exists cuentas_pagos_aprobado_chk;
    alter table cuentas_pagos add constraint cuentas_pagos_aprobado_chk check (estado <> 'Aprobado' or monto is not null);
    create index if not exists cuentas_pagos_por_aprobar_idx on cuentas_pagos (estado) where estado = 'Por aprobar';
`;

async function main(db: Consulta = pool) {
  await db.query(DDL_CUENTAS_APROBACIONES);
  const r = await db.query(`select estado, count(*)::int as n from cuentas_pagos group by 1 order by 1`);
  return r.rows;
}

const esPrincipal = process.argv[1]?.endsWith('add-cuentas-aprobaciones.ts');
if (esPrincipal) {
  main()
    .then(async (filas) => {
      console.log('Mandar a aprobación listo. Pagos por estado:', filas.length ? filas : 'ninguno todavía');
      await pool.end();
    })
    .catch(async (e) => {
      console.error('No se pudo preparar:', (e as Error).message);
      await pool.end();
      process.exit(1);
    });
}

export { main as prepararAprobacionesCuentas };
