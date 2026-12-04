import { fmtCurrency } from '@/lib/format';
import { TEAL } from '@/lib/toolColors';
import { pasosDelProceso } from '@/lib/clientes/fases';
import { textoVencimiento, tramoDe, soloFecha, type ProcesoResumen } from '@/lib/cobranza/resumen';
import Pastilla from '@/components/clientes/Pastilla';
import { TRAMO_UI, fechaCorta } from './tramos';

export interface ProcesoFila extends ProcesoResumen {
  id: string;
  client?: string;
  dealName?: string;
  invoiceNumber?: string;
  legalName?: string;
  dealId?: string;
  subtotal?: number;
  cancelledAt?: string;
  responsibleUserName?: string;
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

interface Props {
  procesos: ProcesoFila[];
  hoy: string;
  onAbrir: (p: ProcesoFila) => void;
}

export default function TablaProcesos({ procesos, hoy, onAbrir }: Props) {
  return (
    <div className="border border-border rounded-xl overflow-hidden bg-card">
      <table className="w-full text-sm">
        <thead className="bg-muted/40">
          <tr>
            <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground">Factura</th>
            <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground">Fase</th>
            <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground">Vencimiento</th>
            <th className="text-right px-4 py-2.5 text-xs font-semibold text-muted-foreground">Monto</th>
            <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground">Responsable</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {procesos.map(p => {
            const t = tramoDe(p, hoy);
            const ui = TRAMO_UI[t.tramo];
            const fecha = t.tramo === 'cobrado' ? soloFecha(p.paidAt) : soloFecha(p.scheduledPaymentDate);
            const detalle = [textoVencimiento(t), fecha && fechaCorta(fecha)].filter(Boolean).join(' · ');
            return (
              <tr key={p.id} className="hover:bg-muted/20 cursor-pointer transition-colors" onClick={() => onAbrir(p)}>
                <td className="px-4 py-2.5">
                  <p className="font-medium leading-tight">{p.dealName ?? p.projectCode?.trim() ?? '—'}</p>
                  <p className="text-xs text-muted-foreground">{[p.legalName ?? p.client, p.invoiceNumber, p.dealName ? p.projectCode?.trim() : undefined].filter(Boolean).join(' · ') || '—'}</p>
                </td>
                <td className="px-4 py-2.5">
                  <MiniPasos fase={p.phase} aplican={p.applicablePhases} />
                  <p className="text-xs text-muted-foreground">{p.phase ?? 'Por iniciar'}</p>
                </td>
                <td className="px-4 py-2.5 whitespace-nowrap">
                  <Pastilla tono={ui.tono}>{ui.texto}</Pastilla>
                  <p className="text-xs text-muted-foreground mt-1">{detalle}</p>
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums font-medium whitespace-nowrap">{fmtCurrency(p.collectionAmount, p.currency)}</td>
                <td className="px-4 py-2.5 text-muted-foreground whitespace-nowrap">{p.responsibleUserName ?? '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
