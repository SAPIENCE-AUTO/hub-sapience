// Prework, segunda versión (dic 2026, ver docs/prework.md): entrada con código por correo en vez de contraseña, y misiones
// armadas con pasos (foto, nota de voz, video, texto, escala, opciones, ordenar) en vez de un solo tipo por misión.
// Corre ENCIMA de add-prework-tables.ts (las tablas ya existen en producción). Solo agrega o afloja: no borra datos.
// Idempotente. No se ejecuta solo. Hay que correrlo ANTES de desplegar el código que lo usa: sin esto, pedir un código
// y crear misiones con pasos truenan.
//
//  · prework_participantes: la contraseña deja de ser obligatoria (ya no se usa) y llegan las columnas del código:
//    codigo_hash (HMAC del código, nunca el código), codigo_expira, codigo_intentos, codigo_pedido_at y ultimo_acceso_at.
//  · prework_misiones: se quita el CHECK de `tipo` (ahora guarda el tipo del primer paso, solo para listar; los pasos van
//    en configuracion.pasos) y llega permite_varias (un diario: la misma persona entrega varias veces).
//
// Uso: cd server && npx tsx --env-file=../.env scripts/add-prework-v2.ts
import { Pool } from 'pg';

/** Todo el SQL, en orden. Se exporta para que la prueba (server/scripts/test-prework.ts) aplique exactamente lo mismo. */
export const SQL_PREWORK_V2: string[] = [
  `alter table prework_participantes alter column password_hash drop not null`,
  `alter table prework_participantes alter column password_salt drop not null`,
  `alter table prework_participantes add column if not exists codigo_hash text`,
  `alter table prework_participantes add column if not exists codigo_expira timestamptz`,
  `alter table prework_participantes add column if not exists codigo_intentos int not null default 0`,
  `alter table prework_participantes add column if not exists codigo_pedido_at timestamptz`,
  `alter table prework_participantes add column if not exists ultimo_acceso_at timestamptz`,
  `alter table prework_misiones drop constraint if exists prework_misiones_tipo_chk`,
  `alter table prework_misiones add column if not exists permite_varias boolean not null default false`,
];

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error('Falta DATABASE_URL.');
    process.exit(1);
  }
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 1 });
  for (const sql of SQL_PREWORK_V2) await pool.query(sql);
  const { rows } = await pool.query(`select count(*)::int as n from prework_misiones where configuracion->'pasos' is null`);
  console.log('✅ Prework v2: columnas del código y permite_varias listas; el CHECK de tipo ya no está.');
  if (rows[0].n > 0) console.log(`ℹ ${rows[0].n} misión(es) de antes sin pasos: el panel las muestra como «sin pasos» hasta que se editen.`);
  await pool.end();
}

// Solo corre cuando se ejecuta el archivo directo (la prueba lo importa para usar SQL_PREWORK_V2).
if (process.argv[1]?.endsWith('add-prework-v2.ts')) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
