import { useEffect, useMemo, useRef } from 'react';
import { toast } from 'sonner';
import { Copy, Download, Maximize2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { TEAL } from '@/lib/toolColors';
import { crearQr, rutaSvg } from '@/lib/qr/qr';
import { qrComoPng } from '@/lib/qr/png';

/**
 * El QR del link de una dinámica, dibujado como imagen vectorial: negro sobre blanco y con su margen blanco incluido (así se lee igual sobre cualquier fondo, también
 * proyectado). `lado` es cualquier medida de CSS, por ejemplo «280px» o «min(50vh, 70vw)».
 */
export function QrImagen({ enlace, lado, className }: { enlace: string; lado: string; className?: string }) {
  const qr = useMemo(() => { try { return crearQr(enlace); } catch { return null; } }, [enlace]);
  if (!qr) return <p role="alert" className="text-sm text-destructive">El link es demasiado largo para hacer un QR.</p>;
  const total = qr.tamano + 8;
  return (
    <svg viewBox={`0 0 ${total} ${total}`} role="img" aria-label={`Código QR del link ${enlace}`} shapeRendering="crispEdges" className={className} style={{ width: lado, height: lado, background: '#FFFFFF' }}>
      <rect width={total} height={total} fill="#FFFFFF" />
      <path d={rutaSvg(qr)} fill="#000000" />
    </svg>
  );
}

/** Baja el QR como imagen PNG (de unos 1000 px de lado, para pegarla en una lámina o imprimirla). */
export function descargarQr(enlace: string, codigo: string) {
  try {
    const url = URL.createObjectURL(new Blob([qrComoPng(crearQr(enlace))], { type: 'image/png' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `QR-${codigo}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    toast.success('QR descargado');
  } catch (e) {
    toast.error((e as Error)?.message || 'No se pudo descargar el QR');
  }
}

/** Ventana con el QR del link, para copiarlo, descargarlo o proyectarlo. */
export function DialogoQr({ abierto, onCerrar, enlace, codigo, nombre, onCopiar, onProyectar }: {
  abierto: boolean; onCerrar: () => void; enlace: string; codigo: string; nombre: string; onCopiar: () => void; onProyectar: () => void;
}) {
  return (
    <Dialog open={abierto} onOpenChange={(o) => { if (!o) onCerrar(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>QR para entrar a «{nombre}»</DialogTitle>
          <DialogDescription>Al apuntarle la cámara del celular se abre la dinámica. Proyéctalo en la sesión o descárgalo para ponerlo en una lámina.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col items-center gap-3">
          <QrImagen enlace={enlace} lado="min(280px, 70vw)" className="rounded-xl border" />
          <code className="max-w-full rounded bg-muted px-2 py-1 text-[13px] [overflow-wrap:anywhere]">{enlace}</code>
        </div>
        <DialogFooter className="gap-2 sm:justify-center">
          <Button variant="outline" onClick={onCopiar} className="gap-1.5"><Copy className="h-4 w-4" /> Copiar link</Button>
          <Button variant="outline" onClick={() => descargarQr(enlace, codigo)} className="gap-1.5"><Download className="h-4 w-4" /> Descargar PNG</Button>
          <Button onClick={onProyectar} style={{ backgroundColor: TEAL }} className="gap-1.5 text-white hover:opacity-90"><Maximize2 className="h-4 w-4" /> Proyectar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * El QR a pantalla completa (fondo teal, el código grande y el link en letras grandes) para proyectarlo cuando llega la gente. Esc sale y F alterna la pantalla
 * completa del navegador. Dentro de la proyección de resultados, quien la aloja maneja las teclas (`teclas={false}`).
 */
export function PantallaQr({ enlace, nombre, onSalir, teclas = true }: { enlace: string; nombre: string; onSalir: () => void; teclas?: boolean }) {
  const raiz = useRef<HTMLDivElement>(null);
  const pantallaCompleta = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void raiz.current?.requestFullscreen?.(); };
  useEffect(() => {
    if (!teclas) return;
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.fullscreenElement) onSalir();
      else if (e.key === 'f' || e.key === 'F') { if (document.fullscreenElement) void document.exitFullscreen(); else void raiz.current?.requestFullscreen?.(); }
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [teclas, onSalir]);
  const sinProtocolo = enlace.replace(/^https?:\/\//, '');
  return (
    <div ref={raiz} className="fixed inset-0 z-[70] flex flex-col items-center justify-center gap-5 overflow-y-auto bg-[#0F3D4D] px-8 py-6 text-white" role="dialog" aria-label="QR para entrar a la dinámica">
      <div className="text-center">
        <p className="text-[clamp(14px,1.1vw,20px)] font-semibold uppercase tracking-[0.14em] text-[#6FC2DA]">Entra desde tu celular</p>
        <h1 className="mt-2 text-[clamp(28px,3vw,56px)] font-bold leading-tight">{nombre}</h1>
      </div>
      <QrImagen enlace={enlace} lado="min(50vh, 70vw)" className="shrink-0 rounded-2xl shadow-2xl" />
      <div className="text-center">
        <p className="text-[clamp(16px,1.3vw,24px)] text-[#8FB6C0]">Apunta la cámara del celular al código, o escribe en el navegador:</p>
        <p className="mt-1 text-[clamp(24px,2.6vw,48px)] font-bold tabular-nums [overflow-wrap:anywhere]">{sinProtocolo}</p>
      </div>
      <div className="flex items-center gap-3 text-[14px] text-[#8FB6C0]">
        <span>{teclas ? 'Esc sale. F pantalla completa.' : 'Q o Esc lo cierran. → pasa a la siguiente actividad.'}</span>
        {teclas && <button type="button" onClick={pantallaCompleta} className="flex items-center gap-1.5 rounded-md border border-white/20 px-3 py-1.5 hover:bg-white/10"><Maximize2 className="h-4 w-4" /> Pantalla completa</button>}
        <button type="button" onClick={onSalir} className="flex items-center gap-1.5 rounded-md border border-white/20 px-3 py-1.5 hover:bg-white/10"><X className="h-4 w-4" /> {teclas ? 'Salir' : 'Cerrar'}</button>
      </div>
    </div>
  );
}
