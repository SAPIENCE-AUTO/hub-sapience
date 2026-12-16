// Prework, tercera versión (dic 2026, ver docs/prework.md): los insumos de «Armar con IA» por estudio (las notas o el brief,
// los archivos y las reuniones de Notetaker que lee la IA), como `muestra_insumos` en Reclutamiento → Muestra.
// Corre ENCIMA de add-prework-tables.ts y add-prework-v2.ts. Solo crea una tabla: no toca datos. Idempotente. No se ejecuta
// solo. Hay que correrlo ANTES de desplegar el código que lo usa: sin esto, abrir «Armar con IA» avisa que falta la tabla.
//
// Uso: cd server && npx tsx --env-file=../.env scripts/add-prework-v3.ts
import { Pool } from 'pg';

/** Todo el SQL, en orden. Se exporta para que la prueba (server/scripts/test-prework.ts) aplique exactamente lo mismo. */
export const SQL_PREWORK_V3: string[] = [
  `create table if not exists prework_insumos (
     prework_estudio_id  uuid primary key references prework_estudios(id) on delete cascade,
     insumos             jsonb not null default '{}'::jsonb,
     updated_by          text,
     updated_at          timestamptz not null default now()
   )`,
];

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error('Falta DATABASE_URL.');
    process.exit(1);
  }
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 1 });
  for (const sql of SQL_PREWORK_V3) await pool.query(sql);
  const { rows } = await pool.query(`select count(*)::int as n from prework_insumos`);
  console.log(`✅ Prework v3: tabla prework_insumos lista (${rows[0].n} estudio(s) con insumos guardados).`);
  await pool.end();
}

// Solo corre cuando se ejecuta el archivo directo (la prueba lo importa para usar SQL_PREWORK_V3).
if (process.argv[1]?.endsWith('add-prework-v3.ts')) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
