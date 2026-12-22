// Cobranza (dic 2026): una factura en otra moneda que su deal guarda además su valor sin IVA en la moneda del deal (p. ej. facturada en USD, deal en MXN),
// para que cuente en «Por deal». Declarado en server/generate.py (EXTRA_COLUMNS). Idempotente, no se ejecuta solo y va ANTES de desplegar el código.
// uso: cd server && npx tsx --env-file=../.env scripts/add-cobranza-valor-en-deal.ts
import { pool } from '../compat/db';

async function main() {
  await pool.query(`alter table collection_processes add column if not exists deal_subtotal numeric(14,2);`);
  console.log('✅ collection_processes.deal_subtotal lista');
  await pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
