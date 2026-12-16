import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { Paso } from '@/lib/prework/tipos';
import { archivosDelPaso, faltaTranscribir, respuestaDelPaso, type ArchivoEntrega, type Entrega } from '@/lib/prework/panel';
import { ICONO_PASO } from './iconos';

/**
 * Una foto con liga firmada: si la liga ya venció (10 min), ofrece recargar la lista en vez de dejar un cuadro roto.
 * Si salió casi negra y la persona la dejó así (`oscura`), lleva la etiqueta «Muy oscura» encima, en la vista chica y en la grande.
 */
function Foto({ archivo, oscura, onRecargar, grande }: { archivo: ArchivoEntrega; oscura?: boolean; onRecargar?: () => void; grande?: boolean }) {
  const [vencida, setVencida] = useState(false);
  const tamano = grande ? 'h-40 w-40' : 'h-24 w-24';
  if (!archivo.url || vencida) {
    return (
      <div className={`flex ${tamano} flex-col items-center justify-center gap-1 rounded-md border border-dashed bg-muted/40 p-2 text-center text-[11px] text-muted-foreground`}>
        {vencida ? 'La liga venció' : 'Sin liga'}
        {onRecargar && (
          <Button type="button" variant="outline" size="sm" className="h-6 px-2 text-[11px]" onClick={onRecargar}>
            <RefreshCw className="mr-1 h-3 w-3" />Recargar
          </Button>
        )}
      </div>
    );
  }
  return (
    <a href={archivo.url} target="_blank" rel="noreferrer" title="Abrir en grande" className={`relative block ${tamano} overflow-hidden rounded-md border`}>
      <img
        src={archivo.url}
        alt={archivo.nombre ?? 'foto'}
        onError={() => setVencida(true)}
        className="h-full w-full object-cover"
      />
      {oscura && (
        <span className="absolute inset-x-0 bottom-0 bg-black/60 px-1 py-0.5 text-center text-[10px] font-medium text-white">Muy oscura</span>
      )}
    </a>
  );
}

/** Si la foto salió casi negra: el aviso viene en el archivo o en lo que contestó la persona (la misma ruta). */
const esOscura = (a: ArchivoEntrega, fotos: { ruta: string; aviso?: 'oscura' }[]) =>
  a.aviso === 'oscura' || fotos.some((f) => f.ruta === a.ruta && f.aviso === 'oscura');

const segundos = (s: number | undefined) => (s ? ` · ${Math.round(s)} s` : '');

/** Una entrega dibujada paso por paso: la pregunta y, debajo, lo que contestó, según el tipo. */
export function EntregaPorPasos({
  entrega, onRecargar, onTranscribir, transcribiendo, grande,
}: {
  entrega: Entrega;
  onRecargar?: () => void;
  onTranscribir?: () => void;
  transcribiendo?: boolean;
  /** Fotos más grandes (en el detalle). */
  grande?: boolean;
}) {
  const pasos: Paso[] = entrega.pasos ?? [];
  if (pasos.length === 0) {
    return <p className="text-sm text-muted-foreground">Esta misión no tiene pasos definidos; lo entregado se guardó sin forma conocida.</p>;
  }
  const hayQueTranscribir = faltaTranscribir(entrega);

  return (
    <div className="space-y-4">
      {hayQueTranscribir && onTranscribir && (
        <div className="flex items-center justify-between rounded-md bg-[#1795D3]/10 px-3 py-2 text-xs text-[#0F3D4D]">
          <span>Hay una nota de voz o un video sin transcribir.</span>
          <Button type="button" size="sm" variant="outline" className="h-7 text-xs" disabled={transcribiendo} onClick={onTranscribir}>
            {transcribiendo ? 'Transcribiendo…' : 'Transcribir'}
          </Button>
        </div>
      )}
      {pasos.map((paso, i) => {
        const Icono = ICONO_PASO[paso.tipo];
        const r = respuestaDelPaso(entrega, paso.id);
        const archivos = archivosDelPaso(entrega, paso.id);
        return (
          <div key={paso.id} className="space-y-1.5">
            <div className="flex items-start gap-2">
              <span className="mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-[#0F3D4D] text-[10px] font-bold text-white">{i + 1}</span>
              <Icono className="mt-0.5 h-4 w-4 flex-shrink-0 text-[#0F3D4D]" />
              <p className="text-sm font-medium leading-5">{paso.titulo}</p>
            </div>
            <div className="pl-9">
              {!r && <p className="text-xs italic text-muted-foreground">{paso.obligatorio ? 'Sin contestar' : 'No contestó (era opcional)'}</p>}

              {r && 'fotos' in r && (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap gap-2">
                    {archivos.filter((a) => a.tipo === 'foto').map((a) => <Foto key={a.ruta} archivo={a} oscura={esOscura(a, r.fotos)} onRecargar={onRecargar} grande={grande} />)}
                    {r.fotos.length === 0 && <span className="text-xs text-muted-foreground">Sin foto</span>}
                  </div>
                  {r.texto && <p className="text-sm">«{r.texto}»</p>}
                </div>
              )}

              {r && ('audio' in r || 'video' in r) && (() => {
                const archivo = archivos.find((a) => a.ruta === ('audio' in r ? r.audio.ruta : r.video.ruta)) ?? archivos[0];
                return (
                  <div className="space-y-1.5">
                    {archivo?.url ? (
                      'audio' in r
                        ? <audio controls src={archivo.url} className="h-9 w-full max-w-md" />
                        : <video controls src={archivo.url} className="max-h-56 rounded-md border bg-black" />
                    ) : (
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        Sin liga para reproducir
                        {onRecargar && <Button type="button" variant="outline" size="sm" className="h-6 px-2 text-[11px]" onClick={onRecargar}><RefreshCw className="mr-1 h-3 w-3" />Recargar</Button>}
                      </div>
                    )}
                    {archivo?.transcripcion
                      ? <p className="rounded-md border bg-muted/30 p-2 text-sm whitespace-pre-wrap">«{archivo.transcripcion}»</p>
                      : archivo?.sinVoz
                        // La grabación no tenía voz: no hay transcripción ni la va a haber (faltaTranscribir ya no la cuenta, así que
                        // el botón «Transcribir» no sale por ella).
                        ? <p className="text-xs text-amber-700">Sin sonido: no se escuchó nada{segundos(archivo.segundos)}</p>
                        : <p className="text-xs text-muted-foreground">Sin transcribir{segundos(archivo?.segundos)}</p>}
                  </div>
                );
              })()}

              {r && 'texto' in r && !('fotos' in r) && <p className="text-sm whitespace-pre-wrap">«{r.texto}»</p>}

              {r && 'valor' in r && (
                <div className="space-y-1">
                  <p className="text-sm">
                    <span className="text-2xl font-bold tabular-nums text-[#0F3D4D]">{r.valor}</span>
                    <span className="text-muted-foreground"> de {paso.tipo === 'escala' ? paso.config.max : ''}</span>
                    {paso.tipo === 'escala' && (paso.config.etiquetaMin || paso.config.etiquetaMax) && (
                      <span className="ml-2 text-xs text-muted-foreground">({paso.config.etiquetaMin ?? '1'} → {paso.config.etiquetaMax ?? paso.config.max})</span>
                    )}
                  </p>
                  {r.porQue && <p className="text-sm">«{r.porQue}»</p>}
                </div>
              )}

              {r && 'elegidas' in r && (
                <div className="flex flex-wrap gap-1.5">
                  {r.elegidas.map((o) => <Badge key={o} className="bg-[#0F3D4D] hover:bg-[#0F3D4D]">{o}</Badge>)}
                  {r.otro && <Badge variant="outline">Otro: {r.otro}</Badge>}
                  {r.elegidas.length === 0 && !r.otro && <span className="text-xs text-muted-foreground">Sin elegir</span>}
                </div>
              )}

              {r && 'orden' in r && (
                <ol className="list-decimal space-y-0.5 pl-5 text-sm">
                  {r.orden.map((o) => <li key={o}>{o}</li>)}
                </ol>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
