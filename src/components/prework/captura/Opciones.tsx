import { useState } from 'react';
import { Check } from 'lucide-react';
import { textos } from '@/lib/prework/textos';
import { CAMPO } from '../portal/comun';
import { Bloque, type PropsCaptura } from './comun';

/** Paso de opciones: botones grandes; una sola o varias (con tope), y «Otro» con su cuadro si se permite. */
export function Opciones({ paso, valor, onChange, error, idioma }: PropsCaptura<'opciones'>) {
  const t = textos(idioma);
  const v = valor && 'elegidas' in valor ? valor : { elegidas: [] as string[], otro: undefined as string | undefined };
  const [otroActivo, setOtroActivo] = useState(!!v.otro);
  const { varias, otro: permiteOtro, max } = paso.config;
  const tope = varias ? max ?? paso.config.opciones.length : 1;
  const marcadas = v.elegidas.length + (otroActivo ? 1 : 0);

  const emitir = (elegidas: string[], otro: string | undefined, activo: boolean) => {
    setOtroActivo(activo);
    if (elegidas.length === 0 && !activo) { onChange(undefined); return; }
    onChange({ elegidas, ...(activo && otro ? { otro } : {}) });
  };

  const tocar = (o: string) => {
    const ya = v.elegidas.includes(o);
    if (!varias) { emitir(ya ? [] : [o], undefined, false); return; }
    if (ya) { emitir(v.elegidas.filter((x) => x !== o), v.otro, otroActivo); return; }
    if (marcadas >= tope) return;
    emitir([...v.elegidas, o], v.otro, otroActivo);
  };

  const tocarOtro = () => {
    if (otroActivo) { emitir(v.elegidas, undefined, false); return; }
    if (!varias) { emitir([], v.otro, true); return; }
    if (marcadas >= tope) return;
    emitir(v.elegidas, v.otro, true);
  };

  return (
    <Bloque paso={paso} error={error} idioma={idioma}>
      {varias && <p className="-mt-1 mb-2 text-[12px] text-[#8B93A1]">{max ? t.marcaHasta(max) : t.marcaTodas}</p>}
      <div className="space-y-2">
        {paso.config.opciones.map((o) => {
          const activa = v.elegidas.includes(o);
          const bloqueada = varias && !activa && marcadas >= tope;
          return (
            <button
              key={o}
              type="button"
              aria-pressed={activa}
              disabled={bloqueada}
              onClick={() => tocar(o)}
              className={`flex w-full items-center justify-between rounded-xl border-[1.5px] px-4 py-3.5 text-left text-[15px] transition-colors disabled:opacity-40 ${activa ? 'border-[#0F3D4D] bg-[#0F3D4D] text-white' : 'border-[#D5DFE3] bg-white text-[#0F3D4D]'}`}
            >
              <span>{o}</span>
              {activa && <Check className="h-5 w-5 shrink-0" />}
            </button>
          );
        })}
        {permiteOtro && (
          <button
            type="button"
            aria-pressed={otroActivo}
            disabled={varias && !otroActivo && marcadas >= tope}
            onClick={tocarOtro}
            className={`flex w-full items-center justify-between rounded-xl border-[1.5px] px-4 py-3.5 text-left text-[15px] transition-colors disabled:opacity-40 ${otroActivo ? 'border-[#0F3D4D] bg-[#0F3D4D] text-white' : 'border-dashed border-[#B7C7CC] bg-white text-[#0F3D4D]'}`}
          >
            <span>{t.otro}</span>
            {otroActivo && <Check className="h-5 w-5 shrink-0" />}
          </button>
        )}
      </div>
      {permiteOtro && otroActivo && (
        <input
          autoFocus
          value={v.otro ?? ''}
          onChange={(e) => emitir(v.elegidas, e.target.value || undefined, true)}
          placeholder={t.cual}
          className={`${CAMPO} mt-2`}
        />
      )}
    </Bloque>
  );
}
