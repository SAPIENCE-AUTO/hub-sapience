import { useEffect, useState } from 'react';
import { Smartphone } from 'lucide-react';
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

export default function AvisosEnEsteAparato() {
  const [estado, setEstado] = useState<EstadoAvisos | null>(null);

  useEffect(() => {
    let vivo = true;
    const revisar = () => { estadoDeAvisos().then((e) => { if (vivo) setEstado(e); }).catch(() => { if (vivo) setEstado('no-soportado'); }); };
    revisar();
    window.addEventListener(EVENTO_AVISOS, revisar);
    return () => { vivo = false; window.removeEventListener(EVENTO_AVISOS, revisar); };
  }, []);

  if (!estado || estado === 'no-soportado' || estado === 'sin-configurar') return null;

  const alTocar = () => {
    if (estado === 'activados') { void mandarPrueba(); return; }
    if (estado === 'bloqueado') { avisarResultado('bloqueado'); return; }
    // Directo desde el toque, sin esperar nada antes: si no, el navegador no muestra la pregunta de permiso.
    void activarAvisosDesdeUnToque().then((r) => avisarResultado(r, () => setEstado('activados')));
  };

  const activos = estado === 'activados';
  return (
    <button
      type="button"
      onClick={alTocar}
      title={TITULO[estado]}
      aria-label={TITULO[estado]}
      className={`relative p-1.5 rounded transition-colors hover:bg-muted ${activos ? 'text-primary' : 'text-muted-foreground hover:text-foreground'}`}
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
