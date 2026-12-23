// Pruebas de Cobranza con Alegra (docs/cobranza.md, «Alegra»): la lógica que decide qué hacer con cada factura de Alegra (src/lib/cobranza/alegra.ts), el cliente
// que lee Alegra (solo GET, reintentos, llaves), la sincronización contra una base en memoria (PGlite) con el esquema real (facturas nuevas en su deal, cobradas
// con la fecha del pago, anuladas con su reemplazo, datos completados, «Para revisar», una factura que falla sin tumbar a las demás, simulacro, candado),
// resolver lo pendiente, los tres servicios, el script de la base (incluida la regla de la bitácora que impedía cancelar) y la lectura de cada mañana.
// Alegra es de mentira: cualquier llamada a otra dirección hace fallar la prueba. Todo con datos inventados.
// uso: node server/node_modules/.bin/tsx server/scripts/test-cobranza-alegra.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { DATE_OID, NUMERIC_OID, TIMESTAMPTZ_OID, parseDate, parseNumeric, parseTimestamptz } from '../compat/datetimeParsers';

process.env.STRICT_OUTPUT = 'true';
delete process.env.ALEGRA_EMAIL;
delete process.env.ALEGRA_TOKEN;
delete process.env.RENDER;
delete process.env.COBRANZA_ALEGRA_AUTOMATICA;

const A = await import('../../src/lib/cobranza/alegra');
const B = await import('../../src/lib/cobranza/bitacora');
const C = await import('../../src/serverUtils/cobranza/alegra/cliente');
const S = await import('../../src/serverUtils/cobranza/alegra/sincronizar');
const P = await import('../cobranzaAlegraProgramada');
C.espera.esperar = async () => {};   // sin esperas de verdad entre consultas y reintentos
const { SQL_COBRANZA_ALEGRA } = await import('./add-cobranza-alegra');
const ep = {
  estado: (await import('../../src/api/getCobranzaAlegra')).default,
  traer: (await import('../../src/api/syncCobranzaAlegra')).default,
  resolver: (await import('../../src/api/resolveCobranzaAlegra')).default,
};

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
const rechaza = (fn: () => Promise<unknown>, texto: string) => assert.rejects(fn, (e: Error) => { assert.ok(e.message.includes(texto), `esperaba «${texto}» y salió «${e.message}»`); return true; });
const sumarDias = (iso: string, d: number) => { const x = new Date(`${iso}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); };

// ── Datos inventados ────────────────────────────────────────────────────────
const AGC_RFC = 'EUN010101AA1';
const EME_RFC = 'EDO010101BB2';
const ALFA_RFC = 'AFA010101AB1';
const BETA_RFC = 'BFA010101AB2';
const HOY = '2026-12-21';

let siguienteId = 1000;
/** Una factura como la manda la API de Alegra. */
function cruda(o: {
  folio: string; fecha: string; estado?: 'open' | 'closed' | 'void' | 'draft'; rfc?: string | null; cliente?: string; subtotal: number; moneda?: string;
  desc?: string; uuid?: string | null; vence?: string; pagos?: { date: string; status?: string }[]; id?: string;
}) {
  const iva = Math.round(o.subtotal * 0.16 * 100) / 100;
  return {
    id: o.id ?? String(siguienteId++),
    date: o.fecha,
    dueDate: o.vence ?? sumarDias(o.fecha, 45),
    status: o.estado ?? 'open',
    client: { id: '7', name: o.cliente ?? 'Alfa Facturación SA de CV', identification: o.rfc === undefined ? ALFA_RFC : o.rfc },
    numberTemplate: { prefix: 'SP', number: o.folio.replace(/^SP/, ''), fullNumber: o.folio },
    subtotal: o.subtotal,
    discount: 0,
    tax: iva,
    total: Math.round((o.subtotal + iva) * 100) / 100,
    currency: o.moneda ? { code: o.moneda, exchangeRate: 20 } : null,
    items: [{ name: 'SERVICIO 80141507', description: o.desc ?? '' }],
    stamp: o.uuid === null ? null : { uuid: (o.uuid ?? `uuid-${o.folio}`).toLowerCase(), legalStatus: 'STAMPED_AND_ACCEPTED' },
    payments: o.pagos ?? [],
  };
}

// ── Lógica pura ─────────────────────────────────────────────────────────────
await prueba('OC en la descripción: «PO 4500009876», «PO M400000123», «ODC:7000001234», «OC 1866»; la clave del SAT sola no es OC', () => {
  assert.equal(A.ocDeTexto('ESTUDIO DE MERCADO AURORA PO M400000123'), 'M400000123');
  assert.equal(A.ocDeTexto('Servicio · PO 4500009876'), '4500009876');
  assert.equal(A.ocDeTexto('ODC:7000001234 sesiones'), '7000001234');
  assert.equal(A.ocDeTexto('según OC 1866'), '1866');
  assert.equal(A.ocDeTexto('SERVICIO 80141507'), null);
  assert.equal(A.ocDeTexto(''), null);
});
await prueba('nombre del deal en la descripción: frase completa, sin acentos ni mayúsculas; los nombres genéricos no cuentan', () => {
  assert.ok(A.nombreEnTexto('ÁMBAR', 'estudio ambar 3'));
  assert.ok(A.nombreEnTexto('DUNA 2', 'SESIONES DUNA 2'));
  assert.ok(A.nombreEnTexto('DUNA', 'SESIONES DUNA 2'), 'DUNA también aparece (manda el más largo, ver abajo)');
  assert.ok(!A.nombreEnTexto('AURORA', 'AURORAS DEL NORTE'), 'solo palabra completa');
  assert.ok(!A.nombreEnTexto('Estudio', 'ESTUDIO DE MERCADO'), 'genérico');
  assert.ok(!A.nombreEnTexto('AB', 'AB CD'), 'muy corto');
});
await prueba('normalizar una factura de Alegra: estado, folio, folio fiscal en mayúsculas, moneda (null = pesos), montos, RFC y OC', () => {
  const f = A.normalizarFacturaAlegra(cruda({ folio: 'SP500', fecha: '2026-12-02', subtotal: 1000, desc: 'AURORA PO 123456', uuid: 'abc-def' }));
  assert.deepEqual([f.estado, f.folio, f.uuid, f.moneda, f.subtotal, f.total, f.rfc, f.oc, f.fecha, f.vence], ['abierta', 'SP500', 'ABC-DEF', 'MXN', 1000, 1160, ALFA_RFC, '123456', '2026-12-02', '2027-01-16']);
  assert.equal(A.normalizarFacturaAlegra(cruda({ folio: 'SP1', fecha: '2026-12-02', subtotal: 1, estado: 'void' })).estado, 'anulada');
  assert.equal(A.normalizarFacturaAlegra(cruda({ folio: 'SP1', fecha: '2026-12-02', subtotal: 1, estado: 'closed' })).estado, 'cobrada');
  assert.equal(A.normalizarFacturaAlegra(cruda({ folio: 'SP1', fecha: '2026-12-02', subtotal: 1, moneda: 'USD' })).moneda, 'USD');
  assert.equal(A.normalizarFacturaAlegra(cruda({ folio: 'SP1', fecha: '2026-12-02', subtotal: 1, uuid: null })).uuid, null);
});
await prueba('fecha del cobro: la del último pago que no esté anulado', () => {
  assert.equal(A.fechaDeCobro({ payments: [{ date: '2026-12-01' }, { date: '2026-12-09', status: 'void' }, { date: '2026-12-07' }] }), '2026-12-07');
  assert.equal(A.fechaDeCobro({ payments: [] }), null);
  assert.equal(A.fechaDeCobro({}), null);
});

// Un plan con datos fijos, sin base.
const ent = [
  { id: 'eA', rfc: ALFA_RFC, clientId: 'cA', clienteNombre: 'Cliente Alfa' },
  { id: 'eB', rfc: BETA_RFC, clientId: 'cB', clienteNombre: 'Cliente Beta' },
];
const dealsFijos = [
  { id: 'aurora', nombre: 'AURORA', cliente: 'Cliente Alfa', clientId: null, moneda: 'MXN 🇲🇽', precio: 245000, fase: 'Prospecto', aprobado: null },
  { id: 'uno', nombre: 'Deal Uno', cliente: 'Cliente Alfa', clientId: 'cA', moneda: 'MXN', precio: 100000, fase: 'Ganado', aprobado: '2026-05-01' },
  { id: 'dos', nombre: 'Deal Dos', cliente: 'Cliente Alfa', clientId: 'cA', moneda: 'MXN', precio: 100000, fase: 'Ganado', aprobado: '2026-06-01' },
  { id: 'perdido', nombre: 'Deal Perdido', cliente: 'Cliente Alfa', clientId: 'cA', moneda: 'MXN', precio: 60000, fase: 'Perdido', aprobado: '2026-06-01' },
  { id: 'otroCliente', nombre: 'AURORA PLUS', cliente: 'Cliente Beta', clientId: 'cB', moneda: 'MXN', precio: 500000, fase: 'Ganado', aprobado: '2026-06-01' },
];
const plan = (facturas: ReturnType<typeof cruda>[], extra: Partial<Parameters<typeof A.planearAlegra>[0]> = {}) => A.planearAlegra({
  facturas: facturas.map(A.normalizarFacturaAlegra), procesos: [], deals: dealsFijos, entidades: ent, rfcsDelGrupo: [AGC_RFC, EME_RFC], empresaId: 'agc',
  yaRevisadas: [], hoy: HOY, ...extra,
});

await prueba('plan: por nombre (aunque el deal no tenga cliente ligado, si el nombre del cliente es el del catálogo), y el deal de otro cliente no cuenta', () => {
  const p = plan([cruda({ folio: 'SP965', fecha: '2026-12-18', subtotal: 245000, desc: 'ESTUDIO DE MERCADO AURORA' })]);
  assert.deepEqual(p.nuevas.map(x => [x.factura.folio, x.dealId, x.por]), [['SP965', 'aurora', 'nombre']]);
});
await prueba('plan: por monto exacto cuando nada aparece por nombre; un deal perdido nunca es candidato', () => {
  const p = plan([cruda({ folio: 'SP430', fecha: '2026-12-10', subtotal: 60000, desc: 'SERVICIOS' })], {
    procesos: [{ id: 'x', dealId: 'uno', phase: 'Factura enviada', currency: 'MXN', subtotal: 40000, scheduledPaymentDate: '2027-01-01' }],
  });
  assert.deepEqual(p.nuevas.map(x => [x.dealId, x.por]), [['uno', 'monto']], 'a Deal Uno le faltan justo 60 mil; al perdido también, pero no cuenta');
});
await prueba('plan: dos facturas para el mismo deal: la segunda ya no cabe y va a revisar', () => {
  const p = plan([
    cruda({ folio: 'SP431', fecha: '2026-12-02', subtotal: 200000, desc: 'AURORA fase 1' }),
    cruda({ folio: 'SP432', fecha: '2026-12-03', subtotal: 100000, desc: 'AURORA fase 2' }),
  ]);
  assert.deepEqual(p.nuevas.map(x => x.factura.folio), ['SP431']);
  assert.deepEqual(p.revisar.map(r => [r.factura.folio, r.motivo]), [['SP432', 'no_cabe']]);
  assert.match(p.revisar[0].detalle, /solo le faltan \$45,000 por facturar y la factura es de \$100,000 sin IVA/);
});
await prueba('plan: sin cliente (RFC fuera del catálogo o genérico), del grupo, en euros, de antes de diciembre y ya revisadas', () => {
  const p = plan([
    cruda({ folio: 'SP440', fecha: '2026-12-02', subtotal: 1000, rfc: 'ZZZ010101ZZ9', desc: 'AURORA' }),
    cruda({ folio: 'SP441', fecha: '2026-12-02', subtotal: 1000, rfc: 'XEXX010101000' }),
    cruda({ folio: 'SP442', fecha: '2026-12-02', subtotal: 1000, rfc: EME_RFC }),
    cruda({ folio: 'SP443', fecha: '2026-12-02', subtotal: 1000, moneda: 'EUR' }),
    cruda({ folio: 'SP444', fecha: '2026-11-20', subtotal: 1000 }),
    cruda({ folio: 'SP445', fecha: '2026-11-20', subtotal: 1000, estado: 'closed' }),
    cruda({ folio: 'SP446', fecha: '2026-12-02', subtotal: 1000, id: 'ya' }),
    cruda({ folio: 'SP447', fecha: '2026-12-02', subtotal: 1000, estado: 'draft', uuid: null }),
  ], { yaRevisadas: ['ya'] });
  const motivos = Object.fromEntries(p.revisar.map(r => [r.factura.folio, r.motivo]));
  assert.deepEqual(motivos, { SP440: 'sin_cliente', SP441: 'sin_cliente', SP443: 'moneda', SP444: 'anterior' });
  assert.deepEqual(p.delGrupo.map(f => f.folio), ['SP442']);
  assert.deepEqual(p.revisar.find(r => r.factura.folio === 'SP440')!.candidatos.map(c => c.dealId), ['aurora'], 'sin cliente, solo por nombre (y «AURORA PLUS» no está en la descripción)');
  assert.match(p.revisar.find(r => r.factura.folio === 'SP441')!.detalle, /genérico de extranjeros/);
  assert.equal(p.nuevas.length, 0);
});
await prueba('plan: sin timbrar (sin folio fiscal) se avisa si es reciente y sigue abierta, sin botones; en euros dice «euros» aunque sea de antes', () => {
  const p = plan([
    cruda({ folio: 'SP460', fecha: '2026-12-10', subtotal: 245000, desc: 'AURORA', uuid: null }),
    cruda({ folio: 'SP461', fecha: '2026-11-10', subtotal: 1000, uuid: null }),
    cruda({ folio: 'SP462', fecha: '2026-11-24', subtotal: 54800, moneda: 'EUR' }),
  ]);
  assert.deepEqual(p.revisar.map(r => [r.factura.folio, r.motivo]), [['SP460', 'sin_timbrar'], ['SP462', 'moneda']]);
  assert.deepEqual(p.revisar[0].candidatos.map(c => c.dealId), ['aurora'], 'dice a qué deal iría');
  assert.deepEqual(A.accionesDe('sin_timbrar', false), []);
  assert.equal(p.nuevas.length, 0);
});
await prueba('plan: si la OC es la de otra factura de un deal que ya no tiene saldo, lo dice; la de antes de diciembre dice que no venía en la carga', () => {
  const p = plan([
    cruda({ folio: 'SP470', fecha: '2026-12-10', subtotal: 170000, desc: 'SERVICIOS PO 4500002222' }),
    cruda({ folio: 'SP471', fecha: '2026-10-24', subtotal: 1000 }),
  ], { procesos: [{ id: 'x', dealId: 'dos', clientPo: '4500002222', phase: 'Factura enviada', currency: 'MXN', subtotal: 100000, scheduledPaymentDate: '2027-01-01' }] });
  const por = Object.fromEntries(p.revisar.map(r => [r.factura.folio, r]));
  assert.equal(por.SP470.motivo, 'no_cabe');
  assert.equal(por.SP470.detalle, 'Su OC es la de otra factura del deal Deal Dos, pero ese deal ya está facturado completo.');
  assert.equal(por.SP471.detalle, 'Es del 24 oct 2026, no venía en la carga inicial de Cobranza y en la facturación de AGC sigue sin pagarse.');
});
await prueba('plan: si dos nombres coinciden («DUNA» y «DUNA 2»), manda el más largo', () => {
  const p = A.planearAlegra({
    facturas: [A.normalizarFacturaAlegra(cruda({ folio: 'SP450', fecha: '2026-12-05', subtotal: 40000, desc: 'SESIONES DUNA 2' }))],
    procesos: [],
    deals: [
      { id: 'duna', nombre: 'DUNA', clientId: 'cA', moneda: 'MXN', precio: 100000, fase: 'Ganado', aprobado: '2026-04-01' },
      { id: 'duna2', nombre: 'DUNA 2', clientId: 'cA', moneda: 'MXN', precio: 50000, fase: 'Prospecto', aprobado: null },
    ],
    entidades: ent, rfcsDelGrupo: [], empresaId: null, yaRevisadas: [], hoy: HOY,
  });
  assert.deepEqual(p.nuevas.map(x => [x.dealId, x.por]), [['duna2', 'nombre']]);
});

await prueba('textos: resumen de la lectura, «cuándo fue», la línea de Alegra, las pistas de un deal y qué se puede hacer con cada pendiente', () => {
  assert.equal(A.textoDelResumen({ nuevas: 2, cobradas: 1, anuladas: 0, completadas: 0, revisar: 3, delGrupo: 4, errores: 0 }), '2 facturas nuevas, 1 cobrada y 3 para revisar');
  assert.equal(A.textoDelResumen({ nuevas: 0, cobradas: 0, anuladas: 0, completadas: 0, revisar: 0, delGrupo: 4, errores: 0 }), 'Nada nuevo');
  assert.equal(A.textoDelResumen({ nuevas: 1, cobradas: 0, anuladas: 1, completadas: 0, revisar: 0, delGrupo: 0, errores: 1 }), '1 factura nueva, 1 anulada y 1 que no se pudo guardar');
  const ahora = new Date('2026-12-21T18:00:00Z'); // 12:00 en México
  assert.equal(A.cuandoFue('2026-12-21T13:05:00Z', ahora), 'hoy a las 7:05');
  assert.equal(A.cuandoFue('2026-12-20T13:05:00Z', ahora), 'ayer a las 7:05');
  assert.equal(A.cuandoFue('2026-12-18T23:30:00Z', ahora), 'el 18 dic a las 17:30');
  assert.equal(A.cuandoFue('2025-12-18T23:30:00Z', ahora), 'el 18 dic 2025 a las 17:30');
  const base = { conectado: true, faltaTabla: false, corriendo: false, ultimaBuena: null, pendientes: [] };
  const ultima = { inicio: '2026-12-21T13:04:00Z', fin: '2026-12-21T13:05:00Z', origen: 'automatica', quien: null, resumen: null, texto: '2 facturas nuevas', error: null };
  assert.deepEqual(A.lineaDeAlegra({ ...base, ultima }, ahora), { texto: 'Facturas de AGC: sincronizadas hoy a las 7:05 · 2 facturas nuevas', aviso: false });
  const conResumen = { ...ultima, resumen: { nuevas: 3, cobradas: 2, anuladas: 1, completadas: 0, revisar: 13, delGrupo: 8, errores: 0 } };
  const pendiente = { alegraId: '1' } as any;
  assert.equal(A.lineaDeAlegra({ ...base, ultima: conResumen, pendientes: [pendiente, pendiente] }, ahora).texto, 'Facturas de AGC: sincronizadas hoy a las 7:05 · 3 facturas nuevas, 2 cobradas, 1 anulada y 2 para revisar', 'cuenta lo que sigue pendiente');
  assert.equal(A.lineaDeAlegra({ ...base, ultima: conResumen }, ahora).texto, 'Facturas de AGC: sincronizadas hoy a las 7:05 · 3 facturas nuevas, 2 cobradas y 1 anulada', 'ya se revisó todo');
  assert.equal(A.lineaDeAlegra({ ...base, conectado: false, ultima: null }, ahora).aviso, true);
  assert.match(A.lineaDeAlegra({ ...base, conectado: false, ultima: null }, ahora).texto, /faltan sus llaves/);
  assert.match(A.lineaDeAlegra({ ...base, ultima: { ...ultima, error: 'Alegra no respondió.' }, ultimaBuena: '2026-12-20T13:05:00Z' }, ahora).texto, /falló\. Alegra no respondió\. La última sincronización buena fue ayer a las 7:05\./);
  assert.equal(A.lineaDeAlegra({ ...base, faltaTabla: true, ultima: null }, ahora).texto, 'Facturas de AGC: falta preparar la base para sincronizarlas.');
  assert.equal(A.textoDePistas({ dealId: 'd', nombre: 'AURORA', cliente: null, fase: null, falta: 245000, sinPrecio: false, pistas: ['nombre', 'monto', 'cabe'] }, 'MXN'), 'el nombre viene en la descripción · le falta justo eso por facturar');
  assert.equal(A.textoDePistas({ dealId: 'd', nombre: 'X', cliente: null, fase: null, falta: 1500, sinPrecio: false, pistas: ['oc', 'cabe'] }, 'USD'), 'misma OC que otra de sus facturas · le faltan USD 1,500');
  assert.deepEqual(A.accionesDe('anulada_cobrada', true), ['cancelar', 'dejar']);
  assert.deepEqual(A.accionesDe('moneda', false), ['ignorar']);
  assert.deepEqual(A.accionesDe('cerrada_sin_pago', true), ['dejar']);
  assert.deepEqual(A.accionesDe('sin_deal', false), ['asignar', 'ignorar']);
});

// ── El cliente de Alegra (fetch de mentira) ─────────────────────────────────
function respuesta(status: number, cuerpo: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json', ...headers } });
}
await prueba('cliente: sin llaves no arranca; manda Basic con las llaves; pagina de 30 en 30 hasta el final; solo GET y solo a api.alegra.com', async () => {
  assert.throws(() => C.crearClienteAlegra({ email: '', token: '' }), (e: Error) => (e as any).motivo === 'sin_llaves');
  const todas = Array.from({ length: 65 }, (_, i) => cruda({ folio: `SP${i}`, fecha: '2026-12-01', subtotal: 1 }));
  const vistas: string[] = [];
  const f = async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    assert.ok(u.startsWith('https://api.alegra.com/api/v1/'), `llamada fuera de Alegra: ${u}`);
    assert.ok(!init?.method || init.method === 'GET', 'solo lectura');
    assert.equal((init?.headers as Record<string, string>).Authorization, 'Basic ' + Buffer.from('prueba@ejemplo.test:token-de-prueba').toString('base64'));
    vistas.push(u.replace('https://api.alegra.com/api/v1', ''));
    const start = Number(new URL(u).searchParams.get('start'));
    return respuesta(200, { data: todas.slice(start, start + 30), metadata: { total: todas.length } });
  };
  const cli = C.crearClienteAlegra({ email: 'prueba@ejemplo.test', token: 'token-de-prueba', fetch: f as typeof fetch, esperar: async () => {} });
  const r = await cli.facturas();
  assert.equal(r.length, 65);
  assert.equal(vistas.length, 3);
  assert.match(vistas[0], /^\/invoices\?start=0&limit=30&metadata=true/);
});
await prueba('cliente: con 429 espera lo que pide Alegra y reintenta; llaves rechazadas = error claro y sin la llave en el texto; 500 seguido = «no respondió bien»', async () => {
  const esperas: number[] = [];
  let veces = 0;
  const conLimite = C.crearClienteAlegra({
    email: 'prueba@ejemplo.test', token: 'token-de-prueba', esperar: async (ms) => { esperas.push(ms); },
    fetch: (async () => (++veces === 1 ? respuesta(429, {}, { 'x-rate-limit-reset': '3' }) : respuesta(200, { name: 'AGC', identification: AGC_RFC }))) as typeof fetch,
  });
  assert.deepEqual(await conLimite.empresa(), { nombre: 'AGC', rfc: AGC_RFC });
  assert.ok(esperas.includes(3000), `esperó ${esperas.join(', ')}`);
  const sinPermiso = C.crearClienteAlegra({ email: 'prueba@ejemplo.test', token: 'token-de-prueba', esperar: async () => {}, fetch: (async () => respuesta(401, {})) as typeof fetch });
  await assert.rejects(() => sinPermiso.facturas(), (e: Error) => (e as any).motivo === 'llaves' && !e.message.includes('token-de-prueba') && /no aceptó las llaves/.test(e.message));
  const caido = C.crearClienteAlegra({ email: 'prueba@ejemplo.test', token: 'token-de-prueba', esperar: async () => {}, fetch: (async () => respuesta(503, {})) as typeof fetch });
  await assert.rejects(() => caido.factura('1'), (e: Error) => (e as any).motivo === 'red');
});

// ── Con base de datos ───────────────────────────────────────────────────────
const pg = await PGlite.create({ parsers: { [DATE_OID]: parseDate, [TIMESTAMPTZ_OID]: parseTimestamptz, [NUMERIC_OID]: parseNumeric } });
let interceptar: ((sql: string, params?: unknown[]) => { rows: any[] } | null | void) | null = null;
const q = async (sql: string, params?: unknown[]) => {
  const atajo = interceptar?.(sql, params);
  if (atajo) return { ...atajo, rowCount: atajo.rows.length };
  const r = await pg.query(sql, params as any);
  return { ...r, rowCount: r.affectedRows ?? r.rows.length };
};
(pool as any).query = q;
(pool as any).connect = async () => ({ query: q, release: () => {} });
const esquema = fs.readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8')
  .replace(/create extension if not exists pg_trgm;.*/g, '')
  .replace(/create index on recruitment_rows using gin \(participant_name gin_trgm_ops\);/, '');
await pg.exec(esquema);
// La bitácora como estaba en producción antes de esta tanda (8 movimientos): el script de la base la amplía.
await pg.exec(`
  create table collection_audit_log (
    id uuid primary key default gen_random_uuid(),
    "timestamp" timestamptz not null default now(),
    collection_process_id uuid references collection_processes(id) on delete set null,
    action text not null constraint collection_audit_log_action_chk check (action in ('Creado', 'Fase actualizada', 'Estatus actualizado',
      'Fecha programada', 'Marcado como pagado', 'Editado', 'Adjunto agregado', 'Adjunto eliminado')),
    user_email text, user_name text, comments text, project_code text
  );
`);
const dueno = { user: { id: 'u-dueno', email: 'dueno@ejemplo.test', role: 'Owner', firstName: 'Dueño', lastName: 'Prueba' } } as any;
const otro = { user: { id: 'u-otro', email: 'otro@ejemplo.test', role: 'Líder', purchaseLevel: 'Creador' } } as any;
const id = async (sql: string, params: unknown[] = []) => (await pg.query<{ id: string }>(sql, params as any)).rows[0].id;
const una = async (sql: string, params: unknown[] = []) => (await pg.query<any>(sql, params as any)).rows[0];
const todas = async (sql: string, params: unknown[] = []) => (await pg.query<any>(sql, params as any)).rows;
const cuenta = async (tabla: string) => Number((await pg.query<any>(`select count(*) as n from ${tabla}`)).rows[0].n);

const cAlfa = await id(`insert into clients (name) values ('Cliente Alfa') returning id`);
const cBeta = await id(`insert into clients (name) values ('Cliente Beta') returning id`);
const entAlfa = await id(`insert into client_entities (client_id, legal_name, rfc, credit_days, requires_portal) values ($1, 'Alfa Facturación SA de CV', $2, 45, true) returning id`, [cAlfa, ALFA_RFC]);
const entBeta = await id(`insert into client_entities (client_id, legal_name, rfc, credit_days) values ($1, 'Beta Facturación SA de CV', $2, 30) returning id`, [cBeta, BETA_RFC]);
const agc = await id(`insert into billing_entities (company_name, rfc) values ('Empresa Uno SA de CV', $1) returning id`, [AGC_RFC]);
const eme = await id(`insert into billing_entities (company_name, rfc) values ('Empresa Dos SA de CV', $1) returning id`, [EME_RFC]);

const dealBD = (nombre: string, fase: string, fecha: string | null, precio: number | null, moneda: string, cliente: string | null, nombreCliente: string) =>
  id(`insert into deals (deal_name, phase, approval_date, client_price, currency, client, client_id) values ($1, $2, $3, $4, $5, $6, $7) returning id`, [nombre, fase, fecha, precio, moneda, nombreCliente, cliente]);
const dBrisa = await dealBD('BRISA', 'Ganado', '2026-06-01', 140000, 'MXN 🇲🇽', cAlfa, 'Cliente Alfa');
const dAurora = await dealBD('AURORA', 'Prospecto', null, 245000, 'MXN 🇲🇽', null, 'Cliente Alfa');
const dAmbar = await dealBD('ÁMBAR', 'Ganado', '2026-05-01', 100000, 'MXN 🇲🇽', cAlfa, 'Cliente Alfa');
const dDuna = await dealBD('DUNA', 'Ganado', '2026-04-01', 50000, 'MXN 🇲🇽', cBeta, 'Cliente Beta');
const dDuna2 = await dealBD('DUNA 2', 'Prospecto', null, null, 'MXN 🇲🇽', cBeta, 'Cliente Beta');
const dOmega = await dealBD('Estudio Omega', 'Ganado', '2026-03-01', 300000, 'MXN 🇲🇽', cBeta, 'Cliente Beta');
const dMonto = await dealBD('Deal Monto', 'Ganado', '2026-07-01', 80000, 'MXN 🇲🇽', cBeta, 'Cliente Beta');
const dUsd = await dealBD('Deal Dólares', 'Ganado', '2026-07-01', 20000, 'USD 🇺🇸', cBeta, 'Cliente Beta');
await dealBD('Deal Perdido', 'Perdido', '2026-07-01', 80000, 'MXN 🇲🇽', cBeta, 'Cliente Beta');

const procesoBD = (o: { deal: string | null; folio: string; uuid: string | null; subtotal: number; empresa?: string; pagado?: string; po?: string | null; proyecto?: string; fecha?: string }) =>
  id(`insert into collection_processes (deal_id, client, billing_entity_id, currency, subtotal, collection_amount, phase, status, invoice_number, cfdi_uuid,
        invoice_created_at, scheduled_payment_date, paid_at, client_po, project_code)
      values ($1, 'Cliente', $2, 'MXN', $3, $4, $5, $6, $7, $8, ($9::date)::timestamp at time zone 'UTC', ($9::date + 45), $10, $11, $12) returning id`,
    [o.deal, o.empresa ?? agc, o.subtotal, Math.round(o.subtotal * 116) / 100, o.pagado ? 'Pagada' : 'Factura enviada', o.pagado ? 'Pagado' : 'Al día', o.folio, o.uuid,
      o.fecha ?? '2026-10-01', o.pagado ?? null, o.po ?? null, o.proyecto ?? null]);
const p901 = await procesoBD({ deal: dBrisa, folio: 'SP901', uuid: 'UUID-SP901', subtotal: 140000, proyecto: 'P-BRISA' });
await procesoBD({ deal: dAmbar, folio: 'SP902', uuid: 'UUID-SP902', subtotal: 100000 });
await procesoBD({ deal: dOmega, folio: 'SP903', uuid: 'UUID-SP903', subtotal: 100000, po: '4500009876' });
const p911 = await procesoBD({ deal: dOmega, folio: 'SP911', uuid: 'UUID-SP911', subtotal: 50000 });
const p912 = await procesoBD({ deal: dOmega, folio: 'SP912', uuid: 'UUID-SP912', subtotal: 20000 });
const p913 = await procesoBD({ deal: dDuna, folio: 'SP913', uuid: 'UUID-SP913', subtotal: 30000, pagado: '2026-11-05' });
const p914 = await procesoBD({ deal: dDuna, folio: 'SP914', uuid: null, subtotal: 10000 });
const p915 = await procesoBD({ deal: dOmega, folio: 'SP915', uuid: 'UUID-SP915-A', subtotal: 10000 });
await procesoBD({ deal: null, folio: 'SP954', uuid: 'UUID-EDO-954', subtotal: 5000, empresa: eme });   // misma serie, otra empresa: no estorba

const ALEGRA = [
  cruda({ folio: 'SP901', fecha: '2026-10-01', estado: 'void', subtotal: 140000 }),
  cruda({ folio: 'SP951', fecha: '2026-12-03', subtotal: 140000, desc: 'ESTUDIO BRISA PO 4500001111' }),
  cruda({ folio: 'SP965', fecha: '2026-12-18', subtotal: 245000, desc: 'ESTUDIO DE MERCADO AURORA' }),
  cruda({ folio: 'SP952', fecha: '2026-12-04', subtotal: 60000, desc: 'AMBAR 3' }),
  cruda({ folio: 'SP964', fecha: '2026-12-10', subtotal: 40000, desc: 'DUNA 2 SESIONES', rfc: BETA_RFC, cliente: 'Beta Facturación SA de CV' }),
  cruda({ folio: 'SP953', fecha: '2026-12-09', subtotal: 90000, desc: 'HORAS EXTRA PO 4500009876', rfc: BETA_RFC, cliente: 'Beta Facturación SA de CV' }),
  cruda({ folio: 'SP954', fecha: '2026-12-05', subtotal: 80000, desc: 'SERVICIOS DE INVESTIGACION', rfc: BETA_RFC, cliente: 'Beta Facturación SA de CV' }),
  cruda({ folio: 'SP955', fecha: '2026-12-06', subtotal: 50000, desc: 'ESTUDIO ZETA', rfc: 'ZZZ010101ZZ9', cliente: 'Zeta Servicios SA de CV' }),
  cruda({ folio: 'SP956', fecha: '2026-12-07', subtotal: 10000, desc: 'GLOBAL STUDY', rfc: 'XEXX010101000', cliente: 'Global Research Ltd', moneda: 'USD' }),
  cruda({ folio: 'SP957', fecha: '2026-12-08', subtotal: 9000, rfc: EME_RFC, cliente: 'Empresa Dos' }),
  cruda({ folio: 'SP958', fecha: '2026-12-11', subtotal: 54800, moneda: 'EUR' }),
  cruda({ folio: 'SP801', fecha: '2026-10-15', subtotal: 100000, desc: 'BRISA ANTERIOR' }),
  cruda({ folio: 'SP802', fecha: '2026-10-01', subtotal: 1000, estado: 'closed', pagos: [{ date: '2026-11-01' }] }),
  cruda({ folio: 'SP911', fecha: '2026-10-01', subtotal: 50000, estado: 'closed', rfc: BETA_RFC, pagos: [{ date: '2026-12-01', status: 'void' }, { date: '2026-12-07' }] }),
  cruda({ folio: 'SP912', fecha: '2026-10-01', subtotal: 20000, estado: 'closed', rfc: BETA_RFC }),
  cruda({ folio: 'SP913', fecha: '2026-10-01', subtotal: 30000, estado: 'void', rfc: BETA_RFC }),
  cruda({ folio: 'SP914', fecha: '2026-10-01', subtotal: 10000, desc: 'ODC:7000001234', rfc: BETA_RFC }),
  cruda({ folio: 'SP915', fecha: '2026-12-12', subtotal: 10000, uuid: 'UUID-SP915-B', rfc: BETA_RFC }),
  cruda({ folio: 'SP999', fecha: '2026-12-20', subtotal: 1000, estado: 'draft', uuid: null }),
  cruda({ folio: 'SP902', fecha: '2026-10-01', subtotal: 100000 }),
  cruda({ folio: 'SP903', fecha: '2026-10-01', subtotal: 100000, rfc: BETA_RFC }),
];
const idDe = (folio: string) => ALEGRA.find(f => f.numberTemplate.fullNumber === folio)!.id;

/** Un Alegra de mentira para la sincronización: la lista viene sin pagos, como la de verdad; el detalle de una factura sí los trae. */
function alegraFalso(lista = ALEGRA) {
  const llamadas: string[] = [];
  return {
    llamadas,
    async facturas() { llamadas.push('facturas'); return lista.map(({ payments, ...r }) => r); },
    async factura(i: string) { llamadas.push(`factura ${i}`); const r = lista.find(x => x.id === i); if (!r) throw new Error('no existe'); return r; },
    async empresa() { llamadas.push('empresa'); return { nombre: 'Empresa Uno', rfc: AGC_RFC }; },
  };
}
const QUIEN = { email: 'dueno@ejemplo.test', nombre: 'Dueño Prueba (Sincronizar facturas de AGC)' };
const sincronizar = (extra: Partial<Parameters<typeof S.sincronizarConAlegra>[0]> = {}) => S.sincronizarConAlegra({ origen: 'boton', quien: QUIEN, cliente: alegraFalso(), hoy: HOY, ...extra });
const fila = (pid: string) => una(`select deal_id, project_code, client, client_id, client_entity_id, billing_entity_id, applicable_phases, currency, quoted_amount, subtotal,
  collection_amount, client_po, cfdi_uuid, phase, status, invoice_number, invoice_created_at, scheduled_payment_date::text as programada, paid_at::text as pagada, credit_days, cancelled_at
  from collection_processes where id = $1`, [pid]);
const porFolio = (folio: string, empresa = agc) => una(`select id from collection_processes where invoice_number = $1 and billing_entity_id = $2 and cancelled_at is null`, [folio, empresa]);
const bitacora = async (pid: string) => (await todas(`select action, user_name, comments from collection_audit_log where collection_process_id = $1 order by "timestamp", action`, [pid]));

await prueba('sin las tablas de Alegra: la pantalla dice que falta preparar la base y la lectura no hace nada', async () => {
  const e = await S.estadoDeAlegra();
  assert.equal(e.faltaTabla, true);
  await rechaza(() => sincronizar(), 'Falta preparar la base');
  await rechaza(() => S.resolverRevisionAlegra({ alegraId: '1', accion: 'ignorar' }, QUIEN), 'Falta preparar la base');
});
await prueba('la bitácora vieja (producción hasta hoy) rechazaba «Cancelada»: por eso cancelar y «Mover a otro deal» fallaban', async () => {
  await assert.rejects(() => pg.query(`insert into collection_audit_log (collection_process_id, action) values ($1, 'Cancelada')`, [p912]), /collection_audit_log_action_chk/);
});
await prueba('script de la base: crea las dos tablas y amplía la regla de la bitácora; correrlo dos veces no cambia nada', async () => {
  for (let i = 0; i < 2; i++) for (const sql of SQL_COBRANZA_ALEGRA) await pg.query(sql);
  for (const a of B.ACCIONES_BITACORA) await pg.query(`insert into collection_audit_log (collection_process_id, action, comments) values ($1, $2, 'prueba de la regla')`, [p912, a]);
  await assert.rejects(() => pg.query(`insert into collection_audit_log (collection_process_id, action) values ($1, 'Inventada')`, [p912]), /collection_audit_log_action_chk/);
  await pg.query(`delete from collection_audit_log where comments = 'prueba de la regla'`);
  assert.equal(await cuenta('cobranza_alegra_corridas'), 0);
  assert.equal(await cuenta('cobranza_alegra_revisiones'), 0);
});

const antes = { procesos: await cuenta('collection_processes'), bitacora: await cuenta('collection_audit_log'), entidades: await cuenta('client_entities') };
await prueba('simulacro: dice qué haría y no escribe nada (ni la lectura)', async () => {
  const r = await sincronizar({ simular: true });
  const p = r.plan!;
  assert.deepEqual(p.nuevas.map(x => [x.factura.folio, x.por]).sort(), [['SP951', 'reemplazo'], ['SP953', 'oc'], ['SP954', 'monto'], ['SP965', 'nombre']]);
  assert.deepEqual(p.cobradas.map(c => c.factura.folio), ['SP911']);
  assert.deepEqual(p.anuladas.map(a => [a.factura.folio, a.reemplazo?.folio]), [['SP901', 'SP951']]);
  assert.deepEqual(p.completar.map(c => [c.factura.folio, c.campos]), [['SP914', { cfdiUuid: 'UUID-SP914', clientPo: '7000001234' }]]);
  const motivos = Object.fromEntries(p.revisar.map(x => [x.factura.folio, x.motivo]));
  assert.deepEqual(motivos, {
    SP952: 'no_cabe', SP964: 'no_cabe', SP955: 'sin_cliente', SP956: 'sin_cliente', SP958: 'moneda', SP801: 'anterior',
    SP912: 'cerrada_sin_pago', SP913: 'anulada_cobrada', SP915: 'folio_repetido',
  });
  assert.deepEqual(p.delGrupo.map(f => f.folio), ['SP957']);
  assert.equal(r.texto, '4 facturas nuevas, 1 cobrada, 1 anulada, 1 con datos completados y 9 para revisar');
  assert.match(p.revisar.find(x => x.factura.folio === 'SP952')!.detalle, /ÁMBAR, pero ese deal ya está facturado completo/);
  assert.match(p.revisar.find(x => x.factura.folio === 'SP964')!.detalle, /DUNA 2, pero ese deal no tiene precio/);
  assert.deepEqual({ procesos: await cuenta('collection_processes'), bitacora: await cuenta('collection_audit_log'), entidades: await cuenta('client_entities') }, antes);
  assert.equal(await cuenta('cobranza_alegra_corridas'), 0);
  assert.equal(await cuenta('cobranza_alegra_revisiones'), 0);
});

await prueba('lectura: una factura que no se puede guardar (SP953) no tumba a las demás; queda contada y se reintenta la siguiente vez', async () => {
  let primera: Awaited<ReturnType<typeof S.sincronizarConAlegra>>;
  interceptar = (sql, params) => { if (/insert into collection_processes/.test(sql) && params?.includes('SP953')) throw new Error('falla simulada'); };
  const errorOriginal = console.error;
  console.error = () => {};
  try { primera = await sincronizar(); } finally { interceptar = null; console.error = errorOriginal; }
  assert.equal(primera.texto, '3 facturas nuevas, 1 cobrada, 1 anulada, 1 con datos completados, 9 para revisar y 1 que no se pudo guardar');
  assert.deepEqual(primera.fallas, [{ folio: 'SP953', error: 'Error al guardar' }]);
  assert.equal(await porFolio('SP953'), undefined);
});
await prueba('lectura: la nueva por nombre entra con el cliente y la razón social del catálogo (por RFC), sus pasos de cobro, días de crédito y OC', async () => {
  const f = await fila((await porFolio('SP965')).id);
  assert.equal(f.deal_id, dAurora);
  assert.deepEqual([f.client, f.client_id, f.client_entity_id, f.billing_entity_id], ['Cliente Alfa', cAlfa, entAlfa, agc], 'el deal no tenía cliente ligado: lo toma de la razón social');
  assert.ok(JSON.parse(f.applicable_phases).includes('Subida al portal'), 'Alfa pide portal');
  assert.deepEqual([f.currency, f.quoted_amount, f.subtotal, f.collection_amount], ['MXN', 245000, 245000, 284200]);
  assert.deepEqual([f.invoice_number, f.cfdi_uuid, f.phase, f.status, f.credit_days, f.programada], ['SP965', 'UUID-SP965', 'Factura creada', 'Al día', 45, '2027-02-01']);
  assert.equal(f.invoice_created_at.slice(0, 10), '2026-12-18');
  const b = await bitacora((await porFolio('SP965')).id);
  assert.deepEqual(b.map((x: any) => [x.action, x.user_name]), [['Creado', 'Dueño Prueba (Sincronizar facturas de AGC)']]);
  assert.match(b[0].comments, /SP965 traída de la facturación de AGC — AURORA \(el nombre del deal viene en la descripción\)/);
  const m = await fila((await porFolio('SP954')).id);
  assert.deepEqual([m.deal_id, m.client_entity_id, m.credit_days, m.programada, m.client_po], [dMonto, entBeta, 30, '2027-01-04', null], 'por monto exacto; la SP954 de la otra empresa no estorba');
});
await prueba('lectura: la anulada se cancela y su reemplazo entra en el mismo deal con la misma etiqueta de proyecto; la cobrada en Alegra queda pagada con la fecha del pago', async () => {
  const a = await fila(p901);
  assert.ok(a.cancelled_at, 'SP901 cancelada');
  assert.deepEqual((await bitacora(p901)).map((x: any) => [x.action, x.comments]), [['Cancelada', 'Anulada en la facturación de AGC; la reemplaza SP951']]);
  const r = await fila((await porFolio('SP951')).id);
  assert.deepEqual([r.deal_id, r.project_code, r.client_po], [dBrisa, 'P-BRISA', '4500001111']);
  const c = await fila(p911);
  assert.deepEqual([c.phase, c.status, c.pagada], ['Pagada', 'Pagado', '2026-12-07'], 'la del pago anulado no cuenta');
  assert.deepEqual((await bitacora(p911)).map((x: any) => [x.action, x.comments]), [['Marcado como pagado', 'Factura enviada → Pagada · según la facturación de AGC, pagada el 7 dic 2026']]);
  const s = await fila(p914);
  assert.deepEqual([s.cfdi_uuid, s.client_po], ['UUID-SP914', '7000001234']);
  assert.deepEqual((await bitacora(p914)).map((x: any) => x.comments), ['Completado desde la facturación de AGC: folio fiscal y OC 7000001234']);
  assert.equal((await fila(p913)).cancelled_at, null, 'la anulada que aquí ya estaba cobrada no se toca: va a revisar');
});
await prueba('lectura: «Para revisar» guarda cada factura con su motivo y sus candidatos, y la lectura queda registrada', async () => {
  const filas = await todas(`select folio, motivo, estado, collection_process_id, datos from cobranza_alegra_revisiones order by folio`);
  assert.deepEqual(filas.map((x: any) => x.folio), ['SP801', 'SP912', 'SP913', 'SP915', 'SP952', 'SP955', 'SP956', 'SP958', 'SP964']);
  assert.ok(filas.every((x: any) => x.estado === 'pendiente'));
  const por = Object.fromEntries(filas.map((x: any) => [x.folio, x]));
  assert.equal(por.SP913.collection_process_id, p913);
  assert.equal(por.SP912.collection_process_id, p912);
  assert.equal(por.SP915.collection_process_id, p915);
  assert.deepEqual(por.SP801.datos.candidatos.map((c: any) => c.nombre), ['BRISA'], 'la de antes de diciembre trae su candidato');
  assert.equal(por.SP801.datos.empresaId, agc);
  const corrida = await una(`select origen, quien, fin, error, resumen from cobranza_alegra_corridas`);
  assert.deepEqual([corrida.origen, corrida.quien, corrida.error, corrida.resumen.nuevas, corrida.resumen.errores], ['boton', 'Dueño Prueba (Sincronizar facturas de AGC)', null, 3, 1]);
  assert.ok(corrida.fin);
});
await prueba('segunda lectura: entra la que había fallado y nada se duplica; la tercera ya no trae nada nuevo', async () => {
  const procesos = await cuenta('collection_processes');
  const r = await sincronizar();
  assert.equal(r.texto, '1 factura nueva y 9 para revisar');
  const omega = await fila((await porFolio('SP953')).id);
  assert.deepEqual([omega.deal_id, omega.client_po], [dOmega, '4500009876']);
  assert.match((await bitacora((await porFolio('SP953')).id))[0].comments, /su OC ya está en otra factura de ese deal/);
  const r3 = await sincronizar();
  assert.equal(r3.texto, '9 para revisar');
  assert.equal(await cuenta('collection_processes'), procesos + 1);
  assert.equal(await cuenta('cobranza_alegra_revisiones'), 9);
  assert.equal(await cuenta('cobranza_alegra_corridas'), 3);
});
await prueba('candado: si ya hay una lectura en curso, la segunda no hace nada y lo dice', async () => {
  interceptar = (sql) => (/pg_try_advisory_lock/.test(sql) ? { rows: [{ ok: false }] } : null);
  try {
    const r = await sincronizar();
    assert.equal(r.ocupado, true);
    assert.equal(r.texto, 'Ya se están sincronizando las facturas de AGC; espera un momento.');
  } finally { interceptar = null; }
  assert.equal(await cuenta('cobranza_alegra_corridas'), 3, 'no se registra otra lectura');
});

// ── Resolver lo que quedó «Para revisar» ────────────────────────────────────
await prueba('resolver: elegir el deal crea la factura; si el RFC no estaba en el catálogo, la razón social se agrega al cliente del deal', async () => {
  const r = await S.resolverRevisionAlegra({ alegraId: idDe('SP955'), accion: 'asignar', dealId: dOmega }, { email: 'dueno@ejemplo.test', nombre: 'Dueño Prueba' });
  assert.equal(r.texto, 'SP955 quedó en el deal Estudio Omega; su razón social se agregó al catálogo del cliente.');
  const f = await fila(r.collectionProcessId!);
  const e = await una(`select client_id, legal_name, rfc from client_entities where id = $1`, [f.client_entity_id]);
  assert.deepEqual([e.client_id, e.legal_name, e.rfc], [cBeta, 'Zeta Servicios SA de CV', 'ZZZ010101ZZ9']);
  assert.deepEqual([f.deal_id, f.client_id, f.credit_days, f.programada], [dOmega, cBeta, 45, '2027-01-20'], 'sin días de crédito en la razón social nueva: los de Alegra');
  assert.match((await bitacora(r.collectionProcessId!))[0].comments, /el deal lo eligió Dueño Prueba \(razón social Zeta Servicios SA de CV agregada al catálogo\)/);
  assert.equal((await una(`select estado, resuelta_por from cobranza_alegra_revisiones where alegra_id = $1`, [idDe('SP955')])).estado, 'resuelta');
});
await prueba('resolver: la moneda del deal tiene que ser la de la factura; en euros solo se puede marcar «No va en Cobranza»', async () => {
  await rechaza(() => S.resolverRevisionAlegra({ alegraId: idDe('SP952'), accion: 'asignar', dealId: dUsd }, QUIEN), 'La factura es en MXN y el deal Deal Dólares en USD: falta su valor en USD');
  await rechaza(() => S.resolverRevisionAlegra({ alegraId: idDe('SP958'), accion: 'asignar', dealId: dBrisa }, QUIEN), 'Cobranza todavía no suma euros');
  const r = await S.resolverRevisionAlegra({ alegraId: idDe('SP958'), accion: 'ignorar' }, QUIEN);
  assert.equal(r.texto, 'SP958 no va en Cobranza; ya no volverá a salir aquí.');
});
await prueba('resolver: la anulada que aquí estaba cobrada se puede cancelar (queda en la bitácora) o dejar; lo ya revisado no se vuelve a resolver', async () => {
  const r = await S.resolverRevisionAlegra({ alegraId: idDe('SP913'), accion: 'cancelar' }, { email: 'dueno@ejemplo.test', nombre: 'Dueño Prueba' });
  assert.equal(r.texto, 'SP913 quedó cancelada en Cobranza.');
  assert.ok((await fila(p913)).cancelled_at);
  assert.deepEqual((await bitacora(p913)).map((x: any) => [x.action, x.user_name]), [['Cancelada', 'Dueño Prueba']]);
  assert.equal((await S.resolverRevisionAlegra({ alegraId: idDe('SP912'), accion: 'dejar' }, QUIEN)).texto, 'SP912 se queda como está.');
  await rechaza(() => S.resolverRevisionAlegra({ alegraId: idDe('SP912'), accion: 'dejar' }, QUIEN), 'Esa factura ya se revisó');
  await rechaza(() => S.resolverRevisionAlegra({ alegraId: idDe('SP915'), accion: 'asignar', dealId: dOmega }, QUIEN), 'Esa acción no aplica a esta factura');
  await rechaza(() => S.resolverRevisionAlegra({ alegraId: 'no-existe', accion: 'ignorar' }, QUIEN), 'Esa factura ya no está por revisar');
});
await prueba('después de resolver, la siguiente lectura no trae de vuelta lo resuelto ni lo que «no va»', async () => {
  const r = await sincronizar();
  assert.equal(r.texto, '5 para revisar');
  const pendientes = (await todas(`select folio from cobranza_alegra_revisiones where estado = 'pendiente' order by folio`)).map((x: any) => x.folio);
  assert.deepEqual(pendientes, ['SP801', 'SP915', 'SP952', 'SP956', 'SP964']);
});

await prueba('sin timbrar: se avisa en «Para revisar»; cuando se timbra entra sola y el aviso se cierra; lo cerrado se reabre si vuelve a hacer falta', async () => {
  const dNuevo = await dealBD('DEAL NUEVO', 'Ganado', '2026-11-01', 20000, 'MXN 🇲🇽', cBeta, 'Cliente Beta');
  const sinTimbrar = cruda({ id: 'sp460', folio: 'SP460', fecha: '2026-12-14', subtotal: 20000, desc: 'DEAL NUEVO', rfc: BETA_RFC, uuid: null });
  const r1 = await sincronizar({ cliente: alegraFalso([...ALEGRA, sinTimbrar]) });
  assert.equal(r1.texto, '6 para revisar');
  const aviso = (await S.estadoDeAlegra()).pendientes.find(p => p.folio === 'SP460')!;
  assert.deepEqual([aviso.motivo, aviso.candidatos[0].nombre, aviso.candidatos[0].pistas], ['sin_timbrar', 'DEAL NUEVO', ['nombre', 'monto', 'cabe']], 'dice a qué deal iría');
  await rechaza(() => S.resolverRevisionAlegra({ alegraId: 'sp460', accion: 'asignar', dealId: dNuevo }, QUIEN), 'Esa acción no aplica a esta factura');
  const timbrada = cruda({ id: 'sp460', folio: 'SP460', fecha: '2026-12-14', subtotal: 20000, desc: 'DEAL NUEVO', rfc: BETA_RFC, uuid: 'uuid-sp460' });
  const r2 = await sincronizar({ cliente: alegraFalso([...ALEGRA, timbrada]) });
  assert.equal(r2.texto, '1 factura nueva y 5 para revisar');
  assert.equal((await fila((await porFolio('SP460')).id)).deal_id, dNuevo);
  assert.equal((await una(`select estado from cobranza_alegra_revisiones where alegra_id = 'sp460'`)).estado, 'cerrada');
  await pg.query(`update cobranza_alegra_revisiones set estado = 'cerrada' where folio = 'SP964'`);
  assert.equal((await sincronizar()).texto, '5 para revisar');
  assert.equal((await una(`select estado from cobranza_alegra_revisiones where folio = 'SP964'`)).estado, 'pendiente', 'se reabrió');
});

// ── Los tres servicios ──────────────────────────────────────────────────────
await prueba('servicios: solo Owner o Finanzas; el estado sale con lo pendiente y qué se puede hacer con cada uno', async () => {
  await rechaza(() => ep.estado.run({}, otro), 'No tienes permisos');
  await rechaza(() => ep.traer.run({}, otro), 'No tienes permisos');
  await rechaza(() => ep.resolver.run({ alegraId: idDe('SP801'), accion: 'ignorar' }, otro), 'No tienes permisos');
  const e = (await ep.estado.run({}, dueno)) as any;
  assert.deepEqual([e.conectado, e.faltaTabla, e.corriendo], [false, false, false], 'sin llaves en este servidor');
  assert.equal(e.ultima.texto, '5 para revisar');
  assert.deepEqual(e.pendientes.map((p: any) => p.folio), ['SP915', 'SP964', 'SP956', 'SP952', 'SP801'], 'lo más reciente arriba');
  assert.deepEqual(e.pendientes.find((p: any) => p.folio === 'SP915').acciones, ['dejar']);
  assert.deepEqual(e.pendientes.find((p: any) => p.folio === 'SP964').acciones, ['asignar', 'ignorar']);
  await rechaza(() => ep.traer.run({}, dueno), 'Falta conectar la facturación de AGC');
});
await prueba('servicios: «Traer de Alegra» con llaves lee Alegra de verdad (de mentira): solo GET a api.alegra.com, con las llaves en Basic', async () => {
  const fetchOriginal = globalThis.fetch;
  const vistas: string[] = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (!u.startsWith('https://api.alegra.com/api/v1/')) throw new Error(`llamada fuera de Alegra: ${u}`);
    assert.ok(!init?.method || init.method === 'GET');
    assert.equal((init?.headers as Record<string, string>).Authorization, 'Basic ' + Buffer.from('prueba@ejemplo.test:token-de-prueba').toString('base64'));
    const ruta = u.replace('https://api.alegra.com/api/v1', '');
    vistas.push(ruta.split('?')[0]);
    if (ruta === '/company') return respuesta(200, { name: 'Empresa Uno', identification: AGC_RFC });
    if (ruta.startsWith('/invoices?')) {
      const start = Number(new URL(u).searchParams.get('start'));
      return respuesta(200, { data: ALEGRA.slice(start, start + 30).map(({ payments, ...r }) => r), metadata: { total: ALEGRA.length } });
    }
    const m = /^\/invoices\/(\d+)$/.exec(ruta);
    if (m) return respuesta(200, ALEGRA.find(f => f.id === m[1]));
    return respuesta(404, {});
  }) as typeof fetch;
  process.env.ALEGRA_EMAIL = 'prueba@ejemplo.test';
  process.env.ALEGRA_TOKEN = 'token-de-prueba';
  try {
    const r = (await ep.traer.run({}, dueno)) as any;
    assert.equal(r.texto, '5 para revisar');
    assert.equal(r.ocupado, false);
    assert.ok(vistas.includes('/company') && vistas.includes('/invoices'));
    const e = (await ep.estado.run({}, dueno)) as any;
    assert.equal(e.conectado, true);
    assert.equal(e.ultima.quien, 'Dueño Prueba (Sincronizar facturas de AGC)');
    const rr = (await ep.resolver.run({ alegraId: idDe('SP801'), accion: 'asignar', dealId: dBrisa }, dueno)) as any;
    assert.equal(rr.texto, 'SP801 quedó en el deal BRISA.');
  } finally {
    globalThis.fetch = fetchOriginal;
    delete process.env.ALEGRA_EMAIL;
    delete process.env.ALEGRA_TOKEN;
  }
});

// ── La lectura de cada mañana ───────────────────────────────────────────────
await prueba('cada mañana: solo en Render (o con COBRANZA_ALEGRA_AUTOMATICA=on); =off la apaga', () => {
  assert.equal(P.lecturaAutomaticaPrendida({}), false);
  assert.equal(P.lecturaAutomaticaPrendida({ RENDER: 'true' }), true);
  assert.equal(P.lecturaAutomaticaPrendida({ RENDER: 'true', COBRANZA_ALEGRA_AUTOMATICA: 'off' }), false);
  assert.equal(P.lecturaAutomaticaPrendida({ COBRANZA_ALEGRA_AUTOMATICA: 'on' }), true);
});
await prueba('cada mañana: antes de las 7 no hace nada; sin llaves lo dice y no reintenta en el día; con llaves lee una vez y, si el servidor se reinicia, no repite', async () => {
  const hoyMx = S.hoyEnMexico();
  const a630 = new Date(`${hoyMx}T12:30:00Z`);   // 6:30 en México
  const a710 = new Date(`${hoyMx}T13:10:00Z`);   // 7:10 en México
  const logOriginal = console.log;
  const errorOriginal = console.error;
  const registro: string[] = [];
  console.log = (...x: unknown[]) => { registro.push(x.join(' ')); };
  console.error = (...x: unknown[]) => { registro.push(x.join(' ')); };
  const fetchOriginal = globalThis.fetch;
  let consultas = 0;
  let caido = false;
  globalThis.fetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (!u.startsWith('https://api.alegra.com/api/v1/')) throw new Error(`llamada fuera de Alegra: ${u}`);
    consultas++;
    if (caido) return respuesta(503, {});
    const ruta = u.replace('https://api.alegra.com/api/v1', '');
    if (ruta === '/company') return respuesta(200, { name: 'Empresa Uno', identification: AGC_RFC });
    if (ruta.startsWith('/invoices?')) return respuesta(200, { data: ALEGRA.map(({ payments, ...r }) => r), metadata: { total: ALEGRA.length } });
    const m = /^\/invoices\/(\d+)$/.exec(ruta);
    return respuesta(200, ALEGRA.find(f => f.id === m?.[1]) ?? {});
  }) as typeof fetch;
  try {
    const corridas = await cuenta('cobranza_alegra_corridas');
    assert.deepEqual(await P.vueltaDeAlegra(a630), { fecha: hoyMx, intentos: 0, listo: false });
    assert.deepEqual(await P.vueltaDeAlegra(a710), { fecha: hoyMx, intentos: 0, listo: true }, 'sin llaves: listo por hoy');
    assert.ok(registro.some(l => l.includes('faltan ALEGRA_EMAIL y ALEGRA_TOKEN')));
    assert.equal(consultas, 0);
    process.env.ALEGRA_EMAIL = 'prueba@ejemplo.test';
    process.env.ALEGRA_TOKEN = 'token-de-prueba';
    const d = await P.vueltaDeAlegra(a710);
    assert.equal(d.listo, true);
    assert.equal(await cuenta('cobranza_alegra_corridas'), corridas + 1);
    assert.equal((await una(`select origen, quien from cobranza_alegra_corridas order by inicio desc limit 1`)).origen, 'automatica');
    const leidas = consultas;
    assert.deepEqual(await P.vueltaDeAlegra(a710), { fecha: hoyMx, intentos: 0, listo: true }, 'reiniciado: la base dice que ya se leyó hoy');
    assert.equal(consultas, leidas, 'no volvió a consultar Alegra');
    // Alegra caído: se reintenta hasta 3 veces en el día.
    await pg.query(`delete from cobranza_alegra_corridas where origen = 'automatica'`);
    caido = true;
    let dia = await P.vueltaDeAlegra(a710);
    assert.deepEqual([dia.intentos, dia.listo], [1, false]);
    dia = await P.vueltaDeAlegra(a710, dia);
    dia = await P.vueltaDeAlegra(a710, dia);
    assert.deepEqual([dia.intentos, dia.listo], [3, true]);
    const fallida = await una(`select error from cobranza_alegra_corridas where origen = 'automatica' order by inicio desc limit 1`);
    assert.match(fallida.error, /El sistema de facturación de AGC no está respondiendo bien/);
    assert.ok(!registro.join('\n').includes('token-de-prueba'), 'la llave nunca sale en el registro');
  } finally {
    globalThis.fetch = fetchOriginal;
    console.log = logOriginal;
    console.error = errorOriginal;
    delete process.env.ALEGRA_EMAIL;
    delete process.env.ALEGRA_TOKEN;
  }
});

await prueba('resolver: a un deal en la otra moneda, con su valor confirmado; queda en la moneda de la factura y sin precio copiado', async () => {
  const factura = A.normalizarFacturaAlegra({ id: 990001, numberTemplate: { fullNumber: 'SP990' }, date: '2026-12-10', status: 'open', subtotal: 40000, total: 46400, client: { name: 'Beta', identification: 'XEXX010101000' } });
  await pg.query(`insert into cobranza_alegra_revisiones (alegra_id, folio, motivo, datos) values ('990001', 'SP990', 'sin_deal', $1)`, [JSON.stringify({ factura, detalle: 'x', candidatos: [] })]);
  const r = await S.resolverRevisionAlegra({ alegraId: '990001', accion: 'asignar', dealId: dUsd, valorEnDeal: 1234.567 }, QUIEN);
  const f = await una(`select currency, deal_id, deal_subtotal, quoted_amount from collection_processes where id = $1`, [r.collectionProcessId]);
  assert.deepEqual([f.currency, f.deal_id, f.deal_subtotal, f.quoted_amount], ['MXN', dUsd, 1234.57, null]);
  assert.equal(A.normalizarFacturaAlegra({ id: 1, currency: { code: 'USD', exchangeRate: '17.25' }, subtotal: 10 }).tipoDeCambio, 17.25);
  assert.equal(A.normalizarFacturaAlegra({ id: 2, subtotal: 10 }).tipoDeCambio, null);
});

console.log(`\n${n - fallas}/${n} pruebas pasan`);
process.exit(fallas ? 1 : 0);
