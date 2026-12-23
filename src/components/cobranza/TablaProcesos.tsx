import { ArrowDown, ArrowUp, ArrowUpDown, Check } from 'lucide-react';
import { fmtCurrency } from '@/lib/format';
import { TEAL } from '@/lib/toolColors';
import { lineaDePasos } from '@/lib/cobranza/lineaDePasos';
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

// Una línea de puntos del mismo ancho siempre, un punto por paso del proceso de ese cliente (src/lib/cobranza/lineaDePasos.ts).
function LineaPasos({ p, v }: { p: ProcesoFila; v: VencimientoLista }) {
  const l = lineaDePasos(p, { pagada: v.tramo === 'cobrado', atrasada: v.tramo === 'atrasado' });
  const ultimo = l.pasos.length - 1;
  const avance = ultimo > 0 ? (l.estado === 'pagada' ? 1 : l.actual / ultimo) : 0;
  const ACENTO = l.estado === 'atrasada' ? '#DC2626' : '#C9A227';
  return (
    <div className="min-w-0">
      <div className="relative flex items-center justify-between w-[150px] h-4 mb-1" title={`Paso ${l.actual + 1} de ${l.pasos.length}`} aria-hidden>
        <span className="absolute inset-x-1 top-1/2 -translate-y-1/2 h-0.5 rounded bg-border" />
        <span className="absolute left-1 top-1/2 -translate-y-1/2 h-0.5 rounded" style={{ width: `calc((100% - 8px) * ${avance})`, backgroundColor: TEAL }} />
        {l.pasos.map((paso, i) => {
          if (l.estado === 'pagada' && i === ultimo) {
            return <span key={paso} className="relative flex items-center justify-center w-4 h-4 rounded-full bg-emerald-600 text-white"><Check className="w-3 h-3" strokeWidth={3} /></span>;
          }
          if (l.estado !== 'pagada' && i === l.actual) {
            return <span key={paso} className="relative w-3.5 h-3.5 rounded-full border-[3px] border-background" style={{ backgroundColor: ACENTO, boxShadow: `0 0 0 1.5px ${ACENTO}` }} />;
          }
          const lleno = l.estado === 'pagada' || i < l.actual;
          return <span key={paso} className="relative w-2 h-2 rounded-full border-[1.5px]" style={lleno ? { backgroundColor: TEAL, borderColor: TEAL } : { backgroundColor: 'hsl(var(--background))', borderColor: 'hsl(var(--muted-foreground) / 0.45)' }} />;
        })}
      </div>
      <p className="text-xs truncate">
        <span className="font-medium" style={l.estado === 'atrasada' ? { color: '#B91C1C' } : l.estado === 'pagada' ? { color: '#047857' } : undefined}>{l.titulo}</span>
        {l.sigue && <span className="text-muted-foreground"> → {l.sigue}</span>}
      </p>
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
                  <LineaPasos p={p} v={v} />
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
