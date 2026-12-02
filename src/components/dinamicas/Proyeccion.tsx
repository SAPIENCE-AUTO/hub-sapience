import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { getDinamicaResultados, setDinamicaActividadEstado } from 'zite-endpoints-sdk';
import { Maximize2, QrCode, X } from 'lucide-react';
import { ResultadosActividad } from './Resultados';
import { PantallaQr, QrImagen } from './QrDinamica';
import { NOMBRE_TIPO, type TipoActividad } from '@/lib/dinamicas/tipos';
import type { Resumen } from '@/lib/dinamicas/resumen';

export interface ActividadDeLista { id: string; orden: number; tipo: TipoActividad; titulo: string; estado: string }
interface Respuesta { found: boolean; actividad?: { id: string; titulo: string; tipo: TipoActividad; estado: string }; participantes?: number; resumen?: Resumen }

/**
 * Pantalla completa para proyectar los resultados de una actividad (fondo teal, letras grandes), que se actualiza cada 2 s. ← y → cambian de actividad: cierran la de
 * ahora y abren la de al lado, y los celulares cambian solos. Q amplía el QR del link para que entre más gente (← → lo quitan al pasar de actividad). F = pantalla
 * completa. Esc sale SIN cerrar la actividad (la gente puede seguir contestando).
 */
export default function ProyeccionDinamica({ codigo, nombre, actividades, inicialId, onSalir, onCambio }: {
  codigo: string; nombre?: string; actividades: ActividadDeLista[]; inicialId: string; onSalir: () => void; onCambio: () => void;
}) {
  const [actualId, setActualId] = useState(inicialId);
  const [qrGrande, setQrGrande] = useState(false);
  const [datos, setDatos] = useState<Respuesta | null>(null);
  const [cambiando, setCambiando] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const indice = Math.max(0, actividades.findIndex((a) => a.id === actualId));
  const enLista = actividades[indice];

  const cargar = useCallback(async () => {
    try { setDatos(await getDinamicaResultados({ actividadId: actualId })); } catch { /* se reintenta en 2 s */ }
  }, [actualId]);
  useEffect(() => { setDatos(null); void cargar(); }, [cargar]);
  useEffect(() => { const t = setInterval(() => { if (document.visibilityState === 'visible') void cargar(); }, 2000); return () => clearInterval(t); }, [cargar]);

  const ir = useCallback(async (paso: -1 | 1) => {
    const destino = actividades[indice + paso];
    if (!destino || cambiando) return;
    setCambiando(true);
    try {
      await setDinamicaActividadEstado({ id: destino.id, estado: 'abierta' });
      setActualId(destino.id);
      onCambio();
    } catch (e) {
      toast.error((e as Error)?.message || 'No se pudo cambiar de actividad');
    }
    setCambiando(false);
  }, [actividades, indice, cambiando, onCambio]);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') { e.preventDefault(); setQrGrande(false); void ir(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); setQrGrande(false); void ir(-1); }
      else if (e.key === 'Escape' && !document.fullscreenElement) { if (qrGrande) setQrGrande(false); else onSalir(); }
      else if (e.key === 'q' || e.key === 'Q') setQrGrande((v) => !v);
      else if (e.key === 'f' || e.key === 'F') { if (document.fullscreenElement) void document.exitFullscreen(); else void raiz.current?.requestFullscreen?.(); }
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [ir, onSalir, qrGrande]);

  const total = datos?.resumen?.total ?? 0;
  const enlace = `${window.location.host}/d/${codigo}`;
  const enlaceCompleto = `${window.location.origin}/d/${codigo}`;
  return (
    <div ref={raiz} className="fixed inset-0 z-[60] overflow-y-auto bg-[#0F3D4D] px-10 py-8 text-white" role="dialog" aria-label="Resultados proyectados">
      <div className="mx-auto flex min-h-full max-w-5xl flex-col">
        <header className="mb-8 flex flex-wrap items-start justify-between gap-x-6 gap-y-5">
          <div className="min-w-0 flex-1 basis-[20rem]">
            <p className="text-[15px] font-semibold uppercase tracking-[0.14em] text-[#6FC2DA]">
              Actividad {enLista?.orden ?? '?'} de {actividades.length}, {NOMBRE_TIPO[(datos?.actividad?.tipo ?? enLista?.tipo) as TipoActividad] ?? ''}
            </p>
            <h1 className="mt-2 text-[40px] font-bold leading-tight">{datos?.actividad?.titulo ?? enLista?.titulo}</h1>
          </div>
          <div className="ml-auto flex max-w-full shrink-0 items-start gap-5">
            <div className="min-w-0 text-right">
              <p className="text-[15px] text-[#8FB6C0]">Entra desde tu celular</p>
              <p className="text-[22px] font-bold tabular-nums [overflow-wrap:anywhere]">{enlace}</p>
              <p className="mt-2 text-[20px] tabular-nums"><b>{total}</b>{datos?.participantes ? <span className="text-[#8FB6C0]"> de {datos.participantes}</span> : null} {total === 1 ? 'contestó' : 'contestaron'}</p>
            </div>
            <button type="button" onClick={() => setQrGrande(true)} title="Ampliar el QR (Q)" aria-label="Ampliar el QR para entrar" className="shrink-0 overflow-hidden rounded-xl ring-2 ring-white/20 hover:ring-white/60">
              <QrImagen enlace={enlaceCompleto} lado="104px" />
            </button>
          </div>
        </header>
        <main className="flex-1">
          {datos?.resumen ? <ResultadosActividad resumen={datos.resumen} grande oscuro /> : <p className="text-[22px] text-[#8FB6C0]">Cargando…</p>}
        </main>
        <footer className="mt-8 flex flex-wrap items-center justify-between gap-3 text-[14px] text-[#8FB6C0]">
          <span className="min-w-0 flex-1 basis-[18rem]">{datos?.actividad?.estado === 'abierta' ? 'Abierta: se puede contestar' : 'Cerrada'}. ← → cambian de actividad (cierran esta y abren la de al lado). Q amplía el QR. F pantalla completa. Esc sale sin cerrarla.</span>
          <span className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setQrGrande(true)} className="flex items-center gap-1.5 rounded-md border border-white/20 px-3 py-1.5 hover:bg-white/10"><QrCode className="h-4 w-4" /> QR</button>
            <button type="button" onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void raiz.current?.requestFullscreen?.(); }} className="flex items-center gap-1.5 rounded-md border border-white/20 px-3 py-1.5 hover:bg-white/10"><Maximize2 className="h-4 w-4" /> Pantalla completa</button>
            <button type="button" onClick={onSalir} className="flex items-center gap-1.5 rounded-md border border-white/20 px-3 py-1.5 hover:bg-white/10"><X className="h-4 w-4" /> Salir</button>
          </span>
        </footer>
      </div>
      {qrGrande && <PantallaQr enlace={enlaceCompleto} nombre={nombre ?? ''} onSalir={() => setQrGrande(false)} teclas={false} />}
    </div>
  );
}
