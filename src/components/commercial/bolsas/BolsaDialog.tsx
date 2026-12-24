import { useMemo, useState } from 'react';
import { saveBolsa } from 'zite-endpoints-sdk';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Loader2, Search } from 'lucide-react';
import { toast } from 'sonner';
import { formatoBolsa, libreParaBolsa, monedaCorta, type Bolsa } from '@/lib/bolsas';
import { cn } from '@/lib/utils';

// Crear una bolsa de dinero (nombre y las compras que la llenan) o cambiarle el nombre y las notas a una que ya existe.
// Las compras se eligen de los deals que no están en ninguna bolsa, y todas deben ir en la misma moneda.

interface DealElegible {
  id: string;
  dealName?: string;
  client?: string;
  phase?: string;
  clientPrice?: number;
  currency?: string;
  approvalDate?: string;
  bolsaId?: string;
}

export default function BolsaDialog({ abierta, onCerrar, deals, bolsa, clienteSugerido, onGuardada }: {
  abierta: boolean;
  onCerrar: () => void;
  /** Todos los deals (para elegir las compras). */
  deals: DealElegible[];
  /** Si viene, se edita esta bolsa (nombre y notas); si no, se crea una. */
  bolsa?: Bolsa | null;
  clienteSugerido?: string;
  onGuardada: (bolsa: Bolsa) => void;
}) {
  const editando = !!bolsa;
  const [nombre, setNombre] = useState(bolsa?.nombre ?? '');
  const [notas, setNotas] = useState(bolsa?.notas ?? '');
  const [buscar, setBuscar] = useState(clienteSugerido ?? '');
  const [elegidas, setElegidas] = useState<string[]>([]);
  const [guardando, setGuardando] = useState(false);

  const porId = useMemo(() => new Map(deals.map(d => [d.id, d])), [deals]);
  const monedaElegida = elegidas.length ? monedaCorta(porId.get(elegidas[0])?.currency) : null;
  const total = elegidas.reduce((s, id) => s + (Number(porId.get(id)?.clientPrice) || 0), 0);

  const opciones = useMemo(() => {
    const q = buscar.trim().toLowerCase();
    return deals
      .filter(libreParaBolsa)
      .filter(d => d.phase !== 'Perdido')
      .filter(d => !q || (d.dealName ?? '').toLowerCase().includes(q) || (d.client ?? '').toLowerCase().includes(q))
      .sort((a, b) => (b.approvalDate ?? '').localeCompare(a.approvalDate ?? '') || (a.dealName ?? '').localeCompare(b.dealName ?? '', 'es'))
      .slice(0, 60);
  }, [deals, buscar]);

  const alternar = (id: string) => setElegidas(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));

  const guardar = async () => {
    if (nombre.trim().length < 2) { toast.error('Ponle un nombre a la bolsa'); return; }
    setGuardando(true);
    try {
      const r = await saveBolsa(editando
        ? { id: bolsa!.id, nombre, notas: notas.trim() ? notas : null }
        : { nombre, notas: notas.trim() ? notas : null, comprasQueLaLlenan: elegidas });
      toast.success(editando ? 'Bolsa guardada' : `Bolsa «${r.bolsa.nombre}» creada`);
      onGuardada(r.bolsa as Bolsa);
      onCerrar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo guardar la bolsa');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Dialog open={abierta} onOpenChange={o => !o && onCerrar()}>
      <DialogContent className="max-w-lg max-h-[90vh] flex flex-col gap-4">
        <DialogHeader>
          <DialogTitle>{editando ? 'Editar bolsa' : 'Nueva bolsa'}</DialogTitle>
          <DialogDescription>
            {editando
              ? 'Cambia el nombre o las notas. Las compras y los proyectos se meten o se sacan desde cada deal.'
              : 'Una bolsa junta el dinero que el cliente aprobó en una o varias compras. Después se le cargan los proyectos que se pagan con ella.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 overflow-y-auto pr-1">
          <div className="space-y-1.5">
            <Label htmlFor="bolsa-nombre">Nombre</Label>
            <Input id="bolsa-nombre" value={nombre} onChange={e => setNombre(e.target.value)} placeholder="Ej: Bolsa del cliente 2026" autoFocus />
          </div>

          {!editando && (
            <div className="space-y-1.5">
              <Label>Compras que la llenan</Label>
              <p className="text-xs text-muted-foreground">Los deals que el cliente aprobó y se facturan. Puedes agregar más después desde cada deal.</p>
              <div className="relative">
                <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input value={buscar} onChange={e => setBuscar(e.target.value)} placeholder="Buscar deal o cliente" className="pl-8" />
              </div>
              <div className="border rounded-lg divide-y max-h-64 overflow-y-auto">
                {opciones.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted-foreground">No hay deals libres con esa búsqueda.</p>}
                {opciones.map(d => {
                  const m = monedaCorta(d.currency);
                  const otraMoneda = !!monedaElegida && m !== monedaElegida && !elegidas.includes(d.id);
                  return (
                    <label
                      key={d.id}
                      className={cn('flex items-center gap-3 px-3 py-2 text-sm', otraMoneda ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer hover:bg-muted/50')}
                      title={otraMoneda ? `La bolsa va en ${monedaElegida}` : undefined}
                    >
                      <Checkbox checked={elegidas.includes(d.id)} disabled={otraMoneda} onCheckedChange={() => !otraMoneda && alternar(d.id)} />
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium truncate">{d.dealName || 'Deal sin nombre'}</span>
                        <span className="block text-xs text-muted-foreground truncate">{[d.client, d.phase].filter(Boolean).join(', ')}</span>
                      </span>
                      <span className="text-xs tabular-nums whitespace-nowrap">{d.clientPrice == null ? 'Sin precio' : formatoBolsa(d.clientPrice, m)}</span>
                    </label>
                  );
                })}
              </div>
              {elegidas.length > 0 && (
                <p className="text-sm">
                  Entran <span className="font-semibold tabular-nums">{formatoBolsa(total, monedaElegida)}</span> de {elegidas.length} {elegidas.length === 1 ? 'compra' : 'compras'}.
                </p>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="bolsa-notas">Notas (opcional)</Label>
            <Textarea id="bolsa-notas" value={notas} onChange={e => setNotas(e.target.value)} rows={2} placeholder="Ej: saldo confirmado por el cliente en su correo del 10 de noviembre" />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
          <Button onClick={guardar} disabled={guardando} className="gap-1.5">
            {guardando && <Loader2 className="w-4 h-4 animate-spin" />}
            {editando ? 'Guardar' : 'Crear bolsa'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
