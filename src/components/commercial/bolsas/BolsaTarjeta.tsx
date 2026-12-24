import type { ReactNode } from 'react';
import { CheckCircle2, Clock, FolderOpen, Plus } from 'lucide-react';
import { PHASE_COLOR_MAP } from '../dealUtils';
import { ROLES_BOLSA, formatoBolsa, type Bolsa, type MiembroBolsa } from '@/lib/bolsas';
import { cn } from '@/lib/utils';

// La tarjeta de una bolsa de dinero: cuánto entró, cuánto se ha usado y cuánto queda, con la barra, y las dos listas (las compras que la llenan,
// con sus facturas, y los proyectos que se pagan con ella). La usan la vista «Bolsas» de Comercial y el bloque «Bolsa» de la ventana del deal.
// Colores del Hub: teal #0F3D4D y oro #E3B23C.

export const TEAL = '#0F3D4D';
export const ORO = '#E3B23C';

/** La barra de lo usado: oro sobre teal claro; roja si ya se usó más de lo que entró. */
export function BarraBolsa({ bolsa, oscura = false, className }: { bolsa: Pick<Bolsa, 'porcentajeUsado' | 'sobregirada'>; oscura?: boolean; className?: string }) {
  return (
    <div
      className={cn('h-2 w-full rounded-full overflow-hidden', oscura ? 'bg-white/20' : 'bg-[#0F3D4D]/10', className)}
      role="progressbar"
      aria-valuenow={bolsa.porcentajeUsado}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={`Usado ${bolsa.porcentajeUsado} %`}
    >
      <div
        className="h-full rounded-full"
        style={{ width: `${Math.max(bolsa.porcentajeUsado, bolsa.porcentajeUsado > 0 ? 3 : 0)}%`, backgroundColor: bolsa.sobregirada ? '#DC2626' : ORO }}
      />
    </div>
  );
}

/** «Queda $553,465» o, si se usó de más, «Se pasó $20,000». */
export function textoQueda(bolsa: Pick<Bolsa, 'queda' | 'moneda'>): string {
  return bolsa.queda < 0 ? `Se pasó ${formatoBolsa(-bolsa.queda, bolsa.moneda)}` : `Queda ${formatoBolsa(bolsa.queda, bolsa.moneda)}`;
}

function Cifra({ etiqueta, valor, fuerte }: { etiqueta: string; valor: string; fuerte?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] uppercase tracking-wide text-white/60">{etiqueta}</p>
      <p className={cn('tabular-nums leading-tight', fuerte ? 'text-lg font-bold' : 'text-base font-semibold')}>{valor}</p>
    </div>
  );
}

function FilaMiembro({ m, moneda, resaltado, onAbrir }: { m: MiembroBolsa; moneda: string | null; resaltado?: boolean; onAbrir?: (dealId: string) => void }) {
  const color = PHASE_COLOR_MAP[m.fase ?? ''] ?? '#64748B';
  const perdido = m.fase === 'Perdido';
  const contenido = (
    <>
      <div className="min-w-0 flex-1">
        <p className={cn('text-sm font-medium truncate', perdido && 'line-through text-muted-foreground')}>{m.nombre || 'Deal sin nombre'}</p>
        {m.rol === 'llena' ? (
          m.facturas.length ? (
            <div className="flex flex-wrap gap-1 mt-0.5">
              {m.facturas.map((f, i) => (
                <span
                  key={`${f.folio}-${i}`}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full px-1.5 py-px text-[11px] font-medium',
                    f.cobrada ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700',
                  )}
                >
                  {f.cobrada ? <CheckCircle2 className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                  {f.folio || 'Factura'} {f.cobrada ? 'cobrada' : 'por cobrar'}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground mt-0.5">Sin factura todavía</p>
          )
        ) : (
          <p className="text-[11px] mt-0.5 font-medium" style={{ color }}>{m.fase || 'Sin fase'}</p>
        )}
      </div>
      <span className={cn('text-sm tabular-nums whitespace-nowrap', perdido ? 'text-muted-foreground line-through' : 'font-semibold')}>
        {m.precio == null ? 'Sin precio' : formatoBolsa(m.precio, moneda)}
      </span>
    </>
  );
  const clase = cn('w-full flex items-start gap-3 px-3 py-2 text-left rounded-md', resaltado && 'bg-[#E3B23C]/15 ring-1 ring-[#E3B23C]/50');
  return onAbrir ? (
    <button type="button" className={cn(clase, 'hover:bg-muted/60 transition-colors')} onClick={() => onAbrir(m.dealId)}>{contenido}</button>
  ) : (
    <div className={clase}>{contenido}</div>
  );
}

export default function BolsaTarjeta({ bolsa, resaltarDealId, onAbrirDeal, onNuevoProyecto, acciones, compacta = false }: {
  bolsa: Bolsa;
  /** El deal que se está viendo (se pinta resaltado en su lista). */
  resaltarDealId?: string;
  onAbrirDeal?: (dealId: string) => void;
  onNuevoProyecto?: (bolsa: Bolsa) => void;
  /** Botones extra del encabezado (renombrar, borrar…). */
  acciones?: ReactNode;
  compacta?: boolean;
}) {
  const compras = bolsa.miembros.filter(m => m.rol === 'llena');
  const proyectos = bolsa.miembros.filter(m => m.rol === 'usa');
  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden">
      <div className="px-4 py-3.5 space-y-3 text-white" style={{ backgroundColor: TEAL }}>
        <div className="flex items-start gap-2.5">
          <FolderOpen className="w-5 h-5 mt-0.5 flex-shrink-0" style={{ color: ORO }} />
          <div className="min-w-0 flex-1">
            <p className="font-bold leading-tight truncate">{bolsa.nombre}</p>
            <p className="text-xs text-white/60 truncate">
              {[bolsa.cliente, bolsa.moneda && bolsa.moneda !== 'MXN' ? bolsa.moneda : null, `${bolsa.miembros.length} ${bolsa.miembros.length === 1 ? 'deal' : 'deals'}`].filter(Boolean).join(', ')}
            </p>
          </div>
          {acciones && <div className="flex items-center gap-1 flex-shrink-0">{acciones}</div>}
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Cifra etiqueta="Entró" valor={formatoBolsa(bolsa.entro, bolsa.moneda)} />
          <Cifra etiqueta="Se ha usado" valor={formatoBolsa(bolsa.usado, bolsa.moneda)} />
          <Cifra etiqueta={bolsa.queda < 0 ? 'Se pasó' : 'Queda'} valor={formatoBolsa(Math.abs(bolsa.queda), bolsa.moneda)} fuerte />
        </div>
        <BarraBolsa bolsa={bolsa} oscura />
        {bolsa.sobregirada && <p className="text-xs font-medium text-red-200">Se ha usado más de lo que entró: revisa los precios o suma otra compra.</p>}
      </div>

      {!compacta && (
        <div className="divide-y divide-border">
          <div className="py-2">
            <p className="px-4 pt-1 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{ROLES_BOLSA.llena.seccion} ({compras.length})</p>
            {compras.length ? (
              <div className="px-1">{compras.map(m => <FilaMiembro key={m.dealId} m={m} moneda={bolsa.moneda} resaltado={m.dealId === resaltarDealId} onAbrir={onAbrirDeal} />)}</div>
            ) : (
              <p className="px-4 py-1.5 text-xs text-muted-foreground">Ninguna compra todavía: mete aquí el deal que el cliente aprobó y facturó.</p>
            )}
          </div>
          <div className="py-2">
            <p className="px-4 pt-1 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{ROLES_BOLSA.usa.seccion} ({proyectos.length})</p>
            {proyectos.length ? (
              <div className="px-1">{proyectos.map(m => <FilaMiembro key={m.dealId} m={m} moneda={bolsa.moneda} resaltado={m.dealId === resaltarDealId} onAbrir={onAbrirDeal} />)}</div>
            ) : (
              <p className="px-4 py-1.5 text-xs text-muted-foreground">Todavía no se paga ningún proyecto con esta bolsa.</p>
            )}
            {onNuevoProyecto && (
              <div className="px-3 pt-1.5">
                <button
                  type="button"
                  onClick={() => onNuevoProyecto(bolsa)}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-dashed border-[#0F3D4D]/40 px-3 py-2 text-sm font-medium text-[#0F3D4D] hover:bg-[#0F3D4D]/5 dark:text-[#E3B23C] dark:border-[#E3B23C]/40"
                >
                  <Plus className="w-4 h-4" /> Nuevo proyecto con esta bolsa
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
