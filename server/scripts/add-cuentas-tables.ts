// «Mis pagos» y «Pagos del equipo» (dic 2026): el estado de cuenta de moderaciones y management de cada persona del equipo.
// Sergio: «quiero que cada persona que modera, registre sus moderaciones y se manden a pago... y ellos deben ir poder viendo qué tienen
// acumulado, qué se les ha pagado, qué esta por pagar». Ver docs/mis-pagos.md.
//
// Igual que las de Pagos de management, estas tablas viven fuera de generate.py: los endpoints les hablan con `pool.query`. Solo agrega: no
// borra ni cambia nada de lo que ya existe. Idempotente. No se ejecuta solo.
//
// Uso: cd server && npx tsx --env-file=../.env scripts/add-cuentas-tables.ts
import { pool } from '../compat/db';

async function main() {
  await pool.query(`
    -- Los niveles de moderación (los nombres los ponen Ricardo, Luis o Sergio) y lo que paga cada nivel por cada tipo de dinámica.
    create table if not exists moderacion_niveles (
      id          uuid primary key default gen_random_uuid(),
      nombre      text not null,
      orden       integer not null default 0,
      created_at  timestamptz not null default now(),
      updated_at  timestamptz not null default now(),
      constraint moderacion_niveles_nombre_chk check (length(trim(nombre)) > 0)
    );
    create unique index if not exists moderacion_niveles_nombre_uniq on moderacion_niveles (lower(trim(nombre)));

    create table if not exists moderacion_tarifas (
      nivel_id  uuid not null references moderacion_niveles(id) on delete cascade,
      tipo      text not null,
      precio    numeric(12,2) not null,
      primary key (nivel_id, tipo),
      constraint moderacion_tarifas_precio_chk check (precio >= 0)
    );

    -- Lo de cada persona: su nivel, si recibe management y con cuánto arranca su cuenta (positivo: Sapience le debe; negativo: lleva adelantado).
    create table if not exists cuentas_personas (
      user_id            uuid primary key references users(id) on delete cascade,
      nivel_id           uuid references moderacion_niveles(id) on delete set null,
      recibe_management  boolean not null default false,
      saldo_inicial      numeric(14,2) not null default 0,
      actualizado_por    text,
      updated_at         timestamptz not null default now()
    );

    -- El fijo mensual a cuenta (de moderación y management), con desde qué mes vale. Cada mes vale el último que empezó; un fijo de 0 lo termina.
    -- El sueldo NO va aquí: solo lo que se paga a cuenta.
    create table if not exists cuentas_fijos (
      id          uuid primary key default gen_random_uuid(),
      user_id     uuid not null references users(id) on delete cascade,
      monto       numeric(12,2) not null,
      desde       date not null,
      creado_por  text,
      created_at  timestamptz not null default now(),
      constraint cuentas_fijos_monto_chk check (monto >= 0),
      constraint cuentas_fijos_desde_chk check (extract(day from desde) = 1),
      constraint cuentas_fijos_mes_uniq unique (user_id, desde)
    );

    -- Cada moderación que registra quien moderó. precio queda en null mientras vale la tarifa de su nivel; se fija al validarla (o lo escribe
    -- la persona en «Otro»). La valida el líder del proyecto; si no hay líder o el líder es quien moderó, Ricardo, Luis o Sergio.
    create table if not exists moderaciones (
      id              uuid primary key default gen_random_uuid(),
      user_id         uuid not null references users(id) on delete cascade,
      project_id      uuid references projects(id) on delete set null,
      project_codigo  text not null,
      fecha           date not null,
      tipo            text not null,
      cantidad        numeric(10,2) not null,
      precio          numeric(12,2),
      nota            text,
      estado          text not null default 'Por validar',
      validada_por    uuid references users(id) on delete set null,
      validada_at     timestamptz,
      motivo          text,
      created_at      timestamptz not null default now(),
      updated_at      timestamptz not null default now(),
      constraint moderaciones_estado_chk check (estado in ('Por validar', 'Validada', 'Rechazada')),
      constraint moderaciones_cantidad_chk check (cantidad > 0 and cantidad <= 500),
      constraint moderaciones_precio_chk check (precio is null or precio >= 0),
      constraint moderaciones_validada_chk check (estado <> 'Validada' or precio is not null)
    );
    create index if not exists moderaciones_user_fecha_idx on moderaciones (user_id, fecha);
    create index if not exists moderaciones_estado_idx on moderaciones (estado) where estado = 'Por validar';
    create index if not exists moderaciones_project_idx on moderaciones (project_id);

    -- El management cerrado: al cerrar un reparto (cada semana) se guarda lo de cada persona tal como estaba, y desde ahí cuenta en su cuenta.
    -- reparto_id apunta a pagos_management_proyectos sin llave foránea: si se borra el reparto, lo cerrado se conserva (es dinero ganado).
    -- cuenta = false: se cerró sin contar en las cuentas porque se pagó antes de que arrancaran (va en el saldo inicial de cada quien).
    create table if not exists cuentas_management_cierres (
      reparto_id      uuid primary key,
      project_codigo  text not null,
      cuenta          boolean not null default true,
      cerrado_at      timestamptz not null default now(),
      cerrado_por     text
    );
    create table if not exists cuentas_management_personas (
      reparto_id  uuid not null references cuentas_management_cierres(reparto_id) on delete cascade,
      user_id     uuid references users(id) on delete set null,
      nombre      text not null,
      porcentaje  numeric(12,6) not null,
      monto       numeric(14,2) not null,
      moneda      text not null,
      -- false: externa (se paga con orden de compra) o no marcada «Recibe management»: se guarda para ver el reparto completo, pero no cuenta.
      cuenta      boolean not null default true,
      constraint cuentas_management_personas_moneda_chk check (moneda in ('MXN', 'USD', 'EUR'))
    );
    create index if not exists cuentas_management_personas_reparto_idx on cuentas_management_personas (reparto_id);
    create index if not exists cuentas_management_personas_user_idx on cuentas_management_personas (user_id);
  `);
}

/**
 * Al arrancar: el management de los proyectos que ya no están en curso (terminados, cancelados o borrados) se arregló antes de las cuentas, así
 * que se marca «ya pagado antes» y no aparece en «Management por cerrar». Lo que se le deba a alguien de eso va en su saldo inicial. Los
 * proyectos en curso o en pausa quedan por cerrar. No toca los repartos. Idempotente: lo ya marcado o cerrado se respeta.
 */
async function marcarManagementAnterior(): Promise<number> {
  const r = await pool.query(`
    insert into cuentas_management_cierres (reparto_id, project_codigo, cuenta, cerrado_por)
    select r.id, r.project_codigo, false, 'Arranque: se pagó antes de enero de 2027'
      from pagos_management_proyectos r
      left join projects p on p.id = r.project_id
     where p.id is null or coalesce(p.status, '') not in ('En curso', 'Stand by')
    on conflict (reparto_id) do nothing`);
  return r.rowCount ?? 0;
}

const esPrincipal = process.argv[1]?.endsWith('add-cuentas-tables.ts');
if (esPrincipal) {
  main()
    .then(marcarManagementAnterior)
    .then(async (marcados) => {
      console.log('Management de proyectos que ya no están en curso, marcado «ya pagado antes»:', marcados);
      const r = await pool.query(`select
        (select count(*) from moderacion_niveles)::int as niveles,
        (select count(*) from cuentas_personas)::int as personas,
        (select count(*) from moderaciones)::int as moderaciones,
        (select count(*) from cuentas_management_cierres)::int as cierres`);
      console.log('Tablas listas:', r.rows[0]);
      await pool.end();
    })
    .catch(async (e) => {
      console.error('No se pudieron crear las tablas:', (e as Error).message);
      await pool.end().catch(() => {});
      process.exit(1);
    });
}

export { main as crearTablasCuentas, marcarManagementAnterior };
