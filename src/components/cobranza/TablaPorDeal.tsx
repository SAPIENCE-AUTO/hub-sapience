import { fmtCurrency } from '@/lib/format';
import type { ResumenDeal } from '@/lib/cobranza/porDeal';
import Pastilla from '@/components/clientes/Pastilla';
import BarraAvance from './BarraAvance';

interface Props {
  deals: ResumenDeal[];
  onAbrir: (r: ResumenDeal) => void;
}

// Un renglón por deal: su precio, la barra de avance (cobrado / atrasado / por cobrar / lo que falta facturar) y las cifras; el clic abre su Facturación.
export default function TablaPorDeal({ deals, onAbrir }: Props) {
  return (
    <div className="border border-border rounded-xl overflow-x-auto bg-card">
      <table className="w-full text-sm min-w-[760px]">
        <thead className="bg-muted/40">
          <tr>
            <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground">Deal</th>
            <th className="text-right px-4 py-2.5 text-xs font-semibold text-muted-foreground">Precio</th>
            <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground w-[190px]">Avance</th>
            <th className="text-right px-4 py-2.5 text-xs font-semibold text-muted-foreground">Cobrado</th>
            <th className="text-right px-4 py-2.5 text-xs font-semibold text-muted-foreground">Por cobrar</th>
            <th className="text-right px-4 py-2.5 text-xs font-semibold text-muted-foreground">Falta facturar</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {deals.map(r => {
            const moneda = r.moneda === 'OTRA' ? 'MXN' : r.moneda;
            const pct = r.sinPrecio ? null : Math.round(Math.min(r.facturado / (r.deal.price ?? 1), 1) * 100);
            const proyectos = r.deal.projects.length;
            return (
              <tr key={r.deal.id} className="hover:bg-muted/20 cursor-pointer transition-colors" onClick={() => onAbrir(r)}>
                <td className="px-4 py-2.5">
                  <p className="font-medium leading-tight">{r.deal.name ?? 'Deal sin nombre'}</p>
                  <p className="text-xs text-muted-foreground">
                    {[r.deal.client, proyectos > 0 ? `${proyectos} ${proyectos === 1 ? 'proyecto' : 'proyectos'}` : null].filter(Boolean).join(' · ') || '—'}
                  </p>
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">{r.sinPrecio ? <span className="text-muted-foreground">Sin precio</span> : fmtCurrency(r.deal.price, moneda)}</td>
                <td className="px-4 py-2.5">
                  <BarraAvance barra={r.barra} moneda={moneda} alto={8} />
                  <p className="text-xs text-muted-foreground mt-1">
                    {r.facturas === 0 ? 'sin facturas' : `${r.facturas} ${r.facturas === 1 ? 'factura' : 'facturas'}${pct != null ? ` · ${pct} % facturado` : ''}`}
                  </p>
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">{r.cobrado > 0 ? fmtCurrency(r.cobrado, moneda) : <span className="text-muted-foreground">—</span>}</td>
                <td className="px-4 py-2.5 text-right whitespace-nowrap">
                  {r.porCobrar > 0 ? (
                    <>
                      <p className="tabular-nums">{fmtCurrency(r.porCobrar, moneda)}</p>
                      {r.atrasado > 0 && <p className="text-xs text-destructive font-medium tabular-nums">{fmtCurrency(r.atrasado, moneda)} atrasado</p>}
                    </>
                  ) : <span className="text-muted-foreground">—</span>}
                </td>
                <td className="px-4 py-2.5 text-right whitespace-nowrap">
                  {r.porFacturar > 0 ? (
                    <>
                      <p className="tabular-nums font-medium">{fmtCurrency(r.porFacturar, moneda)}</p>
                      {r.terminado && <div className="mt-1"><Pastilla tono="alerta">Terminado</Pastilla></div>}
                    </>
                  ) : <span className="text-muted-foreground">{r.sobrefacturado ? 'Pasa el precio' : '—'}</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
