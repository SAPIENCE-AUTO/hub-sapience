// Facturas por deal (nov 2026): un proceso de cobranza pasa a ser UNA FACTURA colgada de un deal (el proyecto es una etiqueta opcional). El DDL declarativo ya vive en
// schema.sql (generado por generate.py, ver EXTRA_COLUMNS) — este script hace el ALTER real sobre la tabla ya existente: monto sin IVA, OC del cliente, folio fiscal (UUID
// del CFDI), empresa operadora y fecha de cancelación; más un índice por deal y el índice único del folio fiscal. Idempotente. No se ejecuta solo.
//
// IMPORTANTE: correrlo ANTES de desplegar el código que lee las columnas nuevas — el modelo lista las columnas del esquema, así que sin ellas Cobranza entera truena.
//
// Uso: cd server && npx tsx --env-file=../.env scripts/add-facturas-por-deal-columns.ts
import { pool } from '../compat/db';

async function main() {
  await pool.query(`
    alter table collection_processes
      add column if not exists subtotal          numeric(14,2),
      add column if not exists client_po         text,
      add column if not exists cfdi_uuid         text,
      add column if not exists billing_entity_id uuid references billing_entities(id) on delete set null,
      add column if not exists cancelled_at      timestamptz;
  `);
  await pool.query(`create index if not exists collection_processes_deal_id_idx on collection_processes (deal_id);`);
  await pool.query(`create unique index if not exists collection_processes_cfdi_uuid_uniq on collection_processes (lower(cfdi_uuid)) where cfdi_uuid is not null and cfdi_uuid <> '';`);
  console.log('✅ collection_processes: subtotal, client_po, cfdi_uuid, billing_entity_id y cancelled_at agregadas, con su índice por deal y el único del folio fiscal');

  await pool.end();
}

main().catch(e => { console.error(e); process.exit(1); });
