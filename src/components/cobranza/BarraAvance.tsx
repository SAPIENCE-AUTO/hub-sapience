import { EXITO, INFO, PELIGRO } from '@/lib/toolColors';
import { fmtCurrency } from '@/lib/format';
import type { ResumenDeal } from '@/lib/cobranza/porDeal';

// Los colores son lenguaje (los mismos del resumen y la lista): verde = cobrado, rojo = atrasado, azul = facturado y por cobrar; lo que queda del carril es lo que falta facturar.
const SEGMENTOS = [
  { campo: 'cobrado', color: EXITO, texto: 'Cobrado' },
  { campo: 'atrasado', color: PELIGRO, texto: 'Atrasado' },
  { campo: 'porVencer', color: INFO, texto: 'Por cobrar' },
] as const;

export default function BarraAvance({ barra, moneda, alto = 10 }: { barra: ResumenDeal['barra']; moneda: string; alto?: number }) {
  const resumen = [
    ...SEGMENTOS.map(s => `${s.texto} ${fmtCurrency(barra[s.campo], moneda)}`),
    `Falta facturar ${fmtCurrency(barra.porFacturar, moneda)}`,
  ].join(' · ');
  return (
    <div className="flex gap-px rounded-full overflow-hidden bg-muted" style={{ height: alto }} role="img" aria-label={resumen} title={resumen}>
      {barra.base > 0 && SEGMENTOS.filter(s => barra[s.campo] > 0).map(s => (
        <span key={s.campo} style={{ width: `${(barra[s.campo] / barra.base) * 100}%`, minWidth: 3, backgroundColor: s.color }} />
      ))}
    </div>
  );
}

/** La leyenda de los colores de la barra, para la cabecera de la Facturación de un deal. */
export function LeyendaBarra() {
  return (
    <div className="flex flex-wrap gap-x-3.5 gap-y-1 text-[11px] text-muted-foreground">
      {SEGMENTOS.map(s => (
        <span key={s.campo} className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />{s.texto}</span>
      ))}
      <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-muted-foreground/30" />Falta facturar</span>
    </div>
  );
}
