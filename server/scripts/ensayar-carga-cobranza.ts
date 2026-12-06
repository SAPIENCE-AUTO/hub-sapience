// Ensayo de la carga de Cobranza SIN tocar producción: levanta una base en memoria (PGlite) con el esquema real, le pone una FOTO de las tablas de producción (un JSON que sale de una
// consulta de solo lectura: ver foto_hub_completa.cjs en el scratchpad de la sesión que la armó; trae datos reales y NO se guarda en el repositorio) y corre ahí, en orden, lo mismo
// que correrá `cargar-cobranza-seguimiento.ts` en producción: plan, razones sociales, facturas, borrado de los heredados y verificación. Después vuelve a planear (tiene que saltar
// todo: se puede correr dos veces sin duplicar) y llama a las pantallas de Cobranza (deals y facturas, con STRICT_OUTPUT) para ver qué cifras mostraría el Hub.
//
// Uso (desde la raíz del repositorio):
//   node server/node_modules/.bin/tsx server/scripts/ensayar-carga-cobranza.ts <foto.json> <carga.json> [--con-a1] [--con-indicadas] [--grupos g1,g2] [--sql-antes archivo.sql]
//       [--volcado cargadas.json] [--informe informe.json]
// `--grupos` elige exactamente qué grupos se cargan (en vez de --con-a1 / --con-indicadas); `--sql-antes` corre en la copia, antes del plan, el mismo archivo SQL que se correrá en
// producción (por ejemplo, para crear un deal nuevo al que apuntan las facturas).
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { DATE_OID, NUMERIC_OID, TIMESTAMPTZ_OID, parseDate, parseNumeric, parseTimestamptz } from '../compat/datetimeParsers';

process.env.STRICT_OUTPUT = 'true';

const carga = await import('../../src/serverUtils/cobranza/carga');
const porDeal = await import('../../src/lib/cobranza/porDeal');
const ep = {
  deals: (await import('../../src/api/getCobranzaDeals')).default,
  lista: (await import('../../src/api/getCollectionProcesses')).default,
  detalle: (await import('../../src/api/getCollectionProcessDetail')).default,
};

const args = process.argv.slice(2);
const conA1 = args.includes('--con-a1');
const conIndicadas = args.includes('--con-indicadas');
const iVolcado = args.indexOf('--volcado');
const volcado = iVolcado >= 0 ? args[iVolcado + 1] : undefined;
const iInforme = args.indexOf('--informe');
const informe = iInforme >= 0 ? args[iInforme + 1] : undefined;
const iGrupos = args.indexOf('--grupos');
const gruposArg = iGrupos >= 0 ? args[iGrupos + 1] : undefined;
const iSql = args.indexOf('--sql-antes');
const sqlAntes = iSql >= 0 ? args[iSql + 1] : undefined;
const conValor = [iInforme, iVolcado, iGrupos, iSql].filter(i => i >= 0).map(i => i + 1);
const [fotoPath, cargaPath] = args.filter((a, i) => !a.startsWith('--') && !conValor.includes(i));
if (!fotoPath || !cargaPath) throw new Error('Uso: ensayar-carga-cobranza.ts <foto.json> <carga.json> [--con-a1] [--con-indicadas] [--grupos g1,g2] [--sql-antes archivo.sql] [--volcado cargadas.json] [--informe informe.json]');

const foto = JSON.parse(fs.readFileSync(fotoPath, 'utf8')) as Record<string, Record<string, unknown>[]>;
const archivo = JSON.parse(fs.readFileSync(cargaPath, 'utf8')) as import('../../src/serverUtils/cobranza/carga').ArchivoCarga;

const pg = await PGlite.create({ parsers: { [DATE_OID]: parseDate, [TIMESTAMPTZ_OID]: parseTimestamptz, [NUMERIC_OID]: parseNumeric } });
const q = async (sql: string, params?: unknown[]) => {
  const r = await pg.query(sql, params as any);
  return { ...r, rowCount: r.affectedRows ?? r.rows.length };
};
(pool as any).query = q;
(pool as any).connect = async () => ({ query: q, release: () => {} });

const esquema = fs.readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8')
  .replace(/create extension if not exists pg_trgm;.*/g, '')
  .replace(/create index on recruitment_rows using gin \(participant_name gin_trgm_ops\);/, '');
await pg.exec(esquema);
await pg.exec(`
  create table collection_attachments (
    id uuid primary key default gen_random_uuid(),
    collection_process_id uuid not null references collection_processes(id) on delete cascade,
    doc_type text not null, name text, file_url text, description text,
    uploaded_by_email text, uploaded_by_name text, uploaded_at timestamptz, created_at timestamptz not null default now()
  );
  create table collection_audit_log (
    id uuid primary key default gen_random_uuid(),
    "timestamp" timestamptz not null default now(),
    collection_process_id uuid references collection_processes(id) on delete set null,
    action text not null, user_email text, user_name text, comments text, project_code text
  );
`);

// La foto: sin revisar llaves foráneas (no se trajeron todas las tablas, p. ej. usuarios) y en el orden en que las tablas se necesitan.
await pg.exec(`set session_replication_role = replica`);
for (const t of ['clients', 'billing_entities', 'client_entities', 'deals', 'projects', 'collection_processes', 'collection_audit_log', 'collection_attachments']) {
  const filas = foto[t] ?? [];
  if (filas.length) await pg.query(`insert into ${t} select * from jsonb_populate_recordset(null::${t}, $1::jsonb)`, [JSON.stringify(filas)]);
  const { rows } = await pg.query<{ n: number }>(`select count(*)::int as n from ${t}`);
  if (rows[0].n !== filas.length) throw new Error(`La foto de ${t} no cargó completa: ${rows[0].n} de ${filas.length}`);
}
await pg.exec(`set session_replication_role = origin`);
console.log('Foto de producción cargada en la base en memoria:', Object.entries(foto).map(([t, f]) => `${t} ${f.length}`).join(', '));
if (sqlAntes) {
  const resultados = await pg.exec(fs.readFileSync(sqlAntes, 'utf8'));
  resultados.forEach((r, i) => console.log(`SQL previo, sentencia ${i + 1}: ${r.affectedRows ?? r.rows.length} fila(s)`, JSON.stringify(r.rows)));
}

const dinero = (n: number, m: string) => `${m} ${Math.round(n).toLocaleString('es-MX')}`;
const dueno = { user: { id: 'u-ensayo', email: 'ensayo@ejemplo.test', role: 'Owner', firstName: 'Ensayo', lastName: 'Carga' } } as any;
const grupos: Array<import('../../src/serverUtils/cobranza/carga').GrupoCarga> = gruposArg
  ? gruposArg.split(',').map(g => g.trim()).filter(Boolean) as any
  : [...(conA1 ? ['cobradas', 'por-cobrar', 'A1'] : ['cobradas', 'por-cobrar']), ...(conIndicadas ? ['deal-indicado'] : [])] as any;
const salida: Record<string, unknown> = { grupos };

// ── 1. Plan ──
const plan = await carga.planearCarga(archivo);
const errores = plan.facturas.filter(f => f.accion === 'error');
const resumenPlan = (acc: 'cargar' | 'saltar' | 'error') => carga.resumirPlan(plan, acc);
console.log(`\nPLAN: razones sociales por crear ${plan.razonesSociales.filter(r => r.accion === 'crear').length}, ya existen ${plan.razonesSociales.filter(r => r.accion === 'existe').length}, con problemas ${plan.razonesSociales.filter(r => r.accion === 'error').length}`);
for (const acc of ['cargar', 'saltar', 'error'] as const) {
  console.log(`  facturas ${acc}: ${resumenPlan(acc).reduce((s, g) => s + g.facturas, 0)}`);
  for (const g of resumenPlan(acc)) console.log(`    ${g.grupo.padEnd(11)} ${String(g.facturas).padStart(3)}  ${g.porMoneda.map(m => `${dinero(m.subtotal, m.moneda)} sin IVA / ${dinero(m.total, m.moneda)} con IVA`).join('  |  ')}`);
}
for (const f of errores) console.log(`  ERROR ${f.ref}: ${f.motivo}`);
console.log(`  heredados: borrar ${plan.heredados.filter(h => h.accion === 'borrar').length}, con problemas ${plan.heredados.filter(h => h.accion === 'error').length}`);
if (errores.length || plan.razonesSociales.some(r => r.accion === 'error') || plan.heredados.some(h => h.accion === 'error')) throw new Error('El plan trae problemas: no se sigue.');

// ── 2. Aplicar, en el mismo orden que en producción ──
const razones = await carga.aplicarRazonesSociales(plan, archivo);
console.log(`\nRazones sociales creadas: ${razones.length}`);
const creadas = await carga.aplicarFacturas(plan, grupos);
console.log(`Facturas cargadas (${grupos.join(', ')}): ${creadas.length}`);
const respaldo = await carga.respaldarHeredados(plan);
const borrados = await carga.borrarHeredados(plan);
console.log(`Heredados respaldados ${respaldo.length} y borrados ${borrados}`);
const difs = await carga.verificarCarga(plan, grupos);
console.log(difs.length ? `VERIFICACIÓN CON DIFERENCIAS (${difs.length}):\n  - ${difs.slice(0, 30).join('\n  - ')}` : 'Verificación: todo quedó igual que el plan.');
if (volcado) {
  const sql = fs.readFileSync(new URL('./consulta-cargadas.sql', import.meta.url), 'utf8');
  const { rows: cargadas } = await pg.query(sql);
  fs.writeFileSync(volcado, JSON.stringify(cargadas));
  console.log(`Volcado de lo cargado (${cargadas.length} facturas) guardado en ${volcado}`);
}
salida.razonesCreadas = razones.length; salida.facturasCargadas = creadas.length; salida.heredadosBorrados = borrados; salida.diferencias = difs;

// ── 3. Idempotencia: volver a correrlo no duplica ──
const plan2 = await carga.planearCarga(archivo);
const sigue = plan2.facturas.filter(f => grupos.includes(f.grupo) && f.accion === 'cargar').length;
const razones2 = plan2.razonesSociales.filter(r => r.accion === 'crear').length;
const otraVez = await carga.aplicarFacturas(plan2, grupos);
console.log(`\nSegunda corrida: por cargar ${sigue}, razones por crear ${razones2}, facturas nuevas ${otraVez.length}, heredados por borrar ${plan2.heredados.filter(h => h.accion === 'borrar').length}`);
salida.segundaCorrida = { porCargar: sigue, razonesPorCrear: razones2, nuevas: otraVez.length };

// ── 4. Qué muestra el Hub ──
const hoy = new Date().toISOString().split('T')[0];
const dealsRes = (await ep.deals.run({}, dueno)) as any;
const listaRes = (await ep.lista.run({}, dueno)) as any;
console.log(`\nPANTALLAS: deals de Cobranza ${dealsRes.deals.length}, facturas en la lista ${listaRes.processes.length}`);
const procesos = listaRes.processes as any[];
const sumas = (xs: any[], moneda: string) => ({ n: xs.length, sin: xs.reduce((s, x) => s + (x.subtotal ?? x.collectionAmount ?? 0), 0), con: xs.reduce((s, x) => s + (x.collectionAmount ?? 0), 0), moneda });
const pantallas: Record<string, unknown> = { deals: dealsRes.deals.length, facturas: listaRes.processes.length };
for (const moneda of ['MXN', 'USD', 'EUR']) {
  const delaMoneda = procesos.filter(p => p.currency === moneda);
  if (!delaMoneda.length) continue;
  const cobradas = delaMoneda.filter(p => p.effectiveStatus === 'Pagado');
  const atrasadas = delaMoneda.filter(p => p.effectiveStatus === 'Atrasado');
  const alDia = delaMoneda.filter(p => p.effectiveStatus !== 'Pagado' && p.effectiveStatus !== 'Atrasado');
  const f = (xs: any[]) => { const s = sumas(xs, moneda); return `${s.n} facturas, ${dinero(s.sin, moneda)} sin IVA, ${dinero(s.con, moneda)} con IVA`; };
  console.log(`  ${moneda}: cobradas ${f(cobradas)}\n       por cobrar al día ${f(alDia)}\n       atrasadas (pasó su fecha prevista al ${hoy}) ${f(atrasadas)}`);
  pantallas[moneda] = { cobradas: sumas(cobradas, moneda), alDia: sumas(alDia, moneda), atrasadas: sumas(atrasadas, moneda) };
}
const dealsFacturables = (dealsRes.deals as any[]).map(d => ({ id: d.id, name: d.name, currency: d.currency, price: d.price, projects: d.projects }));
const facturasSuma = procesos.map(p => ({ dealId: p.dealId, phase: p.phase, currency: p.currency, subtotal: p.subtotal, collectionAmount: p.collectionAmount, scheduledPaymentDate: p.scheduledPaymentDate, status: p.status, paidAt: p.paidAt, cancelledAt: p.cancelledAt }));
const resumenes = porDeal.agruparPorDeal(dealsFacturables as any, facturasSuma as any, hoy);
for (const moneda of ['MXN', 'USD'] as const) {
  const g = porDeal.resumenGlobalDeals(resumenes, moneda);
  console.log(`  Por deal (${moneda}): ${g.deals} deals, precio ${dinero(g.precio, moneda)}, facturado ${dinero(g.facturado, moneda)}, cobrado ${dinero(g.cobrado, moneda)}, atrasado ${dinero(g.atrasado, moneda)}, falta facturar ${dinero(g.porFacturar, moneda)}`);
  pantallas[`porDeal${moneda}`] = { deals: g.deals, precio: g.precio, facturado: g.facturado, cobrado: g.cobrado, porCobrar: g.porCobrar, atrasado: g.atrasado, porFacturar: g.porFacturar };
}
salida.pantallas = pantallas;
// Un detalle de cada tipo, para ver que la ficha de la factura no truena con lo cargado.
const muestra = [procesos.find(p => p.phase === 'Pagada'), procesos.find(p => p.phase === 'Factura enviada' && p.legalName), procesos.find(p => p.phase === 'Factura enviada' && !p.legalName)].filter(Boolean);
for (const p of muestra) {
  const d = (await ep.detalle.run({ id: p.id }, dueno)) as any;
  console.log(`  Detalle ${p.invoiceNumber ?? '(sin folio)'}: found ${d.found}, bitácora ${d.auditLog?.length ?? '?'} renglón(es)`);
}

// ── 5. Lo que hay que mirar con ojo ──
const sobre = (await pg.query<any>(
  `select d.deal_name, d.client, d.phase, d.client_price, split_part(coalesce(nullif(trim(d.currency), ''), 'MXN'), ' ', 1) as moneda_deal,
          count(*)::int as facturas, sum(c.subtotal) filter (where c.currency = 'MXN') as facturado_mxn
   from collection_processes c join deals d on d.id = c.deal_id where c.cancelled_at is null
   group by d.id order by lower(d.deal_name)`,
)).rows;
const pasados = sobre.filter(r => r.client_price && r.moneda_deal === 'MXN' && Number(r.facturado_mxn ?? 0) > Number(r.client_price) + 1);
console.log(`\nDeals facturados por encima de su precio: ${pasados.length}`);
for (const r of pasados) console.log(`  ${r.deal_name} (${r.client}): precio ${dinero(Number(r.client_price), 'MXN')}, facturado ${dinero(Number(r.facturado_mxn), 'MXN')} en ${r.facturas} factura(s)`);
const sinPrecio = sobre.filter(r => !r.client_price);
console.log(`Deals con facturas pero sin precio (no hay «falta facturar»): ${sinPrecio.length}${sinPrecio.length ? ' → ' + sinPrecio.map(r => `${r.deal_name} [${r.phase ?? 'sin fase'}]`).join(', ') : ''}`);
const sinRazon = (await pg.query<any>(`select client, count(*)::int as n from collection_processes where client_entity_id is null and cancelled_at is null group by client order by n desc`)).rows;
console.log(`Facturas sin razón social, por cliente: ${sinRazon.map(r => `${r.client ?? '(sin cliente)'} ${r.n}`).join(', ')}`);
const sinFolio = (await pg.query<any>(`select count(*)::int as n from collection_processes where invoice_number is null and cancelled_at is null`)).rows[0].n;
const sinUuid = (await pg.query<any>(`select count(*)::int as n from collection_processes where cfdi_uuid is null and cancelled_at is null`)).rows[0].n;
console.log(`Facturas sin folio: ${sinFolio}. Sin folio fiscal: ${sinUuid}.`);
salida.sinRazonSocial = sinRazon.map(r => ({ cliente: r.client, n: r.n }));
salida.sinFolio = sinFolio;
salida.sinFolioFiscal = sinUuid;
salida.deals = { conFacturas: sobre.length, pasadosDeSuPrecio: pasados.map(r => ({ deal: r.deal_name, precio: Number(r.client_price), facturado: Number(r.facturado_mxn) })), sinPrecio: sinPrecio.map(r => r.deal_name) };
if (informe) { fs.writeFileSync(informe, JSON.stringify(salida, null, 2)); console.log(`\nInforme guardado en ${informe}`); }
process.exit(difs.length || otraVez.length ? 1 : 0);
