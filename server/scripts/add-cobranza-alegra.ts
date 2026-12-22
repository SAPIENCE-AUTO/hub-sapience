// Cobranza con Alegra (21-dic-2026): lo que la base necesita para que Cobranza lea cada mañana el Alegra de AGC (facturas nuevas, cobros con su fecha,
// anuladas y «Para revisar»). La lógica está en src/lib/cobranza/alegra.ts y src/serverUtils/cobranza/alegra/; ver docs/cobranza.md, «Alegra».
//
// 1. cobranza_alegra_corridas: una fila por cada lectura de Alegra (el botón «Traer de Alegra», la de cada mañana o el script), con lo que hizo o el
//    error. De ahí sale «Al día con Alegra hoy a las 7:02» y, si el servidor se reinicia, que la de la mañana no se repita.
// 2. cobranza_alegra_revisiones: lo que Alegra trae y no se puede decidir solo («Para revisar»), una fila por factura de Alegra. Lo que decide una
//    persona queda «resuelta» o, si no va en Cobranza, «ignorada», y no vuelve a salir; lo que deja de hacer falta solo (se registró a mano, se
//    timbró, se anuló) queda «cerrada» y se reabre si vuelve a hacer falta.
// 3. La regla de la bitácora de Cobranza (collection_audit_log_action_chk) se amplía con «Cancelada», «Reactivada» y «Movida de deal»: el código ya
//    las escribía, pero la base solo aceptaba ocho movimientos, así que cancelar, reactivar y «Mover a otro deal» fallaban en producción. La lista
//    vive en src/lib/cobranza/bitacora.ts.
//
// Idempotente: se puede correr las veces que sea. No se ejecuta solo: va ANTES de desplegar el código que lo usa.
// uso: cd server && npx tsx --env-file=../.env scripts/add-cobranza-alegra.ts
import pg from 'pg';
import { reglaDeAccionesSql } from '../../src/lib/cobranza/bitacora';

export const SQL_COBRANZA_ALEGRA: string[] = [
  `create table if not exists cobranza_alegra_corridas (
     id          uuid primary key default gen_random_uuid(),
     inicio      timestamptz not null default now(),
     fin         timestamptz,
     origen      text not null,
     quien       text,
     resumen     jsonb,
     error       text,
     constraint cobranza_alegra_corridas_origen_chk check (origen in ('boton', 'automatica', 'script'))
   )`,
  `create index if not exists cobranza_alegra_corridas_inicio_idx on cobranza_alegra_corridas (inicio desc)`,
  `create table if not exists cobranza_alegra_revisiones (
     alegra_id              text primary key,
     folio                  text,
     motivo                 text not null,
     datos                  jsonb not null default '{}'::jsonb,
     estado                 text not null default 'pendiente',
     collection_process_id  uuid references collection_processes(id) on delete set null,
     resuelta_por           text,
     resuelta_at            timestamptz,
     created_at             timestamptz not null default now(),
     updated_at             timestamptz not null default now(),
     constraint cobranza_alegra_revisiones_estado_chk check (estado in ('pendiente', 'resuelta', 'ignorada', 'cerrada'))
   )`,
  `create index if not exists cobranza_alegra_revisiones_pendientes_idx on cobranza_alegra_revisiones (created_at) where estado = 'pendiente'`,
  `alter table collection_audit_log drop constraint if exists collection_audit_log_action_chk`,
  `alter table collection_audit_log add constraint collection_audit_log_action_chk ${reglaDeAccionesSql()}`,
];

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('Falta DATABASE_URL');
  const pool = new pg.Pool({ connectionString: url, ssl: { rejectUnauthorized: false }, max: 1 });
  const cn = await pool.connect();
  try {
    // En una sola transacción: la regla de la bitácora nunca queda quitada a medias.
    await cn.query('begin');
    for (const sql of SQL_COBRANZA_ALEGRA) await cn.query(sql);
    await cn.query('commit');
    const corridas = (await cn.query(`select count(*)::int as n from cobranza_alegra_corridas`)).rows[0].n;
    const revisiones = (await cn.query(`select count(*)::int as n from cobranza_alegra_revisiones`)).rows[0].n;
    const regla = (await cn.query(`select pg_get_constraintdef(oid) as d from pg_constraint where conname = 'collection_audit_log_action_chk'`)).rows[0]?.d ?? '';
    console.log(`✅ Cobranza con Alegra: tablas listas (${corridas} lecturas, ${revisiones} por revisar guardadas).`);
    console.log(`✅ La bitácora de Cobranza acepta «Cancelada», «Reactivada» y «Movida de deal»: ${['Cancelada', 'Reactivada', 'Movida de deal'].every((a) => regla.includes(a)) ? 'sí' : 'NO'}.`);
  } catch (e) {
    await cn.query('rollback').catch(() => {});
    throw e;
  } finally {
    cn.release();
    await pool.end();
  }
}

if (process.argv[1]?.endsWith('add-cobranza-alegra.ts')) {
  main().catch((e) => { console.error('❌', e.message); process.exit(1); });
}
