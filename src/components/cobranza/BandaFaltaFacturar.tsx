import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TEAL, TEAL_2 } from '@/lib/toolColors';
import { fmtCompacto } from '@/lib/cobranza/resumen';
import { montoCorto } from './tramos';

interface Props {
  /** Deals cuyos proyectos ya terminaron y a los que todavía les falta facturar, por moneda. */
  terminados: { moneda: string; cuenta: number; monto: number }[];
  /** Procesos que ya existen pero siguen en «Por iniciar» (los heredados): hay que completarlos desde su factura. */
  heredados: number;
  onVerDeals: () => void;
  onVerHeredados: () => void;
}

// Aviso dorado: lo ya terminado que todavía no se factura por completo (deal por deal), con el botón para verlo; y los procesos heredados sin iniciar.
export default function BandaFaltaFacturar({ terminados, heredados, onVerDeals, onVerHeredados }: Props) {
  const cuenta = terminados.reduce((s, t) => s + t.cuenta, 0);
  if (cuenta === 0 && heredados === 0) return null;
  const suman = terminados.map(t => montoCorto(t.moneda, fmtCompacto(t.monto))).join(' y ');

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3" style={{ backgroundColor: '#FDF4D8', borderColor: '#F2DC94' }}>
      <div className="min-w-0">
        <p className="text-sm font-semibold" style={{ color: TEAL_2 }}>
          {cuenta > 0
            ? (cuenta === 1 ? '1 deal terminado todavía tiene facturación pendiente' : `${cuenta} deals terminados todavía tienen facturación pendiente`)
            : (heredados === 1 ? '1 proceso sigue en «Por iniciar»' : `${heredados} procesos siguen en «Por iniciar»`)}
        </p>
        <p className="text-[13px]" style={{ color: '#6B5A1C' }}>
          {cuenta > 0 && suman && <>Falta facturar {suman}, sin IVA. </>}
          {heredados > 0 && cuenta > 0 && <>Además hay {heredados} {heredados === 1 ? 'proceso' : 'procesos'} en «Por iniciar»: </>}
          {heredados > 0 && (
            <button type="button" onClick={onVerHeredados} className="underline underline-offset-2 hover:no-underline">
              {cuenta > 0 ? 'ver cuáles' : 'Ver cuáles y completar su factura, fecha y razón social'}
            </button>
          )}
        </p>
      </div>
      {cuenta > 0 && (
        <Button variant="outline" className="gap-1.5 bg-white" style={{ borderColor: TEAL, color: TEAL }} onClick={onVerDeals}>
          Ver cuáles<ArrowRight className="w-4 h-4" />
        </Button>
      )}
    </div>
  );
}
