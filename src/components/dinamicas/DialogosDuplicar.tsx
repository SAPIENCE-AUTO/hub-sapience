import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { TEAL } from '@/lib/toolColors';

function Opcion({ marcada, deshabilitada, onElegir, titulo, texto }: { marcada: boolean; deshabilitada?: boolean; onElegir: () => void; titulo: string; texto: string }) {
  return (
    <label className={`flex items-start gap-3 rounded-lg border p-3 ${deshabilitada ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'} ${marcada ? 'border-[#0F3D4D] bg-muted/50' : ''}`}>
      <input type="radio" name="din-donde" checked={marcada} disabled={deshabilitada} onChange={onElegir} className="mt-1 h-4 w-4 accent-[#0F3D4D]" />
      <span className="text-[14px]"><b className="block font-semibold">{titulo}</b><span className="text-[13px] text-muted-foreground">{texto}</span></span>
    </label>
  );
}

/** Duplicar una actividad: en la misma dinámica (justo después) o en otra (al final, con el mismo título). Siempre sin respuestas. */
export function DialogoDuplicarActividad({ actividad, otras, duplicando, onCerrar, onDuplicar }: {
  actividad: { id: string; titulo: string } | null;
  /** Las otras dinámicas del proyecto, a donde también se puede copiar. */
  otras: Array<{ id: string; nombre: string }>;
  duplicando: boolean;
  onCerrar: () => void;
  /** `undefined` = en esta misma dinámica. */
  onDuplicar: (destino: string | undefined) => void;
}) {
  const [donde, setDonde] = useState<'aqui' | 'otra'>('aqui');
  const [destino, setDestino] = useState('');
  const idActividad = actividad?.id;
  const primeraOtra = otras[0]?.id ?? '';
  useEffect(() => { setDonde('aqui'); setDestino(primeraOtra); }, [idActividad, primeraOtra]);
  const hayOtras = otras.length > 0;
  const listo = donde === 'aqui' || (hayOtras && !!destino);
  return (
    <Dialog open={!!actividad} onOpenChange={(o) => { if (!o && !duplicando) onCerrar(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Duplicar actividad</DialogTitle>
          <DialogDescription>«{actividad?.titulo}» se copia sin respuestas y queda «Sin abrir», lista para usarse.</DialogDescription>
        </DialogHeader>
        <fieldset className="space-y-2">
          <legend className="sr-only">Dónde copiarla</legend>
          <Opcion marcada={donde === 'aqui'} onElegir={() => setDonde('aqui')} titulo="En esta dinámica" texto="Queda justo después de esta, con «(copia)» en el título." />
          <Opcion
            marcada={donde === 'otra'} deshabilitada={!hayOtras} onElegir={() => setDonde('otra')} titulo="En otra dinámica"
            texto={hayOtras ? 'Queda al final y conserva su título: así después puedes comparar los resultados de las dos sesiones.' : 'No hay otras dinámicas en este proyecto. Crea o duplica una primero.'}
          />
          {donde === 'otra' && hayOtras && (
            <div className="space-y-1.5 pl-7">
              <Label htmlFor="din-destino">Copiarla en</Label>
              <select id="din-destino" value={destino} onChange={(e) => setDestino(e.target.value)} className="h-9 w-full rounded-md border bg-background px-3 text-sm">
                {otras.map((o) => <option key={o.id} value={o.id}>{o.nombre}</option>)}
              </select>
            </div>
          )}
        </fieldset>
        <DialogFooter>
          <Button variant="outline" onClick={onCerrar} disabled={duplicando}>Cancelar</Button>
          <Button onClick={() => onDuplicar(donde === 'aqui' ? undefined : destino)} disabled={!listo || duplicando} style={{ backgroundColor: TEAL }} className="text-white hover:opacity-90">{duplicando ? 'Duplicando…' : 'Duplicar'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Duplicar una dinámica completa: todas sus actividades, sin respuestas ni personas, con link nuevo. */
export function DialogoDuplicarDinamica({ abierto, nombreInicial, duplicando, onCerrar, onDuplicar }: {
  abierto: boolean;
  nombreInicial: string;
  duplicando: boolean;
  onCerrar: () => void;
  onDuplicar: (nombre: string) => void;
}) {
  const [nombre, setNombre] = useState(nombreInicial);
  useEffect(() => { if (abierto) setNombre(nombreInicial); }, [abierto, nombreInicial]);
  return (
    <Dialog open={abierto} onOpenChange={(o) => { if (!o && !duplicando) onCerrar(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Duplicar dinámica</DialogTitle>
          <DialogDescription>Se copian todas las actividades, sin respuestas y sin las personas que entraron. La copia tiene su propio link y empieza como borrador.</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="din-copia-nombre">Nombre de la copia</Label>
          <Input id="din-copia-nombre" autoFocus value={nombre} maxLength={120} onChange={(e) => setNombre(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && nombre.trim() && !duplicando) onDuplicar(nombre.trim()); }} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onCerrar} disabled={duplicando}>Cancelar</Button>
          <Button onClick={() => onDuplicar(nombre.trim())} disabled={!nombre.trim() || duplicando} style={{ backgroundColor: TEAL }} className="text-white hover:opacity-90">{duplicando ? 'Duplicando…' : 'Duplicar'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
