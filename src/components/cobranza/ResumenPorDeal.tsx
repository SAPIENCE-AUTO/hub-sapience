import { fmtCurrency } from '@/lib/format';
import { TEAL } from '@/lib/toolColors';
import type { Moneda } from '@/lib/cobranza/resumen';
import type { ResumenGlobalDeals } from '@/lib/cobranza/porDeal';
import BarraAvance, { LeyendaBarra } from './BarraAvance';

interface Props {
  resumen: ResumenGlobalDeals;
  /** Lo que hay en la otra moneda, para avisarlo junto al total. */
  otra: ResumenGlobalDeals;
  moneda: Moneda;
  onMoneda: (m: Moneda) => void;
}

function Cifra({ etiqueta, valor, nota, rojo }: { etiqueta: string; valor: string; nota?: string; rojo?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{etiqueta}</p>
      <p className={`text-[17px] font-semibold tabular-nums leading-tight mt-0.5 ${rojo ? 'text-destructive' : ''}`}>{valor}</p>
      {nota && <p className="text-[11px] text-muted-foreground mt-0.5">{nota}</p>}
    </div>
  );
}

// Los deals ganados contra lo que ya se facturó y se cobró: todo en montos sin IVA, porque el precio del deal es sin IVA.
export default function ResumenPorDeal({ resumen: r, otra, moneda, onMoneda }: Props) {
  const otraMoneda: Moneda = moneda === 'MXN' ? 'USD' : 'MXN';
  const barra = { cobrado: r.cobrado, atrasado: r.atrasado, porVencer: Math.max(r.porCobrar - r.atrasado, 0), porFacturar: r.porFacturar, base: Math.max(r.precio, r.facturado) };
  const pct = Math.round(r.pctFacturado * 100);

  return (
    <div className="rounded-xl border border-border bg-card px-5 py-4 space-y-3.5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs text-muted-foreground">{r.deals} {r.deals === 1 ? 'deal ganado' : 'deals ganados'} · montos sin IVA</p>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 mt-0.5">
            <span className="text-2xl font-semibold tabular-nums">{fmtCurrency(r.precio, moneda)}</span>
            <span className="text-sm text-muted-foreground">{moneda}</span>
            {otra.deals > 0 && <span className="text-sm text-muted-foreground tabular-nums">+ {fmtCurrency(otra.precio, otraMoneda)}</span>}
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

      <BarraAvance barra={barra} moneda={moneda} />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-5 gap-y-3">
        <Cifra etiqueta="Facturado" valor={fmtCurrency(r.facturado, moneda)} nota={`${pct} % del precio`} />
        <Cifra etiqueta="Cobrado" valor={fmtCurrency(r.cobrado, moneda)} />
        <Cifra etiqueta="Por cobrar" valor={fmtCurrency(r.porCobrar, moneda)} nota={r.atrasado > 0 ? `${fmtCurrency(r.atrasado, moneda)} atrasado` : undefined} />
        <Cifra etiqueta="Falta facturar" valor={fmtCurrency(r.porFacturar, moneda)} nota={r.conFalta > 0 ? `${r.conFalta} ${r.conFalta === 1 ? 'deal' : 'deals'}` : undefined} />
      </div>
      <LeyendaBarra />
    </div>
  );
}
