import { memo, useState, useEffect, useMemo, useCallback, useDeferredValue, useRef } from 'react';
import { getCotizacionesAdmin, saveCotizacion, importCotizacionesFromCsv } from 'zite-endpoints-sdk';
import type { GetCotizacionesAdminOutputType } from 'zite-endpoints-sdk';
import { uploadFile } from 'zite-file-upload-sdk';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { useConsulta } from '@/hooks/usePantallaCompacta';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from 'sonner';
import { Link2, RefreshCw, Search, ExternalLink, UploadCloud, FileSpreadsheet, X, Loader2 } from 'lucide-react';

type Cotizacion = GetCotizacionesAdminOutputType['cotizaciones'][0];
type Deal = GetCotizacionesAdminOutputType['dealsList'][0];

const fmt = (v: number | null) =>
  v == null ? '—' : new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(v);

// ── Row ───────────────────────────────────────────────────────────────────────
// En pantalla ancha es un renglón de la tabla; en el celular, una tarjeta con lo mismo. Se dibuja solo una de las dos.
// Para que la página no se trabe (Sergio, 23-dic-2026: «está medio lento... se traba»): ningún renglón lleva su propio selector
// de deals (cada selector armaba los 484 deals aunque estuviera cerrado); el botón «Vincular a deal» abre UNA ventanita con
// buscador para toda la página. Los renglones no se vuelven a dibujar si su cotización no cambió (memo).

const CotizRow = memo(function CotizRow({ cotiz, vista, onVincular, onToggleIncluded }: {
  cotiz: Cotizacion;
  vista: 'fila' | 'tarjeta';
  onVincular: (cotiz: Cotizacion) => void;
  onToggleIncluded: (id: string, val: boolean) => Promise<void>;
}) {
  const [toggling, setToggling] = useState(false);

  // Las que esta persona no puede ver (src/lib/cotizacionAccess.ts) se pintan como un renglón gris, sin datos.
  if (cotiz.restricted) {
    return vista === 'tarjeta'
      ? <div className="p-3"><Skeleton className="h-14 w-full" /></div>
      : <tr className="border-b border-border"><td colSpan={7} className="px-4 py-3"><Skeleton className="h-5 w-full" /></td></tr>;
  }

  const nombre = cotiz.cotizacionName || <span className="text-muted-foreground italic">Sin nombre</span>;
  const status = (
    <Badge variant={cotiz.status === 'Aprobada' ? 'default' : 'secondary'} className="text-xs shrink-0">
      {cotiz.status}
    </Badge>
  );
  const incluida = (
    <Switch
      checked={cotiz.included}
      disabled={toggling}
      aria-label="Incluida"
      onCheckedChange={async (val) => {
        setToggling(true);
        try { await onToggleIncluded(cotiz.id, val); }
        finally { setToggling(false); }
      }}
    />
  );
  const vincular = (alto: string) => (
    <Button size="sm" variant="outline" className={`${alto} text-xs gap-1 shrink-0`} onClick={() => onVincular(cotiz)}>
      <Link2 className="w-3 h-3" /> Vincular a deal
    </Button>
  );

  if (vista === 'tarjeta') {
    return (
      <div className="p-3 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <p className="text-sm font-medium text-foreground min-w-0">{nombre}</p>
          {status}
        </div>
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0 leading-tight">
            <p className="text-sm font-semibold tabular-nums">{fmt(cotiz.clientPrice)} <span className="text-xs font-normal text-muted-foreground">a cliente</span></p>
            <p className="text-xs text-muted-foreground tabular-nums">Costo {fmt(cotiz.totalCost)}, {cotiz.currency}</p>
          </div>
          <label className="flex items-center gap-1.5 shrink-0">
            <span className="text-xs text-muted-foreground">Incluida</span>
            {incluida}
          </label>
        </div>
        {cotiz.dealName ? (
          <p className="text-xs text-muted-foreground">Deal: <span className="text-sm text-foreground">{cotiz.dealName}</span></p>
        ) : (
          <div className="flex items-center gap-2">
            <Badge variant="secondary" className="text-xs">Sin deal</Badge>
            {vincular('h-9')}
          </div>
        )}
      </div>
    );
  }

  return (
    <tr className="border-b border-border hover:bg-muted/30 transition-colors">
      <td className="px-4 py-3 text-sm font-medium text-foreground max-w-xs truncate">{nombre}</td>
      <td className="px-4 py-3 text-sm text-muted-foreground">{cotiz.currency}</td>
      <td className="px-4 py-3 text-sm text-right tabular-nums">{fmt(cotiz.totalCost)}</td>
      <td className="px-4 py-3 text-sm text-right tabular-nums font-medium">{fmt(cotiz.clientPrice)}</td>
      <td className="px-4 py-3">
        {cotiz.dealName ? (
          <span className="text-sm text-foreground">{cotiz.dealName}</span>
        ) : (
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant="secondary" className="text-xs shrink-0">Sin deal</Badge>
            {vincular('h-7')}
          </div>
        )}
      </td>
      <td className="px-4 py-3">{status}</td>
      <td className="px-4 py-3">{incluida}</td>
    </tr>
  );
});

// ── Vincular a deal: una sola ventanita con buscador para toda la página ─────────

function VincularDeal({ cotiz, deals, onClose, onLinked }: {
  cotiz: Cotizacion | null;
  deals: Deal[];
  onClose: () => void;
  onLinked: (cotizId: string, dealId: string) => void;
}) {
  const [guardando, setGuardando] = useState(false);
  // Mientras la ventanita se cierra, sigue diciendo el nombre de la cotización (no «sin nombre»).
  const ultima = useRef<Cotizacion | null>(null);
  if (cotiz) ultima.current = cotiz;

  const elegir = async (dealId: string) => {
    if (!cotiz || guardando) return;
    setGuardando(true);
    try {
      await saveCotizacion({ id: cotiz.id, deal: [dealId] });
      toast.success('Cotización vinculada');
      onLinked(cotiz.id, dealId);
      onClose();
    } catch {
      toast.error('Error al vincular');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Dialog open={!!cotiz} onOpenChange={o => { if (!o && !guardando) onClose(); }}>
      {/* En el celular va arriba, para que el teclado no la tape. */}
      <DialogContent className="p-0 gap-0 overflow-hidden w-[calc(100%-2rem)] rounded-lg top-4 translate-y-0 sm:top-[50%] sm:translate-y-[-50%] data-[state=open]:slide-in-from-top-0 sm:data-[state=open]:slide-in-from-top-[48%]">
        <DialogHeader className="px-4 pt-4 pb-3 text-left">
          <DialogTitle className="text-base pr-8">Vincular a un deal</DialogTitle>
          <DialogDescription className="truncate">{ultima.current?.cotizacionName || 'Cotización sin nombre'}</DialogDescription>
        </DialogHeader>
        <Command className="border-t">
          <CommandInput placeholder="Escribe parte del nombre del deal..." className="text-base sm:text-sm" disabled={guardando} />
          <CommandList className="max-h-[50vh] sm:max-h-[320px]">
            <CommandEmpty>Ningún deal se llama así.</CommandEmpty>
            {deals.map(d => (
              <CommandItem
                key={d.id}
                value={`${d.dealName || 'Sin nombre'} ${d.id}`}
                disabled={guardando}
                onSelect={() => elegir(d.id)}
                className="py-2.5"
              >
                {d.dealName || <span className="italic text-muted-foreground">Sin nombre</span>}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
        {guardando && (
          <div className="flex items-center gap-2 px-4 py-2.5 border-t text-xs text-muted-foreground">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Vinculando...
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ── Drag & drop import panel ──────────────────────────────────────────────────

function ImportPanel({ onDone }: { onDone: () => void }) {
  const [isDragging, setIsDragging] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [currency, setCurrency] = useState('MXN');
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<{
    totalCotizaciones: number; matchedCount: number;
    unmatchedNames: string[]; totalLineItems: number;
  } | null>(null);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const dropped = e.dataTransfer.files[0];
    if (dropped) setFile(dropped);
  }, []);

  const handleImport = async () => {
    if (!file) { toast.error('Selecciona un archivo primero'); return; }
    setUploading(true);
    setResult(null);
    try {
      const { fileUrl } = await uploadFile({ data: file, filename: file.name });
      const res = await importCotizacionesFromCsv({ csvUrl: fileUrl, currency });
      setResult(res);
      toast.success(`Importadas ${res.totalCotizaciones} cotizaciones (${res.matchedCount} con deal)`);
      onDone();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Error al importar');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="rounded-xl border border-border bg-card p-4 sm:p-5 space-y-4 max-w-2xl">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-foreground">Importar cotizaciones</p>
        <Select value={currency} onValueChange={setCurrency}>
          <SelectTrigger className="w-24 h-8 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="MXN">MXN</SelectItem>
            <SelectItem value="USD">USD</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Drop zone */}
      <label
        htmlFor="cotiz-file-input"
        onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`flex flex-col items-center justify-center gap-3 border-2 border-dashed rounded-xl p-6 sm:p-10 text-center cursor-pointer transition-all select-none ${
          isDragging
            ? 'border-primary bg-primary/5 scale-[1.01]'
            : file
            ? 'border-green-500/60 bg-green-500/5'
            : 'border-border hover:border-primary/50 hover:bg-muted/30'
        }`}
      >
        <input
          id="cotiz-file-input"
          type="file"
          accept=".csv,.xlsx"
          className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) setFile(f); }}
        />
        {file ? (
          <div className="flex items-center gap-3">
            <FileSpreadsheet className="w-8 h-8 text-green-600 shrink-0" />
            <div className="text-left">
              <p className="text-sm font-medium text-foreground">{file.name}</p>
              <p className="text-xs text-muted-foreground">{(file.size / 1024).toFixed(1)} KB</p>
            </div>
            <button
              type="button"
              className="ml-2 p-1 rounded hover:bg-muted text-muted-foreground hover:text-destructive transition-colors"
              onClick={(e) => { e.preventDefault(); setFile(null); setResult(null); }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <>
            <UploadCloud className={`w-10 h-10 transition-colors ${isDragging ? 'text-primary' : 'text-muted-foreground/40'}`} />
            <div>
              <p className="text-sm font-medium text-foreground">
                {isDragging ? 'Suelta el archivo aquí' : 'Arrastra un archivo o haz clic para seleccionar'}
              </p>
              <p className="text-xs text-muted-foreground mt-1">.csv · .xlsx · máx. 25 MB</p>
            </div>
          </>
        )}
      </label>

      <div className="flex items-center gap-3 flex-wrap">
        <Button size="sm" disabled={!file || uploading} onClick={handleImport} className="gap-2">
          {uploading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <UploadCloud className="w-4 h-4" />}
          {uploading ? 'Importando...' : 'Importar'}
        </Button>
        {result && (
          <p className="text-xs text-muted-foreground">
            ✅ {result.totalCotizaciones} cotizaciones · {result.totalLineItems} items · {result.matchedCount} con deal
            {result.unmatchedNames.length > 0 && (
              <span className="text-amber-600 ml-1">· ⚠️ {result.unmatchedNames.length} sin deal</span>
            )}
          </p>
        )}
      </div>
    </div>
  );
}

// ── Main tab ──────────────────────────────────────────────────────────────────

const POR_TANDA = 100;

export default function CotizacionesTab() {
  const [data, setData] = useState<GetCotizacionesAdminOutputType | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'all' | 'sin-deal' | 'con-deal'>('all');
  const [search, setSearch] = useState('');
  const [showImport, setShowImport] = useState(false);
  const [vinculando, setVinculando] = useState<Cotizacion | null>(null);
  const [cuantas, setCuantas] = useState(POR_TANDA);
  // Tarjetas en el celular y la tableta, tabla en la computadora: se dibuja solo una.
  const ancho = useConsulta('(min-width: 1024px)');
  // La caja de búsqueda responde al momento; la lista se pone al día en cuanto hay un respiro, sin congelar lo que escribes.
  const busqueda = useDeferredValue(search);

  const load = async () => {
    setLoading(true);
    try {
      const res = await getCotizacionesAdmin({});
      setData(res);
    } catch { toast.error('Error al cargar cotizaciones'); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const handleToggleIncluded = useCallback(async (id: string, val: boolean) => {
    await saveCotizacion({ id, included: val });
    setData(prev => prev ? {
      ...prev,
      cotizaciones: prev.cotizaciones.map(c => c.id === id ? { ...c, included: val } : c),
    } : prev);
  }, []);

  const handleLinked = useCallback((cotizId: string, dealId: string) => {
    setData(prev => {
      if (!prev) return prev;
      const deal = prev.dealsList.find(d => d.id === dealId);
      return {
        ...prev,
        cotizaciones: prev.cotizaciones.map(c =>
          c.id === cotizId ? { ...c, dealId, dealName: deal?.dealName ?? '' } : c
        ),
      };
    });
  }, []);

  const abrirVincular = useCallback((c: Cotizacion) => setVinculando(c), []);
  const cerrarVincular = useCallback(() => setVinculando(null), []);

  const filtered = useMemo(() => {
    if (!data) return [];
    let list = data.cotizaciones;
    if (tab === 'sin-deal') list = list.filter(c => !c.dealId && !c.restricted);
    if (tab === 'con-deal') list = list.filter(c => !!c.dealId);
    if (busqueda.trim()) {
      const q = busqueda.toLowerCase();
      list = list.filter(c =>
        c.cotizacionName?.toLowerCase().includes(q) ||
        c.dealName?.toLowerCase().includes(q)
      );
    }
    return list;
  }, [data, tab, busqueda]);

  // Al cambiar de pestaña o de búsqueda se vuelve a empezar con las primeras 100.
  useEffect(() => { setCuantas(POR_TANDA); }, [tab, busqueda]);

  const mostradas = filtered.slice(0, cuantas);
  const faltan = filtered.length - mostradas.length;
  const sinDealCount = data?.cotizaciones.filter(c => !c.dealId && !c.restricted).length ?? 0;
  const actualizando = search !== busqueda;

  const vacio = (
    <>
      <ExternalLink className="w-8 h-8 mx-auto mb-2 opacity-20" />
      No hay cotizaciones que mostrar
    </>
  );
  const pie = !loading && filtered.length > 0 && (
    <div className="flex items-center justify-between gap-3 px-4 py-2 bg-muted/30 border-t border-border text-xs text-muted-foreground">
      <span>
        {faltan > 0 ? `Mostrando ${mostradas.length} de ${filtered.length} cotizaciones` : `${filtered.length} ${filtered.length !== 1 ? 'cotizaciones' : 'cotización'}`}
      </span>
      {faltan > 0 && (
        <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => setCuantas(n => n + POR_TANDA)}>
          Ver {Math.min(POR_TANDA, faltan)} más
        </Button>
      )}
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <p className="hidden sm:block text-sm text-muted-foreground">
          Gestión y vinculación de cotizaciones a deals; las más recientes primero
        </p>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setShowImport(v => !v)} className="gap-2">
            <UploadCloud className="w-4 h-4" />
            {showImport ? 'Ocultar importador' : 'Importar archivo'}
          </Button>
          <Button variant="outline" size="sm" onClick={load} disabled={loading} className="gap-2">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Actualizar
          </Button>
        </div>
      </div>

      {showImport && <ImportPanel onDone={() => { setShowImport(false); load(); }} />}

      {/* Filters */}
      <div className="flex items-center gap-3 flex-wrap">
        <Tabs value={tab} onValueChange={v => setTab(v as typeof tab)}>
          <TabsList>
            <TabsTrigger value="all">Todas {data && `(${data.cotizaciones.length})`}</TabsTrigger>
            <TabsTrigger value="sin-deal">
              Sin deal
              {sinDealCount > 0 && (
                <Badge variant="destructive" className="ml-1.5 text-xs px-1.5 py-0">{sinDealCount}</Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="con-deal">Con deal</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-52 sm:max-w-72">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
          <Input
            className="pl-8 h-9 text-base sm:text-sm"
            placeholder="Buscar cotización o deal..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          {actualizando && <Loader2 className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 animate-spin text-muted-foreground" />}
        </div>
      </div>

      {!ancho ? (
        /* Celular y tableta: tarjetas */
        <div className={`rounded-lg border border-border overflow-hidden bg-card ${actualizando ? 'opacity-70' : ''}`}>
          <div className="divide-y divide-border">
            {loading ? (
              [...Array(5)].map((_, i) => <div key={i} className="p-3"><Skeleton className="h-16 w-full" /></div>)
            ) : filtered.length === 0 ? (
              <div className="px-4 py-12 text-center text-muted-foreground text-sm">{vacio}</div>
            ) : (
              mostradas.map(c => (
                <CotizRow key={c.id} vista="tarjeta" cotiz={c} onVincular={abrirVincular} onToggleIncluded={handleToggleIncluded} />
              ))
            )}
          </div>
          {pie}
        </div>
      ) : (
        /* Computadora: tabla */
        <div className={`rounded-lg border border-border overflow-hidden ${actualizando ? 'opacity-70' : ''}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[820px]">
              <thead className="bg-muted/50 text-muted-foreground border-b border-border">
                <tr>
                  <th className="px-4 py-3 text-left font-medium">Nombre</th>
                  <th className="px-4 py-3 text-left font-medium">Moneda</th>
                  <th className="px-4 py-3 text-right font-medium">Costo Total</th>
                  <th className="px-4 py-3 text-right font-medium">P. Cliente</th>
                  <th className="px-4 py-3 text-left font-medium">Deal vinculado</th>
                  <th className="px-4 py-3 text-left font-medium">Status</th>
                  <th className="px-4 py-3 text-left font-medium">Incluida</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-card">
                {loading ? (
                  [...Array(8)].map((_, i) => (
                    <tr key={i}>
                      <td colSpan={7} className="px-4 py-3"><Skeleton className="h-5 w-full" /></td>
                    </tr>
                  ))
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-16 text-center text-muted-foreground text-sm">{vacio}</td>
                  </tr>
                ) : (
                  mostradas.map(c => (
                    <CotizRow key={c.id} vista="fila" cotiz={c} onVincular={abrirVincular} onToggleIncluded={handleToggleIncluded} />
                  ))
                )}
              </tbody>
            </table>
          </div>
          {pie}
        </div>
      )}

      <VincularDeal cotiz={vinculando} deals={data?.dealsList ?? []} onClose={cerrarVincular} onLinked={handleLinked} />
    </div>
  );
}
