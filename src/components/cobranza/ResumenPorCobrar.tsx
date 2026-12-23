import { fmtCurrency } from '@/lib/format';
import { INFO, PELIGRO, TEAL } from '@/lib/toolColors';
import { ANTIGUEDADES, TEXTO_ANTIGUEDAD, TRAMOS_POR_COBRAR, resumenPorCobrar, type Antiguedad, type Moneda, type ProcesoResumen } from '@/lib/cobranza/resumen';
import { PLAZOS, TEXTO_PLAZO, porPlazo, type Plazo } from '@/lib/cobranza/tablero';
import { TRAMO_UI, type FiltroLista } from './tramos';

interface Props {
  procesos: ProcesoResumen[];
  hoy: string;
  moneda: Moneda;
  onMoneda: (m: Moneda) => void;
  filtro: FiltroLista;
  onFiltro: (f: FiltroLista) => void;
  /** Grupo de antigüedad elegido dentro de lo vencido (null = todo lo vencido). */
  antiguedad: Antiguedad | null;
  onAntiguedad: (a: Antiguedad | null) => void;
  /** Plazo elegido de lo que todavía no vence (null = ninguno). */
  plazo: Plazo | null;
  onPlazo: (p: Plazo | null) => void;
}

// De más claro a más fuerte: lo vencido según lleva más tiempo, lo que viene según está más cerca. El texto de cada grupo dice lo mismo que el color.
const OPACIDAD_ANTIGUEDAD: Record<Antiguedad, number> = { a1_30: 0.4, a31_60: 0.6, a61_90: 0.8, a91_mas: 1 };
const OPACIDAD_PLAZO: Record<Plazo, number> = { p0_30: 1, p31_60: 0.75, p61_90: 0.55, p91_mas: 0.4 };

function Grupo({ color, opacidad, texto, monto, cuenta, moneda, activo, onClick }: {
  color: string; opacidad?: number; texto: string; monto: number; cuenta: number; moneda: Moneda; activo: boolean; onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={activo}
      onClick={onClick}
      className={`text-left rounded-lg px-3 py-1.5 -mx-1 transition-colors ${activo ? 'bg-muted ring-1 ring-border' : 'hover:bg-muted/50'}`}
    >
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span className="inline-block h-2 w-2 rounded-sm flex-shrink-0" style={{ backgroundColor: color, opacity: opacidad }} />{texto}
      </span>
      <span className="block text-sm font-semibold tabular-nums mt-0.5">{fmtCurrency(monto, moneda)}</span>
      <span className="block text-xs text-muted-foreground">{cuenta} {cuenta === 1 ? 'factura' : 'facturas'}</span>
    </button>
  );
}

// Lo que falta cobrar en una moneda, por fecha: la barra de tramos, lo vencido por cuánto lleva y lo que viene por cuánto falta.
// El total grande vive en el banner fijo de arriba; aquí va el desglose. Solo salen los grupos que tienen algo, y cada uno aparta la lista de abajo.
export default function ResumenPorCobrar({ procesos, hoy, moneda, onMoneda, filtro, onFiltro, antiguedad, onAntiguedad, plazo, onPlazo }: Props) {
  const r = resumenPorCobrar(procesos, hoy, moneda);
  const plazos = porPlazo(procesos, hoy, moneda);
  const tramos = TRAMOS_POR_COBRAR.filter(t => r.porTramo[t].cuenta > 0);
  const vencidos = ANTIGUEDADES.filter(a => r.atrasadas[a].cuenta > 0);
  const vienen = PLAZOS.filter(p => plazos[p].cuenta > 0);
  const columnas = (n: number) => (n >= 4 ? 'grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 2xl:grid-cols-4' : n === 3 ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2');

  return (
    <div className="rounded-xl border border-border bg-card px-5 py-4 h-full">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold">Lo que falta cobrar, por fecha</p>
          <p className="text-xs text-muted-foreground tabular-nums">
            En {moneda === 'MXN' ? 'pesos' : 'dólares'}: {fmtCurrency(r.total, moneda)} con IVA ({fmtCurrency(r.totalSinIva, moneda)} sin IVA), en {r.cuenta} {r.cuenta === 1 ? 'factura' : 'facturas'}
          </p>
        </div>
        <div className="inline-flex rounded-lg border border-border p-0.5 text-xs font-medium flex-shrink-0" role="group" aria-label="Moneda">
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

      {r.cuenta === 0 ? (
        <p className="text-sm text-muted-foreground py-8 text-center">Nada por cobrar en {moneda === 'MXN' ? 'pesos' : 'dólares'}.</p>
      ) : (
        <>
          <div className="flex gap-0.5 h-2.5 rounded-full overflow-hidden my-3.5 bg-muted" aria-hidden>
            {tramos.map(t => <span key={t} style={{ flex: r.porTramo[t].monto, minWidth: 4, backgroundColor: TRAMO_UI[t].color }} />)}
          </div>

          <div className={`grid ${columnas(tramos.length)} gap-y-2`}>
            {tramos.map(t => (
              <Grupo
                key={t} color={TRAMO_UI[t].color} texto={TRAMO_UI[t].texto === 'Atrasado' ? 'Vencido' : TRAMO_UI[t].texto}
                monto={r.porTramo[t].monto} cuenta={r.porTramo[t].cuenta} moneda={moneda}
                activo={filtro === t && !antiguedad && !plazo}
                onClick={() => { onAntiguedad(null); onPlazo(null); onFiltro(filtro === t && !antiguedad && !plazo ? 'todos' : t); }}
              />
            ))}
          </div>

          {vencidos.length > 0 && (
            <div className="mt-3 pt-3 border-t border-border">
              <p className="text-xs text-muted-foreground mb-1.5">Lo vencido, por cuánto lleva vencido</p>
              <div className={`grid ${columnas(vencidos.length)} gap-y-1.5`}>
                {vencidos.map(a => {
                  const activo = filtro === 'atrasado' && antiguedad === a;
                  return (
                    <Grupo
                      key={a} color={PELIGRO} opacidad={OPACIDAD_ANTIGUEDAD[a]} texto={TEXTO_ANTIGUEDAD[a]}
                      monto={r.atrasadas[a].monto} cuenta={r.atrasadas[a].cuenta} moneda={moneda} activo={activo}
                      onClick={() => { onPlazo(null); if (activo) { onAntiguedad(null); return; } onFiltro('atrasado'); onAntiguedad(a); }}
                    />
                  );
                })}
              </div>
            </div>
          )}

          {vienen.length > 0 && (
            <div className="mt-3 pt-3 border-t border-border">
              <p className="text-xs text-muted-foreground mb-1.5">Lo que viene, por cuándo vence</p>
              <div className={`grid ${columnas(vienen.length)} gap-y-1.5`}>
                {vienen.map(p => {
                  const activo = plazo === p;
                  return (
                    <Grupo
                      key={p} color={INFO} opacidad={OPACIDAD_PLAZO[p]} texto={TEXTO_PLAZO[p]}
                      monto={plazos[p].monto} cuenta={plazos[p].cuenta} moneda={moneda} activo={activo}
                      onClick={() => { onAntiguedad(null); if (activo) { onPlazo(null); return; } onFiltro('todos'); onPlazo(p); }}
                    />
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
