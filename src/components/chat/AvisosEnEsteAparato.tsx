import { useEffect, useState } from 'react';
import { BellRing, Smartphone, X } from 'lucide-react';
import { toast } from 'sonner';
import { EVENTO_AVISOS, activarAvisosDesdeUnToque, estadoDeAvisos, probarAviso, type EstadoAvisos, type ResultadoActivar } from '@/lib/avisosPush';

// Botón del chat «Avisos en este aparato» (docs/avisos.md): activa los avisos al celular o a la computadora (para cuando te
// mencionan, aunque el Hub esté cerrado) y, ya activados, manda uno de prueba. No aparece si el navegador no tiene avisos o
// si el servidor todavía no tiene listas las tablas de avisos (add-push-subscriptions.ts).

const TITULO: Record<EstadoAvisos, string> = {
  'no-soportado': '',
  'sin-configurar': '',
  instalar: 'Avisos en este iPhone: primero instala el Hub',
  bloqueado: 'Los avisos están bloqueados en este aparato',
  'por-activar': 'Activar avisos en este aparato',
  activados: 'Avisos activados en este aparato: tocar para mandar uno de prueba',
};

export function avisarResultado(r: ResultadoActivar, alActivar?: () => void) {
  if (r === 'activados') {
    toast.success('Listo: te llegará un aviso cuando te mencionen en el chat.', {
      action: { label: 'Probar', onClick: () => { void mandarPrueba(); } },
    });
    alActivar?.();
    window.dispatchEvent(new Event(EVENTO_AVISOS));
  } else if (r === 'solo-escritorio') {
    toast.success('Listo: el Hub te avisará de las menciones mientras esté abierto.');
  } else if (r === 'bloqueado') {
    toast.error('Las notificaciones del Hub están bloqueadas en este aparato. Actívalas en los ajustes del navegador o del celular y vuelve a intentar.');
  } else if (r === 'instalar') {
    toast('En el iPhone los avisos solo llegan con el Hub instalado: en Safari toca «Compartir» y luego «Agregar a inicio», y abre el Hub desde ese ícono.', { duration: 12000 });
  } else if (r === 'error') {
    toast.error('No se pudieron activar los avisos. Intenta de nuevo en un momento.');
  }
}

async function mandarPrueba() {
  try {
    const r = await probarAviso();
    if (r.sinConfigurar) toast.error('Los avisos todavía no están configurados en el Hub.');
    else if (r.enviados === 0) toast.error('No encontramos aparatos con los avisos activados. Actívalos y vuelve a probar.');
    else toast.success(r.enviados === 1 ? 'Te mandamos un aviso de prueba. Debe llegarte en unos segundos.' : `Te mandamos un aviso de prueba a tus ${r.enviados} aparatos.`);
  } catch {
    toast.error('No se pudo mandar el aviso de prueba.');
  }
}

/** El estado de los avisos en este aparato; se actualiza cuando otro botón los activa. */
function useEstadoAvisos() {
  const [estado, setEstado] = useState<EstadoAvisos | null>(null);
  useEffect(() => {
    let vivo = true;
    const revisar = () => { estadoDeAvisos().then((e) => { if (vivo) setEstado(e); }).catch(() => { if (vivo) setEstado('no-soportado'); }); };
    revisar();
    window.addEventListener(EVENTO_AVISOS, revisar);
    return () => { vivo = false; window.removeEventListener(EVENTO_AVISOS, revisar); };
  }, []);
  const alTocar = () => {
    if (estado === 'activados') { void mandarPrueba(); return; }
    if (estado === 'bloqueado') { avisarResultado('bloqueado'); return; }
    // Directo desde el toque, sin esperar nada antes: si no, el navegador no muestra la pregunta de permiso.
    void activarAvisosDesdeUnToque().then((r) => avisarResultado(r, () => setEstado('activados')));
  };
  return { estado, alTocar };
}

const LLAVE_TARJETA_CERRADA = 'hub-avisos-tarjeta-cerrada';

/**
 * Tarjeta arriba de la lista del chat en el celular, donde la campana no se ve (solo está dentro de una conversación):
 * explica para qué son los avisos y los activa en un toque. Se va sola al activarlos; con la X no vuelve a salir y queda
 * el ícono del celular junto a la lupa.
 */
export function TarjetaAvisos({ className = '' }: { className?: string }) {
  const { estado, alTocar } = useEstadoAvisos();
  const [cerrada, setCerrada] = useState(() => {
    try { return localStorage.getItem(LLAVE_TARJETA_CERRADA) === '1'; } catch { return false; }
  });
  if (cerrada || !estado || !['por-activar', 'instalar', 'bloqueado'].includes(estado)) return null;
  const cerrar = () => {
    try { localStorage.setItem(LLAVE_TARJETA_CERRADA, '1'); } catch { /* ignore */ }
    setCerrada(true);
  };
  const texto =
    estado === 'instalar'
      ? 'En el iPhone los avisos solo llegan con el Hub instalado: en Safari toca «Compartir», luego «Agregar a inicio», y abre el Hub desde ese ícono.'
      : estado === 'bloqueado'
        ? 'Las notificaciones del Hub están bloqueadas en este celular. Actívalas en los ajustes del celular para que te lleguen las menciones.'
        : 'Te llega una notificación cuando alguien te menciona, aunque tengas el Hub cerrado o el celular bloqueado.';
  return (
    <div className={`mx-3 mt-2 mb-1 flex items-start gap-2.5 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2.5 ${className}`}>
      <BellRing className="mt-0.5 h-4 w-4 flex-shrink-0 text-primary" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-foreground">Avisos de menciones</p>
        <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{texto}</p>
        {estado === 'por-activar' && (
          <button
            type="button"
            onClick={alTocar}
            className="mt-2 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Activar avisos
          </button>
        )}
      </div>
      <button type="button" onClick={cerrar} title="Ahora no" aria-label="Ahora no" className="-mr-1 -mt-0.5 flex-shrink-0 rounded p-1 text-muted-foreground hover:text-foreground">
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export default function AvisosEnEsteAparato({ className = '' }: { className?: string }) {
  const { estado, alTocar } = useEstadoAvisos();
  if (!estado || estado === 'no-soportado' || estado === 'sin-configurar') return null;

  const activos = estado === 'activados';
  return (
    <button
      type="button"
      onClick={alTocar}
      title={TITULO[estado]}
      aria-label={TITULO[estado]}
      className={`relative p-1.5 rounded transition-colors hover:bg-muted ${activos ? 'text-primary' : 'text-muted-foreground hover:text-foreground'} ${className}`}
    >
      <Smartphone className="w-4 h-4" />
      {activos ? (
        <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-emerald-500 ring-2 ring-background" />
      ) : estado === 'por-activar' ? (
        <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-amber-500 ring-2 ring-background" />
      ) : null}
    </button>
  );
}
