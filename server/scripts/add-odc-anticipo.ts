// Órdenes de compra, anticipos que se descuentan (D6, dic 2026): `purchase_orders.descuenta_en` va en la ODC de anticipo
// y dice en qué ODC se descuenta (un cierre o una normal). Una ODC puede descontar varios anticipos; cada anticipo se
// descuenta en una sola. Sirve para ver el servicio completo (anticipos + la orden, cuánto se pagó y cuánto falta) y armar
// la orden con lo que de verdad se pagó de los anticipos. El DDL declarativo ya vive en schema.sql (generado por
// generate.py, EXTRA_COLUMNS de PurchaseOrders): este script hace el cambio real sobre la base ya existente y es
// IDEMPOTENTE (se puede correr dos veces).
//
// Sin llave foránea a propósito: la papelera guarda la ODC completa y la regresa igual (src/serverUtils/compras/papelera.ts).
// Un anticipo cuya ODC ya no existe o está cancelada cuenta como libre.
// Solo agrega la columna (vacía) y un índice. No cambia ningún dato existente: las ODC de antes se quedan sin ligar.
// No se ejecuta solo: hay que correrlo ANTES de subir el código que lo usa.
//
// Uso: cd server && npx tsx --env-file=../.env scripts/add-odc-anticipo.ts
import { fileURLToPath } from 'node:url';

interface Bd { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }> }

export async function crearAnticipoOdc(db: Bd): Promise<void> {
  await db.query(`alter table purchase_orders add column if not exists descuenta_en uuid;`);
  await db.query(`create index if not exists purchase_orders_descuenta_en_idx on purchase_orders (descuenta_en) where descuenta_en is not null;`);
}

async function main() {
  const { pool } = await import('../compat/db');
  await crearAnticipoOdc(pool as unknown as Bd);
  const r = await pool.query(`select count(*)::int as ordenes, count(descuenta_en)::int as ligados from purchase_orders`);
  console.log(`✅ purchase_orders.descuenta_en lista: ${r.rows[0].ordenes} órdenes, ${r.rows[0].ligados} anticipos ligados a la orden donde se descuentan`);
  await pool.end();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
