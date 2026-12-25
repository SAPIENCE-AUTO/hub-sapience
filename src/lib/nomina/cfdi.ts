// Lectura de un recibo de nómina timbrado (CFDI 4.0 o 3.3 con el complemento de nómina 1.2), sin base de datos ni librerías: el XML del
// SAT es de atributos y se lee con expresiones regulares sobre las etiquetas, resolviendo los prefijos por su espacio de nombres (el
// «Emisor» del comprobante y el «Emisor» de la nómina se llaman igual). Ver docs/mis-pagos.md, «Nómina».

export interface ConceptoNomina { clave: string; tipo: string; concepto: string; importe: number }
export interface ReciboLeido {
  uuid: string;
  fechaPago: string;
  periodoInicio: string;
  periodoFin: string;
  diasPagados: number | null;
  tipoNomina: 'Ordinaria' | 'Extraordinaria';
  emisor: { rfc: string; nombre: string };
  receptor: { rfc: string; nombre: string; curp: string; numEmpleado: string };
  totalPercepciones: number;
  totalDeducciones: number;
  totalOtrosPagos: number;
  neto: number;
  moneda: string;
  percepciones: ConceptoNomina[];
  deducciones: ConceptoNomina[];
  otrosPagos: ConceptoNomina[];
}

const NS_CFDI = /^http:\/\/www\.sat\.gob\.mx\/cfd\/[34]$/;
const NS_NOMINA = 'http://www.sat.gob.mx/nomina12';
const NS_TFD = 'http://www.sat.gob.mx/TimbreFiscalDigital';

interface Etiqueta { ns: string; nombre: string; attrs: Record<string, string> }

const decodificar = (s: string) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

function etiquetas(xml: string): Etiqueta[] {
  const sinComentarios = xml.replace(/<!--[\s\S]*?-->/g, '').replace(/<\?[\s\S]*?\?>/g, '');
  const prefijos = new Map<string, string>();
  for (const m of sinComentarios.matchAll(/xmlns(?::([\w.-]+))?\s*=\s*"([^"]*)"/g)) prefijos.set(m[1] ?? '', m[2]);
  const salida: Etiqueta[] = [];
  for (const m of sinComentarios.matchAll(/<([\w.-]+:)?([\w.-]+)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*\/?>/g)) {
    const prefijo = (m[1] ?? '').replace(/:$/, '');
    const attrs: Record<string, string> = {};
    for (const a of (m[3] ?? '').matchAll(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      if (a[1].startsWith('xmlns')) continue;
      attrs[a[1].replace(/^.*:/, '')] = decodificar(a[2] ?? a[3] ?? '');
    }
    salida.push({ ns: prefijos.get(prefijo) ?? '', nombre: m[2], attrs });
  }
  return salida;
}

const num = (s: string | undefined): number => {
  const n = Number((s ?? '').trim());
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};
const fecha = (s: string | undefined): string => ((s ?? '').match(/^\d{4}-\d{2}-\d{2}/) ?? [''])[0];
const conceptos = (lista: Etiqueta[], tipoAttr: string, importe: (a: Record<string, string>) => number): ConceptoNomina[] =>
  lista.map((e) => ({ clave: e.attrs.Clave ?? '', tipo: e.attrs[tipoAttr] ?? '', concepto: (e.attrs.Concepto ?? '').trim(), importe: importe(e.attrs) }))
    .filter((c) => c.concepto || c.importe);

export type ResultadoLectura = { ok: true; recibo: ReciboLeido; error?: undefined } | { ok: false; error: string; recibo?: undefined };

/** Lee un XML de nómina. Si no es un recibo de nómina timbrado, dice por qué en español llano. */
export function leerReciboNomina(xml: string): ResultadoLectura {
  if (!xml || !/<([\w.-]+:)?Comprobante\b/.test(xml)) return { ok: false, error: 'No es un XML de factura del SAT.' };
  const todas = etiquetas(xml);
  const de = (ns: string | RegExp, nombre: string) => todas.filter((e) => e.nombre === nombre && (typeof ns === 'string' ? e.ns === ns : ns.test(e.ns)));
  const comprobante = de(NS_CFDI, 'Comprobante')[0];
  if (!comprobante) return { ok: false, error: 'No es un XML de factura del SAT.' };
  if ((comprobante.attrs.TipoDeComprobante ?? '').toUpperCase() !== 'N') return { ok: false, error: 'Es una factura, no un recibo de nómina.' };
  const nomina = de(NS_NOMINA, 'Nomina')[0];
  if (!nomina) return { ok: false, error: 'Le falta el complemento de nómina.' };
  const timbre = de(NS_TFD, 'TimbreFiscalDigital')[0];
  const uuid = (timbre?.attrs.UUID ?? '').trim().toUpperCase();
  if (!/^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/.test(uuid)) return { ok: false, error: 'No está timbrado (le falta el folio fiscal).' };
  const emisor = de(NS_CFDI, 'Emisor')[0]?.attrs ?? {};
  const receptor = de(NS_CFDI, 'Receptor')[0]?.attrs ?? {};
  const receptorNomina = de(NS_NOMINA, 'Receptor')[0]?.attrs ?? {};
  const rfc = (receptor.Rfc ?? '').trim().toUpperCase();
  if (!rfc) return { ok: false, error: 'No trae el RFC de la persona.' };
  const fechaPago = fecha(nomina.attrs.FechaPago) || fecha(comprobante.attrs.Fecha);
  if (!fechaPago) return { ok: false, error: 'No trae la fecha de pago.' };
  return {
    ok: true,
    recibo: {
      uuid,
      fechaPago,
      periodoInicio: fecha(nomina.attrs.FechaInicialPago) || fechaPago,
      periodoFin: fecha(nomina.attrs.FechaFinalPago) || fechaPago,
      diasPagados: nomina.attrs.NumDiasPagados ? num(nomina.attrs.NumDiasPagados) : null,
      tipoNomina: (nomina.attrs.TipoNomina ?? 'O').toUpperCase() === 'E' ? 'Extraordinaria' : 'Ordinaria',
      emisor: { rfc: (emisor.Rfc ?? '').trim().toUpperCase(), nombre: (emisor.Nombre ?? '').trim() },
      receptor: { rfc, nombre: (receptor.Nombre ?? '').trim(), curp: (receptorNomina.Curp ?? '').trim().toUpperCase(), numEmpleado: (receptorNomina.NumEmpleado ?? '').trim() },
      totalPercepciones: num(nomina.attrs.TotalPercepciones),
      totalDeducciones: num(nomina.attrs.TotalDeducciones),
      totalOtrosPagos: num(nomina.attrs.TotalOtrosPagos),
      neto: num(comprobante.attrs.Total),
      moneda: (comprobante.attrs.Moneda ?? 'MXN').trim().toUpperCase() || 'MXN',
      percepciones: conceptos(de(NS_NOMINA, 'Percepcion'), 'TipoPercepcion', (a) => num(a.ImporteGravado) + num(a.ImporteExento)),
      deducciones: conceptos(de(NS_NOMINA, 'Deduccion'), 'TipoDeduccion', (a) => num(a.Importe)),
      otrosPagos: conceptos(de(NS_NOMINA, 'OtroPago'), 'TipoOtroPago', (a) => num(a.Importe)),
    },
  };
}

/** El folio fiscal que aparece en un texto (el nombre del archivo o el texto del PDF del recibo). */
export function folioEnTexto(texto: string): string | null {
  const m = texto.toUpperCase().match(/[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}/);
  return m ? m[0] : null;
}

const sinAcentos = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z\s]/g, ' ').split(/\s+/).filter(Boolean);

/**
 * A quién del Hub se parece el nombre del recibo: todas las palabras del nombre en el Hub (al menos dos) están en el nombre del recibo, y
 * solo una persona cumple. Es una sugerencia: alguien la confirma antes de que la persona vea el recibo.
 */
export function sugerirPersona(nombreRecibo: string, usuarios: { id: string; nombre: string }[]): string | null {
  const delRecibo = new Set(sinAcentos(nombreRecibo));
  const candidatos = usuarios.filter((u) => {
    const palabras = sinAcentos(u.nombre).filter((p) => p.length > 1);
    return palabras.length >= 2 && palabras.every((p) => delRecibo.has(p));
  });
  return candidatos.length === 1 ? candidatos[0].id : null;
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const dia = (f: string) => `${Number(f.slice(8, 10))} ${MESES[Number(f.slice(5, 7)) - 1]}`;
/** «1 al 15 ene 2027», «16 ene al 15 feb 2027» o «15 ene 2027» si es un solo día. */
export function textoPeriodo(inicio: string, fin: string): string {
  if (!inicio || !fin || inicio === fin) return `${dia(fin || inicio)} ${(fin || inicio).slice(0, 4)}`;
  if (inicio.slice(0, 7) === fin.slice(0, 7)) return `${Number(inicio.slice(8, 10))} al ${dia(fin)} ${fin.slice(0, 4)}`;
  return `${dia(inicio)}${inicio.slice(0, 4) !== fin.slice(0, 4) ? ` ${inicio.slice(0, 4)}` : ''} al ${dia(fin)} ${fin.slice(0, 4)}`;
}

export interface TotalesNomina { recibos: number; neto: number; percepciones: number; deducciones: number }
/** Lo cobrado en un año, por fecha de pago. */
export function totalesDelAnio(recibos: { fechaPago: string; neto: number; totalPercepciones: number; totalDeducciones: number; totalOtrosPagos: number }[], anio: number): TotalesNomina {
  const r = recibos.filter((x) => x.fechaPago.startsWith(String(anio)));
  const suma = (f: (x: (typeof r)[number]) => number) => Math.round(r.reduce((s, x) => s + f(x), 0) * 100) / 100;
  return { recibos: r.length, neto: suma((x) => x.neto), percepciones: suma((x) => x.totalPercepciones + x.totalOtrosPagos), deducciones: suma((x) => x.totalDeducciones) };
}
