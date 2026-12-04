import { useEffect, useState } from 'react';
import { getDinamicaRespuestasDePersona } from 'zite-endpoints-sdk';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { NOMBRE_TIPO, type Config, type TipoActividad, type Valor } from '@/lib/dinamicas/tipos';
import { verRespuesta } from '@/lib/dinamicas/respuestas';
import { RespuestaEnPalabras } from './RespuestasPorPersona';

interface Datos {
  persona: { id: string; alias: string; entro: string; dinamica: string };
  actividades: Array<{ id: string; orden: number; tipo: TipoActividad; titulo: string; estado: string; config: Config; valor?: Valor }>;
}

/** Todo lo que contestó UNA persona, actividad por actividad, con el texto de cada opción. Se pide una sola vez al abrir. */
export function DialogoPersona({ participanteId, aliasInicial, onCerrar }: { participanteId: string | null; aliasInicial?: string; onCerrar: () => void }) {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setDatos(null); setError('');
    if (!participanteId) return;
    let vigente = true;
    getDinamicaRespuestasDePersona({ participanteId })
      .then((r: { found: boolean } & Partial<Datos>) => {
        if (!vigente) return;
        if (r.found && r.persona && r.actividades) setDatos({ persona: r.persona, actividades: r.actividades });
        else setError('Esta persona ya no está en la dinámica.');
      })
      .catch((e: Error) => { if (vigente) setError(e?.message || 'No se pudieron cargar las respuestas.'); });
    return () => { vigente = false; };
  }, [participanteId]);

  const contestadas = datos?.actividades.filter((a) => a.valor !== undefined).length ?? 0;
  return (
    <Dialog open={!!participanteId} onOpenChange={(o) => { if (!o) onCerrar(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Respuestas de {datos?.persona.alias ?? aliasInicial ?? 'la persona'}</DialogTitle>
          <DialogDescription>
            {datos
              ? `${datos.persona.dinamica}. Contestó ${contestadas} de ${datos.actividades.length} ${datos.actividades.length === 1 ? 'actividad' : 'actividades'}.`
              : 'Todo lo que ha contestado en esta dinámica.'}
          </DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</p>}
        {!datos && !error && <p className="text-sm text-muted-foreground">Cargando…</p>}
        {datos && datos.actividades.length === 0 && <p className="text-sm text-muted-foreground">Esta dinámica todavía no tiene actividades.</p>}
        {datos && (
          <ol className="space-y-4">
            {datos.actividades.map((a) => (
              <li key={a.id} className="space-y-1.5 border-t pt-3 first:border-t-0 first:pt-0">
                <p className="text-[14px] font-semibold leading-snug"><span className="mr-1.5 text-muted-foreground">{a.orden}.</span>{a.titulo} <span className="ml-1 rounded bg-muted px-1.5 py-0.5 text-[11px] font-semibold text-foreground/70">{NOMBRE_TIPO[a.tipo]}</span></p>
                {a.valor === undefined
                  ? <p className="text-[13px] text-muted-foreground">No contestó</p>
                  : <RespuestaEnPalabras vista={verRespuesta(a.tipo, a.config, a.valor)} />}
              </li>
            ))}
          </ol>
        )}
      </DialogContent>
    </Dialog>
  );
}
