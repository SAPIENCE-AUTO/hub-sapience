import type { ReactNode } from 'react';
import { ExternalLink, Phone } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ETIQUETA_DIA, fechaCorta, textoDeHace } from '@/lib/prework/panel';
import {
  clavePunto, cuandoAbre, fraseDeFila, ligaASeguimiento, tituloDeColumna, type EstudioEnReclutamiento, type PreworkDeFila,
} from '@/lib/prework/reclutamiento';
import { PastillaPrework, PuntoPrework } from './PreworkPastilla';

export interface DetallePrework {
  fila: PreworkDeFila;
  estudio: EstudioEnReclutamiento;
  /** Cuántos preworks lanzados tiene el proyecto (con más de uno, el título lleva el nombre). */
  cuantos: number;
  nombre: string;
  telefono?: string;
}

function Dato({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{rotulo}</dt>
      <dd className="text-sm text-foreground">{children}</dd>
    </div>
  );
}

/**
 * El detalle de una persona al tocar su pastilla en la columna «Prework» de Reclutamiento: cómo va en una frase, cuándo entró,
 * su última entrega, los recordatorios, su teléfono y día por día qué entregó y qué le falta. Solo el avance: nunca lo que
 * mandó. «Abrir en Prework» (Seguimiento de ese prework, en otra pestaña) sale solo a quien tiene Prework en Tools.
 */
export function PreworkFilaDialog({ detalle, onClose, projectCode, puedeAbrir, hoy }: {
  detalle: DetallePrework | null;
  onClose: () => void;
  projectCode: string;
  puedeAbrir: boolean;
  hoy: string;
}) {
  const f = detalle?.fila;
  return (
    <Dialog open={!!detalle} onOpenChange={(o) => { if (!o) onClose(); }}>
      {detalle && f && (
        <DialogContent className="max-w-md gap-5">
          <DialogHeader className="space-y-1.5 text-left">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{tituloDeColumna(detalle.estudio, detalle.cuantos)}</p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pr-6">
              <DialogTitle className="text-lg leading-tight">{detalle.nombre || 'Sin nombre'}</DialogTitle>
              <PastillaPrework fila={f} grande />
            </div>
            <DialogDescription className="text-sm text-foreground/80">{fraseDeFila(f, hoy)}</DialogDescription>
          </DialogHeader>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg bg-muted/40 px-3 py-2.5">
            <Dato rotulo="Entró">{f.fechaInicio ? `El ${fechaCorta(f.fechaInicio)}` : 'Todavía no'}</Dato>
            <Dato rotulo="Última entrega">{f.ultimaEntregaAt ? textoDeHace(f.ultimaEntregaAt).replace(/^\w/, (c) => c.toUpperCase()) : 'Todavía nada'}</Dato>
            <Dato rotulo="Recordatorios">
              {f.avisos?.enviados
                ? `${f.avisos.enviados}${f.avisos.ultimoFecha ? `, el último el ${fechaCorta(f.avisos.ultimoFecha)}` : ''}`
                : 'Ninguno'}
            </Dato>
            {detalle.telefono && (
              <Dato rotulo="Teléfono">
                <a href={`tel:${detalle.telefono.replace(/[^\d+]/g, '')}`} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
                  <Phone className="h-3.5 w-3.5" />{detalle.telefono}
                </a>
              </Dato>
            )}
          </dl>

          <div>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Día por día</p>
            {f.dias.length === 0 ? (
              <p className="text-sm text-muted-foreground">Todavía no hay misiones publicadas.</p>
            ) : (
              <ul className="divide-y divide-border/60 rounded-lg border border-border/60">
                {f.dias.map((d) => {
                  const atrasado = f.situacion !== 'fuera' && (d.estado === 'pendiente' || d.estado === 'parcial') && !!d.abreEl && d.abreEl < hoy;
                  return (
                    <li key={d.dia} className="flex gap-3 px-3 py-2">
                      <span className="mt-0.5 flex-shrink-0"><PuntoPrework clave={clavePunto(d, hoy, f.situacion)} grande /></span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-sm font-semibold">Día {d.dia}</span>
                          <span className="text-xs text-muted-foreground">{cuandoAbre(d, hoy)}</span>
                        </div>
                        <p className={`text-xs ${atrasado ? 'font-semibold text-[#C0392B]' : 'text-foreground/80'}`}>
                          {ETIQUETA_DIA[d.estado]}{d.abiertas > 0 && d.estado !== 'entrego' ? ` (${d.entregadas} de ${d.abiertas})` : ''}{atrasado ? ', atrasado' : ''}
                        </p>
                        {d.pendientes.length > 0 && (
                          <p className="mt-0.5 text-xs text-muted-foreground">Le falta: {d.pendientes.join('; ')}</p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            {puedeAbrir && (
              <Button variant="outline" className="gap-1.5" onClick={() => window.open(ligaASeguimiento(projectCode, detalle.estudio.id), '_blank', 'noopener')}>
                <ExternalLink className="h-4 w-4" /> Abrir en Prework
              </Button>
            )}
            <Button onClick={onClose}>Cerrar</Button>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
