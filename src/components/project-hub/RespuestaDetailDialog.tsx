import { useState } from 'react';
import { toast } from 'sonner';
import {
  transcribirPreworkRespuesta, analizarPreworkRespuesta, tagPreworkRespuesta,
  updatePreworkRespuestaEstado, createPreworkSeguimiento,
} from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { X } from 'lucide-react';
import { textoDeHace, type Entrega } from '@/lib/prework/panel';
import { EntregaPorPasos } from './prework/EntregaPorPasos';

/** Una entrega como la manda getPreworkRespuestas (el nombre se conserva por los demás componentes del panel). */
export type Respuesta = Entrega;

const SENTIMIENTO_VARIANT: Record<string, 'default' | 'secondary' | 'destructive'> = {
  positivo: 'default', neutral: 'secondary', negativo: 'destructive',
};

/** El detalle de una entrega: paso por paso, su estado, tags, transcripción, análisis con IA y un follow-up a la persona. */
export function RespuestaDetailDialog({
  respuesta, open, onClose, estudioId, onUpdated,
}: {
  respuesta: Respuesta | null;
  open: boolean;
  onClose: () => void;
  estudioId: string;
  onUpdated: () => void;
}) {
  const [transcribiendo, setTranscribiendo] = useState(false);
  const [analizando, setAnalizando] = useState(false);
  const [nuevoTag, setNuevoTag] = useState('');
  const [seguimiento, setSeguimiento] = useState('');
  const [enviandoSeguimiento, setEnviandoSeguimiento] = useState(false);

  if (!respuesta) return null;

  const handleTranscribir = async () => {
    setTranscribiendo(true);
    try {
      const r = await transcribirPreworkRespuesta({ respuestaId: respuesta.id });
      toast.success(r.transcritos > 0 ? 'Transcripción lista' : 'No había nada nuevo que transcribir');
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

  const handleAddTag = async () => {
    if (!nuevoTag.trim()) return;
    await handleToggleTag(nuevoTag.trim());
    setNuevoTag('');
  };

  const handleEstadoChange = async (estado: string) => {
    try {
      await updatePreworkRespuestaEstado({ respuestaId: respuesta.id, estado });
      onUpdated();
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo actualizar el estado');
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
              </p>
            </div>
            <Select value={respuesta.estado} onValueChange={handleEstadoChange}>
              <SelectTrigger className="h-8 w-36 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="pendiente">Pendiente</SelectItem>
                <SelectItem value="entregada">Entregada</SelectItem>
                <SelectItem value="revisada">Revisada</SelectItem>
              </SelectContent>
            </Select>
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
              <input
                value={nuevoTag}
                onChange={(e) => setNuevoTag(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddTag(); } }}
                placeholder="Agregar tag…"
                className="h-7 w-32 rounded-md border bg-transparent px-2 text-xs outline-none focus:border-primary"
              />
              <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={handleAddTag} disabled={!nuevoTag.trim()}>
                Agregar
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-muted-foreground">Análisis con IA</p>
              <Button size="sm" variant="outline" onClick={handleAnalizar} disabled={analizando}>
                {analizando ? 'Analizando…' : respuesta.analisisAi ? 'Volver a analizar' : 'Analizar con IA'}
              </Button>
            </div>
            {respuesta.analisisAi && (
              <div className="space-y-2 rounded-md border p-3">
                <Badge variant={SENTIMIENTO_VARIANT[respuesta.analisisAi.sentimiento] ?? 'secondary'}>
                  {respuesta.analisisAi.sentimiento}
                </Badge>
                <p className="text-sm">{respuesta.analisisAi.resumen}</p>
                {respuesta.analisisAi.tagsSugeridos?.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {respuesta.analisisAi.tagsSugeridos.map(s => (
                      <button type="button" key={s} onClick={() => handleToggleTag(s)}>
                        <Badge variant="outline" className="cursor-pointer hover:bg-muted">+ {s}</Badge>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="space-y-1.5 border-t pt-3">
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
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
