import { useRef, useState, type DragEvent } from 'react';
import { Camera, Image as ImagenIcono, Loader2, X } from 'lucide-react';
import { uploadFile } from 'zite-file-upload-sdk';
import { AVISO_FOTO_OSCURA, fotosPorRevisar, fotosQueFaltan } from '@/lib/prework/portal';
import type { Archivo } from '@/lib/prework/tipos';
import { BOTON_SUAVE, CAMPO } from '../portal/comun';
import { Bloque, type PropsCaptura } from './comun';

/**
 * Paso de foto: «Tomar foto» abre la cámara del celular, «Elegir de la galería» el carrete; en computadora también se puede
 * arrastrar y soltar. Cada foto se sube al momento a la carpeta privada de la persona (uploadFile con preworkToken: fileUrl
 * es la RUTA en el bucket, no una liga, por eso la vista previa usa la copia local) y se guarda { ruta, nombre }.
 *
 * Si el servidor midió que la foto salió casi negra (uploadFile devuelve aviso: 'oscura'), se guarda con ese aviso y debajo
 * de la cuadrícula sale un aviso por foto: «Tomar otra» la quita de la respuesta y abre la cámara; «Dejarla así» solo esconde
 * el aviso y la foto conserva su `aviso` para que el equipo lo vea. Subir otra foto normal no borra el aviso de la anterior.
 * En la primera prueba real una foto casi negra se aceptó sin avisar y la IA inventó un análisis.
 */
export function Foto({ paso, valor, onChange, error, token }: PropsCaptura<'foto'>) {
  const v = valor && 'fotos' in valor ? valor : { fotos: [] as Archivo[], texto: undefined as string | undefined };
  const [subiendo, setSubiendo] = useState<{ n: number; de: number } | null>(null);
  const [falla, setFalla] = useState('');
  const [vistas, setVistas] = useState<Record<string, string>>({});
  const [encima, setEncima] = useState(false);
  /** Rutas de las fotos oscuras que la persona decidió dejar así: su aviso ya no se muestra. */
  const [dejadas, setDejadas] = useState<string[]>([]);
  const camara = useRef<HTMLInputElement>(null);
  const galeria = useRef<HTMLInputElement>(null);
  const faltan = fotosQueFaltan(paso.config.max, v.fotos.length);
  const porRevisar = fotosPorRevisar(v.fotos, dejadas);

  const subir = async (archivos: File[]) => {
    const lote = archivos.filter((a) => a.type.startsWith('image/')).slice(0, faltan);
    if (lote.length === 0) { if (archivos.length) setFalla('Elige una foto (una imagen).'); return; }
    setFalla('');
    const nuevas: Archivo[] = [];
    for (let i = 0; i < lote.length; i++) {
      setSubiendo({ n: i + 1, de: lote.length });
      try {
        const { fileUrl, aviso } = await uploadFile({ data: lote[i], filename: lote[i].name, preworkToken: token });
        setVistas((x) => ({ ...x, [fileUrl]: URL.createObjectURL(lote[i]) }));
        nuevas.push({ ruta: fileUrl, nombre: lote[i].name, ...(aviso === 'oscura' ? { aviso } : {}) });
      } catch (e) {
        setFalla((e as Error).message?.startsWith('Falló la subida') || !(e as Error).message ? 'No se pudo subir la foto, inténtalo de nuevo.' : (e as Error).message);
        break;
      }
    }
    setSubiendo(null);
    if (nuevas.length) onChange({ fotos: [...v.fotos, ...nuevas], texto: v.texto });
  };

  const soltar = (e: DragEvent) => {
    e.preventDefault();
    setEncima(false);
    if (subiendo || faltan === 0) return;
    void subir(Array.from(e.dataTransfer.files));
  };

  const quitar = (ruta: string) => onChange({ fotos: v.fotos.filter((f) => f.ruta !== ruta), texto: v.texto });

  /** «Tomar otra»: la foto oscura sale de la respuesta y se abre la cámara, igual que «Tomar foto». */
  const tomarOtra = (ruta: string) => {
    quitar(ruta);
    camara.current?.click();
  };

  /** «Dejarla así»: se esconde el aviso; la foto se queda con su `aviso: 'oscura'`. */
  const dejarla = (ruta: string) => setDejadas((d) => [...d, ruta]);

  return (
    <Bloque paso={paso} error={error}>
      {v.fotos.length > 0 && (
        <div className="mb-3 grid grid-cols-3 gap-2">
          {v.fotos.map((f) => (
            <div key={f.ruta} className="relative aspect-square overflow-hidden rounded-xl border border-[#D5DFE3] bg-[#E4EAEE]">
              {vistas[f.ruta]
                ? <img src={vistas[f.ruta]} alt="" className="h-full w-full object-cover" />
                : <div className="flex h-full items-center justify-center px-2 text-center text-[12px] text-[#5B687B]">Foto subida</div>}
              <button type="button" onClick={() => quitar(f.ruta)} aria-label="Quitar foto" className="absolute right-1 top-1 rounded-full bg-black/60 p-1.5 text-white">
                <X className="h-3.5 w-3.5" />
              </button>
              {f.aviso === 'oscura' && (
                <span className="absolute inset-x-0 bottom-0 bg-black/60 py-0.5 text-center text-[11px] font-semibold text-white">Muy oscura</span>
              )}
            </div>
          ))}
        </div>
      )}

      {porRevisar.map((f) => (
        <div key={f.ruta} role="alert" className="mb-3 rounded-xl border border-amber-300 bg-amber-50 p-3">
          <div className="flex items-start gap-3">
            {vistas[f.ruta] && <img src={vistas[f.ruta]} alt="" className="h-12 w-12 shrink-0 rounded-lg border border-amber-300 object-cover" />}
            <p className="text-[14px] font-medium leading-snug text-amber-800">{AVISO_FOTO_OSCURA}</p>
          </div>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => tomarOtra(f.ruta)}
              disabled={!!subiendo}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#0F3D4D] px-4 py-2.5 text-[14px] font-semibold text-white transition-colors hover:enabled:bg-[#0A303D] disabled:opacity-50"
            >
              <Camera className="h-4 w-4" />Tomar otra
            </button>
            <button
              type="button"
              onClick={() => dejarla(f.ruta)}
              className="flex flex-1 items-center justify-center rounded-xl border-[1.5px] border-[#0F3D4D] bg-white px-4 py-2.5 text-[14px] font-semibold text-[#0F3D4D] transition-colors hover:bg-[#F2F7F8]"
            >
              Dejarla así
            </button>
          </div>
        </div>
      ))}

      {faltan > 0 && (
        <div
          onDragOver={(e) => { if (Array.from(e.dataTransfer.types).includes('Files')) { e.preventDefault(); setEncima(true); } }}
          onDragLeave={() => setEncima(false)}
          onDrop={soltar}
          className={`rounded-2xl p-1 ${encima ? 'bg-[#F4C025]/30' : ''}`}
        >
          {subiendo ? (
            <div className={BOTON_SUAVE}><Loader2 className="h-5 w-5 animate-spin" />Subiendo {subiendo.de > 1 ? `${subiendo.n} de ${subiendo.de}` : 'la foto'}…</div>
          ) : (
            <div className="space-y-2">
              <button type="button" onClick={() => camara.current?.click()} className={BOTON_SUAVE}>
                <Camera className="h-5 w-5" />{v.fotos.length ? 'Tomar otra foto' : 'Tomar foto'}
              </button>
              <button type="button" onClick={() => galeria.current?.click()} className="flex w-full items-center justify-center gap-2 py-1 text-[14px] font-medium text-[#0F3D4D]">
                <ImagenIcono className="h-4 w-4" />{encima ? 'Suelta la foto aquí' : 'Elegir de la galería'}
              </button>
            </div>
          )}
        </div>
      )}
      {/* Las entradas van fuera del bloque de arriba para que «Tomar otra» abra la cámara aunque ya se hubiera llegado al tope de fotos. */}
      <input ref={camara} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { const a = Array.from(e.target.files ?? []); e.target.value = ''; void subir(a); }} />
      <input ref={galeria} type="file" accept="image/*" multiple={faltan > 1} className="hidden" onChange={(e) => { const a = Array.from(e.target.files ?? []); e.target.value = ''; void subir(a); }} />
      {paso.config.max > 1 && <p className="mt-1 text-[12px] text-[#8B93A1]">{v.fotos.length} de {paso.config.max} fotos</p>}
      {falla && <p className="mt-2 text-[14px] font-medium text-[#D32222]">{falla}</p>}

      {paso.config.texto !== 'no' && (
        <div className="mt-4">
          <textarea
            value={v.texto ?? ''}
            onChange={(e) => onChange({ fotos: v.fotos, texto: e.target.value })}
            placeholder={paso.config.pistaTexto || 'Cuéntanos algo de la foto'}
            rows={2}
            className={CAMPO}
          />
          <p className="mt-1 text-[12px] text-[#8B93A1]">{paso.config.texto === 'obligatorio' ? 'Escribe una línea (es obligatoria)' : 'Si quieres, escribe una línea'}</p>
        </div>
      )}
    </Bloque>
  );
}
