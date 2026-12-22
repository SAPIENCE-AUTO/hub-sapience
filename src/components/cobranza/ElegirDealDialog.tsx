import { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { fmtCurrency } from '@/lib/format';
import type { ResumenDeal } from '@/lib/cobranza/porDeal';
import Pastilla from '@/components/clientes/Pastilla';

interface Props {
  /** Los deals ya ordenados (lo más urgente arriba). */
  deals: ResumenDeal[];
  open: boolean;
  onClose: () => void;
  onElegir: (r: ResumenDeal) => void;
  /** Título (por omisión, «¿De qué deal es la factura?»). */
  titulo?: string;
  /** Una línea debajo del título: de qué factura se habla. */
  subtitulo?: string;
  /** La nota de abajo (por omisión, qué deals salen en la lista). */
  nota?: string;
  /** Mientras llega la lista de deals. */
  cargando?: boolean;
}

// Sin acentos ni mayúsculas, para que «Alfa», «alfa» y «Álfa» busquen lo mismo.
const plano = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Primer paso de «Registrar factura» desde la pantalla general: elegir a qué deal pertenece.
export default function ElegirDealDialog({ deals, open, onClose, onElegir, titulo, subtitulo, nota, cargando }: Props) {
  const [busqueda, setBusqueda] = useState('');
  useEffect(() => { if (open) setBusqueda(''); }, [open]);

  const visibles = useMemo(() => {
    const q = plano(busqueda.trim());
    return deals.filter(r => !q || plano(`${r.deal.name ?? ''} ${r.deal.client ?? ''} ${r.deal.projects.map(p => p.projectCode).join(' ')}`).includes(q));
  }, [deals, busqueda]);

  return (
    <Dialog open={open} onOpenChange={v => { if (!v) onClose(); }}>
      <DialogContent className="sm:max-w-lg max-h-[85vh] flex flex-col gap-3" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{titulo ?? '¿De qué deal es la factura?'}</DialogTitle>
        </DialogHeader>
        {subtitulo && <p className="text-sm text-muted-foreground -mt-1">{subtitulo}</p>}
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          <Input className="pl-9 h-9" placeholder="Buscar deal, cliente o proyecto..." value={busqueda} onChange={e => setBusqueda(e.target.value)} autoFocus />
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto -mx-1 px-1 space-y-1">
          {cargando ? (
            <p className="text-sm text-muted-foreground text-center py-8">Cargando los deals…</p>
          ) : visibles.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-8">Ningún deal coincide.</p>
          ) : visibles.map(r => {
            const moneda = r.moneda === 'OTRA' ? 'MXN' : r.moneda;
            return (
              <button
                key={r.deal.id}
                type="button"
                onClick={() => onElegir(r)}
                className="w-full text-left rounded-lg border border-border px-3.5 py-2.5 hover:bg-muted/40 transition-colors flex items-center justify-between gap-3"
              >
                <span className="min-w-0">
                  <span className="block text-sm font-medium leading-tight truncate">{r.deal.name ?? 'Deal sin nombre'}</span>
                  <span className="block text-xs text-muted-foreground truncate">{r.deal.client ?? 'Sin cliente'}</span>
                </span>
                <span className="flex-shrink-0 text-right">
                  {r.porFacturar > 0
                    ? <span className="block text-xs tabular-nums text-muted-foreground">Falta {fmtCurrency(r.porFacturar, moneda)}</span>
                    : <span className="block text-xs text-muted-foreground">{r.sinPrecio ? 'Sin precio' : 'Facturado completo'}</span>}
                  {r.terminado && r.porFacturar > 0 && <Pastilla tono="alerta">Terminado</Pastilla>}
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-muted-foreground">{nota ?? 'Salen los deals ganados desde 2026 y los que ya tienen facturas. Para otro deal, ábrelo en Comercial y registra la factura en su pestaña Facturación.'}</p>
      </DialogContent>
    </Dialog>
  );
}
