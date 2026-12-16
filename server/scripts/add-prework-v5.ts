// Prework v5 (16-dic-2026): el análisis del estudio con IA se guarda en el estudio (antes se calculaba cada vez y se perdía al
// salir de la pestaña). Tres columnas en prework_estudios: el análisis (jsonb, lo que contesta analizarPreworkEstudio), cuándo se
// hizo y cuántas entregas leyó (para avisar «hay N entregas nuevas desde entonces»).
//
// Idempotente: se puede correr las veces que sea. No se ejecuta solo: va ANTES de desplegar el código que lo usa.
// uso: cd server && npx tsx --env-file=../.env scripts/add-prework-v5.ts
import pg from 'pg';

export const SQL_PREWORK_V5: string[] = [
  `alter table prework_estudios add column if not exists analisis jsonb`,
  `alter table prework_estudios add column if not exists analisis_at timestamptz`,
  `alter table prework_estudios add column if not exists analisis_entregas integer`,
];

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('Falta DATABASE_URL');
  const pool = new pg.Pool({ connectionString: url, ssl: { rejectUnauthorized: false }, max: 1 });
  try {
    for (const sql of SQL_PREWORK_V5) await pool.query(sql);
    const { rows } = await pool.query(`select count(*)::int as n from prework_estudios where analisis is not null`);
    console.log(`✅ Prework v5: columnas analisis, analisis_at y analisis_entregas listas en prework_estudios (${rows[0].n} estudio(s) con análisis guardado).`);
  } finally {
    await pool.end();
  }
}

if (process.argv[1]?.endsWith('add-prework-v5.ts')) {
  main().catch((e) => { console.error('❌', e.message); process.exit(1); });
}
