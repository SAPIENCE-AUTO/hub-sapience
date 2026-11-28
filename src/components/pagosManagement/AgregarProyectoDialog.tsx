import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, FolderPlus, Search } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { normalizarNombre } from '@/lib/pagosManagement/reparto';
import { GOLD, TEAL } from '@/lib/toolColors';
import { fmtFecha } from './formato';
import { FONDO_BANNER, Pildora, colorDePersona, inicialesDe } from './estilo';

const MAX_VISIBLES = 40;

/** Lo que se necesita de un proyecto para listarlo (lo cumplen los disponibles y los proyectos con reparto). */
export interface OpcionProyecto { projectId: string; codigo: string; cliente?: string; nombre?: string; inicio?: string }

/**
 * Elegir un proyecto para repartirle un presupuesto. Por omisión, los que no tienen monto de management en su deal (ni reparto); al agregarlo a un
 * programa también se pueden elegir los que ya tienen reparto.
 */
export function AgregarProyectoDialog({ abierto, opciones, descripcion, onElegir, onCerrar }: {
  abierto: boolean;
  opciones: OpcionProyecto[];
  descripcion?: string;
  onElegir: (projectId: string) => void;
  onCerrar: () => void;
}) {
  const [busqueda, setBusqueda] = useState('');
  useEffect(() => { if (abierto) setBusqueda(''); }, [abierto]);

  const coincidencias = useMemo(() => {
    const b = normalizarNombre(busqueda);
    return opciones.filter((p) => !b || normalizarNombre(`${p.codigo} ${p.cliente ?? ''} ${p.nombre ?? ''}`).includes(b));
  }, [opciones, busqueda]);

  return (
    <Dialog open={abierto} onOpenChange={(o) => { if (!o) onCerrar(); }}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-md [&>button]:text-white [&>button]:opacity-80 [&>button:hover]:opacity-100">
        <div className="shrink-0 px-5 pb-4 pt-5 text-white" style={{ background: FONDO_BANNER }}>
          <div className="flex items-start gap-3 pr-8">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl shadow-sm" style={{ backgroundColor: GOLD, color: TEAL }}><FolderPlus className="h-5 w-5" /></span>
            <DialogHeader className="min-w-0 space-y-0.5 text-left">
              <DialogTitle className="text-xl font-bold leading-tight text-white">Agregar proyecto</DialogTitle>
              <DialogDescription className="text-[13px] text-white/70">{descripcion ?? 'Proyectos sin monto de management en su deal. Elige uno y ponle el presupuesto.'}</DialogDescription>
            </DialogHeader>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 bg-muted/30 p-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input autoFocus aria-label="Buscar proyecto" placeholder="Buscar por proyecto o cliente" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} className="bg-background pl-9" />
          </div>
          {coincidencias.length === 0 ? (
            <p className="rounded-xl border border-dashed bg-card py-8 text-center text-sm text-muted-foreground">Ningún proyecto coincide.</p>
          ) : (
            <ul className="min-h-0 divide-y overflow-y-auto rounded-xl border bg-card shadow-sm">
              {coincidencias.slice(0, MAX_VISIBLES).map((p) => (
                <li key={p.projectId}>
                  <button type="button" onClick={() => onElegir(p.projectId)} className="group flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm transition-colors hover:bg-[#0F3D4D]/[0.05]">
                    <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-bold text-white" style={{ backgroundColor: colorDePersona(p.codigo) }}>{inicialesDe(p.codigo)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold">{p.codigo}</span>
                      {p.cliente && <span className="block truncate text-xs text-muted-foreground">{p.cliente}</span>}
                    </span>
                    {p.inicio ? <Pildora color={TEAL}>{fmtFecha(p.inicio)}</Pildora> : <span className="shrink-0 text-xs text-muted-foreground">Sin fecha</span>}
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {coincidencias.length > MAX_VISIBLES && <p className="text-xs text-muted-foreground">Se muestran {MAX_VISIBLES} de {coincidencias.length}: escribe para acotar.</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
