// Módulo «Dinámicas» de Tools (dic 2026): actividades en vivo para sesiones de grupo (calificar muestras con deslizadores o estrellas, ordenar, elegir). Las cuatro
// tablas: la sesión (con su código público), sus actividades (cada una con su configuración en JSON y su estado abierta/cerrada), las personas que entran desde el
// celular y lo que contestó cada una. Igual que Swipe y Ejes, viven fuera del pipeline de generate.py y los endpoints les hablan con `pool.query`. Solo agrega: no
// toca nada de lo que ya existe. Idempotente. No se ejecuta solo: va ANTES de subir el código que las usa.
//
// Uso: cd server && npx tsx --env-file=../.env scripts/add-dinamicas-tables.ts
import { pool } from '../compat/db';

async function main() {
  await pool.query(`
    create table if not exists dinamicas_sesiones (
      id          uuid primary key default gen_random_uuid(),
      codigo      text unique not null,
      nombre      text not null,
      cliente     text,
      proyecto_id uuid references projects(id) on delete set null,
      estado      text not null default 'borrador'
        constraint dinamicas_sesiones_estado_chk check (estado in ('borrador', 'en_vivo', 'cerrada')),
      created_by  uuid references users(id) on delete set null,
      created_at  timestamptz not null default now()
    );

    -- Una actividad por renglón, en el orden en que se hicieron. config guarda las opciones, muestras o atributos (ver src/lib/dinamicas/tipos.ts).
    create table if not exists dinamicas_actividades (
      id         uuid primary key default gen_random_uuid(),
      sesion_id  uuid not null references dinamicas_sesiones(id) on delete cascade,
      orden      int not null,
      tipo       text not null constraint dinamicas_actividades_tipo_chk check (tipo in ('calificar', 'ordenar', 'elegir')),
      titulo     text not null,
      config     jsonb not null,
      estado     text not null default 'pendiente'
        constraint dinamicas_actividades_estado_chk check (estado in ('pendiente', 'abierta', 'cerrada')),
      created_at timestamptz not null default now()
    );
    create index if not exists dinamicas_actividades_sesion_idx on dinamicas_actividades (sesion_id);

    -- Quien entra desde el celular: su alias y un identificador del aparato (así recargar la página no lo vuelve a contar).
    create table if not exists dinamicas_participantes (
      id           uuid primary key default gen_random_uuid(),
      sesion_id    uuid not null references dinamicas_sesiones(id) on delete cascade,
      alias        text not null,
      device_token text not null,
      created_at   timestamptz not null default now(),
      unique (sesion_id, device_token)
    );
    create index if not exists dinamicas_participantes_sesion_idx on dinamicas_participantes (sesion_id);

    -- Lo que contestó cada persona en cada actividad (una sola respuesta por actividad; mientras siga abierta se puede cambiar).
    create table if not exists dinamicas_respuestas (
      id              uuid primary key default gen_random_uuid(),
      actividad_id    uuid not null references dinamicas_actividades(id) on delete cascade,
      participante_id uuid not null references dinamicas_participantes(id) on delete cascade,
      valor           jsonb not null,
      created_at      timestamptz not null default now(),
      updated_at      timestamptz not null default now(),
      unique (actividad_id, participante_id)
    );
    create index if not exists dinamicas_respuestas_actividad_idx on dinamicas_respuestas (actividad_id);
  `);
  console.log('✅ Tablas de Dinámicas creadas o ya existían.');
  await pool.end();
}

main().catch((err) => { console.error(err); process.exit(1); });
