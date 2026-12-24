import { useState, useEffect, useMemo } from 'react';
import { useAuth } from 'zite-auth-sdk';
import { getBolsas, getDeals, GetDealsOutputType, saveDeal, setDealBolsa } from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { LayoutGrid, Table2, Plus, TrendingUp, Search, X, ChevronDown, CalendarRange, Check, FileSpreadsheet, Loader2, FolderPlus, Wallet } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from 'sonner';
import DealKanban from '../components/commercial/DealKanban';
import DealTable from '../components/commercial/DealTable';
import DealDetailSheet from '../components/commercial/DealDetailSheet';
import { PHASE_COLOR_MAP, PHASES, CURRENCIES } from '../components/commercial/dealUtils';
import { exportDealsExcel } from '../lib/exportDealsExcel';
import { toMXN } from '../lib/commercial-dashboard/metrics';
import { getEffectiveDate } from '../lib/commercial-dashboard/filters';
import type { DateReference } from '../lib/commercial-dashboard/types';
import { OPCIONES_FILTRO_COTIZACION, pasaFiltroCotizacion, type FiltroCotizacion } from '../lib/comercial/cotizacionDelDeal';
import BolsaDialog from '../components/commercial/bolsas/BolsaDialog';
import BolsasVista from '../components/commercial/bolsas/BolsasVista';
import type { Bolsa } from '../lib/bolsas';

// Exclusivo para Sergio, a su pedido explícito — no es un rol, es una
// excepción puntual para esta sola persona (mismo patrón que
// TOOLS_ALLOWED_EMAILS en ProjectHubPage.tsx). Todo lo que exporta ya lo
// puede ver este usuario en pantalla (getDeals no cambia), así que basta
// con ocultar el botón en el front — no hay un endpoint nuevo que proteger.
const EXPORT_EXCEL_ALLOWED_EMAILS = ['sergio@sapience.com.mx'];


type Deal = GetDealsOutputType['deals'][0];

const emptyDeal: Deal = { id: '', dealName: undefined, phase: 'Prospecto', client: undefined, projectType: undefined, tematica: undefined, owner: undefined, proposalDate: undefined, approvalDate: undefined, currency: 'MXN 🇲🇽', clientPrice: undefined, taxesPct: undefined, retencionesPct: undefined, quotedCost: undefined, notes: undefined };

export default function CommercialPage() {
  const { user } = useAuth();
  const canExportExcel = !!(user?.email && EXPORT_EXCEL_ALLOWED_EMAILS.includes(user.email));
  const [exporting, setExporting] = useState(false);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<'kanban' | 'table' | 'bolsas'>('table');
  const [selectedDeal, setSelectedDeal] = useState<Deal | null>(null);

  // Bolsas de dinero (docs/bolsas.md): se leen aparte; si fallan o faltan las tablas, los deals salen como siempre.
  const [bolsas, setBolsas] = useState<Bolsa[]>([]);
  const [bolsasActivas, setBolsasActivas] = useState(true);
  const [bolsaDialog, setBolsaDialog] = useState<{ bolsa: Bolsa | null } | null>(null);
  // «Nuevo proyecto con esta bolsa»: el deal nuevo se mete a la bolsa en cuanto se guarda por primera vez.
  const [bolsaPendiente, setBolsaPendiente] = useState<Bolsa | null>(null);
  const cargarBolsas = () => getBolsas({})
    .then((r: { disponible: boolean; bolsas: Bolsa[] }) => { setBolsas(r.bolsas); setBolsasActivas(r.disponible); })
    .catch(() => { setBolsas([]); setBolsasActivas(false); });

  // Filters
  const [search, setSearch] = useState('');
  const [filterClient, setFilterClient] = useState<string>('');
  const [filterPhases, setFilterPhases] = useState<string[]>([]);
  const [filterCurrency, setFilterCurrency] = useState<string>('');
  const [filterCotizacion, setFilterCotizacion] = useState<FiltroCotizacion>('');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');
  // A cuál fecha aplica el rango de arriba — mismo concepto y mismos dos
  // valores que ya usa el Dashboard Comercial (CommercialDashboardFilters.tsx),
  // con fallback a la otra fecha si la elegida viene vacía (getEffectiveDate).
  const [dateRef, setDateRef] = useState<DateReference>('proposalDate');
  // Monto — se compara en MXN (mismo toMXN que ya usa el Dashboard para
  // Revenue) para que un filtro de "más de $1M" tenga sentido sin importar
  // si el deal está en MXN o USD.
  const [filterAmountMin, setFilterAmountMin] = useState('');
  const [filterAmountMax, setFilterAmountMax] = useState('');

  // Popover open state
  const [clientOpen, setClientOpen] = useState(false);
  const [phaseOpen, setPhaseOpen] = useState(false);
  const [dateOpen, setDateOpen] = useState(false);
  const [amountOpen, setAmountOpen] = useState(false);

  const load = async () => {
    setLoading(true);
    try { const [d] = await Promise.all([getDeals({}), cargarBolsas()]); setDeals(d.deals); }
    catch { toast.error('Error al cargar deals'); }
    finally { setLoading(false); }
  };

  const nuevoProyectoEnBolsa = (b: Bolsa) => {
    const currency = b.moneda === 'USD' ? 'USD 🇺🇸' : b.moneda === 'EUR' ? 'EUR 🇪🇺' : 'MXN 🇲🇽';
    setBolsaPendiente(b);
    setSelectedDeal({ ...emptyDeal, client: b.cliente ?? undefined, currency });
  };
  const abrirDealPorId = (id: string) => {
    const d = deals.find(x => x.id === id);
    if (d) setSelectedDeal(d);
  };

  useEffect(() => { load(); }, []);

  const handleStatusChange = async (dealId: string, newPhase: string) => {
    await saveDeal({ id: dealId, phase: newPhase });
    setDeals(prev => prev.map(d => d.id === dealId ? { ...d, phase: newPhase } : d));
  };

  const handleDealUpdated = (updated: Deal) => {
    // El primer guardado de un deal nacido con «Nuevo proyecto con esta bolsa»: se le ponen el cliente y la moneda de la bolsa y se mete a ella.
    if (bolsaPendiente && updated.id && !deals.some(d => d.id === updated.id)) {
      const b = bolsaPendiente;
      setBolsaPendiente(null);
      const currency = b.moneda === 'USD' ? 'USD 🇺🇸' : b.moneda === 'EUR' ? 'EUR 🇪🇺' : 'MXN 🇲🇽';
      void (async () => {
        try {
          await saveDeal({ id: updated.id, currency, ...(b.cliente && !updated.client ? { client: b.cliente } : {}) });
          const r = await setDealBolsa({ dealId: updated.id, bolsaId: b.id, rol: 'usa' });
          const conBolsa = { ...updated, currency, client: updated.client || b.cliente || undefined, bolsaId: b.id, bolsaNombre: b.nombre, bolsaRol: 'usa' as const };
          setDeals(prev => prev.map(d => (d.id === updated.id ? conBolsa : d)));
          setSelectedDeal(prev => (prev && prev.id === updated.id ? { ...prev, ...conBolsa } : prev));
          toast.success(`Se paga con la bolsa «${b.nombre}»`);
          if (r.aviso) toast.warning(r.aviso, { duration: 8000 });
          void cargarBolsas();
        } catch (e) {
          toast.error(e instanceof Error ? e.message : 'No se pudo meter a la bolsa; hazlo desde el bloque «Bolsa» del deal');
        }
      })();
    }
    setDeals(prev => {
      const idx = prev.findIndex(d => d.id === updated.id);
      if (idx >= 0) return prev.map((d, i) => i === idx ? updated : d);
      return [...prev, updated];
    });
    setSelectedDeal(updated);
  };

  const uniqueClients = useMemo(() =>
    [...new Set(deals.map(d => d.client).filter((c): c is string => !!c))].sort(),
    [deals]
  );

  const hasFilters = !!search || !!filterClient || filterPhases.length > 0 || !!filterCurrency || !!filterCotizacion || !!filterDateFrom || !!filterDateTo || !!filterAmountMin || !!filterAmountMax;

  const clearFilters = () => {
    setSearch('');
    setFilterClient('');
    setFilterPhases([]);
    setFilterCurrency('');
    setFilterCotizacion('');
    setFilterDateFrom('');
    setFilterDateTo('');
    setFilterAmountMin('');
    setFilterAmountMax('');
  };

  const filteredDeals = useMemo(() => {
    return deals.filter(d => {
      if (search.trim()) {
        const q = search.toLowerCase();
        const match =
          d.dealName?.toLowerCase().includes(q) ||
          d.client?.toLowerCase().includes(q) ||
          d.tematica?.toLowerCase().includes(q) ||
          d.projectType?.toLowerCase().includes(q) ||
          (Array.isArray(d.owner) ? d.owner.join(' ') : d.owner ?? '').toLowerCase().includes(q);
        if (!match) return false;
      }
      if (filterClient && d.client !== filterClient) return false;
      if (filterPhases.length > 0 && !filterPhases.includes(d.phase ?? '')) return false;
      if (filterCurrency && d.currency !== filterCurrency) return false;
      if (!pasaFiltroCotizacion(d, filterCotizacion)) return false;
      // Mismo criterio de siempre: un deal sin la fecha elegida no se
      // excluye por el filtro (antes era así para proposalDate a secas;
      // getEffectiveDate solo cambia CUÁL fecha se usa, no esa leniencia).
      if (filterDateFrom || filterDateTo) {
        const dateStr = getEffectiveDate(d, dateRef);
        if (dateStr) {
          if (filterDateFrom && dateStr < filterDateFrom) return false;
          if (filterDateTo && dateStr > filterDateTo) return false;
        }
      }
      if (filterAmountMin || filterAmountMax) {
        const amountMXN = toMXN(d).revenue;
        if (filterAmountMin && amountMXN < Number(filterAmountMin)) return false;
        if (filterAmountMax && amountMXN > Number(filterAmountMax)) return false;
      }
      return true;
    });
  }, [deals, search, filterClient, filterPhases, filterCurrency, filterCotizacion, filterDateFrom, filterDateTo, dateRef, filterAmountMin, filterAmountMax]);

  const togglePhase = (phase: string) => {
    setFilterPhases(prev =>
      prev.includes(phase) ? prev.filter(p => p !== phase) : [...prev, phase]
    );
  };

  const [exportPopoverOpen, setExportPopoverOpen] = useState(false);

  const handleExportExcel = async (source: Deal[]) => {
    setExportPopoverOpen(false);
    setExporting(true);
    try {
      const count = await exportDealsExcel(source);
      toast.success(`Se exportaron ${count} deal${count === 1 ? '' : 's'} a Excel`);
    } catch {
      toast.error('Error al exportar a Excel');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="p-6 space-y-5">
      {/* Header */}
      {/* En el celular los botones bajan a su propio renglón (lado a lado no cabían y la página se recorría de lado). */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2"><TrendingUp className="w-5 h-5 text-primary" /> Comercial / Deals</h2>
          <p className="text-sm text-muted-foreground">{filteredDeals.length} de {deals.length} deals</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex border rounded-lg overflow-hidden">
            <Button variant={view === 'kanban' ? 'secondary' : 'ghost'} size="sm" className="rounded-none gap-1.5" onClick={() => setView('kanban')}>
              <LayoutGrid className="w-4 h-4" /> Kanban
            </Button>
            <Button variant={view === 'table' ? 'secondary' : 'ghost'} size="sm" className="rounded-none gap-1.5" onClick={() => setView('table')}>
              <Table2 className="w-4 h-4" /> Tabla
            </Button>
            {bolsasActivas && (
              <Button variant={view === 'bolsas' ? 'secondary' : 'ghost'} size="sm" className="rounded-none gap-1.5" onClick={() => setView('bolsas')}>
                <Wallet className="w-4 h-4" /> Bolsas
              </Button>
            )}
          </div>
          {canExportExcel && (
            <Popover open={exportPopoverOpen} onOpenChange={setExportPopoverOpen}>
              <PopoverTrigger asChild>
                <Button variant="outline" disabled={exporting} className="gap-2" onClick={() => setExportPopoverOpen(true)}>
                  {exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4" />}
                  Exportar a Excel
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-72">
                <p className="text-sm font-semibold">¿Qué quieres exportar?</p>
                <div className="flex flex-col gap-2 mt-3">
                  <Button variant="outline" className="justify-start" onClick={() => handleExportExcel(filteredDeals)}>
                    Vista actual ({filteredDeals.length})
                  </Button>
                  <Button variant="outline" className="justify-start" onClick={() => handleExportExcel(deals)}>
                    Toda la base ({deals.length})
                  </Button>
                </div>
              </PopoverContent>
            </Popover>
          )}
          {bolsasActivas && (
            <Button variant="outline" onClick={() => setBolsaDialog({ bolsa: null })} className="gap-2">
              <FolderPlus className="w-4 h-4" /> Nueva bolsa
            </Button>
          )}
          <Button onClick={() => { setBolsaPendiente(null); setSelectedDeal({ ...emptyDeal }); }} className="gap-2">
            <Plus className="w-4 h-4" /> Nuevo Deal
          </Button>
        </div>
      </div>

      {/* Filter bar (no aplica a la vista «Bolsas», que muestra todas) */}
      <div className={`flex flex-wrap gap-2 items-center ${view === 'bolsas' ? 'hidden' : ''}`}>
        {/* Search */}
        <div className="relative min-w-[200px] flex-1 max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          <Input
            className="pl-9 pr-9 h-9"
            placeholder="Buscar por nombre, cliente..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          {search && (
            <button onClick={() => setSearch('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Cliente */}
        <Popover open={clientOpen} onOpenChange={setClientOpen}>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="h-9 gap-1.5 font-normal">
              {filterClient || 'Cliente'}
              <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-56 p-0" align="start">
            <Command>
              <CommandInput placeholder="Buscar cliente..." />
              <CommandList>
                <CommandEmpty>Sin resultados</CommandEmpty>
                <CommandGroup>
                    <CommandList>
<CommandItem onSelect={() => { setFilterClient(''); setClientOpen(false); }}>
                    <Check className={`w-4 h-4 mr-2 ${!filterClient ? 'opacity-100' : 'opacity-0'}`} />
                    Todos los clientes
                  </CommandItem>
{uniqueClients.map(c => (
                    <CommandItem key={c} onSelect={() => { setFilterClient(c); setClientOpen(false); }}>
                      <Check className={`w-4 h-4 mr-2 ${filterClient === c ? 'opacity-100' : 'opacity-0'}`} />
                      {c}
                    </CommandItem>
                  ))}
                    </CommandList>
                  </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>

        {/* Fase */}
        <Popover open={phaseOpen} onOpenChange={setPhaseOpen}>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="h-9 gap-1.5 font-normal">
              {filterPhases.length === 0 ? 'Fase' : `${filterPhases.length} fase${filterPhases.length > 1 ? 's' : ''}`}
              <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-52 p-2" align="start">
            <div className="space-y-1">
              {PHASES.map(p => (
                <button
                  key={p.key}
                  onClick={() => togglePhase(p.key)}
                  className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-muted text-sm transition-colors"
                >
                  <div className={`w-4 h-4 rounded border flex items-center justify-center flex-shrink-0 ${filterPhases.includes(p.key) ? 'bg-primary border-primary' : 'border-border'}`}>
                    {filterPhases.includes(p.key) && <Check className="w-3 h-3 text-primary-foreground" />}
                  </div>
                  <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: PHASE_COLOR_MAP[p.key] }} />
                  {p.key}
                </button>
              ))}
              {filterPhases.length > 0 && (
                <button onClick={() => setFilterPhases([])} className="w-full text-xs text-muted-foreground hover:text-foreground px-2 py-1 text-left mt-1">
                  Limpiar selección
                </button>
              )}
            </div>
          </PopoverContent>
        </Popover>

        {/* Moneda */}
        <Select value={filterCurrency || '__all__'} onValueChange={v => setFilterCurrency(v === '__all__' ? '' : v)}>
          <SelectTrigger className="h-9 w-[130px] font-normal text-sm">
            <SelectValue placeholder="Moneda" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">Todas</SelectItem>
            {CURRENCIES.map(c => (
              <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Cotización: deals sin cotización o con ninguna marcada «Incluida» (src/lib/comercial/cotizacionDelDeal.ts) */}
        <Select value={filterCotizacion || '__all__'} onValueChange={v => setFilterCotizacion(v === '__all__' ? '' : v as FiltroCotizacion)}>
          <SelectTrigger className={`h-9 w-[170px] font-normal text-sm ${filterCotizacion ? 'border-primary text-primary' : ''}`}>
            <SelectValue placeholder="Cotización" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">Cotización: todas</SelectItem>
            {OPCIONES_FILTRO_COTIZACION.map(o => (
              <SelectItem key={o.valor} value={o.valor}>{o.texto}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Fecha */}
        <Popover open={dateOpen} onOpenChange={setDateOpen}>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className={`h-9 gap-1.5 font-normal ${(filterDateFrom || filterDateTo) ? 'border-primary text-primary' : ''}`}>
              <CalendarRange className="w-4 h-4" />
              {filterDateFrom || filterDateTo
                ? `${filterDateFrom || '…'} → ${filterDateTo || '…'}`
                : dateRef === 'approvalDate' ? 'Fecha de ganada' : 'Fecha de propuesta'}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-64 p-3 space-y-3" align="start">
            {/* Mismo par de valores/etiquetas que ya usa el Dashboard Comercial
                (CommercialDashboardFilters.tsx) para no inventar otro criterio
                de "cuál fecha cuenta". */}
            <div className="flex rounded-md border overflow-hidden text-xs">
              <button
                onClick={() => setDateRef('proposalDate')}
                className={`flex-1 py-1.5 font-medium transition-colors ${dateRef === 'proposalDate' ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`}
              >
                📅 Propuesta
              </button>
              <button
                onClick={() => setDateRef('approvalDate')}
                className={`flex-1 py-1.5 font-medium transition-colors ${dateRef === 'approvalDate' ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`}
              >
                ✅ Ganada
              </button>
            </div>
            <div className="space-y-2">
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">Desde</label>
                <Input type="date" className="h-8 text-sm" value={filterDateFrom} onChange={e => setFilterDateFrom(e.target.value)} />
              </div>
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">Hasta</label>
                <Input type="date" className="h-8 text-sm" value={filterDateTo} onChange={e => setFilterDateTo(e.target.value)} />
              </div>
            </div>
            {(filterDateFrom || filterDateTo) && (
              <button onClick={() => { setFilterDateFrom(''); setFilterDateTo(''); }} className="text-xs text-muted-foreground hover:text-foreground">
                Limpiar fechas
              </button>
            )}
          </PopoverContent>
        </Popover>

        {/* Monto — en MXN equivalente (mismo toMXN del Dashboard) para que el
            rango tenga sentido sin importar si el deal es MXN o USD. */}
        <Popover open={amountOpen} onOpenChange={setAmountOpen}>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className={`h-9 gap-1.5 font-normal ${(filterAmountMin || filterAmountMax) ? 'border-primary text-primary' : ''}`}>
              {filterAmountMin || filterAmountMax
                ? `$${filterAmountMin || '0'} → $${filterAmountMax || '…'}`
                : 'Monto'}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-64 p-3 space-y-3" align="start">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Monto (MXN equivalente)</p>
            <div className="space-y-2">
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">Mínimo</label>
                <Input type="number" placeholder="0" className="h-8 text-sm" value={filterAmountMin} onChange={e => setFilterAmountMin(e.target.value)} />
              </div>
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">Máximo</label>
                <Input type="number" placeholder="Sin tope" className="h-8 text-sm" value={filterAmountMax} onChange={e => setFilterAmountMax(e.target.value)} />
              </div>
            </div>
            {(filterAmountMin || filterAmountMax) && (
              <button onClick={() => { setFilterAmountMin(''); setFilterAmountMax(''); }} className="text-xs text-muted-foreground hover:text-foreground">
                Limpiar monto
              </button>
            )}
          </PopoverContent>
        </Popover>

        {/* Clear all */}
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-9 gap-1.5 text-muted-foreground" onClick={clearFilters}>
            <X className="w-3.5 h-3.5" /> Limpiar filtros
          </Button>
        )}
      </div>

      {/* Pipeline phases overview */}
      {!loading && view !== 'bolsas' && (
        <div className="flex gap-2 flex-wrap">
          {Object.entries(
            filteredDeals.reduce((acc, d) => ({ ...acc, [d.phase ?? 'Prospecto']: (acc[d.phase ?? 'Prospecto'] ?? 0) + 1 }), {} as Record<string, number>)
          ).map(([phase, count]) => (
            <div key={phase} className="flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-medium"
              style={{ borderColor: PHASE_COLOR_MAP[phase] + '60', color: PHASE_COLOR_MAP[phase] }}>
              <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: PHASE_COLOR_MAP[phase] }} />
              {phase} ({count})
            </div>
          ))}
        </div>
      )}

      {/* Main view */}
      {loading ? (
        <div className="grid grid-cols-6 gap-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-64 rounded-xl" />)}</div>
      ) : view === 'bolsas' ? (
        <BolsasVista
          bolsas={bolsas}
          disponible={bolsasActivas}
          onAbrirDeal={abrirDealPorId}
          onNuevoProyecto={nuevoProyectoEnBolsa}
          onNuevaBolsa={() => setBolsaDialog({ bolsa: null })}
          onEditar={b => setBolsaDialog({ bolsa: b })}
          onBorrada={load}
        />
      ) : view === 'kanban' ? (
        <DealKanban deals={filteredDeals} onDealClick={setSelectedDeal} onStatusChange={handleStatusChange}
          onNewDeal={phase => setSelectedDeal({ ...emptyDeal, phase })} />
      ) : (
        <DealTable
          deals={filteredDeals}
          onDealClick={setSelectedDeal}
          onDealApproved={handleDealUpdated}
          bolsas={bolsas}
          todos={deals}
          abrirCarpetas={!!search.trim()}
          onNuevoProyectoEnBolsa={nuevoProyectoEnBolsa}
        />
      )}

      {selectedDeal !== null && (
        <DealDetailSheet deal={selectedDeal} isOpen={true} onClose={() => {
            setSelectedDeal(null);
            setBolsaPendiente(null);
            // Un precio o una fase que cambió mueve lo que queda en su bolsa.
            void cargarBolsas();
            // Con el filtro «Cotización» puesto, al cerrar un deal se vuelven a contar sus cotizaciones sin parpadeo:
            // si le acabas de agregar una, sale de la lista de «Sin cotización».
            if (filterCotizacion) getDeals({}).then(d => setDeals(d.deals)).catch(() => {});
          }}
          onDealUpdated={handleDealUpdated} onDeleted={() => { load(); setSelectedDeal(null); }}
          existingClients={uniqueClients} />
      )}

      {bolsaDialog && (
        <BolsaDialog
          abierta
          onCerrar={() => setBolsaDialog(null)}
          deals={deals}
          bolsa={bolsaDialog.bolsa}
          clienteSugerido={filterClient || undefined}
          onGuardada={() => { void load(); setView(v => (v === 'kanban' ? 'table' : v)); }}
        />
      )}
    </div>
  );
}
