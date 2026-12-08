import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { cuentaDeLineas, rubrosConLineas, type LineaCotizada, type Moneda, type ProyectoManagement } from '../../lib/pagosManagement/reparto';
import { GOLD } from '../../lib/toolColors';
import { fmtCantidad, fmtMonto } from './formato';
import { Pildora, PuntoRubro } from './estilo';

// De dónde sale el monto de un rubro cuando se arma con varias líneas de la cotización (Sergio, 2026-12-07: un proyecto con dos líneas de management no mostraba de dónde salía).
// La lógica (qué rubros se arman con 2 o más líneas y si el monto sigue siendo lo que dice el deal) está en lib/pagosManagement/reparto.ts; aquí solo se dibuja.

/** Las líneas de cotización de las que sale un monto: nombre, «cantidad × precio» y lo que suman; con `conTotal`, una última fila con el total. */
export function ListaDeLineas({ lineas, moneda, conTotal = false, className }: { lineas: LineaCotizada[]; moneda: Moneda; conTotal?: boolean; className?: string }) {
  const total = lineas.reduce((suma, l) => suma + l.costo, 0);
  return (
    <table className={cn('w-full border-collapse text-xs', className)}>
      <tbody>
        {lineas.map((l, i) => (
          <tr key={`${i}-${l.nombre}`} className="border-t first:border-t-0">
            <td className="py-1 pr-3 font-medium">{l.nombre}</td>
            <td className="whitespace-nowrap py-1 pr-3 text-right tabular-nums text-muted-foreground">{fmtCantidad(l.cantidad)} × {fmtMonto(l.precio, moneda)}</td>
            <td className="whitespace-nowrap py-1 text-right font-semibold tabular-nums">{fmtMonto(l.costo, moneda)}</td>
          </tr>
        ))}
      </tbody>
      {conTotal && (
        <tfoot>
          <tr className="border-t-2">
            <td className="py-1 pr-3 font-bold" colSpan={2}>Total</td>
            <td className="whitespace-nowrap py-1 text-right font-bold tabular-nums">{fmtMonto(total, moneda)}</td>
          </tr>
        </tfoot>
      )}
    </table>
  );
}

/**
 * La pastilla «2 líneas» junto al presupuesto en la tabla, cuando el presupuesto sale de 2 o más líneas de la cotización. Al tocarla se ven esas líneas.
 * No dice nada (no se dibuja) si el presupuesto sale de una sola línea por rubro o si el monto se escribió distinto al del deal.
 */
export function PildoraLineas({ proyecto }: { proyecto: Pick<ProyectoManagement, 'rubros' | 'rubrosDeal' | 'moneda' | 'monedaDeal'> }) {
  const rubros = rubrosConLineas(proyecto);
  const cuenta = cuentaDeLineas(rubros);
  if (cuenta < 2) return null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        {/* La fila entera abre el reparto: tocar la pastilla solo abre la lista. */}
        <button type="button" onClick={(e) => e.stopPropagation()} aria-label={`Ver las ${cuenta} líneas de la cotización de las que sale el presupuesto`} className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Pildora color={GOLD} className="cursor-pointer">{cuenta} líneas</Pildora>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 max-w-[calc(100vw-2rem)] space-y-3 p-3 text-left font-normal" onClick={(e) => e.stopPropagation()}>
        {rubros.map((r) => (
          <div key={r.rubro} className="space-y-1">
            <p className="flex items-center gap-2 text-xs font-bold"><PuntoRubro rubro={r.rubro} />{r.rubro}: {r.lineas.length} líneas de la cotización</p>
            <ListaDeLineas lineas={r.lineas} moneda={proyecto.monedaDeal} conTotal />
          </div>
        ))}
      </PopoverContent>
    </Popover>
  );
}
