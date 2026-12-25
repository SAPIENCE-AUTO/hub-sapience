// Pruebas de la nómina en «Mis pagos» (dic 2026): leer un recibo de nómina timbrado (src/lib/nomina/cfdi.ts) y los endpoints de punta a
// punta contra una base en memoria (PGlite) y un Storage de mentira: subir la quincena, emparejar PDF y XML, confirmar de quién es cada RFC,
// quién ve qué y bajar archivos. Todos los datos son inventados (RFC y folios de ejemplo).
// uso: env -u DATABASE_URL node server/node_modules/.bin/tsx server/scripts/test-nomina.ts
process.env.STRICT_OUTPUT = 'true';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { ZiteError } from '../compat/errors';
import { DATE_OID, NUMERIC_OID, TIMESTAMPTZ_OID, parseDate, parseNumeric, parseTimestamptz } from '../compat/datetimeParsers';
import { _fijarSoloParaPruebas, esAdminNomina } from '../../src/lib/cuentas/reglas';
import { folioEnTexto, leerReciboNomina, sugerirPersona, textoPeriodo, totalesDelAnio } from '../../src/lib/nomina/cfdi';
import { armarTandas } from '../../src/lib/nomina/subida';
import { depsNomina } from '../../src/serverUtils/nomina/servicio';
import getMiNomina from '../../src/api/getMiNomina';
import getNominaReciboArchivo from '../../src/api/getNominaReciboArchivo';
import uploadNominaRecibos from '../../src/api/uploadNominaRecibos';
import getNominaEquipo from '../../src/api/getNominaEquipo';
import confirmNominaPersona from '../../src/api/confirmNominaPersona';
import deleteNominaRecibo from '../../src/api/deleteNominaRecibo';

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
const rechazadoPor = (codigo: string, texto?: RegExp) => (e: unknown) => e instanceof ZiteError && e.code === codigo && (!texto || texto.test(e.message));

// Un recibo de nómina CFDI 4.0 inventado, con la forma real del SAT (prefijos cfdi:, nomina12: y tfd:).
const folio = (k: number) => `1A2B3C4D-0000-4000-8000-${String(k).padStart(12, '0')}`;
function reciboXml(o: { uuid: string; rfc: string; nombre: string; pago: string; inicio: string; fin: string; sueldo: number; isr: number; imss: number; subsidio?: number; tipo?: string }) {
  const neto = Math.round((o.sueldo + (o.subsidio ?? 0) - o.isr - o.imss) * 100) / 100;
  return `<?xml version="1.0" encoding="UTF-8"?>
<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" xmlns:nomina12="http://www.sat.gob.mx/nomina12" xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital"
  Version="4.0" Fecha="${o.pago}T10:00:00" SubTotal="${o.sueldo + (o.subsidio ?? 0)}" Descuento="${o.isr + o.imss}" Moneda="MXN" Total="${neto}" TipoDeComprobante="${o.tipo ?? 'N'}" Exportacion="01" LugarExpedicion="06600">
  <cfdi:Emisor Rfc="EEJ010101AAA" Nombre="EMPRESA DE EJEMPLO" RegimenFiscal="601"/>
  <cfdi:Receptor Rfc="${o.rfc}" Nombre="${o.nombre}" DomicilioFiscalReceptor="06600" RegimenFiscalReceptor="605" UsoCFDI="CN01"/>
  <cfdi:Conceptos><cfdi:Concepto ClaveProdServ="84111505" Cantidad="1" ClaveUnidad="ACT" Descripcion="Pago de nómina" ValorUnitario="${o.sueldo}" Importe="${o.sueldo}" Descuento="${o.isr + o.imss}" ObjetoImp="01"/></cfdi:Conceptos>
  <cfdi:Complemento>
    <nomina12:Nomina Version="1.2" TipoNomina="O" FechaPago="${o.pago}" FechaInicialPago="${o.inicio}" FechaFinalPago="${o.fin}" NumDiasPagados="15.000"
      TotalPercepciones="${o.sueldo}" TotalDeducciones="${o.isr + o.imss}"${o.subsidio ? ` TotalOtrosPagos="${o.subsidio}"` : ''}>
      <nomina12:Emisor RegistroPatronal="Y0000000000"/>
      <nomina12:Receptor Curp="XEXX010101HDFXXX01" NumEmpleado="7" TipoContrato="01" TipoRegimen="02" PeriodicidadPago="04" ClaveEntFed="CMX"/>
      <nomina12:Percepciones TotalSueldos="${o.sueldo}" TotalGravado="${o.sueldo}" TotalExento="0">
        <nomina12:Percepcion TipoPercepcion="001" Clave="P001" Concepto="Sueldo" ImporteGravado="${o.sueldo}" ImporteExento="0"/>
      </nomina12:Percepciones>
      <nomina12:Deducciones TotalOtrasDeducciones="${o.imss}" TotalImpuestosRetenidos="${o.isr}">
        <nomina12:Deduccion TipoDeduccion="002" Clave="D002" Concepto="ISR" Importe="${o.isr}"/>
        <nomina12:Deduccion TipoDeduccion="001" Clave="D001" Concepto="IMSS" Importe="${o.imss}"/>
      </nomina12:Deducciones>${o.subsidio ? `
      <nomina12:OtrosPagos><nomina12:OtroPago TipoOtroPago="002" Clave="O002" Concepto="Subsidio para el empleo" Importe="${o.subsidio}"><nomina12:SubsidioAlEmpleo SubsidioCausado="${o.subsidio}"/></nomina12:OtroPago></nomina12:OtrosPagos>` : ''}
    </nomina12:Nomina>
    <tfd:TimbreFiscalDigital Version="1.1" UUID="${o.uuid.toLowerCase()}" FechaTimbrado="${o.pago}T10:05:00" RfcProvCertif="SAT970701NN3" SelloCFD="x" NoCertificadoSAT="1" SelloSAT="y"/>
  </cfdi:Complemento>
</cfdi:Comprobante>`;
}
const pdfFalso = (texto: string) => Buffer.from(`%PDF-1.4\n% ${texto}\n%%EOF`, 'latin1');
const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64');

// ── lectura del XML ─────────────────────────────────────────────────────────
const ANA = { rfc: 'XAXA800101AB1', nombre: 'ANA PRUEBA EJEMPLO' };
const BETO = { rfc: 'XBXB800101AB2', nombre: 'ROBERTO PRUEBA GOMEZ' };
const xmlAna1 = reciboXml({ uuid: folio(1), ...ANA, pago: '2027-01-15', inicio: '2027-01-01', fin: '2027-01-15', sueldo: 15000, isr: 1800.5, imss: 320.25 });

await prueba('lee un recibo de nómina 4.0: folio, periodo, totales y desglose', () => {
  const r = leerReciboNomina(xmlAna1);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.recibo.uuid, folio(1));
  assert.equal(r.recibo.receptor.rfc, ANA.rfc);
  assert.equal(r.recibo.emisor.nombre, 'EMPRESA DE EJEMPLO');
  assert.equal(r.recibo.fechaPago, '2027-01-15');
  assert.equal(r.recibo.periodoInicio, '2027-01-01');
  assert.equal(r.recibo.diasPagados, 15);
  assert.equal(r.recibo.neto, 12879.25);
  assert.equal(r.recibo.totalPercepciones, 15000);
  assert.equal(r.recibo.totalDeducciones, 2120.75);
  assert.deepEqual(r.recibo.deducciones.map((d) => d.concepto), ['ISR', 'IMSS']);
  assert.deepEqual(r.recibo.percepciones, [{ clave: 'P001', tipo: '001', concepto: 'Sueldo', importe: 15000 }]);
});
await prueba('otros pagos (subsidio) y un XML 3.3 con comillas sencillas también se leen', () => {
  const con = leerReciboNomina(reciboXml({ uuid: folio(9), ...ANA, pago: '2027-01-31', inicio: '2027-01-16', fin: '2027-01-31', sueldo: 4000, isr: 0, imss: 100, subsidio: 250 }));
  assert.ok(con.ok && con.recibo.totalOtrosPagos === 250 && con.recibo.otrosPagos[0].concepto === 'Subsidio para el empleo' && con.recibo.neto === 4150);
  const v33 = xmlAna1.replace('http://www.sat.gob.mx/cfd/4', 'http://www.sat.gob.mx/cfd/3').replace(/Version="4.0"/, "Version='3.3'");
  assert.ok(leerReciboNomina(v33).ok);
});
await prueba('rechaza lo que no es un recibo de nómina timbrado, en español llano', () => {
  const err = (x: string) => { const r = leerReciboNomina(x); return r.ok ? '' : r.error; };
  assert.match(err('hola'), /No es un XML/);
  assert.match(err(xmlAna1.replace('TipoDeComprobante="N"', 'TipoDeComprobante="I"')), /factura, no un recibo/);
  assert.match(err(xmlAna1.replace(/<nomina12:Nomina [\s\S]*<\/nomina12:Nomina>/, '')), /complemento de nómina/);
  assert.match(err(xmlAna1.replace(/<tfd:TimbreFiscalDigital[^>]*\/>/, '')), /timbrado/);
});
await prueba('folio en un texto, periodo en palabras, totales del año y a quién se parece un nombre', () => {
  assert.equal(folioEnTexto(`recibo_${folio(3).toLowerCase()}.pdf`), folio(3));
  assert.equal(folioEnTexto('recibo enero.pdf'), null);
  assert.equal(textoPeriodo('2027-01-01', '2027-01-15'), '1 al 15 ene 2027');
  assert.equal(textoPeriodo('2027-01-16', '2027-02-15'), '16 ene al 15 feb 2027');
  assert.equal(textoPeriodo('2026-12-16', '2027-01-15'), '16 dic 2026 al 15 ene 2027');
  assert.equal(textoPeriodo('2027-03-10', '2027-03-10'), '10 mar 2027');
  const t = totalesDelAnio([
    { fechaPago: '2027-01-15', neto: 100, totalPercepciones: 120, totalDeducciones: 30, totalOtrosPagos: 10 },
    { fechaPago: '2026-12-31', neto: 999, totalPercepciones: 999, totalDeducciones: 0, totalOtrosPagos: 0 },
  ], 2027);
  assert.deepEqual(t, { recibos: 1, neto: 100, percepciones: 130, deducciones: 30 });
  const gente = [{ id: 'a', nombre: 'Ana Prueba' }, { id: 'b', nombre: 'Beto Prueba' }, { id: 'c', nombre: 'Roberto Gómez' }];
  assert.equal(sugerirPersona('ANA PRUEBA EJEMPLO', gente), 'a');
  assert.equal(sugerirPersona('ROBERTO PRUEBA GOMEZ', gente), 'c');
  assert.equal(sugerirPersona('PRUEBA', gente), null);
});
await prueba('tandas de subida: cada XML con su PDF, tandas chicas y los PDF sueltos al final', () => {
  const f = (nombre: string, tamano = 100) => ({ nombre, tamano });
  const { tandas, ignorados } = armarTandas([
    f('suelto.pdf'), f('a.xml'), f('A.PDF'), f('b.xml'), f('b.pdf', 900), f('c.xml'), f('foto.jpg'),
  ], 10, 1000);
  assert.deepEqual(ignorados.map((x) => x.nombre), ['foto.jpg']);
  assert.deepEqual(tandas.map((t) => t.map((x) => x.nombre)), [['a.xml', 'A.PDF'], ['b.xml', 'b.pdf'], ['c.xml', 'suelto.pdf']]);
  const muchos = armarTandas(Array.from({ length: 25 }, (_, i) => f(`r${i}.xml`)), 10).tandas;
  assert.deepEqual(muchos.map((t) => t.length), [10, 10, 5]);
});
await prueba('ven la nómina de todos: Ricardo, Luis, Administración y Sergio', () => {
  _fijarSoloParaPruebas(null);
  for (const c of ['ricardo.romero@sapience.com.mx', 'luis@sapience.com.mx', 'admin@sapience.com.mx', 'Sergio@Sapience.com.mx']) assert.equal(esAdminNomina(c), true, c);
  assert.equal(esAdminNomina('ana@ejemplo.test'), false);
});

// ── de punta a punta ────────────────────────────────────────────────────────
const pg = await PGlite.create({ parsers: { [DATE_OID]: parseDate, [TIMESTAMPTZ_OID]: parseTimestamptz, [NUMERIC_OID]: parseNumeric } });
const q = async (sql: string, params?: unknown[]) => {
  const r = await pg.query(sql, params as any);
  return { ...r, rowCount: r.affectedRows ?? r.rows.length };
};
(pool as any).query = q;
(pool as any).connect = async () => ({ query: q, release: () => {} });
await pg.exec(
  fs.readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8')
    .replace(/create extension if not exists pg_trgm;.*/g, '')
    .replace(/create index on recruitment_rows using gin \(participant_name gin_trgm_ops\);/, ''),
);
await pg.exec(`alter table suppliers add column if not exists user_id uuid references users(id) on delete set null;`);

// Storage, lectura de PDF y avisos de mentira.
const guardados = new Map<string, Buffer>();
const avisos: string[][] = [];
depsNomina.subir = async (ruta, datos) => { guardados.set(ruta, datos); };
depsNomina.firmar = async (ruta, segundos, nombre) => `https://almacen.ejemplo.test/${ruta}?dura=${segundos}&nombre=${encodeURIComponent(nombre)}`;
depsNomina.borrar = async (rutas) => { for (const r of rutas) guardados.delete(r); };
depsNomina.textoDePdf = async (datos) => datos.toString('latin1');
depsNomina.avisar = (async (correos: string[]) => { avisos.push(correos); }) as any;

const id = async (sql: string, params: unknown[]) => (await pg.query<{ id: string }>(`${sql} returning id`, params as any)).rows[0].id;
const usuario = (email: string, nombre: string, apellido: string) => id(`insert into users (email, first_name, last_name, "role") values ($1, $2, $3, 'Analista')`, [email, nombre, apellido]);
const ana = await usuario('ana@ejemplo.test', 'Ana', 'Prueba');
const beto = await usuario('beto@ejemplo.test', 'Beto', 'Prueba');
const admin = await usuario('admin@sapience.com.mx', 'Administración', 'Ejemplo');
const sergio = await usuario('sergio@sapience.com.mx', 'Sergio', 'Ejemplo');
// Beto está ligado a su ficha de proveedor con su RFC: de ahí sale la sugerencia, aunque su nombre en el recibo sea otro.
await pg.query(`insert into suppliers (supplier_name, tax_id, user_id) values ('Beto proveedor', $1, $2)`, [BETO.rfc, beto]);

const como = (userId: string, email: string) => ({ user: { id: userId, email } });
const comoAna = como(ana, 'ana@ejemplo.test');
const comoBeto = como(beto, 'beto@ejemplo.test');
const comoAdmin = como(admin, 'admin@sapience.com.mx');
const comoSergio = como(sergio, 'sergio@sapience.com.mx');

await prueba('sin las tablas: la pantalla lo dice y no truena', async () => {
  assert.equal(((await getMiNomina.run({}, comoAna)) as any).sinTablas, true);
  assert.equal(((await getNominaEquipo.run({}, comoAdmin)) as any).sinTablas, true);
});
const ddl = fs.readFileSync(new URL('./add-nomina-tables.ts', import.meta.url), 'utf8').match(/pool\.query\(`([\s\S]*?)`\)/)?.[1];
assert.ok(ddl);
await pg.exec(ddl!);

const xmlAna2 = reciboXml({ uuid: folio(2), ...ANA, pago: '2027-01-31', inicio: '2027-01-16', fin: '2027-01-31', sueldo: 15000, isr: 1800.5, imss: 320.25 });
const xmlBeto1 = reciboXml({ uuid: folio(5), ...BETO, pago: '2027-01-15', inicio: '2027-01-01', fin: '2027-01-15', sueldo: 20000, isr: 2900, imss: 410 });
let reciboAna1 = '';

await prueba('solo quien ve la nómina de todos sube, confirma y ve el equipo', async () => {
  const tanda = { archivos: [{ nombre: 'a.xml', base64: b64(xmlAna1) }] };
  await assert.rejects(() => uploadNominaRecibos.run(tanda, comoAna), rechazadoPor('FORBIDDEN'));
  await assert.rejects(() => getNominaEquipo.run({}, comoBeto), rechazadoPor('FORBIDDEN'));
  await assert.rejects(() => confirmNominaPersona.run({ rfc: ANA.rfc, userId: ana }, comoAna), rechazadoPor('FORBIDDEN'));
  await assert.rejects(() => getMiNomina.run({ userId: beto }, comoAna), rechazadoPor('FORBIDDEN'));
});
await prueba('sube la quincena: XML con su PDF del mismo nombre, otro PDF por el folio y uno que no es recibo', async () => {
  const r: any = await uploadNominaRecibos.run({ archivos: [
    { nombre: 'Recibo Ana 1.xml', base64: b64(xmlAna1) },
    { nombre: 'Recibo Ana 1.pdf', base64: b64(pdfFalso('recibo ana')) },
    { nombre: 'beto.xml', base64: b64(xmlBeto1) },
    { nombre: 'nota.xml', base64: b64('<a>hola</a>') },
    { nombre: 'escaneo.pdf', base64: b64(pdfFalso('sin folio')) },
  ] }, comoAdmin);
  const por = (nombre: string) => r.resultados.find((x: any) => x.nombre === nombre);
  assert.equal(por('Recibo Ana 1.xml').estado, 'nuevo');
  assert.match(por('Recibo Ana 1.xml').mensaje, /Falta confirmar/);
  assert.equal(por('Recibo Ana 1.pdf').estado, 'pdf agregado');
  assert.equal(por('beto.xml').estado, 'nuevo');
  assert.equal(por('nota.xml').estado, 'problema');
  assert.match(por('escaneo.pdf').mensaje, /folio fiscal/);
  assert.ok(guardados.has(`recibos/2027/${folio(1)}.xml`) && guardados.has(`recibos/2027/${folio(1)}.pdf`));
  // El PDF de Beto llega en otra tanda, con el folio escrito adentro.
  const r2: any = await uploadNominaRecibos.run({ archivos: [{ nombre: 'scan001.pdf', base64: b64(pdfFalso(`Folio fiscal ${folio(5)}`)) }] }, comoAdmin);
  assert.equal(r2.resultados[0].estado, 'pdf agregado');
  // Sin RFC confirmado no se avisa a nadie.
  assert.deepEqual(avisos, []);
});
await prueba('subir lo mismo otra vez no duplica nada', async () => {
  const r: any = await uploadNominaRecibos.run({ archivos: [{ nombre: 'otra vez.xml', base64: b64(xmlAna1) }, { nombre: 'otra vez.pdf', base64: b64(pdfFalso('x')) }] }, comoAdmin);
  assert.deepEqual(r.resultados.map((x: any) => x.estado), ['ya estaba', 'ya estaba']);
  assert.equal((await pg.query<{ n: number }>(`select count(*)::int as n from nomina_recibos`)).rows[0].n, 2);
});
await prueba('mientras el RFC no está confirmado, la persona no ve nada; el equipo ve la sugerencia', async () => {
  assert.deepEqual(((await getMiNomina.run({}, comoAna)) as any).recibos, []);
  const e: any = await getNominaEquipo.run({}, comoAdmin);
  assert.equal(e.anio, 2027);
  const porRfc = new Map(e.porConfirmar.map((x: any) => [x.rfc, x]));
  assert.equal((porRfc.get(ANA.rfc) as any).sugeridoId, ana);
  assert.equal((porRfc.get(BETO.rfc) as any).sugeridoId, beto);
  assert.ok(e.recibos.every((x: any) => x.persona === null));
});
await prueba('al confirmar, la persona ve sus recibos con el desglose y se le avisa', async () => {
  assert.equal(((await confirmNominaPersona.run({ rfc: ANA.rfc.toLowerCase(), userId: ana }, comoAdmin)) as any).recibos, 1);
  assert.deepEqual(avisos.pop(), ['ana@ejemplo.test']);
  const m: any = await getMiNomina.run({}, comoAna);
  assert.equal(m.recibos.length, 1);
  reciboAna1 = m.recibos[0].id;
  assert.equal(m.recibos[0].neto, 12879.25);
  assert.equal(m.recibos[0].empresa, 'EMPRESA DE EJEMPLO');
  assert.equal(m.recibos[0].tienePdf, true);
  assert.deepEqual(m.recibos[0].deducciones.map((d: any) => d.importe), [1800.5, 320.25]);
  // Beto todavía no ve nada, ni el de Ana.
  assert.deepEqual(((await getMiNomina.run({}, comoBeto)) as any).recibos, []);
});
await prueba('los recibos que lleguen después le llegan solos, con aviso', async () => {
  await uploadNominaRecibos.run({ archivos: [{ nombre: 'ana2.xml', base64: b64(xmlAna2) }] }, comoAdmin);
  assert.deepEqual(avisos.pop(), ['ana@ejemplo.test']);
  const m: any = await getMiNomina.run({}, comoAna);
  assert.deepEqual(m.recibos.map((x: any) => x.fechaPago), ['2027-01-31', '2027-01-15']);
  assert.equal(m.recibos[0].tienePdf, false);
});
await prueba('bajar: la dueña y el equipo sí, otra persona no; el que no tiene PDF lo dice', async () => {
  const r: any = await getNominaReciboArchivo.run({ id: reciboAna1, tipo: 'pdf' }, comoAna);
  assert.match(r.url, new RegExp(`recibos/2027/${folio(1)}\\.pdf\\?dura=300`));
  assert.ok((await getNominaReciboArchivo.run({ id: reciboAna1, tipo: 'xml' }, comoAdmin) as any).url);
  await assert.rejects(() => getNominaReciboArchivo.run({ id: reciboAna1, tipo: 'pdf' }, comoBeto), rechazadoPor('NOT_FOUND'));
  const segundo = ((await getMiNomina.run({}, comoAna)) as any).recibos[0].id;
  await assert.rejects(() => getNominaReciboArchivo.run({ id: segundo, tipo: 'pdf' }, comoAna), rechazadoPor('NOT_FOUND', /todavía no tiene su PDF/));
});
await prueba('«Ver como»: Sergio ve los recibos de Ana', async () => {
  assert.equal(((await getMiNomina.run({ userId: ana }, comoSergio)) as any).recibos.length, 2);
});
await prueba('quitar un recibo subido por error borra también sus archivos', async () => {
  await deleteNominaRecibo.run({ id: reciboAna1 }, comoAdmin);
  assert.equal(guardados.has(`recibos/2027/${folio(1)}.xml`), false);
  assert.equal(guardados.has(`recibos/2027/${folio(1)}.pdf`), false);
  assert.equal(((await getMiNomina.run({}, comoAna)) as any).recibos.length, 1);
  await assert.rejects(() => deleteNominaRecibo.run({ id: reciboAna1 }, comoAdmin), rechazadoPor('NOT_FOUND'));
});
await prueba('con el candado puesto: solo Sergio entra, ni Administración', async () => {
  _fijarSoloParaPruebas(['sergio@sapience.com.mx']);
  try {
    await assert.rejects(() => getMiNomina.run({}, comoAna), rechazadoPor('FORBIDDEN', /todavía no está abierto/));
    await assert.rejects(() => getNominaEquipo.run({}, comoAdmin), rechazadoPor('FORBIDDEN'));
    assert.equal(((await getNominaEquipo.run({}, comoSergio)) as any).sinTablas, false);
    // Y los avisos no le llegan a quien no puede entrar.
    await confirmNominaPersona.run({ rfc: BETO.rfc, userId: beto }, comoSergio);
    assert.equal(avisos.length, 0);
  } finally {
    _fijarSoloParaPruebas(null);
  }
});

console.log(`\n${n - fallas}/${n} pruebas pasan`);
if (fallas) process.exit(1);
process.exit(0);
