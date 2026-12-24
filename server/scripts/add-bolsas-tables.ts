// Bolsas de dinero (dic 2026): crea las tablas `bolsas` (el grupo con nombre) y `bolsa_deals` (qué deal está en qué bolsa: 'llena' = una compra
// del cliente que lleva las facturas; 'usa' = un proyecto que se paga con ella). El DDL declarativo ya vive en schema.sql (generado por
// generate.py, ver EXTRA_TABLES): este script hace el CREATE real sobre la base ya existente y es IDEMPOTENTE (se puede correr dos veces).
// No toca la tabla de deals ni ningún dato: si estas tablas no existen, los deals, Cobranza y los tableros siguen funcionando igual que antes.
// No se ejecuta solo: hay que correrlo ANTES de subir el código que lo usa (si no, las bolsas no aparecen y la pantalla avisa).
//
// Uso: cd server && npx tsx --env-file=../.env scripts/add-bolsas-tables.ts
import { fileURLToPath } from 'node:url';

interface Bd { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }> }

/** Crea las dos tablas, sus índices y el trigger de updated_at. */
export async function crearTablasBolsas(db: Bd, opciones: { avisar?: (texto: string) => void } = {}): Promise<void> {
  await db.query(`
    create table if not exists bolsas (
      id          uuid primary key default gen_random_uuid(),
      nombre      text,
      notas       text,
      created_by  text,
      created_at  timestamptz not null default now(),
      updated_at  timestamptz not null default now(),
      constraint bolsas_nombre_chk check ("nombre" is not null and trim("nombre") <> '')
    );
  `);
  await db.query(`
    create table if not exists bolsa_deals (
      id          uuid primary key default gen_random_uuid(),
      bolsa_id    uuid not null references bolsas(id) on delete cascade,
      deal_id     uuid not null references deals(id) on delete cascade,
      rol         text,
      created_at  timestamptz not null default now(),
      updated_at  timestamptz not null default now(),
      constraint bolsa_deals_rol_chk check ("rol" in ('llena', 'usa'))
    );
  `);
  await db.query(`create unique index if not exists bolsas_nombre_uniq on bolsas (lower(trim(nombre)));`);
  await db.query(`create unique index if not exists bolsa_deals_deal_uniq on bolsa_deals (deal_id);`);
  await db.query(`create index if not exists bolsa_deals_bolsa_id_idx on bolsa_deals (bolsa_id);`);

  // updated_at automático, igual que el resto de las tablas (set_updated_at ya existe en la base)
  const fn = await db.query(`select 1 from pg_proc where proname = 'set_updated_at'`);
  if (fn.rows.length) {
    for (const t of ['bolsas', 'bolsa_deals']) {
      await db.query(`drop trigger if exists ${t}_set_updated on ${t}`);
      await db.query(`create trigger ${t}_set_updated before update on ${t} for each row execute function set_updated_at()`);
    }
  } else {
    opciones.avisar?.('⚠ no existe la función set_updated_at: updated_at no se actualizará solo');
  }
}

async function main() {
  const { pool } = await import('../compat/db');
  await crearTablasBolsas(pool as unknown as Bd, { avisar: t => console.warn(t) });
  const r = await pool.query(`select (select count(*) from bolsas)::int as bolsas, (select count(*) from bolsa_deals)::int as deals`);
  console.log(`✅ tablas bolsas y bolsa_deals listas (${r.rows[0].bolsas} bolsas, ${r.rows[0].deals} deals en bolsas)`);
  await pool.end();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch(e => { console.error(e); process.exit(1); });
}
