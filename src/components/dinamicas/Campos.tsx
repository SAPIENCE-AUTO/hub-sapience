import { Check, Star } from 'lucide-react';
import type { ConfigCalificar, ConfigElegir, ConfigOrdenar, ValorCalificar } from '@/lib/dinamicas/tipos';

// Lo que toca cada persona en su celular, sobre el fondo teal oscuro de las pantallas de participantes (mismo look que Swipe y Ejes). Grandes, para el dedo.
const ACENTO = '#3FA9C4';
const SIN_TOCAR = '#6E8388';
export const letraDe = (i: number) => String.fromCharCode(65 + i);

/** Elegir: una opción, o varias (con tope si lo hay). Marcada = fondo blanco y palomeo, no solo color. */
export function CampoElegir({ config, valor, onChange }: { config: ConfigElegir; valor: string[]; onChange: (v: string[]) => void }) {
  const alternar = (id: string) => {
    if (!config.multiple) return onChange([id]);
    if (valor.includes(id)) return onChange(valor.filter((x) => x !== id));
    if (!config.max || valor.length < config.max) onChange([...valor, id]);
  };
  const lleno = config.multiple && !!config.max && valor.length >= config.max;
  return (
    <div className="space-y-2.5">
      {config.multiple && <p className="text-[13px] text-[#8FB6C0]">{config.max ? `Marca hasta ${config.max} (${valor.length} de ${config.max})` : 'Puedes marcar varias'}</p>}
      {config.opciones.map((o) => {
        const activa = valor.includes(o.id);
        return (
          <button
            key={o.id} type="button" onClick={() => alternar(o.id)} aria-pressed={activa} disabled={lleno && !activa}
            className={`flex min-h-[56px] w-full items-center gap-3 rounded-xl border-2 px-4 py-3 text-left text-[16px] font-semibold transition-colors disabled:opacity-40 ${activa ? 'border-white bg-white text-[#0F3D4D]' : 'border-white/20 bg-white/5 text-white'}`}
          >
            <span className={`flex h-6 w-6 shrink-0 items-center justify-center border-2 ${config.multiple ? 'rounded-md' : 'rounded-full'} ${activa ? 'border-[#0F3D4D] bg-[#0F3D4D] text-white' : 'border-white/40'}`}>
              {activa && <Check className="h-4 w-4" strokeWidth={3} />}
            </span>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Ordenar: se toca en orden, empezando por la favorita; el número de cada una dice su lugar. Tocar una ya puesta la quita (y las de después suben). */
export function CampoOrdenar({ config, valor, onChange }: { config: ConfigOrdenar; valor: string[]; onChange: (v: string[]) => void }) {
  const k = config.top ?? config.opciones.length;
  const tocar = (id: string) => {
    if (valor.includes(id)) return onChange(valor.filter((x) => x !== id));
    if (valor.length < k) onChange([...valor, id]);
  };
  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13px] text-[#8FB6C0]">
          {k === config.opciones.length ? 'Toca en orden, empezando por la que más' : `Toca tus ${k} primeras, empezando por la que más`}
          {' '}({valor.length} de {k})
        </p>
        {valor.length > 0 && <button type="button" onClick={() => onChange([])} className="shrink-0 text-[13px] font-semibold text-[#6FC2DA] underline underline-offset-2">Borrar orden</button>}
      </div>
      {config.opciones.map((o) => {
        const lugar = valor.indexOf(o.id) + 1;
        const lleno = valor.length >= k && lugar === 0;
        return (
          <button
            key={o.id} type="button" onClick={() => tocar(o.id)} aria-pressed={lugar > 0} disabled={lleno}
            className={`flex min-h-[56px] w-full items-center gap-3 rounded-xl border-2 px-4 py-3 text-left text-[16px] font-semibold transition-colors disabled:opacity-40 ${lugar > 0 ? 'border-white bg-white text-[#0F3D4D]' : 'border-white/20 bg-white/5 text-white'}`}
          >
            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-[15px] font-bold ${lugar > 0 ? 'border-[#0F3D4D] bg-[#0F3D4D] text-white' : 'border-white/30 text-transparent'}`}>
              {lugar > 0 ? lugar : ''}
            </span>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Cuántas casillas de la calificación faltan por tocar (el botón de enviar espera a que no falte ninguna). */
export function faltanPorCalificar(config: ConfigCalificar, valor: ValorCalificar): number {
  let faltan = 0;
  for (const m of config.muestras) for (const a of config.atributos) if (typeof valor[m.id]?.[a.id] !== 'number') faltan++;
  return faltan;
}

/**
 * Calificar: cada muestra con sus atributos, en deslizador (con el texto de cada extremo) o en estrellas. Un deslizador sin tocar se ve apagado y no cuenta: para
 * que cuente hay que tocarlo, aunque sea para dejarlo donde estaba (así nadie manda un 5 que no puso).
 */
export function CampoCalificar({ config, valor, onPoner }: { config: ConfigCalificar; valor: ValorCalificar; onPoner: (muestra: string, atributo: string, n: number) => void }) {
  const medio = Math.round((config.min + config.max) / 2);
  const poner = onPoner;
  return (
    <div className="space-y-5">
      {config.muestras.map((m, i) => (
        <section key={m.id} className="rounded-2xl border border-white/15 bg-white/[0.06] p-4">
          <h3 className="mb-3 flex items-center gap-2.5 text-[17px] font-bold">
            {config.muestras.length > 1 && <span aria-hidden className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-[14px] font-bold text-[#0F3D4D]">{letraDe(i)}</span>}
            {m.label}
          </h3>
          <div className="space-y-5">
            {config.atributos.map((a) => {
              const v = valor[m.id]?.[a.id];
              const tocado = typeof v === 'number';
              return (
                <div key={a.id}>
                  <div className="mb-1 flex items-baseline justify-between gap-3">
                    <span className="text-[15px] font-semibold">{a.label}</span>
                    <span className={`min-w-[2ch] text-right text-[20px] font-bold tabular-nums ${tocado ? 'text-white' : 'text-white/30'}`}>{tocado ? v : '–'}</span>
                  </div>
                  {config.formato === 'estrellas' ? (
                    <div className="flex items-center justify-between gap-1" role="group" aria-label={`${a.label} en ${m.label}`}>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button key={n} type="button" onClick={() => poner(m.id, a.id, n)} aria-label={`${n} de 5`} aria-pressed={tocado && v >= n} className="flex h-12 flex-1 items-center justify-center">
                          <Star className="h-9 w-9" strokeWidth={1.75} fill={tocado && v >= n ? '#F4C025' : 'none'} color={tocado && v >= n ? '#F4C025' : '#8FB6C0'} />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <input
                      type="range" min={config.min} max={config.max} step={1} value={tocado ? v : medio}
                      aria-label={`${a.label} en ${m.label}`}
                      onChange={(e) => poner(m.id, a.id, Number(e.target.value))}
                      onPointerUp={(e) => poner(m.id, a.id, Number((e.currentTarget as HTMLInputElement).value))}
                      onKeyUp={(e) => poner(m.id, a.id, Number((e.currentTarget as HTMLInputElement).value))}
                      className="block h-9 w-full cursor-pointer"
                      style={{ accentColor: tocado ? ACENTO : SIN_TOCAR, opacity: tocado ? 1 : 0.55 }}
                    />
                  )}
                  {(a.izq || a.der || config.formato === 'deslizador') && (
                    <div className="mt-0.5 flex justify-between gap-3 text-[12px] text-[#8FB6C0]">
                      <span>{a.izq ?? (config.formato === 'deslizador' ? config.min : '')}</span>
                      <span className="text-right">{a.der ?? (config.formato === 'deslizador' ? config.max : '')}</span>
                    </div>
                  )}
                  {!tocado && config.formato === 'deslizador' && <p className="mt-1 text-[12px] text-[#6FC2DA]">Toca o mueve el deslizador</p>}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
