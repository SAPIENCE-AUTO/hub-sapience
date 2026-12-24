import { useEffect, useState } from 'react';
import { getBolsas, setDealBolsa } from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import BolsaTarjeta from './BolsaTarjeta';
import { ROLES_BOLSA, formatoBolsa, monedaCorta, type Bolsa, type RolEnBolsa } from '@/lib/bolsas';

// El bloque «Bolsa» de la pestaña General del deal: de qué bolsa es y con qué papel (la llena o se paga con ella), con la tarjeta de la bolsa;
// o, si no está en ninguna, para meterlo a una. Lee las bolsas él solo (son pocas) y avisa hacia arriba para que la lista de deals se entere.

export interface CambioBolsa { bolsaId?: string; bolsaNombre?: string; bolsaRol?: RolEnBolsa }

export default function BolsaDelDeal({ deal, onCambio }: {
  deal: { id: string; dealName?: string; currency?: string; clientPrice?: number; bolsaId?: string };
  onCambio: (cambio: CambioBolsa) => void;
}) {
  const [bolsas, setBolsas] = useState<Bolsa[] | null>(null);
  const [disponible, setDisponible] = useState(true);
  const [elegida, setElegida] = useState('');
  const [guardando, setGuardando] = useState<RolEnBolsa | 'sacar' | null>(null);

  const cargar = () => getBolsas({})
    .then((r: { disponible: boolean; bolsas: Bolsa[] }) => { setBolsas(r.bolsas); setDisponible(r.disponible); })
    .catch(() => { setBolsas([]); setDisponible(false); });
  useEffect(() => { void cargar(); }, [deal.id]);

  if (bolsas === null) return <Skeleton className="h-16 w-full rounded-lg" />;
  if (!disponible) return <p className="text-xs text-muted-foreground">Las bolsas de dinero todavía no están activadas.</p>;

  const mia = deal.bolsaId ? bolsas.find(b => b.id === deal.bolsaId) : undefined;
  const rol = mia?.miembros.find(m => m.dealId === deal.id)?.rol;
  const moneda = monedaCorta(deal.currency);
  const opciones = bolsas.filter(b => !b.moneda || b.moneda === moneda);

  const poner = async (bolsaId: string | null, nuevoRol?: RolEnBolsa) => {
    setGuardando(bolsaId === null ? 'sacar' : nuevoRol ?? null);
    try {
      const r = await setDealBolsa({ dealId: deal.id, bolsaId, rol: nuevoRol });
      if (r.aviso) toast.warning(r.aviso, { duration: 8000 });
      else toast.success(bolsaId === null ? 'Se sacó de la bolsa' : 'Listo');
      onCambio(r.bolsa ? { bolsaId: r.bolsa.id, bolsaNombre: r.bolsa.nombre, bolsaRol: nuevoRol } : {});
      setElegida('');
      await cargar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo cambiar la bolsa');
    } finally {
      setGuardando(null);
    }
  };

  if (mia && rol) {
    const otroRol: RolEnBolsa = rol === 'llena' ? 'usa' : 'llena';
    return (
      <div className="space-y-2.5">
        <p className="text-sm">
          {rol === 'llena'
            ? <>Este deal <span className="font-semibold">llena la bolsa</span>: es una compra del cliente y lleva sus facturas.</>
            : <>Este proyecto <span className="font-semibold">se paga con la bolsa</span>: no lleva factura propia.</>}
        </p>
        <BolsaTarjeta bolsa={mia} resaltarDealId={deal.id} />
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={!!guardando} onClick={() => poner(mia.id, otroRol)} className="gap-1.5">
            {guardando === otroRol && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Cambiar a «{ROLES_BOLSA[otroRol].titulo.toLowerCase()}»
          </Button>
          <Button variant="ghost" size="sm" disabled={!!guardando} onClick={() => poner(null)} className="gap-1.5 text-muted-foreground">
            {guardando === 'sacar' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Sacar de la bolsa
          </Button>
        </div>
      </div>
    );
  }

  const destino = opciones.find(b => b.id === elegida);
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        No está en ninguna bolsa. Si el cliente pagó una cantidad y luego aprueba proyectos con cargo a ella, mete aquí este deal.
      </p>
      {opciones.length === 0 ? (
        <p className="text-xs text-muted-foreground">No hay bolsas en {moneda}. Créalas con «Nueva bolsa» en Comercial.</p>
      ) : (
        <div className="flex flex-col sm:flex-row gap-2">
          <Select value={elegida} onValueChange={setElegida}>
            <SelectTrigger className="sm:w-64"><SelectValue placeholder="Elige la bolsa" /></SelectTrigger>
            <SelectContent>
              {opciones.map(b => (
                <SelectItem key={b.id} value={b.id}>
                  {b.nombre} ({b.queda < 0 ? 'se pasó' : 'queda'} {formatoBolsa(Math.abs(b.queda), b.moneda)})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={!elegida || !!guardando} onClick={() => poner(elegida, 'usa')} className="gap-1.5">
              {guardando === 'usa' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Se paga con ella
            </Button>
            <Button size="sm" variant="outline" disabled={!elegida || !!guardando} onClick={() => poner(elegida, 'llena')} className="gap-1.5">
              {guardando === 'llena' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              La llena
            </Button>
          </div>
        </div>
      )}
      {destino && deal.clientPrice != null && destino.queda - deal.clientPrice < 0 && (
        <p className="text-xs text-amber-700 dark:text-amber-400">
          A esta bolsa solo le quedan {formatoBolsa(Math.max(destino.queda, 0), destino.moneda)} y este proyecto cuesta {formatoBolsa(deal.clientPrice, destino.moneda)}.
        </p>
      )}
    </div>
  );
}
