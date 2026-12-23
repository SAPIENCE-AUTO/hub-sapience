import { Check, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { fechaDePaso, type PasoVisible } from '@/lib/cobranza/detalle';

// Los pasos de cobro de UNA factura (solo los que aplican a su cliente) con la fecha en que se completó cada uno, y el «siguiente paso» con su botón.
// En pantalla ancha van en una fila; en el celular, uno debajo de otro. Lo hecho lleva palomita y fecha, lo que sigue dice «Sigue»: no depende solo del color.

function Circulo({ estado, numero, chico }: { estado: PasoVisible['estado']; numero: number; chico?: boolean }) {
  const tam = chico ? 'w-5 h-5 text-[10px]' : 'w-7 h-7 text-[11px]';
  const estilo = estado === 'hecho'
    ? 'bg-primary border-primary text-primary-foreground'
    : estado === 'sigue'
      ? 'bg-background border-primary text-primary'
      : 'bg-background border-muted-foreground/25 text-muted-foreground/60';
  return (
    <span className={`relative z-10 flex-shrink-0 rounded-full flex items-center justify-center border-2 font-bold ${tam} ${estilo}`}>
      {estado === 'hecho' ? <Check className={chico ? 'w-3 h-3' : 'w-3.5 h-3.5'} strokeWidth={3} /> : numero}
    </span>
  );
}

interface Props {
  pasos: PasoVisible[];
  /** 'YYYY-MM-DD' local, para decir las fechas sin año cuando son de este año. */
  hoy: string;
  /** El paso que toca; sin él no hay botón. */
  siguiente?: string;
  puedeAvanzar: boolean;
  /** Sigue en «Por iniciar»: en vez del botón va lo que hay que capturar. */
  porIniciar: boolean;
  saving: boolean;
  fechaDeposito: string;
  onFechaDeposito: (v: string) => void;
  onAvanzar: (paso: string) => void;
}

export default function PasosFactura({ pasos, hoy, siguiente, puedeAvanzar, porIniciar, saving, fechaDeposito, onFechaDeposito, onAvanzar }: Props) {
  if (pasos.length === 0 && !porIniciar) return null;
  const ultimoHecho = pasos.reduce((i, p, j) => (p.estado === 'hecho' ? j : i), -1);
  return (
    <section className="rounded-xl border border-border bg-card px-4 py-4 sm:px-5" aria-label="Pasos de cobro">
      {pasos.length > 0 && (
        <>
          {/* Pantalla ancha: una fila. La línea va del centro del paso anterior al centro de este. */}
          <ol className="hidden sm:grid" style={{ gridTemplateColumns: `repeat(${pasos.length}, minmax(0, 1fr))` }}>
            {pasos.map((p, i) => (
              <li key={p.paso} className="relative flex flex-col items-center text-center">
                {i > 0 && <span aria-hidden className={`absolute top-[13px] right-1/2 h-0.5 w-full rounded-full ${i <= ultimoHecho ? 'bg-primary' : 'bg-muted-foreground/15'}`} />}
                <Circulo estado={p.estado} numero={i + 1} />
                <span className={`mt-1.5 px-1 text-[11px] leading-tight ${p.estado === 'pendiente' ? 'text-muted-foreground/70' : 'font-semibold text-foreground'}`}>{p.paso}</span>
                {p.fecha && <span className="mt-0.5 text-[10px] text-muted-foreground tabular-nums">{fechaDePaso(p.fecha, hoy)}</span>}
                {p.estado === 'sigue' && <span className="mt-0.5 text-[10px] font-bold uppercase tracking-wide text-primary">Sigue</span>}
              </li>
            ))}
          </ol>
          {/* Celular: uno debajo de otro, para que no se corte ningún nombre. */}
          <ol className="sm:hidden space-y-2">
            {pasos.map((p, i) => (
              <li key={p.paso} className="flex items-center gap-2.5">
                <Circulo estado={p.estado} numero={i + 1} chico />
                <span className={`min-w-0 flex-1 text-sm ${p.estado === 'pendiente' ? 'text-muted-foreground' : 'font-medium'}`}>{p.paso}</span>
                {p.fecha && <span className="text-xs text-muted-foreground tabular-nums">{fechaDePaso(p.fecha, hoy)}</span>}
                {p.estado === 'sigue' && <span className="text-[10px] font-bold uppercase tracking-wide text-primary">Sigue</span>}
              </li>
            ))}
          </ol>
        </>
      )}

      {puedeAvanzar && porIniciar && (
        <p className={`text-sm text-muted-foreground ${pasos.length > 0 ? 'mt-4 border-t border-border pt-3' : ''}`}>
          Esta factura sigue en «Por iniciar». Elige la razón social, captura folio, montos, fecha de factura y días de crédito, y en «Paso actual» ponle el paso en que va.
        </p>
      )}

      {puedeAvanzar && siguiente && (
        <div className="mt-4 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Siguiente paso</p>
            <p className="text-sm font-semibold">{siguiente}</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            {siguiente === 'Pagada' && (
              <div className="space-y-1">
                <label htmlFor="factura-fecha-deposito" className="block text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Fecha del depósito</label>
                <Input
                  id="factura-fecha-deposito"
                  type="date"
                  max={hoy}
                  value={fechaDeposito}
                  onChange={e => onFechaDeposito(e.target.value)}
                  disabled={saving}
                  className="h-9 w-full text-sm sm:w-44"
                />
              </div>
            )}
            <Button className="h-9 gap-1.5" onClick={() => onAvanzar(siguiente)} disabled={saving}>
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              {siguiente === 'Pagada' ? 'Marcar como pagada' : `Pasar a «${siguiente}»`}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
