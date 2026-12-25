// Órdenes de compra, aprobaciones y papelera (dic 2026). El DDL declarativo ya vive en schema.sql (generado por generate.py, ver
// EXTRA_COLUMNS y EXTRA_TABLES): este script hace el cambio real sobre la base ya existente y es IDEMPOTENTE (se puede correr dos veces).
//   - topes_aprobacion: el tope de cada quien por área × nivel (rol), con los montos que Sergio aprobó el 24-dic-2026. Solo se llenan
//     las combinaciones que falten: si alguien ya cambió un monto en Configuración, no se pisa.
//   - users.tope_motivo: una excepción personal (users.max_approval_amount) solo cuenta si trae su motivo.
//   - suppliers.user_id: ese proveedor es una persona del equipo (así no aprueba la ODC donde recibe el dinero).
//   - odc_papelera: copia de cada ODC borrada, para poder regresarla.
// No borra ni cambia ningún dato existente. No se ejecuta solo: hay que correrlo ANTES de subir el código que lo usa.
//
// Uso: cd server && npx tsx --env-file=../.env scripts/add-odc-aprobaciones.ts
import { fileURLToPath } from 'node:url';
import { AREAS_ODC, ROLES_ODC, TOPES_DE_ARRANQUE } from '../../src/lib/compras/topes';

interface Bd { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }> }

const lista = (xs: readonly string[]) => xs.map((x) => `'${x.replace(/'/g, "''")}'`).join(', ');

/** Crea tablas, columnas e índices, y llena los topes que falten. Devuelve cuántos topes se agregaron. */
export async function crearAprobacionesOdc(db: Bd, opciones: { avisar?: (texto: string) => void } = {}): Promise<{ topesNuevos: number }> {
  await db.query(`
    create table if not exists topes_aprobacion (
      id          uuid primary key default gen_random_uuid(),
      area        text,
      rol         text,
      monto       numeric(14,2),
      updated_by  text,
      created_at  timestamptz not null default now(),
      updated_at  timestamptz not null default now(),
      constraint topes_aprobacion_area_chk check ("area" in (${lista(AREAS_ODC)})),
      constraint topes_aprobacion_rol_chk check ("rol" in (${lista(ROLES_ODC)})),
      constraint topes_aprobacion_monto_chk check ("monto" is null or "monto" >= 0)
    );
  `);
  await db.query(`create unique index if not exists topes_aprobacion_area_rol_uniq on topes_aprobacion (area, rol);`);

  await db.query(`
    create table if not exists odc_papelera (
      id             uuid primary key default gen_random_uuid(),
      po_id          uuid,
      po_number      text,
      datos          jsonb,
      lineas         jsonb,
      borrada_por    text,
      borrada_en     timestamptz not null default now(),
      restaurada_en  timestamptz,
      created_at     timestamptz not null default now(),
      updated_at     timestamptz not null default now(),
      constraint odc_papelera_datos_chk check ("datos" is not null)
    );
  `);
  await db.query(`create index if not exists odc_papelera_po_id_idx on odc_papelera (po_id);`);

  await db.query(`alter table users add column if not exists tope_motivo text;`);
  await db.query(`alter table suppliers add column if not exists user_id uuid references users(id) on delete set null;`);
  await db.query(`create index if not exists suppliers_user_id_idx on suppliers (user_id);`);

  // updated_at automático, igual que el resto de las tablas (set_updated_at ya existe en la base)
  const fn = await db.query(`select 1 from pg_proc where proname = 'set_updated_at'`);
  if (fn.rows.length) {
    for (const t of ['topes_aprobacion', 'odc_papelera']) {
      await db.query(`drop trigger if exists ${t}_set_updated on ${t}`);
      await db.query(`create trigger ${t}_set_updated before update on ${t} for each row execute function set_updated_at()`);
    }
  } else {
    opciones.avisar?.('⚠ no existe la función set_updated_at: updated_at no se actualizará solo');
  }

  let topesNuevos = 0;
  for (const rol of ROLES_ODC) {
    for (const area of AREAS_ODC) {
      const r = await db.query(
        `insert into topes_aprobacion (area, rol, monto, updated_by) values ($1, $2, $3, 'arranque 24-dic-2026') on conflict (area, rol) do nothing`,
        [area, rol, TOPES_DE_ARRANQUE[rol][area]],
      );
      topesNuevos += r.rowCount ?? 0;
    }
  }
  return { topesNuevos };
}

async function main() {
  const { pool } = await import('../compat/db');
  const { topesNuevos } = await crearAprobacionesOdc(pool as unknown as Bd, { avisar: (t) => console.warn(t) });
  const r = await pool.query(`select (select count(*) from topes_aprobacion)::int as topes, (select count(*) from odc_papelera)::int as papelera`);
  console.log(`✅ aprobaciones de ODC listas: ${r.rows[0].topes} topes (${topesNuevos} nuevos), ${r.rows[0].papelera} ODC en la papelera`);
  await pool.end();
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
