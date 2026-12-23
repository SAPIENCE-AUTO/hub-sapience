import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { getCobranzaAlegra, resolveCobranzaAlegra, syncCobranzaAlegra } from 'zite-endpoints-sdk';
import type { AccionRevision, EstadoAlegra, PendienteAlegra } from '@/lib/cobranza/alegra';

export type PendienteConAcciones = PendienteAlegra & { acciones: AccionRevision[] };
export type EstadoAlegraPantalla = Omit<EstadoAlegra, 'pendientes'> & { pendientes: PendienteConAcciones[] };

// Lo de Alegra en la pantalla de Cobranza (docs/cobranza.md, «Alegra»): el estado (la línea de arriba y «Para revisar»), «Traer de Alegra» y resolver un
// pendiente. `onCambio` recarga las facturas de la pantalla cuando algo cambió en Cobranza. Si el servicio no contesta (por ejemplo, sin permisos), no se
// muestra nada de Alegra y lo demás sigue igual.
export function useAlegraCobranza(onCambio: () => void) {
  const [estado, setEstado] = useState<EstadoAlegraPantalla | null>(null);
  const [trayendo, setTrayendo] = useState(false);
  const [resolviendo, setResolviendo] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    try {
      setEstado(await getCobranzaAlegra({}));
    } catch {
      setEstado(null);
    }
  }, []);

  useEffect(() => { void cargar(); }, [cargar]);

  // Si hay otra lectura en curso (la de la mañana o la de otra persona), se vuelve a preguntar en unos segundos.
  useEffect(() => {
    if (!estado?.corriendo) return;
    const t = setTimeout(() => void cargar(), 8000);
    return () => clearTimeout(t);
  }, [estado, cargar]);

  const traer = useCallback(async () => {
    setTrayendo(true);
    try {
      const r = await syncCobranzaAlegra({});
      if (r.ocupado) toast.message(r.texto);
      else if ((r.fallas ?? []).length > 0) toast.warning(`${r.texto}. ${r.fallas.map((f: { folio: string; error: string }) => `${f.folio}: ${f.error}`).join(' · ')}`);
      else toast.success(r.texto);
      onCambio();
    } catch (e) {
      toast.error((e as Error).message || 'No se pudieron sincronizar las facturas de AGC');
    } finally {
      setTrayendo(false);
      void cargar();
    }
  }, [cargar, onCambio]);

  const resolver = useCallback(async (alegraId: string, accion: AccionRevision, dealId?: string, valorEnDeal?: number) => {
    setResolviendo(alegraId);
    try {
      const r = await resolveCobranzaAlegra({ alegraId, accion, dealId, valorEnDeal });
      toast.success(r.texto);
      onCambio();
      await cargar();
    } catch (e) {
      toast.error((e as Error).message || 'No se pudo guardar');
    } finally {
      setResolviendo(null);
    }
  }, [cargar, onCambio]);

  return { estado, trayendo, resolviendo, traer, resolver };
}
