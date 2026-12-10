import { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, RotateCcw, Square, Upload } from 'lucide-react';
import { uploadFile } from 'zite-file-upload-sdk';
import { elegirMimeAudio, formatearSegundos } from '@/lib/prework/portal';
import { Bloque, type PropsCaptura } from './comun';

type Estado = 'inicio' | 'grabando' | 'subiendo' | 'listo' | 'sinMicro';

/**
 * Paso de nota de voz: un botón redondo graba con el micrófono del celular (MediaRecorder: webm en Chrome y Android, mp4 en
 * iPhone), con cronómetro y tope de segundos; al parar se sube a la carpeta privada de la persona y se guarda
 * { audio: { ruta, nombre, segundos } }. El permiso del micrófono se pide hasta que toca «Grabar». Si el navegador no da
 * micrófono, puede subir un audio grabado con otra app.
 */
export function Voz({ paso, valor, onChange, error, token }: PropsCaptura<'voz'>) {
  const v = valor && 'audio' in valor ? valor : undefined;
  const [estado, setEstado] = useState<Estado>(v ? 'listo' : 'inicio');
  const [segundos, setSegundos] = useState(v?.audio.segundos ?? 0);
  const [urlLocal, setUrlLocal] = useState<string | undefined>();
  const [falla, setFalla] = useState('');
  const grabadora = useRef<MediaRecorder | null>(null);
  const trozos = useRef<Blob[]>([]);
  const inicio = useRef(0);
  const reloj = useRef<number | undefined>(undefined);
  const archivo = useRef<HTMLInputElement>(null);
  const max = paso.config.maxSegundos;

  useEffect(() => () => { window.clearInterval(reloj.current); grabadora.current?.state === 'recording' && grabadora.current.stop(); }, []);

  const subir = async (blob: Blob, nombre: string, duracion: number) => {
    setEstado('subiendo');
    setFalla('');
    try {
      const file = new File([blob], nombre, { type: blob.type || 'audio/webm' });
      const { fileUrl } = await uploadFile({ data: file, filename: nombre, preworkToken: token });
      setUrlLocal(URL.createObjectURL(blob));
      setSegundos(duracion);
      onChange({ audio: { ruta: fileUrl, nombre, ...(duracion > 0 ? { segundos: duracion } : {}) } });
      setEstado('listo');
    } catch (e) {
      setFalla((e as Error).message?.startsWith('Falló la subida') || !(e as Error).message ? 'No se pudo subir la nota de voz, inténtalo de nuevo.' : (e as Error).message);
      setEstado('inicio');
    }
  };

  const empezar = async () => {
    setFalla('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { setEstado('sinMicro'); return; }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setEstado('sinMicro');
      setFalla('No pudimos usar el micrófono. Revisa el permiso o sube un audio.');
      return;
    }
    const { mime, extension } = elegirMimeAudio((m) => MediaRecorder.isTypeSupported(m));
    let rec: MediaRecorder;
    try {
      rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    } catch {
      rec = new MediaRecorder(stream);
    }
    trozos.current = [];
    rec.ondataavailable = (e) => { if (e.data.size > 0) trozos.current.push(e.data); };
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      window.clearInterval(reloj.current);
      const duracion = Math.min(max, Math.round((Date.now() - inicio.current) / 1000));
      const blob = new Blob(trozos.current, { type: rec.mimeType || mime || 'audio/webm' });
      if (blob.size === 0) { setEstado('inicio'); setFalla('No se grabó nada. Inténtalo de nuevo.'); return; }
      void subir(blob, `nota-de-voz.${extension}`, duracion);
    };
    grabadora.current = rec;
    inicio.current = Date.now();
    setSegundos(0);
    setEstado('grabando');
    rec.start(250);
    reloj.current = window.setInterval(() => {
      const s = Math.floor((Date.now() - inicio.current) / 1000);
      setSegundos(s);
      if (s >= max) parar();
    }, 250);
  };

  const parar = () => {
    window.clearInterval(reloj.current);
    if (grabadora.current?.state === 'recording') grabadora.current.stop();
  };

  const deNuevo = () => {
    setUrlLocal(undefined);
    setSegundos(0);
    onChange(undefined);
    setEstado('inicio');
  };

  const subirArchivo = (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith('audio/') && !f.type.startsWith('video/')) { setFalla('Elige un archivo de audio.'); return; }
    void subir(f, f.name, 0);
  };

  return (
    <Bloque paso={paso} error={error}>
      <div className="rounded-2xl border border-[#D5DFE3] bg-white p-5">
        {estado === 'listo' && v ? (
          <div className="space-y-3">
            <p className="text-[14px] font-semibold text-[#257E55]">Nota de voz lista{v.audio.segundos ? ` · ${formatearSegundos(v.audio.segundos)}` : ''}</p>
            {urlLocal ? <audio controls src={urlLocal} className="w-full" /> : <p className="text-[13px] text-[#5B687B]">{v.audio.nombre ?? 'Audio subido'}</p>}
            <button type="button" onClick={deNuevo} className="flex items-center gap-2 text-[14px] font-medium text-[#0F3D4D] underline underline-offset-2">
              <RotateCcw className="h-4 w-4" />Grabar de nuevo
            </button>
          </div>
        ) : estado === 'subiendo' ? (
          <div className="flex items-center justify-center gap-2 py-4 text-[15px] text-[#5B687B]"><Loader2 className="h-5 w-5 animate-spin" />Guardando tu nota de voz…</div>
        ) : (
          <div className="flex flex-col items-center gap-3">
            <button
              type="button"
              onClick={estado === 'grabando' ? parar : empezar}
              aria-label={estado === 'grabando' ? 'Parar la grabación' : 'Grabar'}
              className={`flex h-20 w-20 items-center justify-center rounded-full text-white shadow-md transition-colors ${estado === 'grabando' ? 'bg-[#D32222]' : 'bg-[#0F3D4D]'}`}
            >
              {estado === 'grabando' ? <Square className="h-7 w-7 fill-current" /> : <Mic className="h-8 w-8" />}
            </button>
            {estado === 'grabando' ? (
              <p className="text-[16px] font-semibold tabular-nums text-[#D32222]">● {formatearSegundos(segundos)} <span className="text-[13px] font-normal text-[#5B687B]">de {formatearSegundos(max)}</span></p>
            ) : (
              <p className="text-[14px] text-[#5B687B]">Toca para grabar · hasta {formatearSegundos(max)}</p>
            )}
            {estado === 'grabando' && <p className="text-[13px] text-[#5B687B]">Toca el cuadro cuando termines</p>}
          </div>
        )}
      </div>
      {estado !== 'grabando' && estado !== 'subiendo' && !(estado === 'listo' && v) && (
        <div className="mt-3">
          <button type="button" onClick={() => archivo.current?.click()} className="flex items-center gap-2 text-[14px] font-medium text-[#0F3D4D] underline underline-offset-2">
            <Upload className="h-4 w-4" />{estado === 'sinMicro' ? 'Subir un audio' : '¿Prefieres subir un audio grabado?'}
          </button>
          <input ref={archivo} type="file" accept="audio/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; subirArchivo(f); }} />
        </div>
      )}
      {falla && <p className="mt-2 text-[14px] font-medium text-[#D32222]">{falla}</p>}
    </Bloque>
  );
}
