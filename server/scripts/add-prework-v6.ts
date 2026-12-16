// Prework v6 (16-dic-2026): el idioma del estudio. A veces los participantes son de otros países (Sergio, 16-dic-2026), así que
// cada estudio dice en qué idioma corre: español (el de siempre), inglés o portugués. Lo que ve el participante (portal, correos,
// misiones de plantilla y lo que escribe la IA) sale en ese idioma; el panel del equipo sigue en español.
//
// Idempotente: se puede correr las veces que sea. No se ejecuta solo: va ANTES de desplegar el código que lo usa.
// uso: cd server && npx tsx --env-file=../.env scripts/add-prework-v6.ts
import pg from 'pg';

export const SQL_PREWORK_V6: string[] = [
  `alter table prework_estudios add column if not exists idioma text not null default 'es'`,
  `alter table prework_estudios drop constraint if exists prework_estudios_idioma_chk`,
  `alter table prework_estudios add constraint prework_estudios_idioma_chk check (idioma in ('es', 'en', 'pt'))`,
];

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('Falta DATABASE_URL');
  const pool = new pg.Pool({ connectionString: url, ssl: { rejectUnauthorized: false }, max: 1 });
  try {
    for (const sql of SQL_PREWORK_V6) await pool.query(sql);
    const { rows } = await pool.query(`select idioma, count(*)::int as n from prework_estudios group by idioma order by idioma`);
    console.log(`✅ Prework v6: columna idioma lista en prework_estudios (${rows.map((r) => `${r.idioma}: ${r.n}`).join(', ') || 'sin estudios'}).`);
  } finally {
    await pool.end();
  }
}

if (process.argv[1]?.endsWith('add-prework-v6.ts')) {
  main().catch((e) => { console.error('❌', e.message); process.exit(1); });
}
