import { letraDe } from './Campos';
import type { Resumen, ResumenCalificar, ResumenElegir, ResumenOrdenar } from '@/lib/dinamicas/resumen';

// Los resultados de una actividad, del mismo modo en el panel del facilitador (fondo claro) y en la pantalla proyectada (fondo teal oscuro, letras grandes). El color
// nunca va solo: cada muestra lleva su letra dentro del punto, y cada número está escrito.

/** Colores de las muestras: la paleta de Okabe e Ito, pensada para que se distingan también con daltonismo. */
export const COLORES_MUESTRA = ['#0072B2', '#E69F00', '#009E73', '#CC79A7', '#56B4E9', '#D55E00', '#F0E442', '#4A4A4A'];
const TEXTO_SOBRE = (i: number) => (i === 1 || i === 4 || i === 6 ? '#10222B' : '#FFFFFF');

interface Estilo { oscuro: boolean; grande: boolean }
const tx = (e: Estilo) => ({
  base: e.oscuro ? 'text-white' : 'text-foreground',
  suave: e.oscuro ? 'text-[#8FB6C0]' : 'text-muted-foreground',
  pista: e.oscuro ? 'bg-white/15' : 'bg-muted',
  barra: e.oscuro ? 'bg-[#3FA9C4]' : 'bg-[#0F3D4D]',
  lider: e.oscuro ? 'bg-[#F4C025]' : 'bg-[#F4C025]',
  linea: e.oscuro ? 'border-white/15' : 'border-border',
  letra: e.grande ? 'text-[22px]' : 'text-[14px]',
  letraChica: e.grande ? 'text-[16px]' : 'text-[12px]',
  grosor: e.grande ? 'h-4' : 'h-2.5',
});

function Elegir({ r, e }: { r: ResumenElegir; e: Estilo }) {
  const t = tx(e);
  const maximo = Math.max(0, ...r.opciones.map((o) => o.votos));
  return (
    <ul className={e.grande ? 'space-y-5' : 'space-y-3'}>
      {r.opciones.map((o) => {
        const lidera = maximo > 0 && o.votos === maximo;
        return (
          <li key={o.id}>
            <div className="mb-1 flex items-baseline justify-between gap-4">
              <span className={`${t.letra} ${lidera ? 'font-bold' : 'font-medium'} ${t.base}`}>{o.label}</span>
              <span className={`${t.letra} tabular-nums ${t.base}`}><b>{o.pct}%</b> <span className={t.suave}>({o.votos})</span></span>
            </div>
            <div className={`${t.grosor} w-full overflow-hidden rounded-full ${t.pista}`}>
              <div className={`h-full rounded-full transition-[width] duration-500 ${lidera ? t.lider : t.barra}`} style={{ width: `${o.pct}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Ordenar({ r, e }: { r: ResumenOrdenar; e: Estilo }) {
  const t = tx(e);
  return (
    <ol className={e.grande ? 'space-y-4' : 'space-y-2.5'}>
      {r.opciones.map((o, i) => (
        <li key={o.id} className={`flex items-center gap-4 rounded-xl border px-4 py-3 ${t.linea}`}>
          <span aria-hidden className={`flex shrink-0 items-center justify-center rounded-full font-bold ${e.grande ? 'h-12 w-12 text-[22px]' : 'h-8 w-8 text-[14px]'} ${o.promedio === null ? `${t.pista} ${t.suave}` : i === 0 ? 'bg-[#F4C025] text-[#10222B]' : e.oscuro ? 'bg-white text-[#0F3D4D]' : 'bg-[#0F3D4D] text-white'}`}>
            {o.promedio === null ? '–' : i + 1}
          </span>
          <div className="min-w-0 flex-1">
            <p className={`truncate ${t.letra} font-semibold ${t.base}`}>{o.label}</p>
            <p className={`${t.letraChica} ${t.suave}`}>
              {o.promedio === null ? 'Nadie la ordenó' : <>Lugar promedio <b className={t.base}>{o.promedio}</b>, primer lugar: <b className={t.base}>{o.primeros}</b> ({o.pctPrimero}%)</>}
            </p>
          </div>
          <div className="flex shrink-0 gap-1" aria-label="Cuántas personas la pusieron en cada lugar">
            {o.distribucion.map((n, lugar) => (
              <span key={lugar} className={`flex flex-col items-center rounded-md px-1.5 py-0.5 tabular-nums ${t.pista} ${t.letraChica} ${t.base}`}>
                <span className={`${e.grande ? 'text-[13px]' : 'text-[10px]'} ${t.suave}`}>{lugar + 1}°</span>
                <b>{n}</b>
              </span>
            ))}
          </div>
        </li>
      ))}
    </ol>
  );
}

function Calificar({ r, e }: { r: ResumenCalificar; e: Estilo }) {
  const t = tx(e);
  const varias = r.muestras.length > 1;
  const punto = e.grande ? 'h-9 w-9 text-[16px]' : 'h-6 w-6 text-[11px]';
  const posicion = (p: number) => `${((p - r.min) / (r.max - r.min)) * 100}%`;
  return (
    <div className={e.grande ? 'space-y-7' : 'space-y-5'}>
      {varias && (
        <ul className="flex flex-wrap gap-x-5 gap-y-1.5">
          {r.muestras.map((m, i) => (
            <li key={m.id} className={`flex items-center gap-2 ${t.letraChica} ${t.base}`}>
              <span aria-hidden className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold`} style={{ background: COLORES_MUESTRA[i % 8], color: TEXTO_SOBRE(i % 8) }}>{letraDe(i)}</span>
              {m.label}
            </li>
          ))}
        </ul>
      )}
      {r.muestras[0].atributos.map((atributo, ai) => (
        <div key={atributo.id}>
          <div className="mb-1 flex items-baseline justify-between gap-3">
            <span className={`${t.letra} font-semibold ${t.base}`}>{atributo.label}</span>
            {!varias && <span className={`${t.letra} font-bold tabular-nums ${t.base}`}>{atributo.promedio ?? '–'}</span>}
          </div>
          <div className={`relative ${e.grande ? 'mx-5 my-5' : 'mx-3 my-3'}`}>
            <div className={`h-1.5 w-full rounded-full ${t.pista}`} />
            {r.muestras.map((m, i) => {
              const prom = m.atributos[ai].promedio;
              if (prom === null) return null;
              return (
                <span
                  key={m.id} title={`${m.label}: ${prom} (${m.atributos[ai].n} ${m.atributos[ai].n === 1 ? 'persona' : 'personas'})`}
                  className={`absolute top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full font-bold ring-2 transition-[left] duration-500 ${punto} ${e.oscuro ? 'ring-[#0F3D4D]' : 'ring-white'}`}
                  style={{ left: posicion(prom), background: COLORES_MUESTRA[i % 8], color: TEXTO_SOBRE(i % 8) }}
                >
                  {varias ? letraDe(i) : ''}
                </span>
              );
            })}
          </div>
          <div className={`flex justify-between gap-3 ${t.letraChica} ${t.suave}`}>
            <span>{atributo.izq ?? r.min}</span>
            <span className="text-right">{atributo.der ?? r.max}</span>
          </div>
          {varias && (
            <div className={`mt-1 flex flex-wrap gap-x-4 gap-y-0.5 ${t.letraChica} tabular-nums ${t.suave}`}>
              {r.muestras.map((m, i) => (
                <span key={m.id}><b className={t.base}>{letraDe(i)}</b> {m.atributos[ai].promedio ?? '–'}</span>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/** Los resultados de una actividad. `grande` y `oscuro` son para la pantalla proyectada. */
export function ResultadosActividad({ resumen, grande = false, oscuro = false }: { resumen: Resumen; grande?: boolean; oscuro?: boolean }) {
  const e: Estilo = { grande, oscuro };
  if (resumen.total === 0) return <p className={`${tx(e).letra} ${tx(e).suave}`}>Todavía nadie contesta.</p>;
  if (resumen.tipo === 'elegir') return <Elegir r={resumen} e={e} />;
  if (resumen.tipo === 'ordenar') return <Ordenar r={resumen} e={e} />;
  return <Calificar r={resumen} e={e} />;
}
