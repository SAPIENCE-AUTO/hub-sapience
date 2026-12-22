import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from 'zite-auth-sdk';
import { getCollectionProcesses, getCobranzaDeals } from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Landmark, Plus, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { TEAL } from '@/lib/toolColors';
import {
  TEXTO_ANTIGUEDAD, antiguedadDeProceso, descripcionOrden, hoyLocal, medianaDiasDeCobro, normalizarMoneda, ordenarFacturas, resumenPorCobrar, siguienteOrden, tramoDe,
  type Antiguedad, type ColumnaOrden, type Moneda, type Orden,
} from '@/lib/cobranza/resumen';
import {
  agruparPorDeal, cumpleFiltroDeal, ordenarDeals, resumenGlobalDeals, type DealFacturable, type FiltroDeals, type ResumenDeal,
} from '@/lib/cobranza/porDeal';
import ResumenPorCobrar from '@/components/cobranza/ResumenPorCobrar';
import ResumenPorDeal from '@/components/cobranza/ResumenPorDeal';
import BandaFaltaFacturar from '@/components/cobranza/BandaFaltaFacturar';
import BandaAlegra from '@/components/cobranza/BandaAlegra';
import { BotonTraerDeAlegra, LineaAlegra } from '@/components/cobranza/LineaAlegra';
import { useAlegraCobranza } from '@/components/cobranza/useAlegraCobranza';
import TablaProcesos, { type ProcesoFila } from '@/components/cobranza/TablaProcesos';
import TablaPorDeal from '@/components/cobranza/TablaPorDeal';
import GraficaMensual from '@/components/cobranza/GraficaMensual';
import BarraFiltros from '@/components/cobranza/BarraFiltros';
import { SIN_FILTROS, aplicarFiltros, claveCliente, esDelMes, hayFiltros, type Filtros } from '@/lib/cobranza/filtros';
import FacturaDetalle from '@/components/cobranza/FacturaDetalle';
import FacturasDelDeal from '@/components/cobranza/FacturasDelDeal';
import ElegirDealDialog from '@/components/cobranza/ElegirDealDialog';
import RegistrarFacturaDialog from '@/components/cobranza/RegistrarFacturaDialog';
import type { FiltroLista } from '@/components/cobranza/tramos';

type Vista = 'factura' | 'deal';

// Las fichas de las facturas pendientes; lo pagado tiene su propia lista («Pagadas»), así que «Todas» no lo incluye.
const FICHAS: { id: FiltroLista; texto: string }[] = [
  { id: 'todos', texto: 'Todas' },
  { id: 'atrasado', texto: 'Atrasadas' },
  { id: 'semana', texto: 'Esta semana' },
  { id: 'por_vencer', texto: 'Por vencer' },
  { id: 'sin_fecha', texto: 'Sin fecha' },
  { id: 'por_iniciar', texto: 'Por iniciar' },
];

const FICHAS_DEAL: { id: FiltroDeals; texto: string }[] = [
  { id: 'todos', texto: 'Todos' },
  { id: 'falta_facturar', texto: 'Falta facturar' },
  { id: 'con_atraso', texto: 'Con atraso' },
  { id: 'completos', texto: 'Completos' },
];

// Sin acentos ni mayúsculas, para que «Alfa», «alfa» y «Álfa» busquen lo mismo.
const plano = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function Ficha({ activa, onClick, texto, cuenta }: { activa: boolean; onClick: () => void; texto: string; cuenta: number }) {
  return (
    <button
      type="button"
      aria-pressed={activa}
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${activa ? 'text-white border-transparent' : 'bg-background border-border hover:bg-muted/50'}`}
      style={activa ? { backgroundColor: TEAL } : undefined}
    >
      {texto}<span className={activa ? 'opacity-75' : 'text-muted-foreground'}>{cuenta}</span>
    </button>
  );
}

export default function CobranzaPage() {
  const { user } = useAuth();
  const [vista, setVista] = useState<Vista>('factura');
  const [procesos, setProcesos] = useState<ProcesoFila[]>([]);
  const [deals, setDeals] = useState<DealFacturable[]>([]);
  const [empresas, setEmpresas] = useState<{ id: string; name: string }[]>([]);
  const [cargando, setCargando] = useState(true);
  const [busqueda, setBusqueda] = useState('');
  // «todos» = las pendientes; 'cobrado' = la lista de pagadas.
  const [filtro, setFiltro] = useState<FiltroLista>('todos');
  // Un grupo de antigüedad solo existe dentro de «Atrasadas»; null = todas las atrasadas.
  const [antiguedad, setAntiguedad] = useState<Antiguedad | null>(null);
  // null = por urgencia; lo demás sale de tocar un encabezado de la lista.
  const [orden, setOrden] = useState<Orden | null>(null);
  const [filtroDeal, setFiltroDeal] = useState<FiltroDeals>('todos');
  const [monedaElegida, setMonedaElegida] = useState<Moneda | null>(null);
  const [facturaAbierta, setFacturaAbierta] = useState<string | null>(null);
  const [dealAbierto, setDealAbierto] = useState<string | null>(null);
  const [eligiendoDeal, setEligiendoDeal] = useState(false);
  const [registrarDe, setRegistrarDe] = useState<ResumenDeal | null>(null);
  const hoy = useMemo(() => hoyLocal(), []);

  const cargar = useCallback(async () => {
    const [lista, dl] = await Promise.allSettled([getCollectionProcesses({}), getCobranzaDeals({})]);
    if (lista.status === 'fulfilled') {
      setProcesos(lista.value.processes);
    } else {
      toast.error((lista.reason as Error)?.message ?? 'No se pudo cargar la cobranza');
      setProcesos([]);
    }
    if (dl.status === 'fulfilled') {
      setDeals(dl.value.deals);
      setEmpresas(dl.value.billingEntities);
    } else {
      setDeals([]);
    }
    setCargando(false);
  }, []);

  useEffect(() => { cargar(); }, [cargar]);
  // Alegra (docs/cobranza.md, «Alegra»): la línea de arriba, «Traer de Alegra» y «Para revisar»; lo que cambie en Cobranza recarga la lista.
  const alegra = useAlegraCobranza(cargar);

  // La barra de filtros manda en las cifras, la gráfica y la lista; `mes` es el que se tocó en la gráfica y solo aparta la lista.
  const [filtros, setFiltros] = useState<Filtros>(SIN_FILTROS);
  const [mes, setMes] = useState<string | null>(null);
  const lista = useRef<HTMLElement>(null);
  // La lista queda debajo de las tarjetas y de «Para revisar»: al tocar un mes se baja hasta ella.
  useEffect(() => { if (mes) lista.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [mes]);
  const vistos = useMemo(() => aplicarFiltros(procesos, filtros, monedaElegida, hoy), [procesos, filtros, monedaElegida, hoy]);
  const ponerFiltros = (f: Filtros) => { setFiltros(f); setMes(null); };
  const ponerMoneda = (m: Moneda | null) => { setMonedaElegida(m); setMes(null); };
  const clientes = useMemo(() => {
    const m = new Map<string, string>();
    for (const x of [...procesos.map(p => p.client), ...deals.map(d => d.client)]) if (x && !m.has(claveCliente(x))) m.set(claveCliente(x), x.trim());
    return [...m].map(([clave, nombre]) => ({ clave, nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }, [procesos, deals]);

  // Si no hay nada por cobrar en pesos pero sí en dólares, se abre en dólares.
  const moneda: Moneda = monedaElegida ?? (resumenPorCobrar(vistos, hoy, 'MXN').total === 0 && resumenPorCobrar(vistos, hoy, 'USD').total > 0 ? 'USD' : 'MXN');

  // — Por factura —
  const enPagadas = filtro === 'cobrado';
  // Al irse a otro filtro, el grupo de antigüedad se apaga: solo tiene sentido dentro de «Atrasadas».
  const cambiarFiltro = (f: FiltroLista) => { setFiltro(f); if (f !== 'atrasado') setAntiguedad(null); };

  const cuentas = useMemo(() => {
    const c: Record<string, number> = {};
    for (const p of vistos) { const t = tramoDe(p, hoy).tramo; c[t] = (c[t] ?? 0) + 1; }
    c.todos = vistos.length - (c.cobrado ?? 0);
    return c;
  }, [vistos, hoy]);

  // Los contadores de la lista cuentan lo que la lista puede enseñar: con un mes tocado, solo lo de ese mes (ahí «Pendientes» incluye lo cobrado).
  const cuentasLista = useMemo(() => {
    if (!mes) return cuentas;
    const c: Record<string, number> = {};
    const delMes = vistos.filter(p => esDelMes(p, mes, moneda, hoy));
    for (const p of delMes) { const t = tramoDe(p, hoy).tramo; c[t] = (c[t] ?? 0) + 1; }
    c.todos = delMes.length;
    return c;
  }, [cuentas, vistos, mes, moneda, hoy]);

  const filtrados = useMemo(() => {
    const q = plano(busqueda.trim());
    const visibles = vistos.filter(p => {
      const tramo = tramoDe(p, hoy).tramo;
      // Con un mes de la gráfica, «Pendientes» enseña todo lo de ese mes, también lo ya cobrado.
      if (mes && !esDelMes(p, mes, moneda, hoy)) return false;
      if (filtro === 'todos' ? !mes && tramo === 'cobrado' : tramo !== filtro) return false;
      if (filtro === 'atrasado' && antiguedad && antiguedadDeProceso(p, hoy) !== antiguedad) return false;
      return !q || plano(`${p.projectCode ?? ''} ${p.client ?? ''} ${p.legalName ?? ''} ${p.dealName ?? ''} ${p.invoiceNumber ?? ''}`).includes(q);
    });
    return ordenarFacturas(visibles, hoy, orden);
  }, [vistos, mes, moneda, busqueda, filtro, antiguedad, orden, hoy]);

  // Lo que tardan en pagar, de la factura al cobro: lo que más sirve para planear el flujo.
  const cobroTipico = useMemo(() => medianaDiasDeCobro(vistos.filter(p => tramoDe(p, hoy).tramo === 'cobrado')), [vistos, hoy]);
  // La tarjeta de arriba cuenta una moneda a la vez, pero la lista trae las dos: se dice cuántas son de la otra para que las cuentas cuadren.
  const enOtraMoneda = filtrados.filter(p => normalizarMoneda(p.currency) !== moneda).length;

  // — Por deal —
  const resumenes = useMemo(() => ordenarDeals(agruparPorDeal(deals, procesos, hoy)), [deals, procesos, hoy]);
  // En «Por deal» aplican cliente y moneda; lo facturado de cada deal siempre se calcula con todas sus facturas.
  const delCliente = useMemo(() => (filtros.clientes.length ? resumenes.filter(r => filtros.clientes.includes(claveCliente(r.deal.client))) : resumenes), [resumenes, filtros.clientes]);
  const resumenesVistos = useMemo(() => (monedaElegida ? delCliente.filter(r => r.moneda === monedaElegida) : delCliente), [delCliente, monedaElegida]);
  const global = useMemo(() => resumenGlobalDeals(delCliente, moneda), [delCliente, moneda]);
  const globalOtra = useMemo(() => resumenGlobalDeals(delCliente, moneda === 'MXN' ? 'USD' : 'MXN'), [delCliente, moneda]);
  const terminados = useMemo(
    () => (['MXN', 'USD'] as Moneda[]).map(m => ({ moneda: m, ...resumenGlobalDeals(resumenes, m).terminadosConFalta })).filter(t => t.cuenta > 0),
    [resumenes],
  );
  const cuentasDeal = useMemo(() => {
    const c: Record<FiltroDeals, number> = { todos: resumenesVistos.length, falta_facturar: 0, con_atraso: 0, completos: 0 };
    for (const f of ['falta_facturar', 'con_atraso', 'completos'] as const) c[f] = resumenesVistos.filter(r => cumpleFiltroDeal(r, f)).length;
    return c;
  }, [resumenesVistos]);
  const dealsFiltrados = useMemo(() => {
    const q = plano(busqueda.trim());
    return resumenesVistos.filter(r => cumpleFiltroDeal(r, filtroDeal)
      && (!q || plano(`${r.deal.name ?? ''} ${r.deal.client ?? ''} ${r.deal.projects.map(p => p.projectCode).join(' ')}`).includes(q)));
  }, [resumenesVistos, busqueda, filtroDeal]);
  const sinDeal = useMemo(() => procesos.filter(p => !p.dealId && tramoDe(p, hoy).tramo !== 'por_iniciar').length, [procesos, hoy]);

  // Este módulo solo aparece en el menú para Owner o Finanzas (Layout.tsx), pero el candado real está en cada endpoint.
  if (user && user.role !== 'Owner' && user.purchaseLevel !== 'Finanzas') {
    return <div className="p-6"><p className="text-sm text-muted-foreground">No tienes permisos para ver este módulo.</p></div>;
  }

  const activos = vistos.length - (cuentas.cobrado ?? 0);
  const atrasados = cuentas.atrasado ?? 0;
  const dealSeleccionado = dealAbierto ? resumenes.find(r => r.deal.id === dealAbierto)?.deal : undefined;

  return (
    <div className="p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2"><Landmark className="w-5 h-5" style={{ color: TEAL }} /> Cobranza</h2>
          <p className="text-sm text-muted-foreground">
            {activos} {activos === 1 ? 'factura activa' : 'facturas activas'}, {atrasados} {atrasados === 1 ? 'atrasada' : 'atrasadas'}
          </p>
          <LineaAlegra estado={alegra.estado} />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-lg border border-border p-0.5 text-xs font-medium" role="group" aria-label="Vista">
            {([['factura', 'Por factura'], ['deal', 'Por deal']] as [Vista, string][]).map(([v, texto]) => (
              <button
                key={v}
                type="button"
                aria-pressed={vista === v}
                onClick={() => { setVista(v); setBusqueda(''); }}
                className={`rounded-md px-3 py-1.5 transition-colors ${vista === v ? 'text-white' : 'text-muted-foreground hover:text-foreground'}`}
                style={vista === v ? { backgroundColor: TEAL } : undefined}
              >{texto}</button>
            ))}
          </div>
          <BotonTraerDeAlegra estado={alegra.estado} trayendo={alegra.trayendo} onTraer={alegra.traer} />
          <Button className="gap-1.5 text-white hover:opacity-90" style={{ backgroundColor: TEAL }} onClick={() => setEligiendoDeal(true)}>
            <Plus className="w-4 h-4" />Registrar factura
          </Button>
        </div>
      </div>

      {!cargando && (
        <BarraFiltros
          filtros={filtros} onFiltros={ponerFiltros} moneda={monedaElegida} onMoneda={ponerMoneda}
          clientes={clientes} empresas={empresas} porDeal={vista === 'deal'} hoy={hoy}
        />
      )}

      {/* En pantalla ancha, la tarjeta y la gráfica van lado a lado arriba; en pantalla chica la gráfica baja después de la lista (el trabajo está en la lista). */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        {!cargando && vista === 'factura' && (
          <>
            <div className="min-w-0">
              <ResumenPorCobrar
                procesos={vistos} hoy={hoy} moneda={moneda} onMoneda={ponerMoneda}
                filtro={filtro} onFiltro={cambiarFiltro} antiguedad={antiguedad} onAntiguedad={setAntiguedad}
              />
            </div>
            <div className="min-w-0 order-last xl:order-none"><GraficaMensual procesos={vistos} hoy={hoy} moneda={moneda} mes={mes} filtrada={hayFiltros(filtros, monedaElegida)} onMes={m => { setMes(x => (x === m ? null : m)); cambiarFiltro('todos'); }} /></div>
          </>
        )}
        {!cargando && vista === 'deal' && (
          <div className="min-w-0 xl:col-span-2"><ResumenPorDeal resumen={global} otra={globalOtra} moneda={moneda} onMoneda={ponerMoneda} /></div>
        )}
        {!cargando && alegra.estado && alegra.estado.pendientes.length > 0 && (
          <div className="min-w-0 xl:col-span-2">
            <BandaAlegra pendientes={alegra.estado.pendientes} resolviendo={alegra.resolviendo} onResolver={alegra.resolver} procesos={procesos} hoy={hoy} />
          </div>
        )}
        {!cargando && (terminados.length > 0 || (cuentas.por_iniciar ?? 0) > 0) && (
          <div className="min-w-0 xl:col-span-2">
            <BandaFaltaFacturar
              terminados={terminados}
              heredados={cuentas.por_iniciar ?? 0}
              onVerDeals={() => { setVista('deal'); setFiltroDeal('falta_facturar'); setBusqueda(''); }}
              onVerHeredados={() => { setVista('factura'); cambiarFiltro('por_iniciar'); setBusqueda(''); }}
            />
          </div>
        )}

        <section ref={lista} className="space-y-3 min-w-0 xl:col-span-2 scroll-mt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              {vista === 'factura' ? (
                <div className="inline-flex rounded-lg border border-border p-0.5 text-xs font-medium" role="group" aria-label="Lista de facturas">
                  {([['todos', 'Pendientes', cuentasLista.todos ?? 0], ['cobrado', 'Pagadas', cuentasLista.cobrado ?? 0]] as [FiltroLista, string, number][]).map(([f, texto, cuenta]) => {
                    const activa = (f === 'cobrado') === enPagadas;
                    return (
                      <button
                        key={f}
                        type="button"
                        aria-pressed={activa}
                        onClick={() => cambiarFiltro(f)}
                        className={`rounded-md px-3 py-1.5 transition-colors ${activa ? 'text-white' : 'text-muted-foreground hover:text-foreground'}`}
                        style={activa ? { backgroundColor: TEAL } : undefined}
                      >{texto}<span className="ml-1.5 tabular-nums opacity-75">{cuenta}</span></button>
                    );
                  })}
                </div>
              ) : (
                <h3 className="text-[15px] font-semibold">Deals</h3>
              )}
              <span className="text-xs text-muted-foreground">
                {vista === 'factura'
                  ? `${filtrados.length} ${filtrados.length === 1 ? 'factura' : 'facturas'}${enOtraMoneda > 0 ? `, ${enOtraMoneda} en ${moneda === 'MXN' ? 'dólares' : 'pesos'}` : ''}, ${!orden && enPagadas ? 'las más recientes primero' : `ordenadas ${descripcionOrden(orden)}`}`
                  : 'montos sin IVA, lo más urgente primero'}
              </span>
            </div>
            <div className="relative min-w-[200px] w-full sm:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
              <Input className="pl-9 h-9" placeholder={vista === 'factura' ? 'Buscar deal, cliente o folio...' : 'Buscar deal, cliente o proyecto...'} value={busqueda} onChange={e => setBusqueda(e.target.value)} />
            </div>
          </div>

          {vista === 'factura' && enPagadas ? (
            cobroTipico && (
              <p className="text-xs text-muted-foreground">
                Tardan una mediana de <span className="font-semibold text-foreground">{cobroTipico.mediana} días</span> en pagar, de la fecha de la factura al cobro (con {cobroTipico.cuenta} facturas que traen las dos fechas).
              </p>
            )
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {vista === 'factura' && mes && (
                <button type="button" onClick={() => setMes(null)} aria-label="Quitar el filtro del mes" className="inline-flex items-center gap-1.5 rounded-md border border-transparent px-2.5 py-1 text-xs font-medium text-white" style={{ backgroundColor: TEAL }}>
                  Pago en {new Date(`${mes}-02T12:00:00`).toLocaleDateString('es-MX', { month: 'long', year: 'numeric' })}<X className="w-3 h-3" aria-hidden />
                </button>
              )}
              {vista === 'factura'
                ? FICHAS.filter(f => f.id === 'todos' || f.id === filtro || (cuentasLista[f.id] ?? 0) > 0).map(f => (
                    <Ficha key={f.id} activa={filtro === f.id && !(f.id === 'atrasado' && antiguedad)} onClick={() => { cambiarFiltro(f.id); setAntiguedad(null); }} texto={f.texto} cuenta={cuentasLista[f.id] ?? 0} />
                  ))
                : FICHAS_DEAL.map(f => (
                    <Ficha key={f.id} activa={filtroDeal === f.id} onClick={() => setFiltroDeal(f.id)} texto={f.texto} cuenta={cuentasDeal[f.id]} />
                  ))}
              {vista === 'factura' && filtro === 'atrasado' && antiguedad && (
                <button
                  type="button"
                  onClick={() => setAntiguedad(null)}
                  aria-label={`Quitar el filtro de ${TEXTO_ANTIGUEDAD[antiguedad]}`}
                  className="inline-flex items-center gap-1.5 rounded-md border border-transparent px-2.5 py-1 text-xs font-medium text-white"
                  style={{ backgroundColor: TEAL }}
                >
                  Atrasadas de {TEXTO_ANTIGUEDAD[antiguedad]}<X className="w-3 h-3" aria-hidden />
                </button>
              )}
            </div>
          )}

          {cargando ? (
            <div className="space-y-2">{[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-14 w-full rounded-lg" />)}</div>
          ) : vista === 'factura' ? (
            procesos.length === 0 ? (
              <div className="text-center py-14 text-sm text-muted-foreground">Todavía no hay facturas. Empieza con «Registrar factura».</div>
            ) : filtrados.length === 0 ? (
              <div className="text-center py-14 text-sm text-muted-foreground">
                {enPagadas && !busqueda.trim() ? 'Todavía no hay facturas pagadas.' : 'Ninguna factura coincide con la búsqueda o el filtro.'}
              </div>
            ) : (
              <TablaProcesos procesos={filtrados} hoy={hoy} onAbrir={p => setFacturaAbierta(p.id)} orden={orden} onOrden={(c: ColumnaOrden) => setOrden(siguienteOrden(orden, c))} />
            )
          ) : resumenes.length === 0 ? (
            <div className="text-center py-14 text-sm text-muted-foreground">Todavía no hay deals ganados desde 2026 ni deals con facturas.</div>
          ) : dealsFiltrados.length === 0 ? (
            <div className="text-center py-14 text-sm text-muted-foreground">Ningún deal coincide con la búsqueda o el filtro.</div>
          ) : (
            <TablaPorDeal deals={dealsFiltrados} onAbrir={r => setDealAbierto(r.deal.id)} />
          )}

          {!cargando && vista === 'deal' && sinDeal > 0 && (
            <p className="text-xs text-muted-foreground">Hay {sinDeal} {sinDeal === 1 ? 'factura' : 'facturas'} sin deal (heredadas): se ven en «Por factura».</p>
          )}
        </section>
      </div>

      <Dialog open={!!facturaAbierta} onOpenChange={v => { if (!v) setFacturaAbierta(null); }}>
        <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-y-auto" aria-describedby={undefined}>
          <DialogHeader><DialogTitle className="sr-only">Detalle de la factura</DialogTitle></DialogHeader>
          {facturaAbierta && <FacturaDetalle processId={facturaAbierta} onChanged={cargar} />}
        </DialogContent>
      </Dialog>

      <Dialog open={!!dealAbierto} onOpenChange={v => { if (!v) setDealAbierto(null); }}>
        <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-y-auto" aria-describedby={undefined}>
          <DialogHeader><DialogTitle className="sr-only">{dealSeleccionado?.name ? `Facturación de ${dealSeleccionado.name}` : 'Facturación del deal'}</DialogTitle></DialogHeader>
          {dealAbierto && <FacturasDelDeal dealId={dealAbierto} onChanged={cargar} />}
        </DialogContent>
      </Dialog>

      <ElegirDealDialog
        deals={resumenes}
        open={eligiendoDeal}
        onClose={() => setEligiendoDeal(false)}
        onElegir={r => { setEligiendoDeal(false); setRegistrarDe(r); }}
      />
      {registrarDe && (
        <RegistrarFacturaDialog
          deal={{ id: registrarDe.deal.id, name: registrarDe.deal.name, client: registrarDe.deal.client, clientId: registrarDe.deal.clientId, currency: registrarDe.deal.currency ?? 'MXN' }}
          proyectos={registrarDe.deal.projects}
          empresas={empresas}
          sugerido={registrarDe.porFacturar}
          open
          onClose={() => setRegistrarDe(null)}
          onCreated={cargar}
        />
      )}
    </div>
  );
}
