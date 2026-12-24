import { AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import NumericInput from '@/components/NumericInput';
import { Plus, Trash2 } from 'lucide-react';
import { fmtMoneyFull } from './dealUtils';

export type LineItemLocal = {
  localId: string;
  subRubro: string;
  cantidad: number;
  componentes: number;
  unitCost: number;
  hasMarkup: boolean;
  markupPct: number;
};

export function calcBase(item: LineItemLocal): number {
  return item.cantidad * item.componentes * item.unitCost;
}

export function calcFinal(item: LineItemLocal): number {
  const base = calcBase(item);
  return item.hasMarkup ? base * (1 + item.markupPct / 100) : base;
}

interface Props {
  rubro: string;
  items: LineItemLocal[];
  currencySymbol: string;
  readOnly?: boolean;
  onUpdate: (items: LineItemLocal[]) => void;
}

const GRID = 'grid-cols-[1fr_52px_52px_80px_28px_52px_80px_80px_28px]';
// En pantallas táctiles (un celular de lado, una tableta) la letra va en 16 px: con menos, el iPhone acerca la pantalla al tocar el campo.
const FILA_INPUT = 'h-7 text-xs px-2 [@media(pointer:coarse)]:text-base';

export default function CotizacionRubroSection({ rubro, items, currencySymbol, readOnly = false, onUpdate }: Props) {
  const subtotalBase = items.reduce((s, i) => s + calcBase(i), 0);
  const subtotalFinal = items.reduce((s, i) => s + calcFinal(i), 0);

  const addItem = () => onUpdate([...items, {
    localId: Math.random().toString(36).slice(2),
    subRubro: '', cantidad: 0, componentes: 0, unitCost: 0, hasMarkup: false, markupPct: 0,
  }]);

  const update = (localId: string, patch: Partial<LineItemLocal>) =>
    onUpdate(items.map(it => it.localId === localId ? { ...it, ...patch } : it));

  const remove = (localId: string) => onUpdate(items.filter(it => it.localId !== localId));

  const visibleItems = readOnly
    ? items.filter(i => i.cantidad > 0 || i.unitCost > 0)
    : items;

  const fmt = (v: number) => fmtMoneyFull(v, currencySymbol);

  // En pantalla ancha cada partida es un renglón de 9 columnas. En el celular no caben: cada partida es una tarjetita con el nombre,
  // los tres números en una fila, el markup y el costo y precio a la derecha (Sergio pidió dejar Cotizaciones lista para el celular,
  // 23-dic-2026). Los campos del celular van en 16 px para que el iPhone no acerque la pantalla al escribir.
  return (
    <AccordionItem value={rubro} className="border rounded-lg px-3 mb-1">
      <AccordionTrigger className="text-sm font-semibold hover:no-underline py-3 gap-2">
        <div className="flex items-center gap-3 w-full min-w-0 pr-1 text-left">
          <span className="min-w-0">{rubro}</span>
          {visibleItems.length > 0 && (
            <span className="ml-auto shrink-0 text-right leading-tight">
              <span className="block tabular-nums">{fmt(subtotalFinal)}</span>
              <span className="block text-[11px] font-normal text-muted-foreground tabular-nums">
                <span className="hidden sm:inline">{visibleItems.length} ítem{visibleItems.length !== 1 ? 's' : ''}, </span>costo {fmt(subtotalBase)}
              </span>
            </span>
          )}
        </div>
      </AccordionTrigger>
      <AccordionContent>
        <div className="pb-3 space-y-1.5">
          {visibleItems.length > 0 && (
            <div className={`hidden sm:grid ${GRID} gap-1 text-xs text-muted-foreground px-1 mb-1`}>
              <span>Sub-rubro</span>
              <span title="Unidades de cotización">UDC</span>
              <span title="Componentes por UDC">Comp.</span>
              <span>P. unit.</span>
              <span title="Markup">MU</span>
              <span>%</span>
              <span>Costo</span>
              <span>Precio</span>
              <span />
            </div>
          )}
          {visibleItems.map(item => {
            const base = calcBase(item);
            const final = calcFinal(item);
            return (
              <div key={item.localId}>
                {/* Pantalla ancha: un renglón */}
                <div className={`hidden sm:grid ${GRID} gap-1 items-center`}>
                  {readOnly ? (
                    <span className="text-xs px-1 truncate">{item.subRubro || '—'}</span>
                  ) : (
                    <Input
                      value={item.subRubro}
                      onChange={e => update(item.localId, { subRubro: e.target.value })}
                      placeholder="Nombre"
                      className={FILA_INPUT}
                    />
                  )}
                  {readOnly ? (
                    <span className="text-xs px-1 tabular-nums">{item.cantidad}</span>
                  ) : (
                    <NumericInput value={item.cantidad} min={0} onChange={v => update(item.localId, { cantidad: v })} className={FILA_INPUT} title="UDC — unidades de cotización" />
                  )}
                  {readOnly ? (
                    <span className="text-xs px-1 tabular-nums">{item.componentes}</span>
                  ) : (
                    <NumericInput value={item.componentes} min={0} onChange={v => update(item.localId, { componentes: v })} className={FILA_INPUT} title="Componentes por UDC" />
                  )}
                  {readOnly ? (
                    <span className="text-xs px-1 tabular-nums">{fmt(item.unitCost)}</span>
                  ) : (
                    <NumericInput value={item.unitCost} min={0} onChange={v => update(item.localId, { unitCost: v })} className={FILA_INPUT} title="Precio unitario" />
                  )}
                  {readOnly ? (
                    <span className="text-xs px-1 text-muted-foreground">{item.hasMarkup ? '✓' : '—'}</span>
                  ) : (
                    <Checkbox checked={item.hasMarkup} onCheckedChange={v => update(item.localId, { hasMarkup: Boolean(v) })} />
                  )}
                  {readOnly ? (
                    <span className="text-xs px-1 tabular-nums text-muted-foreground">{item.hasMarkup ? `${item.markupPct}%` : '—'}</span>
                  ) : (
                    <NumericInput value={item.markupPct} min={0} disabled={!item.hasMarkup} onChange={v => update(item.localId, { markupPct: v })} className={`${FILA_INPUT} disabled:opacity-40`} />
                  )}
                  {/* Costo base (sin markup) */}
                  <div className="text-xs text-muted-foreground text-right pr-1 tabular-nums">{fmt(base)}</div>
                  {/* Precio final (con markup) */}
                  <div className="text-xs font-medium text-right pr-1 tabular-nums">{fmt(final)}</div>
                  {readOnly ? (
                    <span />
                  ) : (
                    <Button size="icon" variant="ghost" className="h-6 w-6 text-destructive" onClick={() => remove(item.localId)} aria-label="Quitar sub-rubro">
                      <Trash2 className="w-3 h-3" />
                    </Button>
                  )}
                </div>

                {/* Celular, solo lectura: nombre y precio; debajo la cuenta y el costo */}
                {readOnly && (
                  <div className="sm:hidden flex items-start gap-3 py-1.5 border-b border-border/60 last:border-0">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm truncate">{item.subRubro || '—'}</p>
                      <p className="text-[11px] text-muted-foreground tabular-nums">
                        {item.cantidad} × {item.componentes} × {fmt(item.unitCost)}{item.hasMarkup ? `, markup ${item.markupPct}%` : ''}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-sm font-medium tabular-nums">{fmt(final)}</p>
                      {item.hasMarkup && <p className="text-[11px] text-muted-foreground tabular-nums">costo {fmt(base)}</p>}
                    </div>
                  </div>
                )}

                {/* Celular, editando: una tarjetita por partida */}
                {!readOnly && (
                  <div className="sm:hidden rounded-md border bg-muted/20 p-2.5 space-y-2">
                    <div className="flex items-center gap-2">
                      <Input
                        value={item.subRubro}
                        onChange={e => update(item.localId, { subRubro: e.target.value })}
                        placeholder="Nombre del sub-rubro"
                        className="h-9 text-base flex-1"
                      />
                      <Button size="icon" variant="ghost" className="h-9 w-9 shrink-0 text-destructive" onClick={() => remove(item.localId)} aria-label="Quitar sub-rubro">
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                    <div className="grid grid-cols-[1fr_1fr_1.4fr] gap-2">
                      <label className="space-y-0.5 min-w-0">
                        <span className="block text-[11px] text-muted-foreground">UDC</span>
                        <NumericInput value={item.cantidad} min={0} onChange={v => update(item.localId, { cantidad: v })} className="h-9 text-base px-2" />
                      </label>
                      <label className="space-y-0.5 min-w-0">
                        <span className="block text-[11px] text-muted-foreground">Comp.</span>
                        <NumericInput value={item.componentes} min={0} onChange={v => update(item.localId, { componentes: v })} className="h-9 text-base px-2" />
                      </label>
                      <label className="space-y-0.5 min-w-0">
                        <span className="block text-[11px] text-muted-foreground">P. unit.</span>
                        <NumericInput value={item.unitCost} min={0} onChange={v => update(item.localId, { unitCost: v })} className="h-9 text-base px-2" />
                      </label>
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="flex items-center gap-1.5 text-xs">
                        <Checkbox checked={item.hasMarkup} onCheckedChange={v => update(item.localId, { hasMarkup: Boolean(v) })} />
                        Markup
                      </label>
                      <NumericInput value={item.markupPct} min={0} disabled={!item.hasMarkup} onChange={v => update(item.localId, { markupPct: v })} className="h-9 w-16 text-base px-2 disabled:opacity-40" />
                      <span className="text-xs text-muted-foreground">%</span>
                      <div className="ml-auto text-right leading-tight">
                        <p className="text-sm font-semibold tabular-nums">{fmt(final)}</p>
                        <p className="text-[11px] text-muted-foreground tabular-nums">costo {fmt(base)}</p>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {!readOnly && (
            <Button size="sm" variant="ghost" className="gap-1 text-xs h-9 sm:h-7 text-muted-foreground" onClick={addItem}>
              <Plus className="w-3 h-3" /> Sub-rubro
            </Button>
          )}
        </div>
      </AccordionContent>
    </AccordionItem>
  );
}
