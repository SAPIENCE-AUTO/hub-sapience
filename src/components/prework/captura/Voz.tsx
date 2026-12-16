import { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, MicOff, RotateCcw, Square, Upload } from 'lucide-react';
import { uploadFile } from 'zite-file-upload-sdk';
import { AVISO_SIN_VOZ, BARRAS_DEL_MEDIDOR, barrasDeNivel, elegirMimeAudio, formatearSegundos, hayVoz, nivelDeMuestras } from '@/lib/prework/portal';
import { BOTON_PRIMARIO } from '../portal/comun';
import { Bloque, type PropsCaptura } from './comun';

type Estado = 'inicio' | 'grabando' | 'sinVoz' | 'subiendo' | 'listo' | 'sinMicro';

/**
 * Paso de nota de voz: un botón redondo graba con el micrófono del celular (MediaRecorder: webm en Chrome y Android, mp4 en
 * iPhone), con cronómetro y tope de segundos; al parar se sube a la carpeta privada de la persona y se guarda
 * { audio: { ruta, nombre, segundos } }. El permiso del micrófono se pide hasta que toca «Grabar». Si el navegador no da
 * micrófono, puede subir un audio grabado con otra app.
 *
 * Mientras graba, un medidor escucha el micrófono (AudioContext + AnalyserNode, abierto dentro del clic de «Grabar» porque
 * iPhone solo lo deja en un gesto de la persona) y se queda con el nivel más alto de la grabación. Al parar, si no se escuchó
 * nada (hayVoz en portal.ts), la nota NO se sube: la persona ve el aviso y elige «Grabar de nuevo» o «Mandarla así». Si el
 * navegador no da el medidor o falla a medias, se graba igual y no se revisa nada. Los audios subidos desde archivo tampoco
 * pasan por el medidor. En la primera prueba real una nota sin sonido se aceptó sin avisar y el transcriptor inventó texto.
 */
export function Voz({ paso, valor, onChange, error, token }: PropsCaptura<'voz'>) {
  const v = valor && 'audio' in valor ? valor : undefined;
  const [estado, setEstado] = useState<Estado>(v ? 'listo' : 'inicio');
  const [segundos, setSegundos] = useState(v?.audio.segundos ?? 0);
  const [urlLocal, setUrlLocal] = useState<string | undefined>();
  const [falla, setFalla] = useState('');
  /** Barritas encendidas del medidor; null mientras el medidor no haya leído el micrófono de verdad (entonces no se dibuja). */
  const [barras, setBarras] = useState<number | null>(null);
  const grabadora = useRef<MediaRecorder | null>(null);
  const trozos = useRef<Blob[]>([]);
  const inicio = useRef(0);
  const reloj = useRef<number | undefined>(undefined);
  const archivo = useRef<HTMLInputElement>(null);
  const contexto = useRef<AudioContext | null>(null);
  const analizador = useRef<AnalyserNode | null>(null);
  /** El nivel más alto de todas las ventanas leídas y cuántas ventanas se leyeron con el audio corriendo de verdad. */
  const nivelMaximo = useRef(0);
  const ventanas = useRef(0);
  /** La grabación que salió muda, guardada por si la persona decide mandarla así. */
  const pendiente = useRef<{ blob: Blob; nombre: string; duracion: number } | null>(null);
  const max = paso.config.maxSegundos;

  const cerrarMedidor = () => {
    analizador.current = null;
    const ctx = contexto.current;
    contexto.current = null;
    if (ctx) void ctx.close().catch(() => { /* ya estaba cerrado */ });
  };

  useEffect(() => () => {
    window.clearInterval(reloj.current);
    if (grabadora.current?.state === 'recording') grabadora.current.stop();
    cerrarMedidor();
  }, []);

  /** Abre el medidor sobre el micrófono. Todo en try/catch: si el navegador no lo da, se graba igual y no se revisa nada. */
  const abrirMedidor = (stream: MediaStream) => {
    nivelMaximo.current = 0;
    ventanas.current = 0;
    setBarras(null);
    try {
      const Contexto = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Contexto) return;
      const ctx = new Contexto();
      if (ctx.state === 'suspended') void ctx.resume().catch(() => { /* se queda suspendido: no se lee ninguna ventana y no se revisa */ });
      const a = ctx.createAnalyser();
      a.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(a);
      contexto.current = ctx;
      analizador.current = a;
    } catch {
      cerrarMedidor();
    }
  };

  /** Una ventana del micrófono: el nivel de ahora para las barritas y el máximo de la grabación para la revisión. */
  const leerNivel = () => {
    const a = analizador.current;
    if (!a || contexto.current?.state !== 'running') return;
    try {
      const muestras = new Uint8Array(a.fftSize);
      a.getByteTimeDomainData(muestras);
      const nivel = nivelDeMuestras(muestras);
      ventanas.current++;
      if (nivel > nivelMaximo.current) nivelMaximo.current = nivel;
      setBarras(barrasDeNivel(nivel));
    } catch {
      // Falló a medias: se sigue grabando, se apaga el medidor y no se revisa (con ventanas a medias se avisaría de más).
      ventanas.current = 0;
      cerrarMedidor();
      setBarras(null);
    }
  };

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
    pendiente.current = null;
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
    // Sigue dentro del clic de «Grabar» (iPhone solo deja abrir el audio en un gesto de la persona).
    abrirMedidor(stream);
    trozos.current = [];
    rec.ondataavailable = (e) => { if (e.data.size > 0) trozos.current.push(e.data); };
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      window.clearInterval(reloj.current);
      const revisada = ventanas.current > 0;
      const maximo = nivelMaximo.current;
      cerrarMedidor();
      setBarras(null);
      const duracion = Math.min(max, Math.round((Date.now() - inicio.current) / 1000));
      const blob = new Blob(trozos.current, { type: rec.mimeType || mime || 'audio/webm' });
      if (blob.size === 0) { setEstado('inicio'); setFalla('No se grabó nada. Inténtalo de nuevo.'); return; }
      const nombre = `nota-de-voz.${extension}`;
      if (revisada && !hayVoz(maximo)) {
        // Salió muda: no se sube todavía. La persona decide si la repite o la manda así.
        pendiente.current = { blob, nombre, duracion };
        setEstado('sinVoz');
        return;
      }
      void subir(blob, nombre, duracion);
    };
    grabadora.current = rec;
    inicio.current = Date.now();
    setSegundos(0);
    setEstado('grabando');
    rec.start(250);
    reloj.current = window.setInterval(() => {
      const s = Math.floor((Date.now() - inicio.current) / 1000);
      setSegundos(s);
      leerNivel();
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

  /** «Mandarla así»: la grabación que salió muda se sube como cualquier otra, por si el medidor se equivocó. */
  const mandarAsi = () => {
    const p = pendiente.current;
    pendiente.current = null;
    if (p) void subir(p.blob, p.nombre, p.duracion);
    else setEstado('inicio');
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
        ) : estado === 'sinVoz' ? (
          <div className="space-y-3">
            <p role="alert" className="flex items-start gap-2 text-[14px] font-semibold text-[#D32222]">
              <MicOff className="mt-0.5 h-4 w-4 shrink-0" />{AVISO_SIN_VOZ}
            </p>
            <button type="button" onClick={empezar} className={BOTON_PRIMARIO}>
              <Mic className="h-5 w-5" />Grabar de nuevo
            </button>
            <button type="button" onClick={mandarAsi} className="mx-auto block text-[14px] font-medium text-[#5B687B] underline underline-offset-2">
              Mandarla así
            </button>
          </div>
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
            {estado === 'grabando' && barras !== null && <Medidor barras={barras} />}
            {estado === 'grabando' && <p className="text-[13px] text-[#5B687B]">Toca el cuadro cuando termines</p>}
          </div>
        )}
      </div>
      {estado !== 'grabando' && estado !== 'subiendo' && estado !== 'sinVoz' && !(estado === 'listo' && v) && (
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

/** Cinco barritas que se encienden con el nivel del micrófono, para que la persona vea que sí se le escucha mientras habla. */
function Medidor({ barras }: { barras: number }) {
  return (
    <div className="flex h-6 items-end gap-1" role="img" aria-label="Nivel del micrófono">
      {Array.from({ length: BARRAS_DEL_MEDIDOR }, (_, i) => (
        <span key={i} className={`w-1.5 rounded-sm transition-colors ${i < barras ? 'bg-[#0F3D4D]' : 'bg-[#D5DFE3]'}`} style={{ height: 8 + i * 4 }} />
      ))}
    </div>
  );
}
