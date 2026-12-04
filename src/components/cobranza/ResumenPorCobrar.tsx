import { fmtCurrency } from '@/lib/format';
import { TEAL } from '@/lib/toolColors';
import { TRAMOS_POR_COBRAR, resumenPorCobrar, type Moneda, type ProcesoResumen } from '@/lib/cobranza/resumen';
import { TRAMO_UI, type FiltroLista } from './tramos';

interface Props {
  procesos: ProcesoResumen[];
  hoy: string;
  moneda: Moneda;
  onMoneda: (m: Moneda) => void;
  filtro: FiltroLista;
  onFiltro: (f: FiltroLista) => void;
}

// Lo que falta cobrar partido en tramos, de lo más urgente a lo más lejano; cada tramo es un filtro de la lista de abajo.
export default function ResumenPorCobrar({ procesos, hoy, moneda, onMoneda, filtro, onFiltro }: Props) {
  const r = resumenPorCobrar(procesos, hoy, moneda);
  const otraMoneda: Moneda = moneda === 'MXN' ? 'USD' : 'MXN';
  const otra = resumenPorCobrar(procesos, hoy, otraMoneda);

  return (
    <div className="rounded-xl border border-border bg-card px-5 py-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs text-muted-foreground">Por cobrar</p>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 mt-0.5">
            <span className="text-2xl font-semibold tabular-nums">{fmtCurrency(r.total, moneda)}</span>
            <span className="text-sm text-muted-foreground">{moneda}</span>
            {otra.total > 0 && <span className="text-sm text-muted-foreground tabular-nums">+ {fmtCurrency(otra.total, otraMoneda)}</span>}
          </div>
        </div>
        <div className="inline-flex rounded-lg border border-border p-0.5 text-xs font-medium" role="group" aria-label="Moneda">
          {(['MXN', 'USD'] as Moneda[]).map(m => (
            <button
              key={m}
              type="button"
              aria-pressed={moneda === m}
              onClick={() => onMoneda(m)}
              className={`rounded-md px-2.5 py-1 transition-colors ${moneda === m ? 'text-white' : 'text-muted-foreground hover:text-foreground'}`}
              style={moneda === m ? { backgroundColor: TEAL } : undefined}
            >{m}</button>
          ))}
        </div>
      </div>

      <div className="flex gap-0.5 h-2.5 rounded-full overflow-hidden my-3.5 bg-muted" aria-hidden>
        {TRAMOS_POR_COBRAR.filter(t => r.porTramo[t].monto > 0).map(t => (
          <span key={t} style={{ flex: r.porTramo[t].monto, minWidth: 4, backgroundColor: TRAMO_UI[t].color }} />
        ))}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-2">
        {TRAMOS_POR_COBRAR.map(t => {
          const { monto, cuenta } = r.porTramo[t];
          const activo = filtro === t;
          return (
            <button
              key={t}
              type="button"
              aria-pressed={activo}
              onClick={() => onFiltro(activo ? 'todos' : t)}
              className={`text-left rounded-lg px-3 py-1.5 -mx-1 transition-colors ${activo ? 'bg-muted' : 'hover:bg-muted/50'}`}
            >
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className="inline-block h-2 w-2 rounded-sm" style={{ backgroundColor: TRAMO_UI[t].color }} />{TRAMO_UI[t].texto}
              </span>
              <span className="block text-base font-semibold tabular-nums mt-0.5">{fmtCurrency(monto, moneda)}</span>
              <span className="block text-xs text-muted-foreground">{cuenta} {cuenta === 1 ? 'proceso' : 'procesos'}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
