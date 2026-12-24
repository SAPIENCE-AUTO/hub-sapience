import { useState, useMemo, Fragment, type ReactNode } from 'react';
import { GetDealsOutputType } from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { Pencil, ChevronUp, ChevronDown, ChevronRight, ChevronsUpDown, Clock, CalendarCheck, CheckCircle2, FolderClosed, FolderOpen, Plus } from 'lucide-react';
import { PHASE_COLOR_MAP, getCurrencySymbol, fmtMoney } from './dealUtils';
import { cn } from '@/lib/utils';
import ApprovalReviewDialog from './ApprovalReviewDialog';
import { BarraBolsa, ORO, TEAL, textoQueda } from './bolsas/BolsaTarjeta';
import { ROLES_BOLSA, agruparEnCarpetas, type Bolsa, type ItemTabla, type MiembroBolsa } from '@/lib/bolsas';

type Deal = GetDealsOutputType['deals'][0];

type SortField = 'dealName' | 'client' | 'phase' | 'tematica' | 'quotedCost' | 'clientPrice' | 'currency' | 'proposalDate' | 'approvalDate';
type SortDir = 'asc' | 'desc';
type SortMode = 'byField' | 'createdAt';

const APPROVE_PHASES = ['Cotización enviada', 'Negociación'];

/** Parsea una fecha ISO como fecha local (sin offset UTC) */
function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}

function formatLocalDate(dateStr: string): string {
  return parseLocalDate(dateStr).toLocaleDateString('es-MX');
}

function getYear(deal: Deal): string {
  const d = deal.approvalDate ?? deal.proposalDate;
  if (!d) return 'Sin fecha';
  return d.slice(0, 4);
}

function sortDeals(deals: Deal[], field: SortField, dir: SortDir): Deal[] {
  return [...deals].sort((a, b) => {
    let av: any = a[field];
    let bv: any = b[field];

    if (field === 'proposalDate' || field === 'approvalDate') {
      av = av ? parseLocalDate(av).getTime() : 0;
      bv = bv ? parseLocalDate(bv).getTime() : 0;
    } else if (field === 'quotedCost' || field === 'clientPrice') {
      av = av ?? 0;
      bv = bv ?? 0;
    } else {
      av = (av ?? '').toString().toLowerCase();
      bv = (bv ?? '').toString().toLowerCase();
    }

    if (av < bv) return dir === 'asc' ? -1 : 1;
    if (av > bv) return dir === 'asc' ? 1 : -1;
    return 0;
  });
}

function SortIcon({ field, sortField, sortDir }: { field: SortField; sortField: SortField; sortDir: SortDir }) {
  if (sortField !== field) return <ChevronsUpDown className="w-3 h-3 opacity-30 ml-1 shrink-0" />;
  return sortDir === 'asc'
    ? <ChevronUp className="w-3 h-3 ml-1 shrink-0 text-primary" />
    : <ChevronDown className="w-3 h-3 ml-1 shrink-0 text-primary" />;
}

function ColHeader({ label, field, sortField, sortDir, onSort, disabled }: {
  label: string; field: SortField;
  sortField: SortField; sortDir: SortDir;
  onSort: (f: SortField) => void;
  disabled?: boolean;
}) {
  const active = !disabled && sortField === field;
  return (
    <th className="px-3 py-3 text-left">
      <button
        onClick={() => !disabled && onSort(field)}
        disabled={disabled}
        className={cn(
          'flex items-center gap-0.5 text-xs font-semibold whitespace-nowrap transition-colors',
          disabled ? 'text-muted-foreground/50 cursor-default' : 'hover:text-foreground',
          active ? 'text-primary' : 'text-muted-foreground'
        )}
      >
        {label}
        {!disabled && <SortIcon field={field} sortField={sortField} sortDir={sortDir} />}
      </button>
    </th>
  );
}

function DealRow({ deal, onDealClick, onApprove, enBolsa, extra }: {
  deal: Deal;
  onDealClick: (deal: Deal) => void;
  onApprove: (deal: Deal) => void;
  /** Fila dentro de la carpeta de una bolsa: va sangrada y con el borde de la carpeta. */
  enBolsa?: boolean;
  /** Algo más debajo del nombre (las facturas de una compra). */
  extra?: ReactNode;
}) {
  const color = PHASE_COLOR_MAP[deal.phase ?? ''] ?? 'hsl(var(--muted-foreground))';
  const sym = getCurrencySymbol(deal.currency);
  const canApprove = APPROVE_PHASES.includes(deal.phase ?? '');
  return (
    <tr className={cn('hover:bg-muted/30 cursor-pointer', enBolsa && 'bg-[#0F3D4D]/[0.03]')} onClick={() => onDealClick(deal)}>
      <td className={cn('px-3 py-2.5 font-medium whitespace-nowrap', enBolsa && 'pl-9 border-l-4')} style={enBolsa ? { borderLeftColor: TEAL } : undefined}>
        {deal.dealName || '—'}
        {extra}
      </td>
      <td className="px-3 py-2.5 text-muted-foreground whitespace-nowrap">{deal.client || '—'}</td>
      <td className="px-3 py-2.5">
        <span className="px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap" style={{ backgroundColor: color + '25', color }}>
          {deal.phase || '—'}
        </span>
      </td>
      <td className="px-3 py-2.5 text-muted-foreground max-w-32 truncate">{deal.tematica || '—'}</td>
      <td className="px-3 py-2.5 whitespace-nowrap">{fmtMoney(deal.quotedCost, sym)}</td>
      <td className="px-3 py-2.5 font-medium whitespace-nowrap">{fmtMoney(deal.clientPrice, sym)}</td>
      <td className="px-3 py-2.5 text-muted-foreground text-xs whitespace-nowrap">{(deal.currency ?? 'MXN 🇲🇽').split(' ')[0]}</td>
      <td className="px-3 py-2.5 text-muted-foreground text-xs whitespace-nowrap">
        {deal.proposalDate ? formatLocalDate(deal.proposalDate) : '—'}
      </td>
      <td className="px-3 py-2.5 text-xs whitespace-nowrap">
        {deal.approvalDate
          ? <span className="text-primary font-medium">{formatLocalDate(deal.approvalDate)}</span>
          : <span className="text-muted-foreground">—</span>}
      </td>
      <td className="px-3 py-2.5">
        <div className="flex items-center gap-1">
          {canApprove && (
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7 text-primary hover:text-primary hover:bg-primary/10"
              title="Aprobar deal"
              onClick={e => { e.stopPropagation(); onApprove(deal); }}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
            </Button>
          )}
          <Button size="icon" variant="ghost" className="h-7 w-7" onClick={e => { e.stopPropagation(); onDealClick(deal); }}>
            <Pencil className="w-3 h-3" />
          </Button>
        </div>
      </td>
    </tr>
  );
}

function YearGroupHeader({ year, count, collapsed, onToggle }: {
  year: string; count: number; collapsed: boolean; onToggle: () => void;
}) {
  return (
    <tr>
      <td colSpan={10} className="px-3 pt-5 pb-1.5">
        <button
          onClick={onToggle}
          className="w-full flex items-center gap-2 group text-left"
        >
          {collapsed
            ? <ChevronRight className="w-3.5 h-3.5 text-primary shrink-0" />
            : <ChevronDown className="w-3.5 h-3.5 text-primary shrink-0" />}
          <span className="text-xs font-bold text-primary tracking-widest uppercase">{year}</span>
          <span className="text-xs text-muted-foreground">({count} deals)</span>
          <div className="flex-1 h-px bg-border group-hover:bg-primary/30 transition-colors" />
        </button>
      </td>
    </tr>
  );
}

interface DealTableProps {
  deals: Deal[];
  onDealClick: (deal: Deal) => void;
  onDealApproved?: (updated: Deal) => void;
  /** Bolsas de dinero: sus deals salen juntos dentro de una carpeta (nunca sueltos ni repetidos). */
  bolsas?: Bolsa[];
  /** Todos los deals (sin filtrar): para abrir cualquier deal de una carpeta aunque no pase los filtros. */
  todos?: Deal[];
  /** Con una búsqueda escrita, las carpetas que coinciden salen abiertas. */
  abrirCarpetas?: boolean;
  onNuevoProyectoEnBolsa?: (bolsa: Bolsa) => void;
}

/** Los folios de una compra, con si ya se cobraron, debajo de su nombre. */
function FacturasDeCompra({ m }: { m: MiembroBolsa }) {
  if (!m.facturas.length) return <span className="block text-[11px] font-normal text-muted-foreground">Sin factura todavía</span>;
  return (
    <span className="flex flex-wrap gap-1 mt-0.5">
      {m.facturas.map((f, i) => (
        <span key={`${f.folio}-${i}`} className={cn('rounded-full px-1.5 py-px text-[11px] font-medium', f.cobrada ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700')}>
          {f.folio || 'Factura'} {f.cobrada ? 'cobrada' : 'por cobrar'}
        </span>
      ))}
    </span>
  );
}

function CarpetaBolsa({ bolsa, abierta, onToggle, porId, onDealClick, onApprove, onNuevoProyecto }: {
  bolsa: Bolsa;
  abierta: boolean;
  onToggle: () => void;
  porId: Map<string, Deal>;
  onDealClick: (deal: Deal) => void;
  onApprove: (deal: Deal) => void;
  onNuevoProyecto?: (bolsa: Bolsa) => void;
}) {
  const compras = bolsa.miembros.filter(m => m.rol === 'llena');
  const proyectos = bolsa.miembros.filter(m => m.rol === 'usa');
  const Icono = abierta ? FolderOpen : FolderClosed;
  const seccion = (titulo: string, n: number) => (
    <tr>
      <td colSpan={10} className="pl-9 pr-3 pt-2.5 pb-1 border-l-4 bg-[#0F3D4D]/[0.03]" style={{ borderLeftColor: TEAL }}>
        <span className="sticky left-9 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{titulo} ({n})</span>
      </td>
    </tr>
  );
  const fila = (m: MiembroBolsa) => {
    const d = porId.get(m.dealId);
    if (!d) return null;
    return <DealRow key={m.dealId} deal={d} onDealClick={onDealClick} onApprove={onApprove} enBolsa extra={m.rol === 'llena' ? <FacturasDeCompra m={m} /> : undefined} />;
  };
  return (
    <>
      <tr className="cursor-pointer" onClick={onToggle}>
        <td colSpan={10} className="p-0">
          <div className="text-white" style={{ backgroundColor: TEAL }}>
            <div className="sticky left-0 w-[calc(100vw-3rem)] sm:w-max sm:max-w-[calc(100vw-3rem)] flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1.5 px-3 py-2.5">
              {abierta ? <ChevronDown className="w-4 h-4 shrink-0 text-white/70" /> : <ChevronRight className="w-4 h-4 shrink-0 text-white/70" />}
              <Icono className="w-4 h-4 shrink-0" style={{ color: ORO }} />
              <span className="font-semibold truncate">{bolsa.nombre}</span>
              <span className="text-xs text-white/60 whitespace-nowrap">
                {[bolsa.cliente, `${bolsa.miembros.length} ${bolsa.miembros.length === 1 ? 'deal' : 'deals'}`].filter(Boolean).join(', ')}
              </span>
              <BarraBolsa bolsa={bolsa} oscura className="w-24 sm:w-32 shrink-0" />
              <span className={cn('text-sm font-bold tabular-nums whitespace-nowrap', bolsa.sobregirada && 'text-red-200')}>{textoQueda(bolsa)}</span>
            </div>
          </div>
        </td>
      </tr>
      {abierta && (
        <>
          {seccion(ROLES_BOLSA.llena.seccion, compras.length)}
          {compras.map(fila)}
          {seccion(ROLES_BOLSA.usa.seccion, proyectos.length)}
          {proyectos.map(fila)}
          {onNuevoProyecto && (
            <tr>
              <td colSpan={10} className="pl-9 pr-3 py-2 border-l-4 bg-[#0F3D4D]/[0.03]" style={{ borderLeftColor: TEAL }}>
                <button
                  type="button"
                  onClick={() => onNuevoProyecto(bolsa)}
                  className="sticky left-9 inline-flex items-center gap-1.5 text-sm font-medium text-[#0F3D4D] hover:underline dark:text-[#E3B23C]"
                >
                  <Plus className="w-4 h-4" /> Nuevo proyecto con esta bolsa
                </button>
              </td>
            </tr>
          )}
        </>
      )}
    </>
  );
}

export default function DealTable({ deals, onDealClick, onDealApproved, bolsas = [], todos, abrirCarpetas = false, onNuevoProyectoEnBolsa }: DealTableProps) {
  const [sortField, setSortField] = useState<SortField>('approvalDate');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [sortMode, setSortMode] = useState<SortMode>('createdAt');
  const [collapsedYears, setCollapsedYears] = useState<Set<string>>(new Set());
  const [approvingDeal, setApprovingDeal] = useState<Deal | null>(null);
  const [carpetasAbiertas, setCarpetasAbiertas] = useState<Set<string>>(new Set());
  const toggleCarpeta = (id: string) => setCarpetasAbiertas(prev => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });
  const bolsaPorId = useMemo(() => new Map(bolsas.map(b => [b.id, b])), [bolsas]);
  const porId = useMemo(() => new Map((todos ?? deals).map(d => [d.id, d])), [todos, deals]);

  const toggleYear = (year: string) => {
    setCollapsedYears(prev => {
      const next = new Set(prev);
      next.has(year) ? next.delete(year) : next.add(year);
      return next;
    });
  };

  const handleSort = (field: SortField) => {
    if (sortField === field) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortField(field); setSortDir('desc'); }
  };

  const handleApprovalSuccess = (res: { projectCode: string; projectId: string; quotedCost: number }) => {
    if (!approvingDeal) return;
    const today = new Date().toISOString().split('T')[0];
    const updated: Deal = { ...approvingDeal, phase: 'Ganado', approvalDate: today, quotedCost: res.quotedCost };
    (updated as any).projects = [res.projectId];
    onDealApproved?.(updated);
    setApprovingDeal(null);
  };

  const sorted = useMemo(() => {
    if (sortMode === 'createdAt') {
      return [...deals].sort((a, b) => (b.rowIndex ?? -1) - (a.rowIndex ?? -1));
    }
    return sortDeals(deals, sortField, sortDir);
  }, [deals, sortField, sortDir, sortMode]);

  // Los deals de una bolsa van juntos en su carpeta, en el lugar de su primer deal de la lista.
  const items = useMemo(() => agruparEnCarpetas(sorted, new Set(bolsaPorId.keys())), [sorted, bolsaPorId]);

  // Group by year, most recent first, "Sin fecha" last (una carpeta va en el año de su primer deal)
  const groups = useMemo(() => {
    const map = new Map<string, ItemTabla<Deal>[]>();
    for (const item of items) {
      const y = getYear(item.tipo === 'deal' ? item.deal : item.coinciden[0]);
      if (!map.has(y)) map.set(y, []);
      map.get(y)!.push(item);
    }
    const years = [...map.keys()].sort((a, b) => {
      if (a === 'Sin fecha') return 1;
      if (b === 'Sin fecha') return -1;
      return parseInt(b) - parseInt(a);
    });
    return years.map(y => {
      const grupo = map.get(y)!;
      return { year: y, items: grupo, count: grupo.reduce((n, it) => n + (it.tipo === 'deal' ? 1 : it.coinciden.length), 0) };
    });
  }, [items]);

  const pintar = (item: ItemTabla<Deal>) => {
    if (item.tipo === 'deal') return <DealRow key={item.deal.id} deal={item.deal} onDealClick={onDealClick} onApprove={setApprovingDeal} />;
    const bolsa = bolsaPorId.get(item.bolsaId)!;
    return (
      <CarpetaBolsa
        key={`bolsa-${item.bolsaId}`}
        bolsa={bolsa}
        abierta={abrirCarpetas || carpetasAbiertas.has(item.bolsaId)}
        onToggle={() => toggleCarpeta(item.bolsaId)}
        porId={porId}
        onDealClick={onDealClick}
        onApprove={setApprovingDeal}
        onNuevoProyecto={onNuevoProyectoEnBolsa}
      />
    );
  };

  const colProps = { sortField, sortDir, onSort: handleSort, disabled: sortMode === 'createdAt' };

  return (
    <>
      <div className="bg-card rounded-lg border overflow-x-auto">
        {/* Sort mode toggle */}
        <div className="flex items-center gap-2 px-3 py-2 border-b border-border bg-muted/30">
          <span className="text-xs text-muted-foreground font-medium">Ordenar por:</span>
          <div className="flex items-center rounded-lg border border-border overflow-hidden">
            <button
              onClick={() => setSortMode('createdAt')}
              className={cn(
                'flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium transition-colors',
                sortMode === 'createdAt'
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-card text-muted-foreground hover:bg-muted'
              )}
            >
              <Clock className="w-3 h-3" />
              Último creado
            </button>
            <button
              onClick={() => setSortMode('byField')}
              className={cn(
                'flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium transition-colors',
                sortMode === 'byField'
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-card text-muted-foreground hover:bg-muted'
              )}
            >
              <CalendarCheck className="w-3 h-3" />
              Por columna
            </button>
          </div>
          {sortMode === 'byField' && (
            <span className="text-xs text-muted-foreground italic">Haz clic en los encabezados para ordenar</span>
          )}
        </div>

        <table className="w-full text-sm">
          <thead className="bg-muted/50 border-b border-border">
            <tr>
              <ColHeader label="Deal" field="dealName" {...colProps} />
              <ColHeader label="Cliente" field="client" {...colProps} />
              <ColHeader label="Fase" field="phase" {...colProps} />
              <ColHeader label="Temática" field="tematica" {...colProps} />
              <ColHeader label="Costo cotizado" field="quotedCost" {...colProps} />
              <ColHeader label="Precio cliente" field="clientPrice" {...colProps} />
              <ColHeader label="Moneda" field="currency" {...colProps} />
              <ColHeader label="F. propuesta" field="proposalDate" {...colProps} />
              <ColHeader label="F. aprobación" field="approvalDate" {...colProps} />
              <th className="px-3 py-3 w-20" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {sorted.length === 0 && (
              <tr><td colSpan={10} className="px-4 py-12 text-center text-muted-foreground">Sin deals. Crea el primero.</td></tr>
            )}
            {sortMode === 'createdAt'
              ? items.map(pintar)
              : groups.map(({ year, items: groupItems, count }) => (
                <Fragment key={year}>
                  <YearGroupHeader
                    year={year}
                    count={count}
                    collapsed={collapsedYears.has(year)}
                    onToggle={() => toggleYear(year)}
                  />
                  {!collapsedYears.has(year) && groupItems.map(pintar)}
                </Fragment>
              ))
            }
          </tbody>
        </table>
      </div>

      {approvingDeal && (
        <ApprovalReviewDialog
          open={true}
          onClose={() => setApprovingDeal(null)}
          deal={approvingDeal}
          onApproved={handleApprovalSuccess}
        />
      )}
    </>
  );
}
