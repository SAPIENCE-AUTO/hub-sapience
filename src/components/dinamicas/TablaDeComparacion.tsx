import { Fragment } from 'react';
import type { TablaComparada } from '@/lib/dinamicas/comparar';

/** Qué es cada columna, para rotularla: la dinámica de la que se partió («Esta») o el total de todas. */
export type MarcaColumna = 'actual' | 'total' | undefined;

/**
 * La tabla de comparación (una columna por dinámica y el total, o una columna por muestra). La celda destacada va en negritas y con fondo, y para quien usa lector de pantalla
 * dice `etiquetaDestacada` (por ejemplo «la más elegida»): el color nunca va solo. Si es más ancha que el espacio, se desliza hacia los lados dentro de su recuadro.
 */
export function TablaDeComparacion({ tabla, marcas = [], etiquetaDestacada, etiquetaTotales = 'Contestaron' }: { tabla: TablaComparada; marcas?: MarcaColumna[]; etiquetaDestacada?: string; etiquetaTotales?: string }) {
  const columnas = tabla.encabezados.length + 1;
  const bordeTotal = (i: number) => (marcas[i] === 'total' ? 'border-l-2 border-l-[#0F3D4D]/40 bg-muted/40' : '');
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full min-w-[360px] border-collapse text-[13px]">
        <thead>
          <tr className="bg-muted/50">
            <th scope="col" className="sticky left-0 z-10 min-w-[130px] bg-muted px-3 py-2 text-left"><span className="sr-only">Opción</span></th>
            {tabla.encabezados.map((e, i) => (
              <th key={i} scope="col" className={`min-w-[96px] px-3 py-2 text-center align-bottom font-bold ${bordeTotal(i)}`}>
                <span className="block leading-snug">{e}</span>
                {marcas[i] === 'actual' && <span className="mt-0.5 inline-block rounded bg-[#0F3D4D] px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-white">Esta</span>}
              </th>
            ))}
          </tr>
          {tabla.totales && (
            <tr className="border-t text-[12px] text-muted-foreground">
              <th scope="row" className="sticky left-0 z-10 bg-card px-3 py-1.5 text-left font-semibold">{etiquetaTotales}</th>
              {tabla.totales.map((t, i) => <td key={i} className={`px-3 py-1.5 text-center tabular-nums ${bordeTotal(i)}`}>{t}</td>)}
            </tr>
          )}
        </thead>
        <tbody>
          {tabla.secciones.map((s, si) => (
            <Fragment key={si}>
              {s.titulo && (
                <tr className="border-t bg-muted/30"><th scope="rowgroup" colSpan={columnas} className="px-3 py-1.5 text-left text-[12px] font-bold uppercase tracking-wide text-muted-foreground">{s.titulo}</th></tr>
              )}
              {s.filas.map((f) => (
                <tr key={f.id} className="border-t">
                  <th scope="row" className="sticky left-0 z-10 bg-card px-3 py-2 text-left font-semibold">{f.titulo}</th>
                  {f.celdas.map((c, i) => (
                    <td key={i} className={`px-3 py-2 text-center tabular-nums ${c.destacada ? 'bg-[#F4C025]/30 font-bold' : ''} ${bordeTotal(i)}`}>
                      {c.texto}
                      {c.destacada && etiquetaDestacada && <span className="sr-only"> ({etiquetaDestacada})</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
