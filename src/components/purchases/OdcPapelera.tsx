// La papelera de órdenes de compra (E8, 24-dic-2026): lo que se borró, con quién y cuándo, y un botón para regresarla.
// Se abre desde «Aparte». En el celular sale desde abajo; en la computadora, a la derecha. Socios, Finanzas y quien tiene
// libertad total ven todo; los demás, lo que ellos borraron (getOdcPapelera).
import { useEffect, useState } from 'react';
import { Loader2, RotateCcw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { getOdcPapelera, regresarOdcDePapelera } from 'zite-endpoints-sdk';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { fmtCurrency } from '../../lib/format';
import { diaLocal, fechaCorta, hoyLocal } from '../../lib/compras/pasos';
import { rubroCorto, type OdcEnPapelera } from './odcTipos';

/** Regresa una ODC de la papelera y avisa; si regresó con otro número, lo dice. Lo usa también el «Deshacer» de borrar. */
export async function regresarDeLaPapelera(papeleraId: string): Promise<{ poId: string; poNumber: string } | null> {
  try {
    const r = await regresarOdcDePapelera({ id: papeleraId });
    if (r.numeroAnterior) toast.success(`Regresó como ${r.poNumber}: su número ${r.numeroAnterior} ya lo tenía otra ODC`);
    else toast.success(`${r.poNumber} regresó a la lista`);
    return { poId: r.poId, poNumber: r.poNumber };
  } catch (e: unknown) {
    toast.error((e as Error).message ?? 'No se pudo regresar');
    return null;
  }
}

export function OdcPapeleraHoja({ abierta, onCerrar, compacta, onRegresada }: {
  abierta: boolean; onCerrar: () => void; compacta: boolean; onRegresada: (poId: string) => void;
}) {
  const [items, setItems] = useState<OdcEnPapelera[] | null>(null);
  const [veTodo, setVeTodo] = useState(false);
  const [regresando, setRegresando] = useState<string | null>(null);
  const hoy = hoyLocal();

  useEffect(() => {
    if (!abierta) return;
    setItems(null);
    getOdcPapelera({})
      .then((d: { items: OdcEnPapelera[]; veTodo: boolean }) => { setItems(d.items); setVeTodo(d.veTodo); })
      .catch(() => { setItems([]); toast.error('No se pudo abrir la papelera'); });
  }, [abierta]);

  const regresar = async (it: OdcEnPapelera) => {
    setRegresando(it.id);
    const r = await regresarDeLaPapelera(it.id);
    setRegresando(null);
    if (r) {
      setItems((xs) => (xs ? xs.filter((x) => x.id !== it.id) : xs));
      onRegresada(r.poId);
    }
  };

  return (
    <Sheet open={abierta} onOpenChange={(v) => { if (!v) onCerrar(); }}>
      <SheetContent side={compacta ? 'bottom' : 'right'} className={`flex flex-col gap-0 p-0 ${compacta ? 'max-h-[88vh] rounded-t-2xl' : 'w-[440px] sm:max-w-[440px]'}`}>
        <SheetHeader className="px-5 pt-5 pb-3 border-b border-border text-left">
          <SheetTitle className="flex items-center gap-2"><Trash2 className="w-4 h-4 text-muted-foreground" /> Papelera</SheetTitle>
          <p className="text-xs text-muted-foreground leading-snug">
            {veTodo ? 'Las ODC que se borraron.' : 'Las ODC que tú borraste.'} Al regresarla vuelve igual que estaba, con su historial y sus adjuntos. Nada se borra solo de aquí.
          </p>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
          {items === null && <div className="flex justify-center py-10"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>}
          {items?.length === 0 && (
            <div className="rounded-2xl border border-dashed border-border px-6 py-10 text-center">
              <p className="text-sm font-medium">La papelera está vacía</p>
              <p className="text-xs text-muted-foreground mt-1">Lo que borres llega aquí y se puede regresar.</p>
            </div>
          )}
          {items?.map((it) => (
            <div key={it.id} className="rounded-xl border border-border bg-card px-4 py-3 flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-mono text-xs text-muted-foreground">{it.poNumber}</span>
                <span className="font-bold tabular-nums whitespace-nowrap">{fmtCurrency(it.totalAmount, it.currency)}</span>
              </div>
              <p className="font-semibold text-sm leading-snug">{it.supplierName || 'Sin proveedor'}</p>
              {it.serviceDescription && <p className="text-xs text-muted-foreground line-clamp-1">{it.serviceDescription}</p>}
              <p className="text-[11px] text-muted-foreground">
                {[it.projectCode, it.category ? rubroCorto(it.category) : null, it.status ? `estaba en ${it.status}` : null].filter(Boolean).join(', ')}
              </p>
              <div className="flex items-center justify-between gap-3 border-t border-dashed border-border pt-2 mt-1">
                <span className="text-xs text-muted-foreground leading-snug">
                  La borró {it.borradaPorNombre || it.borradaPor.split('@')[0]} el {fechaCorta(diaLocal(it.borradaEn), hoy)}
                </span>
                <Button size="sm" variant="outline" className="gap-1.5 h-8 shrink-0" onClick={() => regresar(it)} disabled={regresando !== null}>
                  {regresando === it.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />} Regresar
                </Button>
              </div>
            </div>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}
