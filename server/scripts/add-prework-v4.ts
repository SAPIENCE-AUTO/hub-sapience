// Prework, cuarta versión (dic 2026, ver docs/prework.md): la estrella de «inspirador» en Seguimiento y Material (a quién
// llevarse a la sesión), por persona y por estudio: una columna en prework_asignaciones.
// Corre ENCIMA de add-prework-tables.ts, add-prework-v2.ts y add-prework-v3.ts. No toca datos. Idempotente. No se ejecuta
// solo. Hay que correrlo ANTES de desplegar el código que lo usa: sin esto, el panel del equipo truena al cargar Seguimiento.
//
// Uso: cd server && npx tsx --env-file=../.env scripts/add-prework-v4.ts
import { Pool } from 'pg';

/** Todo el SQL, en orden. Se exporta para que la prueba (server/scripts/test-prework.ts) aplique exactamente lo mismo. */
export const SQL_PREWORK_V4: string[] = [
  `alter table prework_asignaciones add column if not exists inspirador boolean not null default false`,
];

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error('Falta DATABASE_URL.');
    process.exit(1);
  }
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 1 });
  for (const sql of SQL_PREWORK_V4) await pool.query(sql);
  const { rows } = await pool.query(`select count(*)::int as n from prework_asignaciones where inspirador`);
  console.log(`✅ Prework v4: columna inspirador lista en prework_asignaciones (${rows[0].n} persona(s) con estrella).`);
  await pool.end();
}

// Solo corre cuando se ejecuta el archivo directo (la prueba lo importa para usar SQL_PREWORK_V4).
if (process.argv[1]?.endsWith('add-prework-v4.ts')) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
