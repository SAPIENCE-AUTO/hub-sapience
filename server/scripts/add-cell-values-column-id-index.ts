// Índice sobre cell_values (column_id) (dic 2026): buscar las celdas de UNA columna sin saber el tablero (deleteBoardColumn.ts al borrar una columna, duplicateGroup.ts
// al duplicar un grupo, limpiezas por columna) no tenía índice propio: el índice (board_id, row_id, column_id) solo sirve si se conoce board_id, así que Postgres recorría
// ENTERO ese índice (1.2 GB): de 20 a 90 s y de 0.4 a 1.2 GB leídos del disco por búsqueda (≈190 GB en 4 meses; es lo que más gasta hoy el «Disk IO Budget» de Supabase).
// El DDL declarativo ya vive en schema.sql (generado por generate.py): este script hace el CREATE real sobre la tabla ya existente.
//
//  · create index CONCURRENTLY: no bloquea lecturas ni escrituras mientras se construye (cell_values tiene ≈6.6 M de filas y la usa todo el grid).
//  · Idempotente: si ya existe y es válido no hace nada; si quedó a medias (inválido: una conexión cortada, un cancelar) lo borra y lo vuelve a construir.
//  · No cambia ni borra datos. No se ejecuta solo.
//  · Lee la tabla dos veces (≈1.5 GB cada vez) y escribe ≈0.4 GB de temporales del ordenamiento: córrelo con la base tranquila. Tarda unos minutos.
//  · Muestra el avance cada 10 s y, al final, comprueba con EXPLAIN que las búsquedas por columna ya usan el índice nuevo.
//  · Mantén la computadora despierta mientras corre (caffeinate -i): si la conexión se corta, el índice queda inválido y la siguiente corrida lo rehace.
//
// Uso: cd server && PG_POOL_MAX=3 npx tsx --env-file=../.env scripts/add-cell-values-column-id-index.ts [--solo-ver]
//      --solo-ver  solo dice cómo está (no crea nada)
import { pool } from '../compat/db';

const INDEX = 'cell_values_column_id_idx';
const SOLO_VER = process.argv.includes('--solo-ver');
const hora = () => new Date().toLocaleTimeString('es-MX', { timeZone: 'America/Mexico_City', hour12: false });
const log = (...a: unknown[]) => console.log(`[${hora()}]`, ...a);

type Cliente = { query: (sql: string, p?: unknown[]) => Promise<{ rows: any[] }> };

async function estadoDelIndice(c: Cliente) {
  const { rows } = await c.query(
    `select i.indisvalid valido, i.indisready listo, pg_relation_size(i.indexrelid) bytes
       from pg_index i where i.indexrelid = to_regclass($1)`, [INDEX]);
  return rows[0] as { valido: boolean; listo: boolean; bytes: string } | undefined;
}

/** Plan (sin ejecutar) de las búsquedas que motivaron el índice. Devuelve true si todas usan el índice nuevo. */
async function comprobarPlanes(c: Cliente) {
  const { rows } = await c.query(`select column_id from cell_values where column_id is not null limit 1`);
  const col = String(rows[0]?.column_id ?? '').replace(/'/g, '');
  if (!col) { log('⚠ no encontré una columna de ejemplo para comprobar los planes'); return false; }
  const consultas: Array<[string, string]> = [
    ['celdas de una columna (borrar columna)', `select id from cell_values where column_id = '${col}' limit 1000`],
    ['celdas de una columna con valor «1» (duplicar grupo / borrar columna)', `select id from cell_values where column_id = '${col}' and text_value = '1' limit 1000`],
  ];
  let todas = true;
  for (const [nombre, sql] of consultas) {
    const plan = (await c.query(`explain ${sql}`)).rows.map(r => r['QUERY PLAN'] as string);
    const usa = plan.some(l => l.includes(INDEX));
    todas = todas && usa;
    log(`${usa ? '✅' : '⚠'} ${nombre}: ${usa ? `usa ${INDEX}` : 'NO usa el índice nuevo'}`);
    if (!usa) plan.slice(0, 6).forEach(l => log('     ', l));
  }
  // Una lectura real y chica (≤1000 filas por índice) para ver el tiempo que tarda ahora.
  const t0 = Date.now();
  const { rows: leidas } = await c.query(`select id from cell_values where column_id = '${col}' limit 1000`);
  log(`   lectura real de ${leidas.length} celdas de esa columna: ${Date.now() - t0} ms (antes: decenas de segundos)`);
  return todas;
}

async function main() {
  const build = await pool.connect();   // una sola conexión para construir (el modo «session» del pooler conserva los SET)
  const watch = await pool.connect();   // otra para ver el avance
  let avisoFinal = 0;
  try {
    await build.query(`set application_name = 'add-cell-values-column-id-index'`);
    await build.query(`set statement_timeout = 0`);              // el pool trae 30 s: construir el índice tarda minutos
    await build.query(`set maintenance_work_mem = '128MB'`);     // por omisión 32 MB: el ordenamiento escribiría más temporales

    const antes = await estadoDelIndice(build);
    if (antes?.valido) {
      log(`✅ ${INDEX} ya existe y es válido (${(Number(antes.bytes) / 1e6).toFixed(0)} MB). Nada que crear.`);
      await comprobarPlanes(build);
      return;
    }
    if (antes && !antes.valido) {
      log(`⚠ ${INDEX} existe pero está INVÁLIDO (una construcción anterior se cortó).`);
      if (SOLO_VER) { log('   (--solo-ver: no se toca). La siguiente corrida lo borra y lo rehace.'); return; }
      log('   Lo borro (drop index concurrently) y lo vuelvo a construir.');
      await build.query(`drop index concurrently if exists ${INDEX}`);
    } else {
      log(`${INDEX} no existe todavía.`);
    }
    const { rows: [t] } = await build.query(
      `select pg_size_pretty(pg_table_size('cell_values')) tabla, pg_size_pretty(pg_indexes_size('cell_values')) indices, (select reltuples::bigint from pg_class where oid = 'cell_values'::regclass) filas`);
    log(`cell_values: tabla ${t.tabla}, índices ${t.indices}, ≈${Number(t.filas).toLocaleString('es-MX')} filas.`);
    if (SOLO_VER) { log('--solo-ver: no se crea nada.'); return; }

    // Avance cada 10 s (otra conexión, solo lectura).
    let previo: { fase: string; hecho: number; en: number } | null = null;
    let ultimoAviso = 0;
    const ticker = setInterval(async () => {
      try {
        const { rows } = await watch.query(
          `select phase, blocks_total, blocks_done, tuples_total, tuples_done, lockers_total, lockers_done from pg_stat_progress_create_index where relid = 'cell_values'::regclass`);
        const r = rows[0];
        if (!r) return;
        const ahora = Date.now();
        const hecho = Number(r.blocks_done), total = Number(r.blocks_total);
        let extra = '';
        if (total > 0) {
          extra = ` ${hecho.toLocaleString('es-MX')}/${total.toLocaleString('es-MX')} bloques (${Math.round((100 * hecho) / total)} %)`;
          if (previo && previo.fase === r.phase && ahora > previo.en && hecho >= previo.hecho)
            extra += ` · ${(((hecho - previo.hecho) * 8192) / 1e6 / ((ahora - previo.en) / 1000)).toFixed(1)} MB/s`;
        } else if (Number(r.tuples_total) > 0) {
          extra = ` ${Number(r.tuples_done).toLocaleString('es-MX')}/${Number(r.tuples_total).toLocaleString('es-MX')} filas`;
        } else if (Number(r.lockers_total) > 0) {
          extra = ` esperando ${r.lockers_done}/${r.lockers_total} transacciones`;
        }
        const cambioDeFase = !previo || previo.fase !== r.phase;
        previo = { fase: r.phase, hecho, en: ahora };
        if (cambioDeFase || ahora - ultimoAviso >= 30_000) {   // al cambiar de fase y, si no, cada 30 s
          ultimoAviso = ahora;
          log(`   avance: ${r.phase}${extra}`);
        }
      } catch (e) { /* el avance es solo informativo */ }
    }, 10_000);

    const t0 = Date.now();
    log(`Construyendo ${INDEX} (create index concurrently)…`);
    try {
      await build.query(`create index concurrently if not exists ${INDEX} on cell_values (column_id)`);
    } finally {
      clearInterval(ticker);
    }
    log(`Construido en ${((Date.now() - t0) / 1000).toFixed(0)} s.`);

    const despues = await estadoDelIndice(build);
    if (!despues?.valido) {
      log(`❌ ${INDEX} quedó ${despues ? 'INVÁLIDO' : 'sin crear'}. Vuelve a correr el script: lo borra y lo rehace.`);
      process.exitCode = 1;
      return;
    }
    log(`✅ ${INDEX} válido, ${(Number(despues.bytes) / 1e6).toFixed(0)} MB.`);
    const bien = await comprobarPlanes(build);
    avisoFinal = bien ? 0 : 2;
    if (!bien) process.exitCode = 2;
  } finally {
    build.release();
    watch.release();
    await pool.end();
    if (avisoFinal) log('⚠ El índice existe pero alguna búsqueda no lo usa: revisar los planes de arriba.');
  }
}

main().catch(e => { console.error(e); process.exit(1); });
