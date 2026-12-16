import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { textos } from '@/lib/prework/textos';
import { Bloque, type PropsCaptura } from './comun';

/**
 * Paso de ordenar: se toca cada opción en el orden que se quiera (la primera que toca queda en el lugar 1) y abajo se acomoda
 * con las flechas o se quita. Con `cuantas`, solo se eligen las primeras N; si no, se acomodan todas.
 */
export function Ordenar({ paso, valor, onChange, error, idioma }: PropsCaptura<'ordenar'>) {
  const t = textos(idioma);
  const orden = valor && 'orden' in valor ? valor.orden : [];
  const esperadas = paso.config.cuantas ?? paso.config.opciones.length;
  const sinElegir = paso.config.opciones.filter((o) => !orden.includes(o));
  const faltan = esperadas - orden.length;

  const emitir = (nuevo: string[]) => onChange(nuevo.length ? { orden: nuevo } : undefined);
  const mover = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= orden.length) return;
    const nuevo = [...orden];
    [nuevo[i], nuevo[j]] = [nuevo[j], nuevo[i]];
    emitir(nuevo);
  };

  return (
    <Bloque paso={paso} error={error} idioma={idioma}>
      <p className="-mt-1 mb-2 text-[12px] text-[#8B93A1]">
        {paso.config.cuantas ? t.tocaTusPrimeras(paso.config.cuantas) : t.tocaEnOrden}
        {faltan > 0 && orden.length > 0 ? t.faltanN(faltan) : ''}
      </p>

      {orden.length > 0 && (
        <ol className="mb-3 space-y-2">
          {orden.map((o, i) => (
            <li key={o} className="flex items-center gap-2 rounded-xl border-[1.5px] border-[#0F3D4D] bg-white px-3 py-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#F4C025] text-[13px] font-bold text-[#0A303D]">{i + 1}</span>
              <span className="flex-1 text-[15px] text-[#0F3D4D]">{o}</span>
              <button type="button" onClick={() => mover(i, -1)} disabled={i === 0} aria-label={t.subir} className="rounded-lg p-1.5 text-[#0F3D4D] disabled:opacity-25"><ChevronUp className="h-5 w-5" /></button>
              <button type="button" onClick={() => mover(i, 1)} disabled={i === orden.length - 1} aria-label={t.bajar} className="rounded-lg p-1.5 text-[#0F3D4D] disabled:opacity-25"><ChevronDown className="h-5 w-5" /></button>
              <button type="button" onClick={() => emitir(orden.filter((x) => x !== o))} aria-label={t.quitar} className="rounded-lg p-1.5 text-[#8B93A1]"><X className="h-4 w-4" /></button>
            </li>
          ))}
        </ol>
      )}

      {sinElegir.length > 0 && faltan > 0 && (
        <div className="space-y-2">
          {sinElegir.map((o) => (
            <button
              key={o}
              type="button"
              onClick={() => emitir([...orden, o])}
              className="flex w-full items-center justify-between rounded-xl border-[1.5px] border-[#D5DFE3] bg-white px-4 py-3.5 text-left text-[15px] text-[#0F3D4D] transition-colors hover:border-[#0F3D4D]"
            >
              <span>{o}</span>
              <span className="text-[12px] text-[#8B93A1]">{t.ordinal(orden.length + 1)}</span>
            </button>
          ))}
        </div>
      )}
      {faltan <= 0 && orden.length > 0 && <p className="text-[13px] font-medium text-[#257E55]">{t.ordenListo}</p>}
    </Bloque>
  );
}
