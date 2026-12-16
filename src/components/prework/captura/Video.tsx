import { useRef, useState } from 'react';
import { Loader2, RotateCcw, Video as VideoIcono, Image as ImagenIcono } from 'lucide-react';
import { uploadFile } from 'zite-file-upload-sdk';
import { formatearSegundos } from '@/lib/prework/portal';
import { textos } from '@/lib/prework/textos';
import { BOTON_SUAVE } from '../portal/comun';
import { Bloque, mensajeDeSubida, type PropsCaptura } from './comun';

/**
 * Paso de video corto: «Grabar video» abre la cámara del celular, «Elegir de la galería» el carrete. Se sube a la carpeta
 * privada de la persona y se guarda { video: { ruta, nombre, segundos } }. El tope de segundos es un aviso, no corta.
 */
export function Video({ paso, valor, onChange, error, token, idioma }: PropsCaptura<'video'>) {
  const t = textos(idioma);
  const v = valor && 'video' in valor ? valor : undefined;
  const [subiendo, setSubiendo] = useState(false);
  const [falla, setFalla] = useState('');
  const [urlLocal, setUrlLocal] = useState<string | undefined>();
  const [duracion, setDuracion] = useState<number | undefined>(v?.video.segundos);
  const camara = useRef<HTMLInputElement>(null);
  const galeria = useRef<HTMLInputElement>(null);
  const max = paso.config.maxSegundos;

  const subir = async (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith('video/')) { setFalla(t.eligeUnVideo); return; }
    setFalla('');
    setSubiendo(true);
    try {
      const { fileUrl } = await uploadFile({ data: f, filename: f.name, preworkToken: token });
      setUrlLocal(URL.createObjectURL(f));
      onChange({ video: { ruta: fileUrl, nombre: f.name } });
    } catch (e) {
      setFalla(mensajeDeSubida(e, t.noSePudoSubirVideo, idioma));
    }
    setSubiendo(false);
  };

  const conDuracion = (s: number) => {
    if (!Number.isFinite(s) || !v) return;
    const seg = Math.round(s);
    setDuracion(seg);
    onChange({ video: { ...v.video, segundos: seg } });
  };

  return (
    <Bloque paso={paso} error={error} idioma={idioma}>
      {v ? (
        <div className="space-y-3">
          {urlLocal
            ? <video controls playsInline src={urlLocal} className="w-full rounded-2xl bg-black" onLoadedMetadata={(e) => conDuracion(e.currentTarget.duration)} />
            : <p className="text-[14px] font-semibold text-[#257E55]">{t.videoSubido}{duracion ? ` · ${formatearSegundos(duracion)}` : ''}</p>}
          {duracion !== undefined && duracion > max && (
            <p className="text-[13px] text-[#DC7A09]">{t.duraPedimos(formatearSegundos(duracion), formatearSegundos(max))}</p>
          )}
          <button type="button" onClick={() => { setUrlLocal(undefined); setDuracion(undefined); onChange(undefined); }} className="flex items-center gap-2 text-[14px] font-medium text-[#0F3D4D] underline underline-offset-2">
            <RotateCcw className="h-4 w-4" />{t.cambiarVideo}
          </button>
        </div>
      ) : subiendo ? (
        <div className={BOTON_SUAVE}><Loader2 className="h-5 w-5 animate-spin" />{t.subiendoVideo}</div>
      ) : (
        <div className="space-y-2">
          <button type="button" onClick={() => camara.current?.click()} className={BOTON_SUAVE}><VideoIcono className="h-5 w-5" />{t.grabarVideo}</button>
          <button type="button" onClick={() => galeria.current?.click()} className="flex w-full items-center justify-center gap-2 py-1 text-[14px] font-medium text-[#0F3D4D]">
            <ImagenIcono className="h-4 w-4" />{t.elegirDeGaleria}
          </button>
          <p className="text-center text-[12px] text-[#8B93A1]">{t.hasta(formatearSegundos(max))}</p>
        </div>
      )}
      <input ref={camara} type="file" accept="video/*" capture="environment" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void subir(f); }} />
      <input ref={galeria} type="file" accept="video/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void subir(f); }} />
      {falla && <p className="mt-2 text-[14px] font-medium text-[#D32222]">{falla}</p>}
    </Bloque>
  );
}
