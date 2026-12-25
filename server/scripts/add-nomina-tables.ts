// Nómina en «Mis pagos» (dic 2026): los recibos de nómina timbrados (XML y PDF) que se suben cada quincena y le aparecen a cada persona.
// Sergio: «mejor para todos de una vez», cada quien ve sus recibos para bajar, el neto de cada pago, el desglose y el total del año; la
// nómina de todos la ven Ricardo, Luis, Administración y él. Ver docs/mis-pagos.md, «Nómina».
//
// Igual que las de «Mis pagos», viven fuera de generate.py y los endpoints les hablan con `pool.query`. Crea también el bucket PRIVADO
// donde quedan los archivos (se bajan con ligas firmadas de 5 minutos). Solo agrega: no toca nada de lo que ya existe. Idempotente. No se
// ejecuta solo y va antes de subir el código.
//
// Uso: cd server && npx tsx --env-file=../.env scripts/add-nomina-tables.ts
import { pool } from '../compat/db';

export const BUCKET_NOMINA = process.env.NOMINA_BUCKET ?? 'nomina';

async function main() {
  await pool.query(`
    -- De quién es cada RFC. Lo confirma alguien de Administración la primera vez; de ahí en adelante sus recibos le llegan solos.
    create table if not exists nomina_personas (
      rfc            text primary key,
      user_id        uuid not null references users(id) on delete cascade,
      nombre_recibo  text,
      confirmado_por text,
      created_at     timestamptz not null default now()
    );
    create index if not exists nomina_personas_user_idx on nomina_personas (user_id);

    -- Un renglón por recibo timbrado (folio fiscal único). El dueño se sabe por el RFC (nomina_personas).
    create table if not exists nomina_recibos (
      id                uuid primary key default gen_random_uuid(),
      cfdi_uuid         text not null unique,
      receptor_rfc      text not null,
      -- Solo lo que hace falta para mostrarlo: la CURP, el NSS y el resto de los datos personales se quedan en el XML (bucket privado).
      receptor_nombre   text,
      emisor_rfc        text,
      emisor_nombre     text,
      fecha_pago        date not null,
      periodo_inicio    date,
      periodo_fin       date,
      dias_pagados      numeric,
      tipo_nomina       text not null default 'Ordinaria',
      total_percepciones numeric not null default 0,
      total_deducciones numeric not null default 0,
      total_otros_pagos numeric not null default 0,
      neto              numeric not null default 0,
      moneda            text not null default 'MXN',
      -- { percepciones: [{clave, tipo, concepto, importe}], deducciones: [...], otrosPagos: [...] }
      desglose          jsonb not null default '{}'::jsonb,
      xml_path          text,
      pdf_path          text,
      subido_por        text,
      created_at        timestamptz not null default now(),
      updated_at        timestamptz not null default now(),
      constraint nomina_recibos_tipo_chk check (tipo_nomina in ('Ordinaria', 'Extraordinaria'))
    );
    create index if not exists nomina_recibos_rfc_idx on nomina_recibos (receptor_rfc, fecha_pago desc);
    create index if not exists nomina_recibos_fecha_idx on nomina_recibos (fecha_pago desc);
  `);
}

async function crearBucket() {
  const { getSupabaseAdmin } = await import('../supabaseAdmin');
  const { error } = await getSupabaseAdmin().storage.createBucket(BUCKET_NOMINA, { public: false });
  if (error && !/already exists/i.test(error.message)) throw error;
  return error ? 'ya existía' : 'creado';
}

const esPrincipal = process.argv[1]?.endsWith('add-nomina-tables.ts');
if (esPrincipal) {
  main()
    .then(crearBucket)
    .then(async (bucket) => {
      const r = await pool.query(`select (select count(*) from nomina_personas)::int as personas, (select count(*) from nomina_recibos)::int as recibos`);
      console.log(`Tablas de nómina listas: ${JSON.stringify(r.rows[0])}. Bucket privado «${BUCKET_NOMINA}»: ${bucket}.`);
      await pool.end();
    })
    .catch(async (e) => {
      console.error('No se pudieron crear las tablas de nómina:', (e as Error).message);
      await pool.end().catch(() => {});
      process.exit(1);
    });
}
