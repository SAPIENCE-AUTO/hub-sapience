import { pool as poolReal, ZiteError } from '../../../server/compat';
import {
  avisoSiSePasa, clienteDeBolsa, esRolBolsa, monedaCorta, monedaDeBolsa, ordenarMiembros, resumirBolsa,
  type Bolsa, type MiembroBolsa, type RolEnBolsa,
} from '../../lib/bolsas';

// Todo lo que toca la base en Bolsas. Los endpoints (src/api/*Bolsa*.ts) solo validan la forma de lo que llega y llaman aquí.
// Las tablas `bolsas` y `bolsa_deals` las crea server/scripts/add-bolsas-tables.ts. Las lecturas que usan otras pantallas (deals, Cobranza,
// Pilares, análisis con IA) NUNCA truenan si esas tablas faltan: devuelven «sin bolsas» y lo dicen una vez en los registros.

type Resultado = { rows: any[]; rowCount?: number | null };
interface Bd { query: (sql: string, params?: unknown[]) => Promise<Resultado> }
let pool: Bd = poolReal as unknown as Bd;
/** Solo para pruebas: apunta el servicio a otra base (PGlite, ver server/scripts/test-bolsas.ts). */
export function usarBaseParaPruebas(bd: Bd) { pool = bd; }

const malaPeticion = (message: string) => new ZiteError({ code: 'BAD_REQUEST', message });
const noEncontrado = (message: string) => new ZiteError({ code: 'NOT_FOUND', message });

export const NOMBRE_MIN = 2;
export const NOMBRE_MAX = 80;

const esTablaFaltante = (e: unknown) => (e as { code?: string })?.code === '42P01';
let yaAvisado = false;
function avisarUnaVez(donde: string, e: unknown) {
  if (yaAvisado) return;
  yaAvisado = true;
  console.error(`${donde}: no se pudieron leer las bolsas${esTablaFaltante(e) ? ' (faltan las tablas: corre server/scripts/add-bolsas-tables.ts)' : ''}; sigue sin ellas.`, esTablaFaltante(e) ? '' : e);
}

// ── Lectura completa ────────────────────────────────────────────────────

/** Todas las bolsas con sus deals, sus totales y las facturas de sus compras. Si faltan las tablas, `disponible` es false. */
export async function listarBolsas(): Promise<{ disponible: boolean; bolsas: Bolsa[] }> {
  let bolsasRows: any[];
  let miembrosRows: any[];
  try {
    bolsasRows = (await pool.query(`select id, nombre, notas from bolsas order by lower(nombre)`)).rows;
    miembrosRows = (await pool.query(
      `select bd.bolsa_id, bd.rol, d.id as deal_id, d.deal_name, d.client, d.phase, d.client_price, d.currency
         from bolsa_deals bd join deals d on d.id = bd.deal_id`,
    )).rows;
  } catch (e) {
    if (esTablaFaltante(e)) return { disponible: false, bolsas: [] };
    throw e;
  }
  const compras = miembrosRows.filter(r => r.rol === 'llena').map(r => r.deal_id as string);
  const facturasPorDeal = new Map<string, { folio: string | null; cobrada: boolean }[]>();
  if (compras.length) {
    const f = await pool.query(
      `select deal_id, invoice_number, paid_at, status from collection_processes
        where cancelled_at is null and deal_id = any($1::uuid[])
        order by invoice_created_at nulls last, invoice_number`,
      [compras],
    );
    for (const r of f.rows) {
      const lista = facturasPorDeal.get(r.deal_id) ?? [];
      lista.push({ folio: r.invoice_number ?? null, cobrada: !!r.paid_at || r.status === 'Pagado' });
      facturasPorDeal.set(r.deal_id, lista);
    }
  }
  const porBolsa = new Map<string, MiembroBolsa[]>();
  for (const r of miembrosRows) {
    const m: MiembroBolsa = {
      dealId: r.deal_id,
      nombre: r.deal_name ?? null,
      cliente: r.client ?? null,
      fase: r.phase ?? null,
      precio: r.client_price === null || r.client_price === undefined ? null : Number(r.client_price),
      moneda: monedaCorta(r.currency),
      rol: r.rol as RolEnBolsa,
      facturas: r.rol === 'llena' ? facturasPorDeal.get(r.deal_id) ?? [] : [],
    };
    const lista = porBolsa.get(r.bolsa_id) ?? [];
    lista.push(m);
    porBolsa.set(r.bolsa_id, lista);
  }
  const bolsas = bolsasRows.map(b => armarBolsa(b, porBolsa.get(b.id) ?? []));
  return { disponible: true, bolsas };
}

function armarBolsa(b: { id: string; nombre: string; notas: string | null }, miembros: MiembroBolsa[]): Bolsa {
  const ordenados = ordenarMiembros(miembros);
  return {
    id: b.id,
    nombre: b.nombre,
    notas: b.notas ?? null,
    moneda: monedaDeBolsa(ordenados),
    cliente: clienteDeBolsa(ordenados),
    miembros: ordenados,
    ...resumirBolsa(ordenados),
  };
}

async function leerBolsa(id: string): Promise<Bolsa> {
  const { bolsas } = await listarBolsas();
  const b = bolsas.find(x => x.id === id);
  if (!b) throw noEncontrado('Esa bolsa ya no existe');
  return b;
}

// ── Lecturas ligeras para otras pantallas (nunca truenan) ──────────────

/** Por cada deal que está en una bolsa: su bolsa y su papel. null si no se pudo leer (faltan las tablas). */
export async function bolsasPorDeal(donde = 'bolsas'): Promise<Map<string, { bolsaId: string; bolsaNombre: string; bolsaRol: RolEnBolsa }> | null> {
  try {
    const r = await pool.query(`select bd.deal_id::text as deal_id, bd.rol, b.id::text as bolsa_id, b.nombre from bolsa_deals bd join bolsas b on b.id = bd.bolsa_id`);
    return new Map(r.rows.map(x => [x.deal_id as string, { bolsaId: x.bolsa_id as string, bolsaNombre: x.nombre as string, bolsaRol: x.rol as RolEnBolsa }]));
  } catch (e) {
    avisarUnaVez(donde, e);
    return null;
  }
}

/** Los ids de los proyectos que se pagan con una bolsa (no cuentan como venta: ese dinero ya se vendió en la compra). Vacío si no se pudo leer. */
export async function idsPagadosConBolsa(donde = 'bolsas'): Promise<Set<string>> {
  const mapa = await bolsasPorDeal(donde);
  return new Set(mapa ? [...mapa].filter(([, v]) => v.bolsaRol === 'usa').map(([k]) => k) : []);
}

// ── Escritura ───────────────────────────────────────────────────────────

/** El nombre limpio (espacios juntos y de los lados) o un error en claro. */
export function limpiarNombre(nombre: unknown): string {
  const n = typeof nombre === 'string' ? nombre.replace(/\s+/g, ' ').trim() : '';
  if (n.length < NOMBRE_MIN || n.length > NOMBRE_MAX) throw malaPeticion(`El nombre de la bolsa debe tener entre ${NOMBRE_MIN} y ${NOMBRE_MAX} letras.`);
  return n;
}

const limpiarNotas = (notas: unknown): string | null => (typeof notas === 'string' && notas.trim() ? notas.trim().slice(0, 2000) : null);

async function asegurarTablas() {
  try {
    await pool.query(`select 1 from bolsas limit 1`);
  } catch (e) {
    if (esTablaFaltante(e)) throw malaPeticion('Las bolsas todavía no están activadas en la base. Avísale a quien administra el Hub.');
    throw e;
  }
}

/** Crea o renombra una bolsa. Al crearla se le pueden poner de una vez las compras que la llenan. */
export async function guardarBolsa(args: { id?: string; nombre: string; notas?: string | null; comprasQueLaLlenan?: string[]; creadaPor?: string | null }): Promise<Bolsa> {
  await asegurarTablas();
  const nombre = limpiarNombre(args.nombre);
  const otra = (await pool.query(
    `select id, nombre from bolsas where lower(trim(nombre)) = lower($1) and ($2::uuid is null or id <> $2::uuid) limit 1`,
    [nombre, args.id ?? null],
  )).rows[0];
  if (otra) throw malaPeticion(`Ya hay una bolsa llamada «${otra.nombre}».`);

  if (args.id) {
    // Las notas solo cambian si vienen (undefined = dejarlas como están).
    const r = await pool.query(
      `update bolsas set nombre = $2, notas = case when $4::boolean then $3 else notas end, updated_at = now() where id = $1 returning id`,
      [args.id, nombre, limpiarNotas(args.notas), args.notas !== undefined],
    );
    if (!r.rows.length) throw noEncontrado('Esa bolsa ya no existe');
    return leerBolsa(args.id);
  }

  // Antes de crear nada, revisar que las compras existan, no estén ya en otra bolsa y vayan en la misma moneda.
  const compras = [...new Set(args.comprasQueLaLlenan ?? [])];
  const deals = compras.length
    ? (await pool.query(
        `select d.id, d.deal_name, d.currency, b.nombre as bolsa
           from deals d left join bolsa_deals bd on bd.deal_id = d.id left join bolsas b on b.id = bd.bolsa_id
          where d.id = any($1::uuid[])`,
        [compras],
      )).rows
    : [];
  if (deals.length !== compras.length) throw noEncontrado('Uno de los deals elegidos ya no existe');
  const ocupado = deals.find(d => d.bolsa);
  if (ocupado) throw malaPeticion(`«${ocupado.deal_name ?? 'Un deal'}» ya está en la bolsa «${ocupado.bolsa}». Quítalo de ahí primero.`);
  const monedas = new Set(deals.map(d => monedaCorta(d.currency)));
  if (monedas.size > 1) throw malaPeticion(`Las compras de una bolsa van en una sola moneda y elegiste ${[...monedas].join(' y ')}.`);

  const creada = (await pool.query(
    `insert into bolsas (nombre, notas, created_by) values ($1, $2, $3) returning id`,
    [nombre, limpiarNotas(args.notas), args.creadaPor ?? null],
  )).rows[0];
  for (const id of compras) {
    await pool.query(`insert into bolsa_deals (bolsa_id, deal_id, rol) values ($1, $2, 'llena')`, [creada.id, id]);
  }
  return leerBolsa(creada.id);
}

/** Mete un deal a una bolsa (o lo cambia de bolsa o de papel), o lo saca si `bolsaId` es null. Devuelve la bolsa como queda y un aviso si se pasó. */
export async function ponerDealEnBolsa(args: { dealId: string; bolsaId: string | null; rol?: RolEnBolsa }): Promise<{ bolsa: Bolsa | null; aviso: string | null }> {
  await asegurarTablas();
  const deal = (await pool.query(`select id, deal_name, currency from deals where id = $1`, [args.dealId])).rows[0];
  if (!deal) throw noEncontrado('Ese deal ya no existe');

  if (args.bolsaId === null) {
    await pool.query(`delete from bolsa_deals where deal_id = $1`, [args.dealId]);
    return { bolsa: null, aviso: null };
  }
  if (!esRolBolsa(args.rol)) throw malaPeticion('Di si el deal llena la bolsa o se paga con ella.');

  const destino = (await listarBolsas()).bolsas.find(b => b.id === args.bolsaId);
  if (!destino) throw noEncontrado('Esa bolsa ya no existe');
  const otros = destino.miembros.filter(m => m.dealId !== args.dealId);
  const monedaBolsa = monedaDeBolsa(otros);
  const monedaDeal = monedaCorta(deal.currency);
  if (monedaBolsa && monedaBolsa !== monedaDeal) {
    throw malaPeticion(`La bolsa «${destino.nombre}» es en ${monedaBolsa} y «${deal.deal_name ?? 'este deal'}» en ${monedaDeal}: una bolsa va en una sola moneda.`);
  }

  await pool.query(
    `insert into bolsa_deals (bolsa_id, deal_id, rol) values ($1, $2, $3)
     on conflict (deal_id) do update set bolsa_id = excluded.bolsa_id, rol = excluded.rol, updated_at = now()`,
    [args.bolsaId, args.dealId, args.rol],
  );
  const bolsa = await leerBolsa(args.bolsaId);
  const aviso = args.rol === 'usa' ? avisoSiSePasa(bolsa, bolsa.nombre, bolsa.moneda) : null;
  return { bolsa, aviso };
}

/** Borra la bolsa. Los deals no se tocan: solo dejan de estar agrupados. */
export async function borrarBolsa(id: string): Promise<{ deals: number }> {
  await asegurarTablas();
  const n = (await pool.query(`select count(*)::int as n from bolsa_deals where bolsa_id = $1`, [id])).rows[0]?.n ?? 0;
  const r = await pool.query(`delete from bolsas where id = $1 returning id`, [id]);
  if (!r.rows.length) throw noEncontrado('Esa bolsa ya no existe');
  return { deals: Number(n) };
}
