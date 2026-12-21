// Prework v7 (21-dic-2026): los recordatorios automáticos. Cada mañana el servidor le manda un correo a quien le toca (se abre
// algo hoy, le falta algo o todavía no entra) y deja de mandarle cuando en dos avisos seguidos no hace nada (Sergio, 21-dic-2026:
// «no quiero que eternamente le mandemos mails a quitters»). La regla está en src/lib/prework/avisos.ts y el envío en
// src/serverUtils/prework/avisos.ts; ver docs/prework.md, «Recordatorios automáticos».
//
// prework_avisos lleva la cuenta: una fila por correo. La llave única (estudio, persona, día) hace que a nadie le llegue más de
// un aviso al día por estudio, aunque el envío corra dos veces o en dos servidores: el que aparta el día es el único que manda.
// enviado_at queda vacío mientras sale el correo; si Outlook no lo acepta la fila se borra y no cuenta.
// La tabla vieja prework_recordatorios_enviados (un correo por misión) se deja como está: ya no se usa.
//
// Idempotente: se puede correr las veces que sea. No se ejecuta solo: va ANTES de desplegar el código que lo usa.
// uso: cd server && npx tsx --env-file=../.env scripts/add-prework-v7.ts
import pg from 'pg';

export const SQL_PREWORK_V7: string[] = [
  `create table if not exists prework_avisos (
     id                      uuid primary key default gen_random_uuid(),
     prework_estudio_id      uuid not null references prework_estudios(id) on delete cascade,
     prework_participante_id uuid not null references prework_participantes(id) on delete cascade,
     fecha                   date not null,
     tipo                    text not null,
     misiones                jsonb not null default '[]'::jsonb,
     enviado_at              timestamptz,
     created_at              timestamptz not null default now(),
     constraint prework_avisos_tipo_chk check (tipo in ('se_abre', 'te_falta', 'no_entra')),
     constraint prework_avisos_un_dia_key unique (prework_estudio_id, prework_participante_id, fecha)
   )`,
  `create index if not exists prework_avisos_participante_idx on prework_avisos (prework_participante_id)`,
];

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('Falta DATABASE_URL');
  const pool = new pg.Pool({ connectionString: url, ssl: { rejectUnauthorized: false }, max: 1 });
  try {
    for (const sql of SQL_PREWORK_V7) await pool.query(sql);
    const { rows } = await pool.query(`select count(*)::int as n from prework_avisos`);
    console.log(`✅ Prework v7: tabla prework_avisos lista (${rows[0].n} avisos guardados).`);
  } finally {
    await pool.end();
  }
}

if (process.argv[1]?.endsWith('add-prework-v7.ts')) {
  main().catch((e) => { console.error('❌', e.message); process.exit(1); });
}
