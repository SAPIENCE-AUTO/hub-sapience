// Pruebas de la columna «Prework» de la tabla de Reclutamiento (docs/prework.md, «En la tabla de Reclutamiento»), con datos
// inventados y una base en memoria (PGlite) con el esquema real y el SQL real del Prework. Nada sale a internet.
//
// Lo que cuidan: qué fila es cada persona (la de la invitación, y si no, por correo; nunca una fila borrada), qué preworks salen
// (solo activos, con algo publicado y con alguien en la tabla), que la pastilla diga lo mismo que Seguimiento («Al día 1/2»,
// «Atrasada», «No ha entrado», «Fuera») más «Dejó de contestar» después de dos recordatorios, el resumen de cada grupo, las
// frases del detalle, que el endpoint cumpla su esquema y no truene sin las tablas, y que «Abrir en Prework» lleve a Seguimiento.
// Y el punto de cada día (lo que se ve de un vistazo) y la columna en la vista que se comparte por liga con los reclutadores.
// uso: node server/node_modules/.bin/tsx server/scripts/test-prework-reclutamiento.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { DATE_OID, NUMERIC_OID, TIMESTAMPTZ_OID, parseDate, parseNumeric, parseTimestamptz } from '../compat/datetimeParsers';

process.env.STRICT_OUTPUT = 'true';

const rec = await import('../../src/lib/prework/reclutamiento');
const { tieneTodoTools } = await import('../../src/lib/toolsAcceso');
const { sumarDias } = await import('../../src/lib/prework/tipos');
const { fechaHoyMexico } = await import('../preworkDate');
const { SQL_PREWORK } = await import('./add-prework-tables');
const { SQL_PREWORK_V2 } = await import('./add-prework-v2');
const { SQL_PREWORK_V3 } = await import('./add-prework-v3');
const { SQL_PREWORK_V4 } = await import('./add-prework-v4');
const { SQL_PREWORK_V5 } = await import('./add-prework-v5');
const { SQL_PREWORK_V6 } = await import('./add-prework-v6');
const { SQL_PREWORK_V7 } = await import('./add-prework-v7');
const endpoint = (await import('../../src/api/getPreworkReclutamiento')).default as unknown as { run: (input: any, context: any) => Promise<any> };
const vistaCompartida = (await import('../../src/api/getSharedViewData')).default as unknown as { run: (input: any, context: any) => Promise<any> };

let n = 0;
let fallas = 0;
async function prueba(nombre: string, fn: () => void | Promise<void>) {
  n++;
  try {
    await fn();
    console.log(`ok   ${nombre}`);
  } catch (e) {
    fallas++;
    console.log(`FALLA ${nombre}: ${process.env.VERBOSO ? (e as Error).stack : (e as Error).message.split('\n')[0]}`);
  }
}

// ── Base en memoria con el SQL real ───────────────────────────────────────────────────────────────────────────────────
const parsers = { [DATE_OID]: parseDate, [TIMESTAMPTZ_OID]: parseTimestamptz, [NUMERIC_OID]: parseNumeric };
const esquema = fs.readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8')
  .replace(/create extension if not exists pg_trgm;.*/g, '')
  .replace(/create index on recruitment_rows using gin \(participant_name gin_trgm_ops\);/, '');
const conectar = (pg: PGlite) => {
  const q = async (sql: string, params?: unknown[]) => {
    const r = await pg.query(sql, params as any);
    return { ...r, rowCount: r.affectedRows ?? r.rows.length };
  };
  (pool as any).query = q;
  (pool as any).connect = async () => ({ query: q, release: () => {} });
};
const pg = await PGlite.create({ parsers });
await pg.exec(esquema);
for (const lote of [SQL_PREWORK, SQL_PREWORK_V2, SQL_PREWORK_V3, SQL_PREWORK_V4, SQL_PREWORK_V5, SQL_PREWORK_V6, SQL_PREWORK_V7]) {
  for (const sql of lote) await pg.exec(sql);
}
conectar(pg);
const una = async (sql: string, params: unknown[] = []) => (await pg.query<any>(sql, params as any)).rows[0];

const hoy = fechaHoyMexico();
const ayer = sumarDias(hoy, -1);
const manana = sumarDias(hoy, 1);
const equipo = { user: { id: 'u-1', email: 'coordinadora@ejemplo.test', role: 'Coordinador' } } as any;

// ── Datos inventados ──────────────────────────────────────────────────────────────────────────────────────────────────
const proyecto = await una(`insert into projects (project_code, full_name, status) values ('PRY-901', 'Cenas 2027', 'En curso') returning id`);
const estudio = await una(`insert into prework_estudios (proyecto_id, nombre, activo) values ($1, 'Prework cenas', true) returning id`, [proyecto.id]);
const apagado = await una(`insert into prework_estudios (proyecto_id, nombre, activo) values ($1, 'Apagado', false) returning id`, [proyecto.id]);
const borrador = await una(`insert into prework_estudios (proyecto_id, nombre, activo) values ($1, 'Solo borradores', true) returning id`, [proyecto.id]);
const ajeno = await una(`insert into prework_estudios (proyecto_id, nombre, activo) values ($1, 'Gente de fuera', true) returning id`, [proyecto.id]);

const mision = (estudioId: string, titulo: string, fecha: string, estado = 'publicada') =>
  una(`insert into prework_misiones (prework_estudio_id, titulo, tipo, modo_programacion, fecha_lanzamiento, estado) values ($1, $2, 'voz', 'fecha_fija', $3, $4) returning id`, [estudioId, titulo, fecha, estado]);
const d1 = await mision(estudio.id, 'Tu cena de ayer', ayer);
const d2 = await mision(estudio.id, 'Nota de voz de la sobremesa', hoy);
await mision(estudio.id, 'Tu despensa', manana);
await mision(apagado.id, 'Algo', ayer);
await mision(borrador.id, 'En borrador', ayer, 'borrador');
await mision(ajeno.id, 'Algo publicado', ayer);

const fila = async (nombre: string, email: string, borrada?: string) =>
  (await una(`insert into recruitment_rows (project_code, participant_name, email, phone, deleted_at) values ('PRY-901', $1, $2, '55 1234 5678', $3) returning id`, [nombre, email, borrada ?? ''])).id as string;
const rAna = await fila('Ana Ejemplo', 'ana@ejemplo.test');
const rBeto = await fila('Beto Ejemplo', '  BETO@Ejemplo.test ');
const rCarlaBorrada = await fila('Carla vieja', 'carla@ejemplo.test', '2026-12-01T10:00:00.000Z');
const rCarla = await fila('Carla Ejemplo', 'carla@ejemplo.test');
const rDani = await fila('Dani Ejemplo', 'dani@ejemplo.test');
const rEli = await fila('Eli Ejemplo', 'eli@ejemplo.test');
const rFer = await fila('Fer Ejemplo', 'fer@ejemplo.test');
// Una fila de otro proyecto con el mismo correo que Ana: nunca se toma.
await una(`insert into recruitment_rows (project_code, participant_name, email) values ('PRY-999', 'Ana en otro', 'ana@ejemplo.test') returning id`);

const persona = async (email: string, nombre: string) => (await una(`insert into prework_participantes (email, nombre) values ($1, $2) returning id`, [email, nombre])).id as string;
const asignar = (p: string, e: string, extra: { fila?: string | null; inicio?: string | null; incluido?: boolean; estado?: string } = {}) =>
  pg.query(
    `insert into prework_asignaciones (prework_participante_id, prework_estudio_id, recruitment_row_id, fecha_inicio, incluido, estado_participacion, invitado_at)
     values ($1, $2, $3, $4, $5, $6, now() - interval '3 days')`,
    [p, e, extra.fila ?? null, extra.inicio ?? null, extra.incluido ?? true, extra.estado ?? 'activo'],
  );
const entregar = (m: string, p: string, e: string) =>
  pg.query(`insert into prework_respuestas (mision_id, prework_participante_id, prework_estudio_id, estado, entregada_at) values ($1, $2, $3, 'entregada', now())`, [m, p, e]);

const ana = await persona('ana@ejemplo.test', 'Ana');
const beto = await persona('beto@ejemplo.test', 'Beto');
const carla = await persona('carla@ejemplo.test', 'Carla');
const dani = await persona('dani@ejemplo.test', 'Dani');
const eli = await persona('eli@ejemplo.test', 'Eli');
const nadie = await persona('nadie@ejemplo.test', 'Sin fila');
await asignar(ana, estudio.id, { fila: rAna, inicio: ayer });
await asignar(beto, estudio.id, { inicio: ayer });
await asignar(carla, estudio.id, { fila: rCarlaBorrada, inicio: ayer });
await asignar(dani, estudio.id);
await asignar(eli, estudio.id, { incluido: false });
await asignar(ana, apagado.id, { fila: rAna, inicio: ayer });
await asignar(ana, borrador.id, { fila: rAna, inicio: ayer });
await asignar(nadie, ajeno.id, { inicio: ayer });
await entregar(d1.id, ana, estudio.id);
await entregar(d1.id, carla, estudio.id);
await entregar(d2.id, carla, estudio.id);
// Dani no ha entrado y ya le llegaron dos recordatorios: dejó de contestar.
for (const dias of [2, 1]) {
  await pg.query(
    `insert into prework_avisos (prework_estudio_id, prework_participante_id, fecha, tipo, enviado_at) values ($1, $2, $3, 'no_entra', now() - ($4 || ' days')::interval)`,
    [estudio.id, dani, sumarDias(hoy, -dias), String(dias)],
  );
}

// ── Qué fila es cada persona ──────────────────────────────────────────────────────────────────────────────────────────
await prueba('la fila de la invitación gana; si no hay, se busca por correo sin importar mayúsculas ni espacios', () => {
  const m = rec.ligarPersonasAFilas(
    [
      { participanteId: 'a', recruitmentRowId: 'f1', email: 'otra@ejemplo.test' },
      { participanteId: 'b', email: 'BETO@ejemplo.test ' },
      { participanteId: 'c', recruitmentRowId: 'borrada', email: 'carla@ejemplo.test' },
      { participanteId: 'd', email: 'nadie@ejemplo.test' },
    ],
    [{ id: 'f1', email: 'ana@ejemplo.test' }, { id: 'f2', email: ' beto@ejemplo.test' }, { id: 'f3', email: 'carla@ejemplo.test' }],
  );
  assert.deepEqual(m.get('a'), ['f1']);
  assert.deepEqual(m.get('b'), ['f2']);
  assert.deepEqual(m.get('c'), ['f3'], 'la fila de la invitación ya no está: se busca por correo');
  assert.equal(m.has('d'), false);
});

await prueba('una fila es de una sola persona: la ligada por la invitación gana a la que solo coincide por correo', () => {
  const m = rec.ligarPersonasAFilas(
    [{ participanteId: 'por-correo', email: 'ana@ejemplo.test' }, { participanteId: 'invitada', recruitmentRowId: 'f1', email: 'ana.vieja@ejemplo.test' }],
    [{ id: 'f1', email: 'ana@ejemplo.test' }],
  );
  assert.deepEqual(m.get('invitada'), ['f1']);
  assert.equal(m.has('por-correo'), false);
});

// ── La pastilla, el resumen y las frases ──────────────────────────────────────────────────────────────────────────────
const base: rec.PreworkDeFila = { rowId: 'r', estudioId: 'e', situacion: 'al_dia', dejoDeContestar: false, entregadas: 2, abiertas: 2, dias: [] };

await prueba('la pastilla dice lo mismo que Seguimiento, con la cuenta solo al día o atrasada', () => {
  assert.equal(rec.TEXTO_PASTILLA[rec.clavePastilla(base)], 'Al día');
  assert.equal(rec.cuentaDePastilla(base), '2/2');
  assert.equal(rec.cuentaDePastilla({ ...base, situacion: 'atrasada', entregadas: 1, abiertas: 3 }), '1/3');
  assert.equal(rec.cuentaDePastilla({ ...base, abiertas: 0, entregadas: 0 }), undefined, 'sin misiones abiertas no hay «0/0»');
  assert.equal(rec.cuentaDePastilla({ ...base, situacion: 'sin_entrar' }), undefined);
  assert.equal(rec.TEXTO_PASTILLA[rec.clavePastilla({ ...base, situacion: 'fuera' })], 'Fuera');
});

await prueba('«Dejó de contestar» manda sobre atrasada y sobre no ha entrado', () => {
  const dejo = { ...base, situacion: 'atrasada' as const, dejoDeContestar: true };
  assert.equal(rec.clavePastilla(dejo), 'dejo');
  assert.equal(rec.TEXTO_PASTILLA.dejo, 'Dejó de contestar');
  assert.equal(rec.cuentaDePastilla(dejo), undefined);
});

await prueba('la ayuda de la pastilla siempre dice que se toca para ver el detalle', () => {
  for (const f of [base, { ...base, situacion: 'atrasada' as const }, { ...base, situacion: 'sin_entrar' as const }, { ...base, situacion: 'fuera' as const }, { ...base, dejoDeContestar: true, situacion: 'atrasada' as const }]) {
    assert.match(rec.ayudaDePastilla(f), /Toca para ver el detalle\.$/);
  }
  assert.match(rec.ayudaDePastilla(base), /^Entregó 2 de 2 misiones abiertas\./);
});

await prueba('el resumen del grupo cuenta como las pastillas, sin ceros y sin «·»', () => {
  const filas: rec.PreworkDeFila[] = [
    base, base, { ...base, situacion: 'atrasada' }, { ...base, situacion: 'atrasada', dejoDeContestar: true },
    { ...base, situacion: 'sin_entrar' }, { ...base, situacion: 'fuera' },
  ];
  assert.equal(rec.resumenDeGrupo(filas), '2 al día, 1 atrasada, 1 dejó de contestar, 1 sin entrar, 1 fuera');
  assert.equal(rec.resumenDeGrupo([{ ...base, situacion: 'atrasada' }, { ...base, situacion: 'atrasada' }]), '2 atrasadas');
  assert.equal(rec.resumenDeGrupo([]), null);
  assert.ok(!rec.resumenDeGrupo(filas)!.includes('·'));
});

await prueba('las frases del detalle dicen qué le falta y de qué día', () => {
  const dias = (estados: [rec.DiaDeFila['estado'], string][]) => estados.map(([estado, abreEl], i) => ({ dia: i + 1, estado, abiertas: 1, entregadas: estado === 'entrego' ? 1 : 0, pendientes: [], abreEl }));
  const atrasada = { ...base, situacion: 'atrasada' as const, dias: dias([['pendiente', sumarDias(hoy, -2)], ['parcial', ayer], ['pendiente', hoy]]) };
  assert.equal(rec.fraseDeFila(atrasada, hoy), 'Va atrasada: le falta lo de los días 1 y 2.');
  const deHoy = { ...base, dias: dias([['entrego', ayer], ['pendiente', hoy]]) };
  assert.equal(rec.fraseDeFila(deHoy, hoy), 'Va al día. Hoy se le abrió lo del día 2 y todavía no lo entrega.');
  assert.equal(rec.fraseDeFila({ ...base, dias: dias([['entrego', ayer]]) }, hoy), 'Va al día: entregó 2 de 2 misiones abiertas.');
  assert.equal(rec.fraseDeFila({ ...base, situacion: 'sin_entrar' }, hoy), 'Todavía no entra al prework con su correo.');
  assert.equal(rec.fraseDeFila({ ...base, situacion: 'fuera', motivoFuera: 'pausada' }, hoy), 'Su prework está en pausa: no cuenta en el avance.');
  assert.equal(rec.fraseDeFila({ ...base, situacion: 'fuera', motivoFuera: 'abandono' }, hoy), 'Se marcó que abandonó el prework: no cuenta en el avance.');
  assert.equal(rec.fraseDeFila({ ...base, situacion: 'fuera', motivoFuera: 'excluida' }, hoy), 'La quitaron de este prework: no cuenta en el avance.');
  const dejo = { ...atrasada, dejoDeContestar: true, avisos: { enviados: 2, sinRespuesta: 2 } };
  assert.equal(rec.fraseDeFila(dejo, hoy), 'Le llegaron 2 recordatorios sin respuesta y ya no se le mandan más. Le falta lo de los días 1 y 2.');
});

await prueba('cuándo se abre cada día, desde hoy', () => {
  const d = (abreEl?: string, estado: rec.DiaDeFila['estado'] = 'pendiente') => ({ dia: 1, estado, abiertas: 0, entregadas: 0, pendientes: [], ...(abreEl ? { abreEl } : {}) });
  assert.equal(rec.cuandoAbre(d(hoy), hoy), 'se abrió hoy');
  assert.match(rec.cuandoAbre(d(ayer), hoy), /^se abrió el \d+ \w+/);
  assert.match(rec.cuandoAbre(d(manana, 'futuro'), hoy), /^se abre el \d+ \w+/);
  assert.equal(rec.cuandoAbre(d(undefined, 'sin_entrar'), hoy), 'se abre cuando entre');
});

await prueba('con misiones que cuentan desde que entra, quien no ha entrado sale «No ha entrado»', () => {
  const r = rec.armarPreworkDeReclutamiento({
    estudios: [{ id: 'e', nombre: 'Relativo', activo: true }],
    misiones: [{ id: 'm1', estudioId: 'e', titulo: 'Día uno', dia: 1, estado: 'publicada', modoProgramacion: 'relativo_inicio', diaRelativo: 1 }],
    asignaciones: [{ estudioId: 'e', participanteId: 'p', email: 'p@ejemplo.test', incluido: true, estadoParticipacion: 'activo' }],
    entregas: [],
    filas: [{ id: 'f', email: 'p@ejemplo.test' }],
    avisos: new Map(),
    hoy,
  });
  assert.equal(r.filas[0].situacion, 'sin_entrar');
  assert.equal(r.filas[0].dias[0].estado, 'sin_entrar');
  assert.equal(rec.cuandoAbre(r.filas[0].dias[0], hoy), 'se abre cuando entre');
});

// ── Contra la base: el endpoint ───────────────────────────────────────────────────────────────────────────────────────
const r = await endpoint.run({ projectCode: 'PRY-901' }, equipo);
const de = (rowId: string) => r.filas.filter((f: rec.PreworkDeFila) => f.rowId === rowId);

await prueba('solo sale el prework activo, con algo publicado y con alguien en la tabla', () => {
  assert.deepEqual(r.estudios.map((e: rec.EstudioEnReclutamiento) => e.nombre), ['Prework cenas']);
  assert.equal(r.estudios[0].dias, 3);
  assert.ok(r.filas.every((f: rec.PreworkDeFila) => f.estudioId === estudio.id));
});

await prueba('Ana va al día con 1 de 2, y hoy se le abrió el día 2', () => {
  const [f] = de(rAna);
  assert.equal(f.situacion, 'al_dia');
  assert.equal(rec.cuentaDePastilla(f), '1/2');
  assert.deepEqual(f.dias.map((d: rec.DiaDeFila) => d.estado), ['entrego', 'pendiente', 'futuro']);
  assert.deepEqual(f.dias[1].pendientes, ['Nota de voz de la sobremesa']);
  assert.equal(f.fechaInicio, ayer);
  assert.ok(f.ultimaEntregaAt);
  assert.equal(rec.fraseDeFila(f, hoy), 'Va al día. Hoy se le abrió lo del día 2 y todavía no lo entrega.');
});

await prueba('Beto se encuentra por correo y va atrasado con 0 de 2', () => {
  const [f] = de(rBeto);
  assert.equal(f.situacion, 'atrasada');
  assert.equal(rec.cuentaDePastilla(f), '0/2');
  assert.deepEqual(f.dias[0].pendientes, ['Tu cena de ayer']);
  assert.equal(rec.fraseDeFila(f, hoy), 'Va atrasada: le falta lo del día 1.');
});

await prueba('Carla: su fila borrada no se usa; sale en la viva con el mismo correo, al día 2/2', () => {
  assert.equal(de(rCarlaBorrada).length, 0);
  const [f] = de(rCarla);
  assert.equal(f.situacion, 'al_dia');
  assert.equal(rec.cuentaDePastilla(f), '2/2');
});

await prueba('Dani no entra y ya le llegaron dos recordatorios: «Dejó de contestar»', () => {
  const [f] = de(rDani);
  assert.equal(f.dejoDeContestar, true);
  assert.equal(rec.clavePastilla(f), 'dejo');
  assert.equal(f.avisos?.sinRespuesta, 2);
  assert.match(rec.fraseDeFila(f, hoy), /^Le llegaron 2 recordatorios sin respuesta y ya no se le mandan más\./);
});

await prueba('Eli está excluida: «Fuera», y Fer no está en el prework: sin pastilla', () => {
  const [f] = de(rEli);
  assert.equal(f.situacion, 'fuera');
  assert.equal(f.motivoFuera, 'excluida');
  assert.equal(de(rFer).length, 0);
});

await prueba('la respuesta solo trae el avance: nada de correos, nombres ni lo que mandó la persona', () => {
  const texto = JSON.stringify(r);
  assert.ok(!texto.includes('@ejemplo.test'));
  assert.ok(!/"(nombre|email|contenido|archivos|transcripcion)"\s*:/.test(texto.replace(/"estudios":\[[^\]]*\]/, '')));
});

await prueba('un proyecto sin prework devuelve vacío', async () => {
  assert.deepEqual(await endpoint.run({ projectCode: 'PRY-999' }, equipo), { estudios: [], filas: [] });
});

await prueba('si faltan las tablas del Prework, la columna no sale y nada truena', async () => {
  const sinPrework = await PGlite.create({ parsers });
  await sinPrework.exec(esquema);
  conectar(sinPrework);
  try {
    assert.deepEqual(await endpoint.run({ projectCode: 'PRY-901' }, equipo), { estudios: [], filas: [] });
  } finally {
    conectar(pg);
  }
});

await prueba('pide sesión', async () => {
  await assert.rejects(() => endpoint.run({ projectCode: 'PRY-901' }, { user: null }));
});

// ── Un punto por día ──────────────────────────────────────────────────────────────────────────────────────────────────
await prueba('cada día tiene su punto: entregó, una parte, atrasado, abierto, todavía no y sin entrar', () => {
  const d = (estado: rec.DiaDeFila['estado'], abreEl?: string) => ({ dia: 2, estado, abiertas: 1, entregadas: 0, pendientes: [], ...(abreEl ? { abreEl } : {}) });
  assert.equal(rec.clavePunto(d('entrego', ayer), hoy), 'entrego');
  assert.equal(rec.clavePunto(d('parcial', hoy), hoy), 'parcial', 'una parte de lo de hoy: a tiempo');
  assert.equal(rec.clavePunto(d('parcial', ayer), hoy), 'parcial_atrasado', 'una parte de un día que ya pasó: en rojo');
  assert.equal(rec.clavePunto(d('parcial', ayer), hoy, 'fuera'), 'parcial');
  assert.equal(rec.clavePunto(d('pendiente', ayer), hoy), 'atrasado');
  assert.equal(rec.clavePunto(d('pendiente', hoy), hoy), 'abierto', 'lo que se abrió hoy todavía está a tiempo');
  assert.equal(rec.clavePunto(d('pendiente', ayer), hoy, 'fuera'), 'abierto', 'quien está fuera no va atrasada');
  assert.equal(rec.clavePunto(d('futuro', manana), hoy), 'futuro');
  assert.equal(rec.clavePunto(d('sin_entrar'), hoy), 'sin_entrar');
  assert.equal(rec.tituloDePunto(d('pendiente', ayer), hoy), 'Día 2, atrasado: ya pasó y no ha entregado');
  assert.equal(rec.tituloDePunto(d('entrego', ayer), hoy), 'Día 2, entregó todo');
  assert.deepEqual([...rec.LEYENDA_PUNTOS].sort(), Object.keys(rec.TEXTO_PUNTO).sort(), 'la leyenda explica todos los puntos');
});

await prueba('con la base: los puntos de Ana y Beto', () => {
  const puntos = (rowId: string) => { const [f] = de(rowId); return f.dias.map((d: rec.DiaDeFila) => rec.clavePunto(d, hoy, f.situacion)); };
  assert.deepEqual(puntos(rAna), ['entrego', 'abierto', 'futuro']);
  assert.deepEqual(puntos(rBeto), ['atrasado', 'abierto', 'futuro']);
  assert.deepEqual(puntos(rEli), ['abierto', 'abierto', 'futuro'], 'Eli está fuera: nada en rojo');
});

// ── La vista que se comparte por liga (los reclutadores de fuera) ─────────────────────────────────────────────────────
await pg.query(`update recruitment_rows set board_name = 'Filtro cenas' where project_code in ('PRY-901', 'PRY-999')`);
const compartir = (token: string, proyecto: string, o: { visibles?: string[]; ocultasInterna?: string[] }) => pg.query(
  `insert into shared_views (view_name, project_code, board_name, token, visible_columns_json, active, type, filters_json) values ($1, $2, 'Filtro cenas', $3, $4, true, 'External', '{}')`,
  [`Vista ${token}`, proyecto, token, o.visibles ? JSON.stringify(o.visibles) : null],
).then(() => o.ocultasInterna && pg.query(
  `insert into shared_views (view_name, project_code, board_name, shared_token, filters_json, active, type) values ($1, $2, 'Filtro cenas', $3, $4, true, 'Internal')`,
  [`Interna ${token}`, proyecto, token, JSON.stringify({ hiddenColumns: o.ocultasInterna })],
));
await compartir('CON-PREWORK', 'PRY-901', { visibles: ['participantName', 'phone', 'prework'] });
await compartir('SIN-PREWORK', 'PRY-901', { visibles: ['participantName', 'phone'] });
await compartir('LIGADA', 'PRY-901', { ocultasInterna: ['idNumber'] });
await compartir('LIGADA-OCULTA', 'PRY-901', { ocultasInterna: ['idNumber', 'prework'] });
await compartir('OTRO-PROYECTO', 'PRY-999', { ocultasInterna: ['idNumber'] });
const anonimo = { user: null, ip: '198.51.100.20', userAgent: 'Mozilla/5.0 (Prueba)' } as any;
const ver = (token: string) => vistaCompartida.run({ token }, anonimo);
const porNombre = (v: any) => Object.fromEntries(v.rows.map((x: any) => [x.participantName, x.prework ?? null]));

await prueba('vista compartida con la columna «Prework»: cada persona con sus días, sin el nombre de las misiones ni correos', async () => {
  const v = await ver('CON-PREWORK');
  assert.deepEqual(v.visibleColumns, ['participantName', 'phone', 'prework']);
  assert.deepEqual(v.preworkEstudios.map((e: any) => e.nombre), ['Prework cenas']);
  const p = porNombre(v);
  assert.equal(p['Ana Ejemplo'][0].situacion, 'al_dia');
  assert.equal(p['Beto Ejemplo'][0].situacion, 'atrasada');
  assert.equal(p['Dani Ejemplo'][0].dejoDeContestar, true);
  assert.equal(p['Fer Ejemplo'], null, 'quien no está en el prework no trae nada');
  const texto = JSON.stringify(v.rows.map((x: any) => x.prework ?? null));
  assert.ok(!texto.includes('Tu cena de ayer') && !texto.includes('Nota de voz'), 'no van los nombres de las misiones');
  assert.ok(!texto.includes('@ejemplo.test'), 'no van correos dentro del avance');
});

await prueba('sin la columna marcada, la vista compartida no trae nada del prework', async () => {
  const v = await ver('SIN-PREWORK');
  assert.ok(!v.visibleColumns.includes('prework'));
  assert.equal(v.preworkEstudios, undefined);
  assert.ok(v.rows.every((x: any) => x.prework === undefined));
});

await prueba('ligada a una vista interna: sale si la interna no la esconde; escondida, no', async () => {
  assert.ok((await ver('LIGADA')).visibleColumns.includes('prework'));
  const oculta = await ver('LIGADA-OCULTA');
  assert.ok(!oculta.visibleColumns.includes('prework'));
  assert.ok(oculta.rows.every((x: any) => x.prework === undefined));
});

await prueba('un proyecto sin prework lanzado no muestra una columna «Prework» vacía en sus vistas compartidas', async () => {
  const v = await ver('OTRO-PROYECTO');
  assert.equal(v.found, true);
  assert.ok(!v.visibleColumns.includes('prework'));
});

// ── El título, la liga y quién puede abrir Prework ─────────────────────────────────────────────────────────────────────
await prueba('«Prework» si hay uno; con varios, el nombre de cada uno', () => {
  assert.equal(rec.tituloDeColumna({ id: 'e', nombre: 'Oleada 1', dias: 3 }, 1), 'Prework');
  assert.equal(rec.tituloDeColumna({ id: 'e', nombre: 'Oleada 1', dias: 3 }, 2), 'Prework: Oleada 1');
});

await prueba('«Abrir en Prework» lleva a Seguimiento de ese prework, con el código escapado', () => {
  assert.equal(rec.ligaASeguimiento('PRY 901', 'abc-123'), '/operacion/proyectos/PRY%20901?tab=tools&tool=prework&estudio=abc-123&seccion=seguimiento');
});

await prueba('solo quien tiene todo Tools ve «Abrir en Prework»', () => {
  assert.equal(tieneTodoTools('sergio@sapience.com.mx'), true);
  assert.equal(tieneTodoTools('coordinadora@ejemplo.test'), false);
  assert.equal(tieneTodoTools(undefined), false);
});

console.log(`\n${n - fallas}/${n} pruebas pasan`);
if (fallas) process.exit(1);
