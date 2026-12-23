import { FilePlus2, Inbox, PlayCircle, X } from 'lucide-react';
import { fmtCurrency } from '@/lib/format';
import { PELIGRO, TEAL, TEAL_2 } from '@/lib/toolColors';
import type { Moneda } from '@/lib/cobranza/resumen';
import { cifraCorta, nombreMes, type Banner } from '@/lib/cobranza/tablero';

export interface FichaActiva { clave: string; texto: string; onQuitar: () => void }

interface Props {
  banner: Banner;
  /** La moneda que manda (la elegida o, si no, la que tiene más): va grande; la otra, en chico al lado. */
  moneda: Moneda;
  cobro: { mediana: number; cuenta: number } | null;
  /** Hay filtros puestos: las cifras suman solo lo filtrado y el banner lo dice. */
  conFiltros: boolean;
  fichas: FichaActiva[];
  onQuitarTodo: () => void;
  avisos: { alegra: number; dealsPorFacturar: number; porIniciar: number };
  onPorCobrar: () => void;
  onVencido: () => void;
  onMes: (mes: string) => void;
  onDiasDePago: () => void;
  onAlegra: () => void;
  onDealsPorFacturar: () => void;
  onPorIniciar: () => void;
}

const DORADO_FONDO = '#FDF4D8';
const DORADO_BORDE = '#F2DC94';
const DORADO_TEXTO = '#6B5A1C';

function Celda({ etiqueta, valor, titulo, extra, debajo, color, onClick }: {
  etiqueta: string; valor: string; titulo?: string; extra?: string; debajo?: string; color?: string; onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={titulo}
      className="flex-shrink-0 text-left rounded-md px-2 py-1 -mx-2 hover:bg-muted/60 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1"
    >
      <span className="block text-[11px] text-muted-foreground whitespace-nowrap">{etiqueta}</span>
      <span className="flex items-baseline gap-1.5 whitespace-nowrap">
        <span className="text-base sm:text-lg font-semibold tabular-nums leading-tight" style={color ? { color } : undefined}>{valor}</span>
        {extra && <span className="text-xs text-muted-foreground tabular-nums">{extra}</span>}
      </span>
      {debajo && <span className="block text-[11px] text-muted-foreground whitespace-nowrap">{debajo}</span>}
    </button>
  );
}

function Aviso({ icono: Icono, texto, onClick }: { icono: typeof Inbox; texto: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex-shrink-0 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium whitespace-nowrap hover:brightness-95 transition"
      style={{ backgroundColor: DORADO_FONDO, borderColor: DORADO_BORDE, color: DORADO_TEXTO }}
    >
      <Icono className="w-3.5 h-3.5" aria-hidden />{texto}
    </button>
  );
}

const facturas = (n: number) => `${n} ${n === 1 ? 'factura' : 'facturas'}`;

// El banner que se queda arriba al bajar por la pantalla (docs/cobranza.md, «Banner»): lo que se debe, lo vencido, lo que vence este mes y el
// siguiente, lo que tardan en pagar y lo que hay que atender. Cada cifra es un botón que aparta la lista (o abre la ventana) con esas facturas.
// Con filtros puestos, todo suma solo lo filtrado y la segunda línea dice qué se está viendo, con una ficha para quitar cada cosa.
export default function BannerCobranza({
  banner, moneda, cobro, conFiltros, fichas, onQuitarTodo, avisos,
  onPorCobrar, onVencido, onMes, onDiasDePago, onAlegra, onDealsPorFacturar, onPorIniciar,
}: Props) {
  const otra: Moneda = moneda === 'MXN' ? 'USD' : 'MXN';
  const a = banner[moneda];
  const b = banner[otra];
  const vencidas = a.vencidas + b.vencidas;
  const masVieja = Math.max(a.masVieja ?? 0, b.masVieja ?? 0);
  const extraDe = (v: number) => (v > 0 ? `+ ${cifraCorta(v, otra)}` : undefined);
  const exacto = (va: number, vb: number) => [fmtCurrency(va, moneda), vb > 0 ? fmtCurrency(vb, otra) : ''].filter(Boolean).join(' y ');
  const hayAvisos = avisos.alegra > 0 || avisos.dealsPorFacturar > 0 || avisos.porIniciar > 0;

  return (
    <div className="sticky top-0 z-20 -mx-4 sm:-mx-6 px-4 sm:px-6 py-2 bg-background/95 backdrop-blur-sm border-y border-border shadow-[0_1px_0_0_hsl(var(--border))]">
      <div className="flex items-center gap-x-6 gap-y-2 overflow-x-auto no-scrollbar lg:flex-wrap">
        <Celda
          etiqueta={conFiltros ? 'Por cobrar, de lo filtrado' : 'Por cobrar, con IVA'}
          valor={cifraCorta(a.porCobrar, moneda)}
          extra={extraDe(b.porCobrar)}
          titulo={`${exacto(a.porCobrar, b.porCobrar)} con IVA, en ${facturas(a.porCobrarFacturas + b.porCobrarFacturas)}`}
          debajo={facturas(a.porCobrarFacturas + b.porCobrarFacturas)}
          onClick={onPorCobrar}
        />
        <Celda
          etiqueta="Vencido"
          valor={cifraCorta(a.vencido, moneda)}
          extra={extraDe(b.vencido)}
          color={vencidas > 0 ? PELIGRO : undefined}
          titulo={vencidas > 0 ? `${exacto(a.vencido, b.vencido)} con IVA` : 'Nada vencido'}
          debajo={vencidas > 0 ? `${facturas(vencidas)}, la más vieja de ${masVieja} ${masVieja === 1 ? 'día' : 'días'}` : 'nada vencido'}
          onClick={onVencido}
        />
        <Celda
          etiqueta={`Vence en lo que queda de ${nombreMes(banner.mesActual)}`}
          valor={cifraCorta(a.restoDelMes.monto, moneda)}
          extra={extraDe(b.restoDelMes.monto)}
          titulo={`${exacto(a.restoDelMes.monto, b.restoDelMes.monto)} con IVA`}
          debajo={facturas(a.restoDelMes.cuenta + b.restoDelMes.cuenta)}
          onClick={() => onMes(banner.mesActual)}
        />
        <Celda
          etiqueta={`Vence en ${nombreMes(banner.mesSiguiente)}`}
          valor={cifraCorta(a.mesSiguiente.monto, moneda)}
          extra={extraDe(b.mesSiguiente.monto)}
          titulo={`${exacto(a.mesSiguiente.monto, b.mesSiguiente.monto)} con IVA`}
          debajo={facturas(a.mesSiguiente.cuenta + b.mesSiguiente.cuenta)}
          onClick={() => onMes(banner.mesSiguiente)}
        />
        {cobro && (
          <Celda
            etiqueta="Tardan en pagar"
            valor={`${cobro.mediana} días`}
            titulo={`La mitad de las ${cobro.cuenta} facturas cobradas se pagó en ${cobro.mediana} días o menos, de la fecha de la factura al cobro. Toca para verlo por cliente.`}
            debajo="la mitad, en eso o menos"
            onClick={onDiasDePago}
          />
        )}
        {hayAvisos && (
          <div className="flex items-center gap-2 lg:ml-auto">
            {avisos.alegra > 0 && <Aviso icono={Inbox} texto={avisos.alegra === 1 ? '1 factura de AGC por revisar' : `${avisos.alegra} facturas de AGC por revisar`} onClick={onAlegra} />}
            {avisos.dealsPorFacturar > 0 && (
              <Aviso icono={FilePlus2} texto={`${avisos.dealsPorFacturar} ${avisos.dealsPorFacturar === 1 ? 'deal terminado' : 'deals terminados'} por facturar`} onClick={onDealsPorFacturar} />
            )}
            {avisos.porIniciar > 0 && <Aviso icono={PlayCircle} texto={`${avisos.porIniciar} por iniciar`} onClick={onPorIniciar} />}
          </div>
        )}
      </div>

      {fichas.length > 0 && (
        <div className="mt-1.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap">
          <span className="flex-shrink-0 text-[11px] text-muted-foreground">Viendo solo:</span>
          {fichas.map(f => (
            <button
              key={f.clave}
              type="button"
              onClick={f.onQuitar}
              aria-label={`Quitar «${f.texto}»`}
              className="flex-shrink-0 inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium text-white whitespace-nowrap"
              style={{ backgroundColor: TEAL }}
            >
              {f.texto}<X className="w-3 h-3 opacity-80" aria-hidden />
            </button>
          ))}
          <button type="button" onClick={onQuitarTodo} className="flex-shrink-0 text-xs font-medium underline underline-offset-2 whitespace-nowrap" style={{ color: TEAL_2 }}>
            Quitar todo
          </button>
        </div>
      )}
    </div>
  );
}
