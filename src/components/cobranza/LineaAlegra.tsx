import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TEAL } from '@/lib/toolColors';
import { lineaDeAlegra } from '@/lib/cobranza/alegra';
import type { EstadoAlegraPantalla } from './useAlegraCobranza';

// El tono de aviso del Hub (ALERTA) oscurecido para letra chica sobre blanco; siempre va con su ícono, no solo el color.
const TEXTO_AVISO = '#9A5306';

/** La línea de Alegra debajo del título de Cobranza: cuándo se leyó y qué trajo, o qué falta para que se lea. */
export function LineaAlegra({ estado }: { estado: EstadoAlegraPantalla | null }) {
  if (!estado) return null;
  const { texto, aviso } = lineaDeAlegra(estado);
  return (
    <p className="text-xs flex items-start gap-1.5 max-w-2xl" style={aviso ? { color: TEXTO_AVISO } : undefined}>
      {aviso && <AlertTriangle className="w-3.5 h-3.5 mt-px flex-shrink-0" aria-hidden />}
      <span className={aviso ? undefined : 'text-muted-foreground'}>{texto}</span>
    </p>
  );
}

/** «Traer de Alegra»: lee Alegra ahora, sin esperar a la lectura de cada mañana. Si faltan las llaves, el servidor lo dice al apretarlo. */
export function BotonTraerDeAlegra({ estado, trayendo, onTraer }: { estado: EstadoAlegraPantalla | null; trayendo: boolean; onTraer: () => void }) {
  if (!estado) return null;
  const leyendo = trayendo || estado.corriendo;
  return (
    <Button
      variant="outline"
      className="gap-1.5 bg-background"
      style={{ borderColor: TEAL, color: TEAL }}
      disabled={leyendo}
      onClick={onTraer}
    >
      {leyendo ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <RefreshCw className="w-4 h-4" aria-hidden />}
      {leyendo ? 'Sincronizando…' : 'Sincronizar facturas de AGC'}
    </Button>
  );
}
