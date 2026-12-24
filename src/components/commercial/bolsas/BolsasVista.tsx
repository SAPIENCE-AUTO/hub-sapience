import { useState } from 'react';
import { deleteBolsa } from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { FolderPlus, Pencil, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import BolsaTarjeta from './BolsaTarjeta';
import { formatoBolsa, type Bolsa } from '@/lib/bolsas';

// La vista «Bolsas» de Comercial: todas las bolsas de dinero con lo que entró, lo usado y lo que queda, y sus deals. Primero las que tienen
// saldo (de más a menos), luego las agotadas. Arriba, lo que queda por moneda.

export default function BolsasVista({ bolsas, disponible, onAbrirDeal, onNuevoProyecto, onNuevaBolsa, onEditar, onBorrada }: {
  bolsas: Bolsa[];
  disponible: boolean;
  onAbrirDeal: (dealId: string) => void;
  onNuevoProyecto: (bolsa: Bolsa) => void;
  onNuevaBolsa: () => void;
  onEditar: (bolsa: Bolsa) => void;
  onBorrada: () => void;
}) {
  const [borrando, setBorrando] = useState<Bolsa | null>(null);

  if (!disponible) {
    return <div className="rounded-xl border border-dashed px-5 py-12 text-center text-sm text-muted-foreground">Las bolsas de dinero todavía no están activadas.</div>;
  }
  if (bolsas.length === 0) {
    return (
      <div className="rounded-xl border border-dashed px-5 py-12 text-center space-y-3">
        <p className="text-sm font-medium">Todavía no hay bolsas</p>
        <p className="text-xs text-muted-foreground max-w-md mx-auto">
          Una bolsa junta el dinero que un cliente aprobó (una o varias compras con su ODC y su factura) y los proyectos que se pagan con ese dinero.
        </p>
        <Button onClick={onNuevaBolsa} className="gap-1.5"><FolderPlus className="w-4 h-4" /> Nueva bolsa</Button>
      </div>
    );
  }

  const ordenadas = [...bolsas].sort((a, b) => (b.queda > 0 ? 1 : 0) - (a.queda > 0 ? 1 : 0) || b.queda - a.queda);
  const quedaPorMoneda = new Map<string, number>();
  for (const b of bolsas) if (b.queda > 0) quedaPorMoneda.set(b.moneda ?? 'MXN', (quedaPorMoneda.get(b.moneda ?? 'MXN') ?? 0) + b.queda);

  const borrar = async () => {
    if (!borrando) return;
    try {
      await deleteBolsa({ id: borrando.id });
      toast.success(`Se borró la bolsa «${borrando.nombre}»; sus deals siguen igual`);
      onBorrada();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo borrar la bolsa');
    } finally {
      setBorrando(null);
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {bolsas.length} {bolsas.length === 1 ? 'bolsa' : 'bolsas'}
        {quedaPorMoneda.size > 0 && (
          <>, les queda por usar{' '}
            {[...quedaPorMoneda].map(([m, v], i) => (
              <span key={m}>{i > 0 ? ' y ' : ''}<span className="font-semibold text-foreground tabular-nums">{formatoBolsa(v, m)}</span></span>
            ))}
          </>
        )}
      </p>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 items-start">
        {ordenadas.map(b => (
          <BolsaTarjeta
            key={b.id}
            bolsa={b}
            onAbrirDeal={onAbrirDeal}
            onNuevoProyecto={onNuevoProyecto}
            acciones={
              <>
                <button type="button" title="Cambiar nombre o notas" onClick={() => onEditar(b)} className="p-1.5 rounded-md text-white/70 hover:text-white hover:bg-white/10">
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button type="button" title="Borrar la bolsa" onClick={() => setBorrando(b)} className="p-1.5 rounded-md text-white/70 hover:text-white hover:bg-white/10">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </>
            }
          />
        ))}
      </div>

      <AlertDialog open={!!borrando} onOpenChange={o => !o && setBorrando(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Borrar la bolsa «{borrando?.nombre}»?</AlertDialogTitle>
            <AlertDialogDescription>
              Sus {borrando?.miembros.length ?? 0} deals no se borran ni cambian: solo dejan de estar agrupados y sus proyectos vuelven a contar como venta.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={borrar}>Borrar la bolsa</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
