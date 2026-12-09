import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { fmtCurrency } from '@/lib/format';
import { TEAL } from '@/lib/toolColors';
import { pasosDelProceso } from '@/lib/clientes/fases';
import { vencimientoParaLista, type ColumnaOrden, type Orden, type ProcesoResumen, type VencimientoLista } from '@/lib/cobranza/resumen';
import Pastilla from '@/components/clientes/Pastilla';
import { TRAMO_UI, fechaCorta } from './tramos';

export interface ProcesoFila extends ProcesoResumen {
  id: string;
  client?: string;
  dealName?: string;
  invoiceNumber?: string;
  legalName?: string;
  dealId?: string;
  cancelledAt?: string;
  applicablePhases?: string[];
}

// Una barrita por paso del proceso de ese cliente, llena hasta el paso en que va.
function MiniPasos({ fase, aplican }: { fase?: string; aplican?: string[] }) {
  const pasos = pasosDelProceso(fase, aplican);
  const idx = fase ? pasos.indexOf(fase) : -1;
  return (
    <div className="flex gap-0.5 mb-1.5" title={idx >= 0 ? `Paso ${idx + 1} de ${pasos.length}` : undefined} aria-hidden>
      {pasos.map((p, i) => <span key={p} className="h-1 w-2.5 rounded-sm" style={{ backgroundColor: i <= idx ? TEAL : 'hsl(var(--border))' }} />)}
    </div>
  );
}

// La pastilla con los días («20 días de atraso», «Vence en 5 días», «Pagada») y debajo la fecha; en lo cobrado, cuánto tardó en pagar.
function Vencimiento({ v }: { v: VencimientoLista }) {
  const tardo = v.tardo != null ? `, tardó ${v.tardo} ${v.tardo === 1 ? 'día' : 'días'}` : '';
  return (
    <>
      <Pastilla tono={TRAMO_UI[v.tramo].tono}>{v.texto}</Pastilla>
      {v.fecha && v.verbo && <p className="text-xs text-muted-foreground mt-1">{v.verbo} {fechaCorta(v.fecha)}{tardo}</p>}
    </>
  );
}

// Un encabezado que se toca para reordenar la lista; el icono dice si esa columna manda y en qué dirección.
function Encabezado({ col, texto, orden, onOrden, derecha, className = '' }: {
  col: ColumnaOrden; texto: string; orden: Orden | null; onOrden: (c: ColumnaOrden) => void; derecha?: boolean; className?: string;
}) {
  const dir = orden?.col === col ? orden.dir : null;
  const Icono = dir === null ? ArrowUpDown : dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th
      aria-sort={dir === null ? 'none' : dir === 'asc' ? 'ascending' : 'descending'}
      className={`px-4 py-2.5 text-xs font-semibold text-muted-foreground ${derecha ? 'text-right' : 'text-left'} ${className}`}
    >
      <button
        type="button"
        onClick={() => onOrden(col)}
        className={`inline-flex items-center gap-1 rounded hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${dir === null ? '' : 'text-foreground'}`}
      >
        {texto}
        <Icono className={`w-3 h-3 ${dir === null ? 'opacity-40' : ''}`} aria-hidden />
      </button>
    </th>
  );
}

interface Props {
  procesos: ProcesoFila[];
  hoy: string;
  onAbrir: (p: ProcesoFila) => void;
  orden: Orden | null;
  onOrden: (c: ColumnaOrden) => void;
}

// En pantalla chica el vencimiento pasa debajo del cliente y la fase se esconde (se ve al abrir la factura), para que quepan el monto y los días.
export default function TablaProcesos({ procesos, hoy, onAbrir, orden, onOrden }: Props) {
  return (
    <div className="border border-border rounded-xl overflow-x-auto bg-card">
      <table className="w-full text-sm">
        <thead className="bg-muted/40">
          <tr>
            <Encabezado col="cliente" texto="Cliente y factura" orden={orden} onOrden={onOrden} />
            <th className="hidden md:table-cell text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground">Fase</th>
            <Encabezado col="vencimiento" texto="Vencimiento" orden={orden} onOrden={onOrden} className="hidden sm:table-cell" />
            <Encabezado col="monto" texto="Monto con IVA" orden={orden} onOrden={onOrden} derecha />
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {procesos.map(p => {
            const v = vencimientoParaLista(p, hoy);
            const cliente = p.client ?? p.legalName ?? p.dealName ?? p.projectCode?.trim() ?? 'Sin cliente';
            // La razón social solo se repite si dice algo distinto del nombre del cliente.
            const razon = p.legalName && p.legalName.trim().toLowerCase() !== cliente.trim().toLowerCase() ? p.legalName : undefined;
            const segunda = [p.invoiceNumber, razon, p.projectCode?.trim()].filter(Boolean).join(', ');
            return (
              <tr
                key={p.id}
                className="hover:bg-muted/20 cursor-pointer transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2"
                tabIndex={0}
                onClick={() => onAbrir(p)}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onAbrir(p); } }}
              >
                <td className="px-4 py-2.5">
                  <p className="leading-tight">
                    <span className="font-medium">{cliente}</span>
                    {p.dealName && p.dealName !== cliente && <span className="text-muted-foreground ml-1.5">{p.dealName}</span>}
                  </p>
                  {segunda && <p className="text-xs text-muted-foreground">{segunda}</p>}
                  <div className="sm:hidden mt-1.5"><Vencimiento v={v} /></div>
                </td>
                <td className="hidden md:table-cell px-4 py-2.5">
                  <MiniPasos fase={p.phase} aplican={p.applicablePhases} />
                  <p className="text-xs text-muted-foreground">{p.phase ?? 'Por iniciar'}</p>
                </td>
                <td className="hidden sm:table-cell px-4 py-2.5 whitespace-nowrap"><Vencimiento v={v} /></td>
                <td className="px-4 py-2.5 text-right tabular-nums font-medium whitespace-nowrap">{fmtCurrency(p.collectionAmount, p.currency)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
