import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { transcribirPreworkRespuesta, analizarPreworkRespuesta, tagPreworkRespuesta, createPreworkSeguimiento, getPreworkSeguimientos } from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { X } from 'lucide-react';
import { ETIQUETA_FOLLOW_UP, estadoDeFollowUp, textoDeHace, type Entrega, type FollowUp } from '@/lib/prework/panel';
import { EntregaPorPasos } from './prework/EntregaPorPasos';

/** Una entrega como la manda getPreworkRespuestas (el nombre se conserva por los demás componentes del panel). */
export type Respuesta = Entrega;

const SENTIMIENTO_VARIANT: Record<string, 'default' | 'secondary' | 'destructive'> = {
  positivo: 'default', neutral: 'secondary', negativo: 'destructive',
};

/**
 * El detalle de una entrega: paso por paso, transcripción, análisis con IA, los tags (los pone la IA y aquí solo se quitan o se
 * aceptan los sugeridos) y un follow-up a la persona sobre esta misión (con los que ya se le mandaron, si los vio y qué contestó;
 * ella lo lee al abrir la misión en su celular, junto con lo que mandó). Ya no hay estado manual (Pendiente/Entregada/Revisada):
 * una entrega está o no está, y lo demás lo dice Seguimiento.
 */
export function RespuestaDetailDialog({
  respuesta, open, onClose, estudioId, onUpdated, dia,
}: {
  respuesta: Respuesta | null;
  open: boolean;
  onClose: () => void;
  estudioId: string;
  onUpdated: () => void;
  /** El día del plan de la misión, si quien abre el detalle lo sabe (Material y Seguimiento lo mandan). */
  dia?: number;
}) {
  const [transcribiendo, setTranscribiendo] = useState(false);
  const [analizando, setAnalizando] = useState(false);
  const [seguimiento, setSeguimiento] = useState('');
  const [enviandoSeguimiento, setEnviandoSeguimiento] = useState(false);
  // Los follow-ups que ya se le mandaron a esta persona sobre esta misión, con su estado y su respuesta.
  const [historial, setHistorial] = useState<FollowUp[]>([]);
  const [recarga, setRecarga] = useState(0);
  const participanteId = respuesta?.participanteId;
  const misionId = respuesta?.misionId;
  useEffect(() => {
    if (!open || !participanteId) { setHistorial([]); return; }
    let vivo = true;
    getPreworkSeguimientos({ estudioId, participanteId })
      .then((r) => { if (vivo) setHistorial(((r.seguimientos ?? []) as FollowUp[]).filter((s) => s.misionId === misionId)); })
      .catch(() => { /* sin historial: el detalle sigue sirviendo */ });
    return () => { vivo = false; };
  }, [open, estudioId, participanteId, misionId, recarga]);

  if (!respuesta) return null;
  // El análisis guardado aguanta los dos formatos: los nuevos traen porPaso y sinLeer; los de antes del 16-dic-2026 solo
  // resumen, sentimiento y tagsSugeridos.
  const analisis = respuesta.analisisAi;
  const tagsSugeridos = analisis?.tagsSugeridos ?? [];

  const handleTranscribir = async () => {
    setTranscribiendo(true);
    try {
      const r = await transcribirPreworkRespuesta({ respuestaId: respuesta.id });
      // sinVoz: grabaciones en las que no se escuchó nada (no hay transcripción ni la va a haber).
      const transcritos = Number(r.transcritos ?? 0);
      const sinVoz = Number(r.sinVoz ?? 0);
      if (transcritos > 0 && sinVoz > 0) toast.success(`Transcripción lista; ${sinVoz === 1 ? 'una grabación no tenía voz' : `${sinVoz} grabaciones no tenían voz`}`);
      else if (sinVoz > 0) toast.info('La grabación no tiene voz: no hay nada que transcribir');
      else if (transcritos > 0) toast.success('Transcripción lista');
      else toast.info('No había nada nuevo que transcribir');
      onUpdated();
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo transcribir');
    } finally {
      setTranscribiendo(false);
    }
  };

  const handleAnalizar = async () => {
    setAnalizando(true);
    try {
      await analizarPreworkRespuesta({ respuestaId: respuesta.id });
      toast.success('Análisis generado');
      onUpdated();
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo analizar');
    } finally {
      setAnalizando(false);
    }
  };

  const handleToggleTag = async (nombre: string) => {
    try {
      await tagPreworkRespuesta({ respuestaId: respuesta.id, estudioId, nombre });
      onUpdated();
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo actualizar el tag');
    }
  };

  const handleEnviarSeguimiento = async () => {
    if (!seguimiento.trim()) return;
    setEnviandoSeguimiento(true);
    try {
      await createPreworkSeguimiento({
        estudioId, participanteId: respuesta.participanteId, misionId: respuesta.misionId, mensaje: seguimiento.trim(),
      });
      toast.success('Follow-up enviado');
      setSeguimiento('');
      setRecarga((n) => n + 1);
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo enviar el follow-up');
    } finally {
      setEnviandoSeguimiento(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{respuesta.misionTitulo}</DialogTitle>
        </DialogHeader>

        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-medium">{respuesta.participanteNombre}</p>
              <p className="text-xs text-muted-foreground">
                {respuesta.participanteEmail}
                {respuesta.entregadaAt && ` · entregó ${textoDeHace(respuesta.entregadaAt)}`}
                {dia !== undefined && <> · Día {dia}</>}
              </p>
            </div>
          </div>

          <div className="rounded-lg border p-3">
            <EntregaPorPasos
              entrega={respuesta}
              grande
              onRecargar={onUpdated}
              onTranscribir={handleTranscribir}
              transcribiendo={transcribiendo}
            />
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">Tags</p>
            <div className="flex flex-wrap items-center gap-1.5">
              {respuesta.tags.map(t => (
                <Badge key={t.id} variant="secondary" className="gap-1">
                  {t.nombre}
                  <button type="button" onClick={() => handleToggleTag(t.nombre)} title="Quitar"><X className="h-3 w-3" /></button>
                </Badge>
              ))}
              {respuesta.tags.length === 0 && <span className="text-xs text-muted-foreground">Sin tags todavía: la IA los sugiere al analizar.</span>}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-muted-foreground">Análisis con IA</p>
              <Button size="sm" variant="outline" onClick={handleAnalizar} disabled={analizando}>
                {analizando ? 'Analizando…' : analisis ? 'Volver a analizar' : 'Analizar con IA'}
              </Button>
            </div>
            {analisis && (
              <div className="space-y-2.5 rounded-md border p-3">
                {analisis.sentimiento && (
                  <Badge variant={SENTIMIENTO_VARIANT[analisis.sentimiento] ?? 'secondary'}>{analisis.sentimiento}</Badge>
                )}
                <p className="text-sm leading-relaxed">{analisis.resumen}</p>
                {!!analisis.porPaso?.length && (
                  <ul className="space-y-1">
                    {analisis.porPaso.map((p, i) => (
                      <li key={i} className="text-sm leading-snug">
                        <span className="font-semibold">{p.paso}:</span> {p.loQueHay}
                      </li>
                    ))}
                  </ul>
                )}
                {!!analisis.sinLeer?.length && (
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-amber-700">No se pudo leer</p>
                    <ul className="list-disc space-y-0.5 pl-4 text-sm text-amber-700">
                      {analisis.sinLeer.map((s, i) => <li key={i}>{s}</li>)}
                    </ul>
                  </div>
                )}
                {tagsSugeridos.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {tagsSugeridos.map(s => (
                      <button type="button" key={s} onClick={() => handleToggleTag(s)}>
                        <Badge variant="outline" className="cursor-pointer hover:bg-muted">+ {s}</Badge>
                      </button>
                    ))}
                  </div>
                )}
                {analisis.generadoAt && <p className="text-[11px] text-muted-foreground">Generado {textoDeHace(analisis.generadoAt)}</p>}
              </div>
            )}
          </div>

          <div className="space-y-1.5 border-t pt-3">
            {historial.length > 0 && (
              <div className="mb-2 space-y-1.5" data-historial={historial.length}>
                <p className="text-xs font-medium text-muted-foreground">Follow-ups sobre esta misión</p>
                {historial.map((s) => (
                  <div key={s.id} className="rounded-md border p-2 text-sm">
                    <p>{s.mensaje}</p>
                    {s.respuestaParticipante && (
                      <p className="mt-1 rounded bg-muted/40 px-2 py-1 text-xs text-[#0F3D4D]"><span className="font-medium">Contestó:</span> {s.respuestaParticipante}</p>
                    )}
                    <p className="text-[11px] text-muted-foreground">{textoDeHace(s.createdAt)} · {ETIQUETA_FOLLOW_UP[estadoDeFollowUp(s)]}</p>
                  </div>
                ))}
              </div>
            )}
            <p className="text-xs font-medium text-muted-foreground">Mandarle un follow-up</p>
            <Textarea
              value={seguimiento}
              onChange={(e) => setSeguimiento(e.target.value)}
              placeholder="Escribe un mensaje…"
              rows={2}
            />
            <Button size="sm" onClick={handleEnviarSeguimiento} disabled={enviandoSeguimiento || !seguimiento.trim()}>
              {enviandoSeguimiento ? 'Enviando…' : 'Enviar follow-up'}
            </Button>
            <p className="text-[11px] text-muted-foreground">Lo lee al abrir esta misión en su celular, junto con lo que mandó, y puede contestar.</p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
