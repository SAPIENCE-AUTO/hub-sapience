import { ListFilter } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { fmtCurrency } from '@/lib/format';
import { normalizarMoneda, ordenarPorUrgencia, vencimientoParaLista } from '@/lib/cobranza/resumen';
import Pastilla from '@/components/clientes/Pastilla';
import { TRAMO_UI, fechaCorta } from './tramos';
import type { ProcesoFila } from './TablaProcesos';

interface Props {
  abierta: boolean;
  titulo: string;
  facturas: ProcesoFila[];
  hoy: string;
  onCerrar: () => void;
  onAbrirFactura: (p: ProcesoFila) => void;
  /** Aparta la lista de abajo con estas mismas facturas. */
  onVerEnLista: () => void;
}

// La ventana que abre una barra de la gráfica o una cifra del banner: cuánto suman y cuáles son, sin moverse de lugar. Cada renglón abre su factura.
export default function VentanaFacturas({ abierta, titulo, facturas, hoy, onCerrar, onAbrirFactura, onVerEnLista }: Props) {
  const ordenadas = ordenarPorUrgencia(facturas, hoy);
  const sumas = new Map<string, number>();
  for (const p of facturas) {
    const m = normalizarMoneda(p.currency) === 'USD' ? 'USD' : 'MXN';
    sumas.set(m, (sumas.get(m) ?? 0) + (p.collectionAmount ?? 0));
  }
  const total = [...sumas].map(([m, v]) => fmtCurrency(v, m)).join(' y ');

  return (
    <Dialog open={abierta} onOpenChange={v => { if (!v) onCerrar(); }}>
      <DialogContent className="sm:max-w-2xl max-h-[85vh] flex flex-col gap-3 p-0">
        <DialogHeader className="px-5 pt-5 pb-0 text-left">
          <DialogTitle className="text-base leading-snug pr-6">{titulo}</DialogTitle>
          <DialogDescription>
            {facturas.length === 0 ? 'Ninguna factura.' : `${facturas.length} ${facturas.length === 1 ? 'factura' : 'facturas'}, ${total} con IVA.`}
          </DialogDescription>
        </DialogHeader>

        <ul className="flex-1 overflow-y-auto divide-y divide-border border-y border-border">
          {ordenadas.map(p => {
            const v = vencimientoParaLista(p, hoy);
            const cliente = p.client ?? p.legalName ?? 'Sin cliente';
            const tardo = v.tardo != null ? `, tardó ${v.tardo} ${v.tardo === 1 ? 'día' : 'días'}` : '';
            return (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => onAbrirFactura(p)}
                  className="w-full flex items-start justify-between gap-3 px-5 py-2.5 text-left hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none"
                >
                  <span className="min-w-0">
                    <span className="block text-sm leading-tight">
                      <span className="font-medium">{cliente}</span>
                      {p.dealName && p.dealName !== cliente && <span className="text-muted-foreground ml-1.5">{p.dealName}</span>}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {[p.invoiceNumber ?? 'Sin folio', v.fecha && v.verbo ? `${v.verbo} ${fechaCorta(v.fecha)}${tardo}` : ''].filter(Boolean).join(', ')}
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-1 flex-shrink-0">
                    <span className="text-sm font-medium tabular-nums">{fmtCurrency(p.collectionAmount, p.currency)}</span>
                    <Pastilla tono={TRAMO_UI[v.tramo].tono}>{v.texto}</Pastilla>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

        <div className="flex flex-wrap items-center justify-between gap-2 px-5 pb-4">
          <p className="text-xs text-muted-foreground">Toca una factura para abrirla.</p>
          {facturas.length > 0 && (
            <Button variant="outline" size="sm" className="gap-1.5" onClick={onVerEnLista}>
              <ListFilter className="w-3.5 h-3.5" />Ver en la lista
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
