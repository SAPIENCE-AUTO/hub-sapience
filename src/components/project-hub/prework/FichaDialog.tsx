import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { exportPreworkFichas } from 'zite-endpoints-sdk';
import { FileText, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useLlamadaLarga } from '@/components/propuestas/useLlamadaLarga';
import { fichaDePersona, htmlDeFichas } from '@/lib/prework/ficha';
import { descargarLiga } from './Exportar';
import type { Entrega, MisionPanel, ParticipanteSeguimiento, Perfil } from '@/lib/prework/panel';

/**
 * «Bajar PDF»: pide al servidor las fichas (de una persona o de todas) con el avance y «Detener», y abre la liga de descarga.
 * Lo usan el diálogo de la ficha y el encabezado de Seguimiento.
 */
export function BotonFichasPdf({ estudioId, participanteId, children, className, variant = 'outline' }: {
  estudioId: string;
  participanteId?: string;
  children: React.ReactNode;
  className?: string;
  variant?: 'outline' | 'ghost' | 'default';
}) {
  const llamada = useLlamadaLarga();
  const actual = useRef<{ cancelar: () => void } | null>(null);
  const [listo, setListo] = useState<{ url: string; nombre: string } | null>(null);
  useEffect(() => () => actual.current?.cancelar(), []);

  const bajar = async () => {
    setListo(null);
    try {
      const l = exportPreworkFichas({ estudioId, participanteId });
      actual.current = l;
      const r = await llamada.correr(l);
      setListo({ url: r.url, nombre: r.nombre });
      descargarLiga(r.url, r.nombre);
      toast.success(`PDF listo: ${r.personas} persona${r.personas === 1 ? '' : 's'}, ${r.fotos} foto${r.fotos === 1 ? '' : 's'}`);
    } catch (e) {
      if ((e as { code?: string }).code !== 'DETENIDO') toast.error((e as Error).message || 'No se pudo armar el PDF');
    } finally {
      actual.current = null;
    }
  };

  return (
    <div className="flex flex-col items-end gap-2">
      {llamada.corriendo ? (
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">{llamada.pasos[llamada.pasos.length - 1] ?? 'Armando el PDF…'}</span>
          <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => actual.current?.cancelar()}>Detener</Button>
        </div>
      ) : (
        <Button type="button" size="sm" variant={variant} className={className ?? 'h-8 text-xs'} onClick={bajar}>{children}</Button>
      )}
      {listo && !llamada.corriendo && (
        <a href={listo.url} target="_blank" rel="noreferrer" className="text-xs font-medium text-[#0F3D4D] underline-offset-2 hover:underline">Bajar {listo.nombre}</a>
      )}
    </div>
  );
}

/**
 * La ficha de una persona (Seguimiento → «Ficha»): sus fotos y lo que dijo, día por día, tal como va a salir en el PDF. Se
 * arma aquí con las ligas firmadas que ya tiene el panel (sin ir al servidor) y se imprime desde el navegador; «Bajar PDF»
 * la pide al servidor con las fotos incrustadas.
 */
export function FichaDialog({ open, onClose, estudioId, estudioNombre, persona, entregas, misiones, perfil }: {
  open: boolean;
  onClose: () => void;
  estudioId: string;
  estudioNombre: string;
  persona: ParticipanteSeguimiento | null;
  entregas: Entrega[];
  misiones: MisionPanel[];
  perfil?: Perfil;
}) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const html = useMemo(() => {
    if (!persona) return '';
    const diaDe = (misionId: string) => misiones.find((m) => m.id === misionId)?.dia;
    const ficha = fichaDePersona(persona, entregas, diaDe, perfil);
    return htmlDeFichas([ficha], { estudio: estudioNombre, fotoSrc: (f) => f.url, maxFotosPorEntrega: 6 });
  }, [persona, entregas, misiones, perfil, estudioNombre]);

  const imprimir = () => {
    const w = iframe.current?.contentWindow;
    if (!w) return;
    w.focus();
    w.print();
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <span>Ficha de {persona?.nombre}</span>
            <span className="flex items-center gap-2">
              <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={imprimir} disabled={!html}>
                <Printer className="mr-1.5 h-3.5 w-3.5" />Imprimir
              </Button>
              {persona && (
                <BotonFichasPdf estudioId={estudioId} participanteId={persona.participanteId}>
                  <FileText className="mr-1.5 h-3.5 w-3.5" />Bajar PDF
                </BotonFichasPdf>
              )}
            </span>
          </DialogTitle>
        </DialogHeader>
        <iframe ref={iframe} srcDoc={html} title={`Ficha de ${persona?.nombre ?? ''}`} className="h-[70vh] w-full rounded-md border bg-white" />
        <p className="text-[11px] text-muted-foreground">Una hoja por persona: sus fotos (hasta 6 por entrega) y lo que dijo, día por día. Las fotos del PDF van incrustadas.</p>
      </DialogContent>
    </Dialog>
  );
}
