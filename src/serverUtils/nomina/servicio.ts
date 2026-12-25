// Nómina en «Mis pagos» (dic 2026): todo el SQL y los archivos. Cada quincena alguien de Administración sube los XML y PDF timbrados; el
// Hub lee cada XML, empareja su PDF, y la persona ve el suyo en cuanto su RFC está confirmado. La lectura del XML está en
// src/lib/nomina/cfdi.ts. Ver docs/mis-pagos.md, «Nómina».
//
// Nada de esto sale en los registros del servidor: ni RFC, ni nombres, ni montos. Los archivos viven en un bucket PRIVADO y se bajan con
// ligas firmadas de 5 minutos.
import { pool, ZiteError } from '../../../server/compat';
import { avisarA as avisarATodos } from '../../../server/avisos/push';
import { puedeEntrarACuentas, esAdminNomina, soloQuienPuedeEntrar } from '../../lib/cuentas/reglas';
import { folioEnTexto, leerReciboNomina, sugerirPersona, type ConceptoNomina, type ReciboLeido } from '../../lib/nomina/cfdi';

export interface Consulta { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }> }

const BUCKET = process.env.NOMINA_BUCKET ?? 'nomina';

/** Lo que habla con Storage y lee el texto de un PDF; las pruebas lo reemplazan por una versión en memoria. */
export const depsNomina = {
  async subir(ruta: string, datos: Buffer, tipo: string): Promise<void> {
    const { getSupabaseAdmin } = await import('../../../server/supabaseAdmin');
    const { error } = await getSupabaseAdmin().storage.from(BUCKET).upload(ruta, datos, { contentType: tipo, upsert: true });
    if (error) throw new Error(`No se pudo guardar el archivo: ${error.message}`);
  },
  async firmar(ruta: string, segundos: number, nombre: string): Promise<string> {
    const { getSupabaseAdmin } = await import('../../../server/supabaseAdmin');
    const { data, error } = await getSupabaseAdmin().storage.from(BUCKET).createSignedUrl(ruta, segundos, { download: nombre });
    if (error || !data) throw new Error(`No se pudo preparar la descarga: ${error?.message ?? 'sin datos'}`);
    return data.signedUrl;
  },
  async borrar(rutas: string[]): Promise<void> {
    const { getSupabaseAdmin } = await import('../../../server/supabaseAdmin');
    const { error } = await getSupabaseAdmin().storage.from(BUCKET).remove(rutas);
    if (error) console.warn('[nomina] no se pudieron borrar archivos de Storage:', error.message);
  },
  async textoDePdf(datos: Buffer): Promise<string> {
    const { leerItemsPdf } = await import('../conciliacion/pdf');
    const { items } = await leerItemsPdf(datos);
    return items.map((i) => i.texto).join(' ');
  },
  avisar: avisarATodos,
};

/** Los avisos de este módulo: mientras esté abierto solo para algunos, nadie más recibe uno que lo mande a una página que no puede abrir. */
async function avisarA(correos: string[], aviso: Parameters<typeof avisarATodos>[1]) {
  const a = soloQuienPuedeEntrar(correos);
  if (!a.length) return;
  try { await depsNomina.avisar(a, aviso); } catch (e) { console.warn('[nomina] no se pudo avisar al celular:', (e as Error).message); }
}

// ── acceso y tablas ─────────────────────────────────────────────────────────
export function quienNomina(context: { user?: { id?: string; email?: string } | null }): { id: string; email: string; esAdmin: boolean } {
  const id = context.user?.id;
  const email = (context.user?.email ?? '').trim().toLowerCase();
  if (!id) throw new ZiteError({ code: 'UNAUTHORIZED', message: 'Inicia sesión otra vez.' });
  if (!puedeEntrarACuentas(email)) throw new ZiteError({ code: 'FORBIDDEN', message: '«Mis pagos» todavía no está abierto.' });
  return { id, email, esAdmin: esAdminNomina(email) };
}
export function exigirAdminNomina(context: { user?: { id?: string; email?: string } | null }) {
  const q = quienNomina(context);
  if (!q.esAdmin) throw new ZiteError({ code: 'FORBIDDEN', message: 'La nómina del equipo solo la ven Ricardo, Luis, Administración y Sergio.' });
  return q;
}

export async function hayTablasNomina(db: Consulta = pool): Promise<boolean> {
  const r = await db.query(`select (to_regclass('public.nomina_recibos') is not null and to_regclass('public.nomina_personas') is not null) as ok`);
  return !!r.rows[0]?.ok;
}
async function exigirTablas(db: Consulta) {
  if (!(await hayTablasNomina(db))) throw new ZiteError({ code: 'CONFLICT', message: 'Falta crear las tablas de nómina (server/scripts/add-nomina-tables.ts).' });
}

const NOMBRE = (t: string) => `nullif(trim(coalesce(${t}.first_name, '') || ' ' || coalesce(${t}.last_name, '')), '')`;
const num = (v: unknown): number => (v == null ? 0 : Number(v));
const fechaTxt = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').slice(0, 10));

// ── lo que ve cada quien ────────────────────────────────────────────────────
export interface ReciboNomina {
  id: string;
  fechaPago: string;
  periodoInicio: string;
  periodoFin: string;
  diasPagados: number | null;
  tipoNomina: string;
  empresa: string;
  totalPercepciones: number;
  totalDeducciones: number;
  totalOtrosPagos: number;
  neto: number;
  moneda: string;
  percepciones: ConceptoNomina[];
  deducciones: ConceptoNomina[];
  otrosPagos: ConceptoNomina[];
  tienePdf: boolean;
  tieneXml: boolean;
}
function reciboDe(f: any): ReciboNomina {
  const d = (f.desglose ?? {}) as { percepciones?: ConceptoNomina[]; deducciones?: ConceptoNomina[]; otrosPagos?: ConceptoNomina[] };
  return {
    id: f.id,
    fechaPago: fechaTxt(f.fecha_pago),
    periodoInicio: fechaTxt(f.periodo_inicio ?? f.fecha_pago),
    periodoFin: fechaTxt(f.periodo_fin ?? f.fecha_pago),
    diasPagados: f.dias_pagados == null ? null : num(f.dias_pagados),
    tipoNomina: f.tipo_nomina ?? 'Ordinaria',
    empresa: f.emisor_nombre ?? '',
    totalPercepciones: num(f.total_percepciones),
    totalDeducciones: num(f.total_deducciones),
    totalOtrosPagos: num(f.total_otros_pagos),
    neto: num(f.neto),
    moneda: f.moneda ?? 'MXN',
    percepciones: d.percepciones ?? [],
    deducciones: d.deducciones ?? [],
    otrosPagos: d.otrosPagos ?? [],
    tienePdf: !!f.pdf_path,
    tieneXml: !!f.xml_path,
  };
}

/** Los recibos de una persona: los de todos sus RFC confirmados, del más nuevo al más viejo. */
export async function recibosDe(userId: string, db: Consulta = pool): Promise<ReciboNomina[]> {
  const r = await db.query(
    `select r.* from nomina_recibos r join nomina_personas p on p.rfc = r.receptor_rfc
      where p.user_id = $1 order by r.fecha_pago desc, r.created_at desc`, [userId]);
  return r.rows.map(reciboDe);
}

// ── subir los de la quincena ────────────────────────────────────────────────
export interface ArchivoSubido { nombre: string; datos: Buffer }
export interface ResultadoArchivo {
  nombre: string;
  estado: 'nuevo' | 'ya estaba' | 'pdf agregado' | 'problema';
  mensaje?: string;
  persona?: string | null;
}

const base = (nombre: string) => nombre.replace(/\.[^.]+$/, '').trim().toLowerCase();
const esPdf = (a: ArchivoSubido) => a.datos.subarray(0, 5).toString('latin1') === '%PDF-' || /\.pdf$/i.test(a.nombre);
const rutaDe = (uuid: string, fechaPago: string, ext: 'xml' | 'pdf') => `recibos/${fechaPago.slice(0, 4)}/${uuid}.${ext}`;

async function personaDeRfc(db: Consulta, rfc: string): Promise<{ userId: string; nombre: string | null; email: string | null } | null> {
  const r = await db.query(
    `select p.user_id, ${NOMBRE('u')} as nombre, u.email from nomina_personas p join users u on u.id = p.user_id where p.rfc = $1`, [rfc]);
  return r.rows[0] ? { userId: r.rows[0].user_id, nombre: r.rows[0].nombre, email: r.rows[0].email } : null;
}

async function guardarRecibo(db: Consulta, leido: ReciboLeido, xmlPath: string, quien: string): Promise<void> {
  await db.query(
    `insert into nomina_recibos (cfdi_uuid, receptor_rfc, receptor_nombre, emisor_rfc, emisor_nombre, fecha_pago, periodo_inicio, periodo_fin,
       dias_pagados, tipo_nomina, total_percepciones, total_deducciones, total_otros_pagos, neto, moneda, desglose, xml_path, subido_por)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::jsonb, $17, $18)`,
    [leido.uuid, leido.receptor.rfc, leido.receptor.nombre || null, leido.emisor.rfc || null, leido.emisor.nombre || null, leido.fechaPago,
      leido.periodoInicio, leido.periodoFin, leido.diasPagados, leido.tipoNomina, leido.totalPercepciones, leido.totalDeducciones,
      leido.totalOtrosPagos, leido.neto, leido.moneda,
      JSON.stringify({ percepciones: leido.percepciones, deducciones: leido.deducciones, otrosPagos: leido.otrosPagos }), xmlPath, quien]);
}

async function ponerPdf(db: Consulta, uuid: string, datos: Buffer): Promise<'pdf agregado' | 'ya estaba' | null> {
  const r = await db.query(`select id, fecha_pago, pdf_path from nomina_recibos where cfdi_uuid = $1`, [uuid]);
  const fila = r.rows[0];
  if (!fila) return null;
  if (fila.pdf_path) return 'ya estaba';
  const ruta = rutaDe(uuid, fechaTxt(fila.fecha_pago), 'pdf');
  await depsNomina.subir(ruta, datos, 'application/pdf');
  await db.query(`update nomina_recibos set pdf_path = $2, updated_at = now() where id = $1`, [fila.id, ruta]);
  return 'pdf agregado';
}

/**
 * Sube una tanda de archivos: primero los XML (cada uno es un recibo; el folio fiscal no se repite), después los PDF, que se pegan a su recibo
 * por el nombre del archivo (mismo nombre que su XML), por el folio fiscal en el nombre o, si no, por el folio fiscal escrito en el PDF. Un PDF
 * puede llegar en otra tanda después de su XML.
 */
export async function subirRecibos(quien: { email: string }, archivos: ArchivoSubido[], db: Consulta = pool): Promise<ResultadoArchivo[]> {
  await exigirTablas(db);
  const resultados: ResultadoArchivo[] = [];
  const uuidPorBase = new Map<string, string>();
  const rfcsConNuevos = new Set<string>();

  for (const a of archivos.filter((x) => !esPdf(x))) {
    const leido = leerReciboNomina(a.datos.toString('utf8').replace(/^\uFEFF/, ''));
    const rec = leido.recibo;
    if (!rec) { resultados.push({ nombre: a.nombre, estado: 'problema', mensaje: leido.error }); continue; }
    uuidPorBase.set(base(a.nombre), rec.uuid);
    const persona = await personaDeRfc(db, rec.receptor.rfc);
    const ya = await db.query(`select 1 from nomina_recibos where cfdi_uuid = $1`, [rec.uuid]);
    if (ya.rows.length) { resultados.push({ nombre: a.nombre, estado: 'ya estaba', persona: persona?.nombre ?? rec.receptor.nombre }); continue; }
    const ruta = rutaDe(rec.uuid, rec.fechaPago, 'xml');
    await depsNomina.subir(ruta, a.datos, 'application/xml');
    await guardarRecibo(db, rec, ruta, quien.email);
    rfcsConNuevos.add(rec.receptor.rfc);
    resultados.push({
      nombre: a.nombre, estado: 'nuevo', persona: persona?.nombre ?? rec.receptor.nombre,
      mensaje: persona ? undefined : 'Falta confirmar de quién es este RFC: mientras, nadie lo ve.',
    });
  }

  for (const a of archivos.filter(esPdf)) {
    let uuid = uuidPorBase.get(base(a.nombre)) ?? folioEnTexto(a.nombre);
    if (!uuid) {
      try { uuid = folioEnTexto(await depsNomina.textoDePdf(a.datos)); } catch { uuid = null; }
    }
    if (!uuid) { resultados.push({ nombre: a.nombre, estado: 'problema', mensaje: 'No encontramos el folio fiscal en este PDF. Súbelo junto con su XML, con el mismo nombre.' }); continue; }
    const hecho = await ponerPdf(db, uuid, a.datos);
    if (!hecho) { resultados.push({ nombre: a.nombre, estado: 'problema', mensaje: 'Falta el XML de este recibo. Súbelos juntos.' }); continue; }
    resultados.push({ nombre: a.nombre, estado: hecho });
  }

  // Aviso al celular a quien ya tiene su RFC confirmado: uno por persona, aunque lleguen varios recibos.
  for (const rfc of rfcsConNuevos) {
    const persona = await personaDeRfc(db, rfc);
    if (persona?.email) await avisarA([persona.email], {
      titulo: 'Tu recibo de nómina', cuerpo: 'Ya puedes ver y bajar tu recibo de nómina más reciente.', etiqueta: 'nomina-recibo', ruta: '/mis-pagos?ver=nomina',
    });
  }
  return resultados;
}

// ── la vista del equipo ─────────────────────────────────────────────────────
export interface PorConfirmar { rfc: string; nombre: string; recibos: number; sugeridoId: string | null }
export interface ReciboDelEquipo extends ReciboNomina { rfc: string; personaId: string | null; persona: string | null; nombreRecibo: string }

export async function nominaDelEquipo(anio: number | null, db: Consulta = pool) {
  await exigirTablas(db);
  const anios = (await db.query(`select distinct extract(year from fecha_pago)::int as a from nomina_recibos order by a desc`)).rows.map((x) => Number(x.a));
  const elegido = anio ?? anios[0] ?? Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric' }).format(new Date()));
  const filas = (await db.query(
    `select r.*, p.user_id as persona_id, ${NOMBRE('u')} as persona
       from nomina_recibos r left join nomina_personas p on p.rfc = r.receptor_rfc left join users u on u.id = p.user_id
      where extract(year from r.fecha_pago) = $1 order by r.fecha_pago desc, persona nulls first, r.receptor_nombre`, [elegido])).rows;
  const usuarios = (await db.query(`select u.id, coalesce(${NOMBRE('u')}, u.email) as nombre from users u order by 2`)).rows
    .map((u) => ({ id: u.id as string, nombre: String(u.nombre ?? '') }));
  const sinDueno = (await db.query(
    `select r.receptor_rfc as rfc, max(r.receptor_nombre) as nombre, count(*)::int as recibos
       from nomina_recibos r left join nomina_personas p on p.rfc = r.receptor_rfc
      where p.rfc is null group by r.receptor_rfc order by 2`)).rows;
  const porProveedor = new Map<string, string>(
    (await db.query(`select upper(trim(tax_id)) as rfc, min(user_id::text) as user_id from suppliers
       where user_id is not null and coalesce(trim(tax_id), '') <> '' group by 1 having count(distinct user_id) = 1`)).rows
      .map((x) => [x.rfc as string, x.user_id as string]));
  const porConfirmar: PorConfirmar[] = sinDueno.map((x) => ({
    rfc: x.rfc, nombre: x.nombre ?? '', recibos: Number(x.recibos),
    sugeridoId: porProveedor.get(x.rfc) ?? sugerirPersona(x.nombre ?? '', usuarios),
  }));
  const recibos: ReciboDelEquipo[] = filas.map((f) => ({
    ...reciboDe(f), rfc: f.receptor_rfc, personaId: f.persona_id ?? null, persona: f.persona ?? null, nombreRecibo: f.receptor_nombre ?? '',
  }));
  return { anio: elegido, anios: anios.length ? anios : [elegido], porConfirmar, recibos, usuarios };
}

/** De quién es un RFC. Al confirmarlo, la persona ve todos sus recibos (los de antes y los que vengan) y se le avisa. */
export async function confirmarPersona(quien: { email: string }, rfc: string, userId: string, db: Consulta = pool): Promise<number> {
  await exigirTablas(db);
  const limpio = rfc.trim().toUpperCase();
  const recibos = await db.query(`select max(receptor_nombre) as nombre, count(*)::int as n from nomina_recibos where receptor_rfc = $1`, [limpio]);
  if (!Number(recibos.rows[0]?.n)) throw new ZiteError({ code: 'NOT_FOUND', message: 'No hay recibos con ese RFC.' });
  const u = await db.query(`select email from users where id = $1`, [userId]);
  if (!u.rows[0]) throw new ZiteError({ code: 'NOT_FOUND', message: 'Esa persona no está en el Hub.' });
  await db.query(
    `insert into nomina_personas (rfc, user_id, nombre_recibo, confirmado_por) values ($1, $2, $3, $4)
     on conflict (rfc) do update set user_id = excluded.user_id, nombre_recibo = excluded.nombre_recibo, confirmado_por = excluded.confirmado_por`,
    [limpio, userId, recibos.rows[0].nombre ?? null, quien.email]);
  if (u.rows[0].email) await avisarA([u.rows[0].email], {
    titulo: 'Tus recibos de nómina', cuerpo: 'Ya puedes ver y bajar tus recibos de nómina en «Mis pagos».', etiqueta: 'nomina-recibo', ruta: '/mis-pagos?ver=nomina',
  });
  return Number(recibos.rows[0].n);
}

/** Quita un recibo subido por error (y sus archivos). */
export async function borrarRecibo(id: string, db: Consulta = pool): Promise<void> {
  await exigirTablas(db);
  const r = await db.query(`delete from nomina_recibos where id = $1 returning xml_path, pdf_path`, [id]);
  if (!r.rows[0]) throw new ZiteError({ code: 'NOT_FOUND', message: 'Ese recibo ya no está.' });
  const rutas = [r.rows[0].xml_path, r.rows[0].pdf_path].filter(Boolean) as string[];
  if (rutas.length) await depsNomina.borrar(rutas);
}

/** Liga de descarga de 5 minutos. Solo para la dueña del recibo o para quien ve la nómina de todos. */
export async function ligaDeRecibo(quien: { id: string; esAdmin: boolean }, id: string, tipo: 'pdf' | 'xml', db: Consulta = pool): Promise<string> {
  await exigirTablas(db);
  const r = await db.query(
    `select r.fecha_pago, r.periodo_inicio, r.periodo_fin, r.xml_path, r.pdf_path, p.user_id
       from nomina_recibos r left join nomina_personas p on p.rfc = r.receptor_rfc where r.id = $1`, [id]);
  const f = r.rows[0];
  if (!f || (!quien.esAdmin && f.user_id !== quien.id)) throw new ZiteError({ code: 'NOT_FOUND', message: 'No encontramos ese recibo.' });
  const ruta = tipo === 'pdf' ? f.pdf_path : f.xml_path;
  if (!ruta) throw new ZiteError({ code: 'NOT_FOUND', message: tipo === 'pdf' ? 'Este recibo todavía no tiene su PDF.' : 'Este recibo no tiene XML.' });
  return depsNomina.firmar(ruta, 300, `Recibo de nomina ${fechaTxt(f.fecha_pago)}.${tipo}`);
}
