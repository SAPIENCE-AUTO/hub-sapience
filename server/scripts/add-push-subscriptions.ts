// Crea push_subscriptions (la «dirección de avisos» de cada aparato donde alguien activó los avisos del Hub) y push_config
// (las llaves de los avisos, que el Hub crea solo la primera vez). Ver docs/avisos.md y server/avisos/push.ts. No salen de
// generate.py / schema.sql: son tablas del servidor que nadie edita a mano.
//
// NO se ejecuta solo. Sin ella el botón «Activar avisos» avisa que no se pudo y las menciones no mandan aviso (el chat sigue
// funcionando igual).
//
// Idempotente (if not exists): correrlo dos veces no hace nada la segunda.
//
// Uso: cd server && npx tsx --env-file=../.env scripts/add-push-subscriptions.ts

import { Pool } from 'pg';
import { SQL_TABLA_AVISOS } from '../avisos/push';

if (!process.env.DATABASE_URL) {
  console.error('Falta DATABASE_URL.');
  process.exit(1);
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });

async function main() {
  await pool.query(SQL_TABLA_AVISOS);
  const r = await pool.query(`select (select count(*)::int from push_subscriptions) as aparatos, (select count(*)::int from push_config) as llaves`);
  console.log(`✅ Tablas de avisos listas (${r.rows[0].aparatos} aparatos; llaves ${r.rows[0].llaves ? 'ya creadas' : 'se crean solas al primer uso'}).`);
  await pool.end();
}

main().catch((err) => { console.error(err); process.exit(1); });
