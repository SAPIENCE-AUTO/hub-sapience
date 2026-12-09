import { fmtCurrency } from '@/lib/format';
import { PELIGRO, TEAL } from '@/lib/toolColors';
import { ANTIGUEDADES, TEXTO_ANTIGUEDAD, TRAMOS_POR_COBRAR, resumenPorCobrar, type Antiguedad, type Moneda, type ProcesoResumen } from '@/lib/cobranza/resumen';
import { TRAMO_UI, type FiltroLista } from './tramos';

interface Props {
  procesos: ProcesoResumen[];
  hoy: string;
  moneda: Moneda;
  onMoneda: (m: Moneda) => void;
  filtro: FiltroLista;
  onFiltro: (f: FiltroLista) => void;
  /** Grupo de antigüedad elegido dentro de lo atrasado (null = todo lo atrasado). */
  antiguedad: Antiguedad | null;
  onAntiguedad: (a: Antiguedad | null) => void;
}

// De más claro a más fuerte según lleva más vencido; el texto de cada grupo dice lo mismo, así que el color no es lo único que informa.
const OPACIDAD_ANTIGUEDAD: Record<Antiguedad, number> = { a1_30: 0.4, a31_60: 0.6, a61_90: 0.8, a91_mas: 1 };

// Lo que falta cobrar (con IVA, y debajo sin IVA) partido en tramos, de lo más urgente a lo más lejano; cada tramo es un filtro de la lista de abajo.
// Lo atrasado se parte además por cuánto lleva vencido: un recordatorio y una llamada del socio son trabajos distintos.
export default function ResumenPorCobrar({ procesos, hoy, moneda, onMoneda, filtro, onFiltro, antiguedad, onAntiguedad }: Props) {
  const r = resumenPorCobrar(procesos, hoy, moneda);
  const otraMoneda: Moneda = moneda === 'MXN' ? 'USD' : 'MXN';
  const otra = resumenPorCobrar(procesos, hoy, otraMoneda);
  const hayAtrasadas = r.porTramo.atrasado.cuenta > 0;

  return (
    <div className="rounded-xl border border-border bg-card px-5 py-4 h-full">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs text-muted-foreground">Por cobrar, con IVA</p>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 mt-0.5">
            <span className="text-2xl font-semibold tabular-nums">{fmtCurrency(r.total, moneda)}</span>
            <span className="text-sm text-muted-foreground">{moneda}</span>
            {otra.total > 0 && <span className="text-sm text-muted-foreground tabular-nums">+ {fmtCurrency(otra.total, otraMoneda)}</span>}
          </div>
          <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">Sin IVA: {fmtCurrency(r.totalSinIva, moneda)}</p>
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

      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 2xl:grid-cols-4 gap-y-2">
        {TRAMOS_POR_COBRAR.map(t => {
          const { monto, cuenta } = r.porTramo[t];
          const activo = filtro === t;
          return (
            <button
              key={t}
              type="button"
              aria-pressed={activo}
              // Con un grupo de antigüedad elegido, tocar «Atrasado» primero lo quita (vuelve a todo lo atrasado); otro toque apaga el filtro.
              onClick={() => (t === 'atrasado' && activo && antiguedad ? onAntiguedad(null) : onFiltro(activo ? 'todos' : t))}
              className={`text-left rounded-lg px-3 py-1.5 -mx-1 transition-colors ${activo ? 'bg-muted' : 'hover:bg-muted/50'}`}
            >
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className="inline-block h-2 w-2 rounded-sm" style={{ backgroundColor: TRAMO_UI[t].color }} />{TRAMO_UI[t].texto}
              </span>
              <span className="block text-base font-semibold tabular-nums mt-0.5">{fmtCurrency(monto, moneda)}</span>
              <span className="block text-xs text-muted-foreground">{cuenta} {cuenta === 1 ? 'factura' : 'facturas'}</span>
            </button>
          );
        })}
      </div>

      {hayAtrasadas && (
        <div className="mt-3 pt-3 border-t border-border">
          <p className="text-xs text-muted-foreground mb-1.5">Lo atrasado, por cuánto lleva vencido</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 2xl:grid-cols-4 gap-y-1.5">
            {ANTIGUEDADES.map(a => {
              const { monto, cuenta } = r.atrasadas[a];
              const activo = filtro === 'atrasado' && antiguedad === a;
              return (
                <button
                  key={a}
                  type="button"
                  aria-pressed={activo}
                  disabled={cuenta === 0}
                  onClick={() => {
                    if (activo) { onAntiguedad(null); return; }
                    onFiltro('atrasado');
                    onAntiguedad(a);
                  }}
                  className={`text-left rounded-lg px-3 py-1.5 -mx-1 transition-colors disabled:opacity-40 disabled:cursor-default ${activo ? 'bg-muted' : 'hover:bg-muted/50 disabled:hover:bg-transparent'}`}
                >
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="inline-block h-2 w-2 rounded-sm" style={{ backgroundColor: PELIGRO, opacity: OPACIDAD_ANTIGUEDAD[a] }} />{TEXTO_ANTIGUEDAD[a]}
                  </span>
                  <span className="block text-sm font-semibold tabular-nums mt-0.5">{fmtCurrency(monto, moneda)}</span>
                  <span className="block text-xs text-muted-foreground">{cuenta} {cuenta === 1 ? 'factura' : 'facturas'}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
