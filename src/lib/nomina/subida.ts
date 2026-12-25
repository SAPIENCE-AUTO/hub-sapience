// Cómo se mandan al servidor los archivos de una quincena (sin React, para probarlo): cada XML va con el PDF del mismo nombre, en tandas chicas
// para que ninguna petición pese demasiado, y los PDF sueltos al final, cuando sus XML ya están guardados (el servidor los pega por el folio).
export interface ArchivoLocal { nombre: string; tamano: number }

export const esXml = (nombre: string) => /\.xml$/i.test(nombre);
export const esPdfNombre = (nombre: string) => /\.pdf$/i.test(nombre);
const base = (nombre: string) => nombre.replace(/\.[^.]+$/, '').trim().toLowerCase();

export function armarTandas<T extends ArchivoLocal>(archivos: T[], maxArchivos = 10, maxBytes = 3_000_000): { tandas: T[][]; ignorados: T[] } {
  const ignorados = archivos.filter((a) => !esXml(a.nombre) && !esPdfNombre(a.nombre));
  const porBase = new Map<string, { xml: T[]; pdf: T[] }>();
  for (const a of archivos) {
    if (!esXml(a.nombre) && !esPdfNombre(a.nombre)) continue;
    const g = porBase.get(base(a.nombre)) ?? { xml: [], pdf: [] };
    (esXml(a.nombre) ? g.xml : g.pdf).push(a);
    porBase.set(base(a.nombre), g);
  }
  const conXml: T[][] = [];
  const sueltos: T[][] = [];
  for (const g of porBase.values()) {
    if (g.xml.length) conXml.push([...g.xml, ...g.pdf]);
    else for (const p of g.pdf) sueltos.push([p]);
  }
  const tandas: T[][] = [];
  let actual: T[] = [];
  let peso = 0;
  for (const grupo of [...conXml, ...sueltos]) {
    const pesoGrupo = grupo.reduce((s, a) => s + a.tamano, 0);
    if (actual.length && (actual.length + grupo.length > maxArchivos || peso + pesoGrupo > maxBytes)) {
      tandas.push(actual);
      actual = [];
      peso = 0;
    }
    actual.push(...grupo);
    peso += pesoGrupo;
  }
  if (actual.length) tandas.push(actual);
  return { tandas, ignorados };
}
