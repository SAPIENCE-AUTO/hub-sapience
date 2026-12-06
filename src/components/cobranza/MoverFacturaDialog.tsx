import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowDown, Loader2, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { getCobranzaDeals, moveCollectionProcessToDeal } from 'zite-endpoints-sdk';
import { fmtCurrency } from '@/lib/format';
import { destinosPosibles, planearMovimiento, type FacturaPorMover } from '@/lib/cobranza/moverDeDeal';
import type { DealFacturable } from '@/lib/cobranza/porDeal';
import Pastilla from '@/components/clientes/Pastilla';

interface Props {
  open: boolean;
  onClose: () => void;
  /** La factura (proceso de cobranza) que se pasa. */
  processId: string;
  /** Lo que la factura es hoy: con eso se calcula qué cambia y qué se avisa. */
  factura: FacturaPorMover;
  /** Texto corto de la factura para que se vea cuál se está pasando (folio y monto). */
  titulo: string;
  /** Se llama cuando la factura ya quedó en el otro deal. */
  onMoved: (r: { dealId: string; dealName?: string }) => void;
}

const ETIQUETA = 'text-[11px] text-muted-foreground uppercase tracking-wide font-medium';

// Pasar una factura a otro deal: se elige el deal en una lista con buscador y, antes de confirmar, se dice qué cambia (el cliente, la razón social y la etiqueta de proyecto siguen al deal;
// los montos, el folio, las fechas y el avance de cobro no cambian). La lógica vive en lib/cobranza/moverDeDeal.ts y es la misma que usa el servidor.
export default function MoverFacturaDialog({ open, onClose, processId, factura, titulo, onMoved }: Props) {
  const [deals, setDeals] = useState<DealFacturable[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState('');
  const [elegido, setElegido] = useState<DealFacturable | null>(null);
  const [moviendo, setMoviendo] = useState(false);

  const cargar = useCallback(async () => {
    setDeals(null);
    setError(null);
    try {
      const r = await getCobranzaDeals({ todos: true });
      setDeals(r.deals as DealFacturable[]);
    } catch (e: unknown) {
      setError((e as Error).message ?? 'No se pudo cargar la lista de deals');
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setBusqueda('');
    setElegido(null);
    setMoviendo(false);
    cargar();
  }, [open, cargar]);

  const visibles = useMemo(() => destinosPosibles(deals ?? [], factura.dealId, busqueda), [deals, factura.dealId, busqueda]);
  const plan = useMemo(() => (elegido ? planearMovimiento(factura, elegido) : null), [elegido, factura]);

  const mover = async () => {
    if (!elegido) return;
    setMoviendo(true);
    try {
      const r = await moveCollectionProcessToDeal({ id: processId, dealId: elegido.id });
      onMoved({ dealId: r.dealId, dealName: r.dealName });
    } catch (e: unknown) {
      toast.error((e as Error).message ?? 'No se pudo pasar la factura');
      setMoviendo(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={v => { if (!v && !moviendo) onClose(); }}>
      <DialogContent className="sm:max-w-lg max-h-[85vh] flex flex-col gap-3" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{elegido ? 'Confirma el cambio de deal' : '¿A qué deal pasa la factura?'}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground -mt-1">{titulo}</p>

        {!elegido && (
          <>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
              <Input className="pl-9 h-9" placeholder="Buscar deal, cliente o proyecto..." value={busqueda} onChange={e => setBusqueda(e.target.value)} autoFocus />
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto -mx-1 px-1 space-y-1">
              {error ? (
                <div className="text-center py-8 space-y-2">
                  <p className="text-sm text-muted-foreground">{error}</p>
                  <Button variant="outline" size="sm" onClick={cargar}>Reintentar</Button>
                </div>
              ) : deals === null ? (
                <div className="space-y-2">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-12 w-full" />)}</div>
              ) : visibles.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-8">Ningún deal coincide.</p>
              ) : visibles.map(d => {
                const moneda = d.currency === 'USD' ? 'USD' : 'MXN';
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setElegido(d)}
                    className="w-full text-left rounded-lg border border-border px-3.5 py-2.5 hover:bg-muted/40 transition-colors flex items-center justify-between gap-3"
                  >
                    <span className="min-w-0">
                      <span className="block text-sm font-medium leading-tight truncate">{d.name ?? 'Deal sin nombre'}</span>
                      <span className="block text-xs text-muted-foreground truncate">{d.client ?? 'Sin cliente'}</span>
                    </span>
                    <span className="flex-shrink-0 text-right space-y-0.5">
                      <span className="block text-xs tabular-nums text-muted-foreground">{d.price ? `${fmtCurrency(d.price, moneda)}${d.currency && d.currency !== 'MXN' && d.currency !== 'USD' ? ` ${d.currency}` : ''}` : 'Sin precio'}</span>
                      {d.phase !== 'Ganado' && <Pastilla tono="gris">{d.phase ?? 'Sin fase'}</Pastilla>}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-muted-foreground">Salen todos los deals, ganados primero. La factura se queda con sus montos, folio y fechas; solo cambia de deal.</p>
          </>
        )}

        {elegido && plan && (
          <>
            <div className="space-y-2">
              <div className="rounded-lg bg-muted/40 px-3.5 py-2.5">
                <p className={ETIQUETA}>Ahora está en</p>
                <p className="text-sm font-medium">{factura.dealName ?? 'Sin deal'}</p>
              </div>
              <div className="flex justify-center text-muted-foreground"><ArrowDown className="w-4 h-4" /></div>
              <div className="rounded-lg border border-border px-3.5 py-2.5">
                <p className={ETIQUETA}>Pasa a</p>
                <p className="text-sm font-medium">{elegido.name ?? 'Deal sin nombre'}</p>
                <p className="text-xs text-muted-foreground">{elegido.client ?? 'Sin cliente'}</p>
              </div>
            </div>
            {plan.avisos.length > 0 ? (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-3 space-y-1.5 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
                <p className="flex items-center gap-1.5 font-medium"><AlertTriangle className="w-4 h-4 flex-shrink-0" />Ojo con esto:</p>
                <ul className="list-disc pl-5 space-y-1">{plan.avisos.map(a => <li key={a}>{a}</li>)}</ul>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Solo cambia el deal.</p>
            )}
            <p className="text-xs text-muted-foreground">Los montos, el folio, el folio fiscal, las fechas y el avance de cobro quedan igual. El cambio queda en el historial de la factura.</p>
            <DialogFooter className="gap-2 sm:gap-2">
              <Button variant="outline" onClick={() => setElegido(null)} disabled={moviendo}>Elegir otro</Button>
              <Button onClick={mover} disabled={moviendo} className="gap-1.5">
                {moviendo && <Loader2 className="w-4 h-4 animate-spin" />}
                {moviendo ? 'Pasando...' : 'Pasar factura'}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
