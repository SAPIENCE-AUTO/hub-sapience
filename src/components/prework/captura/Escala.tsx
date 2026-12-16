import { textos } from '@/lib/prework/textos';
import { CAMPO } from '../portal/comun';
import { Bloque, type PropsCaptura } from './comun';

/** Paso de escala: botones del 1 al máximo, con las etiquetas de los extremos y, si se pide, un «¿Por qué?» opcional. */
export function Escala({ paso, valor, onChange, error, idioma }: PropsCaptura<'escala'>) {
  const t = textos(idioma);
  const v = valor && 'valor' in valor ? valor : undefined;
  const numeros = Array.from({ length: paso.config.max }, (_, i) => i + 1);
  const elegir = (n: number) => onChange({ valor: n, ...(v?.porQue ? { porQue: v.porQue } : {}) });
  return (
    <Bloque paso={paso} error={error} idioma={idioma}>
      <div className={`grid gap-1.5 ${paso.config.max > 7 ? 'grid-cols-5' : 'grid-cols-7'}`} role="radiogroup">
        {numeros.map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={v?.valor === n}
            onClick={() => elegir(n)}
            className={`h-12 rounded-xl border-[1.5px] text-[16px] font-bold transition-colors ${v?.valor === n ? 'border-[#0F3D4D] bg-[#0F3D4D] text-white' : 'border-[#D5DFE3] bg-white text-[#0F3D4D]'}`}
          >
            {n}
          </button>
        ))}
      </div>
      {(paso.config.etiquetaMin || paso.config.etiquetaMax) && (
        <div className="mt-1.5 flex justify-between text-[12px] text-[#8B93A1]">
          <span>{paso.config.etiquetaMin ?? ''}</span>
          <span>{paso.config.etiquetaMax ?? ''}</span>
        </div>
      )}
      {paso.config.porQue && v && (
        <textarea
          value={v.porQue ?? ''}
          onChange={(e) => onChange({ valor: v.valor, ...(e.target.value ? { porQue: e.target.value } : {}) })}
          placeholder={t.porQueSiQuieres}
          rows={2}
          className={`${CAMPO} mt-3`}
        />
      )}
    </Bloque>
  );
}
