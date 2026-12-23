import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from 'zite-auth-sdk';
import { getCollectionProcesses, getCobranzaDeals } from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Download, Landmark, Loader2, Plus, Search, X } from 'lucide-react';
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
import BandaAlegra from '@/components/cobranza/BandaAlegra';
import BannerCobranza, { type FichaActiva } from '@/components/cobranza/BannerCobranza';
import VentanaFacturas from '@/components/cobranza/VentanaFacturas';
import { descargarExcelCobranza } from '@/components/cobranza/excel';
import { BotonTraerDeAlegra, LineaAlegra } from '@/components/cobranza/LineaAlegra';
import { useAlegraCobranza } from '@/components/cobranza/useAlegraCobranza';
import TablaProcesos, { type ProcesoFila } from '@/components/cobranza/TablaProcesos';
import { agruparFacturas } from '@/lib/cobranza/grupos';
import TablaPorDeal from '@/components/cobranza/TablaPorDeal';
import GraficaCobranza from '@/components/cobranza/GraficaCobranza';
import BarraFiltros from '@/components/cobranza/BarraFiltros';
import { SIN_FILTROS, TEXTO_PERIODO, aplicarFiltros, claveCliente, hayFiltros, rangoDelPeriodo, type Filtros } from '@/lib/cobranza/filtros';
import {
  TEXTO_GRUPO, TIPOS_GRAFICA, cumpleSeleccion, plazoDeProceso, resumenBanner, tituloSeleccion, type Plazo, type Seleccion, type TipoGrafica,
} from '@/lib/cobranza/tablero';
import { fechaCorta } from '@/lib/cobranza/alegra';
import FacturaDetalle from '@/components/cobranza/FacturaDetalle';
import FacturasDelDeal from '@/components/cobranza/FacturasDelDeal';
import ElegirDealDialog from '@/components/cobranza/ElegirDealDialog';
import RegistrarFacturaDialog from '@/components/cobranza/RegistrarFacturaDialog';
import type { FiltroLista } from '@/components/cobranza/tramos';
import { puedeVerCobranza } from '@/lib/cobranza/acceso';

type Vista = 'factura' | 'deal';

// Las fichas de las facturas pendientes; lo pagado tiene su propia lista («Pagadas»), así que «Todas» no lo incluye.
const FICHAS: { id: FiltroLista; texto: string }[] = [
  { id: 'todos', texto: 'Todas' },
  { id: 'atrasado', texto: 'Vencidas' },
  { id: 'semana', texto: 'Esta semana' },
  { id: 'por_vencer', texto: 'Por vencer' },
  { id: 'sin_fecha', texto: 'Sin fecha' },
  { id: 'por_iniciar', texto: 'Por iniciar' },
];

const FICHAS_DEAL: { id: FiltroDeals; texto: string }[] = [
  { id: 'todos', texto: 'Todos' },
  { id: 'falta_facturar', texto: 'Falta facturar' },
  { id: 'terminados', texto: 'Terminados por facturar' },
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

// Lo que dice cada ficha de la lista cuando está puesta (en el banner, «Viendo solo: …»).
const TEXTO_FILTRO_LISTA: Partial<Record<FiltroLista, string>> = {
  cobrado: 'Pagadas', atrasado: 'Vencidas', semana: 'Vencen esta semana', por_vencer: 'Por vencer', sin_fecha: 'Sin fecha de pago', por_iniciar: 'Por iniciar',
};
const TEXTO_FILTRO_DEAL: Partial<Record<FiltroDeals, string>> = { falta_facturar: 'Deals con falta de facturar', terminados: 'Deals terminados por facturar', con_atraso: 'Deals con atraso', completos: 'Deals completos' };

const CLAVE_GRAFICA = 'cobranza.grafica';
const graficaGuardada = (): TipoGrafica => {
  try {
    const t = localStorage.getItem(CLAVE_GRAFICA);
    return TIPOS_GRAFICA.some(x => x.id === t) ? (t as TipoGrafica) : 'mes';
  } catch { return 'mes'; }
};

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
  // Un grupo de antigüedad solo existe dentro de «Vencidas»; null = todo lo vencido.
  const [antiguedad, setAntiguedad] = useState<Antiguedad | null>(null);
  // Lo que todavía no vence, por cuánto falta (de la tarjeta); null = sin ese filtro.
  const [plazo, setPlazo] = useState<Plazo | null>(null);
  // null = por urgencia; lo demás sale de tocar un encabezado de la lista.
  const [orden, setOrden] = useState<Orden | null>(null);
  const [filtroDeal, setFiltroDeal] = useState<FiltroDeals>('todos');
  const [monedaElegida, setMonedaElegida] = useState<Moneda | null>(null);
  const [facturaAbierta, setFacturaAbierta] = useState<string | null>(null);
  const [dealAbierto, setDealAbierto] = useState<string | null>(null);
  const [eligiendoDeal, setEligiendoDeal] = useState(false);
  const [registrarDe, setRegistrarDe] = useState<ResumenDeal | null>(null);
  // La barra o cifra tocada: `ventana` abre la ventana con sus facturas; `seleccion` es lo mismo ya apartado en la lista («Ver en la lista»).
  const [ventana, setVentana] = useState<Seleccion | null>(null);
  const [seleccion, setSeleccion] = useState<Seleccion | null>(null);
  const [tipoGrafica, setTipoGrafica] = useState<TipoGrafica>(graficaGuardada);
  const [alegraAbierta, setAlegraAbierta] = useState(false);
  const [exportando, setExportando] = useState(false);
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
  const pendientesAlegra = alegra.estado?.pendientes.length ?? 0;
  // Resuelta la última de Alegra, la ventana se cierra sola.
  useEffect(() => { if (alegraAbierta && pendientesAlegra === 0) setAlegraAbierta(false); }, [alegraAbierta, pendientesAlegra]);

  const cambiarTipoGrafica = (t: TipoGrafica) => {
    setTipoGrafica(t);
    try { localStorage.setItem(CLAVE_GRAFICA, t); } catch { /* sin almacenamiento: solo no se recuerda */ }
  };

  // La barra de filtros manda en el banner, la tarjeta, la gráfica y la lista; lo que se aparta en la lista (pestañas, tramos, la gráfica) solo aparta la lista.
  const [filtros, setFiltros] = useState<Filtros>(SIN_FILTROS);
  const lista = useRef<HTMLElement>(null);
  const grafica = useRef<HTMLDivElement>(null);
  const irA = (el: HTMLElement | null) => setTimeout(() => el?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  const vistos = useMemo(() => aplicarFiltros(procesos, filtros, monedaElegida, hoy), [procesos, filtros, monedaElegida, hoy]);
  const ponerFiltros = (f: Filtros) => { setFiltros(f); setSeleccion(null); };
  const ponerMoneda = (m: Moneda | null) => { setMonedaElegida(m); setSeleccion(null); };
  const clientes = useMemo(() => {
    const m = new Map<string, string>();
    for (const x of [...procesos.map(p => p.client), ...deals.map(d => d.client)]) if (x && !m.has(claveCliente(x))) m.set(claveCliente(x), x.trim());
    return [...m].map(([clave, nombre]) => ({ clave, nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }, [procesos, deals]);

  // Si no hay nada por cobrar en pesos pero sí en dólares, se abre en dólares.
  const moneda: Moneda = monedaElegida ?? (resumenPorCobrar(vistos, hoy, 'MXN').total === 0 && resumenPorCobrar(vistos, hoy, 'USD').total > 0 ? 'USD' : 'MXN');

  // — Por factura —
  const enPagadas = filtro === 'cobrado';
  // Al irse a otro filtro, el grupo de antigüedad se apaga: solo tiene sentido dentro de «Vencidas».
  const cambiarFiltro = (f: FiltroLista) => { setFiltro(f); if (f !== 'atrasado') setAntiguedad(null); };
  /** Deja la lista sin nada apartado (las pendientes, sin tramo, plazo, barra ni búsqueda). */
  const limpiarLista = () => { setFiltro('todos'); setAntiguedad(null); setPlazo(null); setSeleccion(null); setBusqueda(''); };

  const cuentas = useMemo(() => {
    const c: Record<string, number> = {};
    for (const p of vistos) { const t = tramoDe(p, hoy).tramo; c[t] = (c[t] ?? 0) + 1; }
    c.todos = vistos.length - (c.cobrado ?? 0);
    return c;
  }, [vistos, hoy]);

  // Los contadores de la lista cuentan lo que la lista puede enseñar: con algo apartado desde la gráfica, solo eso (ahí la primera pestaña incluye lo cobrado).
  const cuentasLista = useMemo(() => {
    if (!seleccion && !plazo) return cuentas;
    const c: Record<string, number> = {};
    const dentro = vistos.filter(p => (!seleccion || cumpleSeleccion(p, seleccion, hoy)) && (!plazo || plazoDeProceso(p, hoy) === plazo));
    for (const p of dentro) { const t = tramoDe(p, hoy).tramo; c[t] = (c[t] ?? 0) + 1; }
    c.todos = seleccion ? dentro.length : dentro.length - (c.cobrado ?? 0);
    return c;
  }, [cuentas, vistos, seleccion, plazo, hoy]);

  const filtrados = useMemo(() => {
    const q = plano(busqueda.trim());
    const visibles = vistos.filter(p => {
      const tramo = tramoDe(p, hoy).tramo;
      // Con una barra apartada, la primera pestaña enseña todo lo de esa barra, también lo ya cobrado.
      if (seleccion && !cumpleSeleccion(p, seleccion, hoy)) return false;
      if (filtro === 'todos' ? !seleccion && tramo === 'cobrado' : tramo !== filtro) return false;
      if (filtro === 'atrasado' && antiguedad && antiguedadDeProceso(p, hoy) !== antiguedad) return false;
      if (plazo && plazoDeProceso(p, hoy) !== plazo) return false;
      return !q || plano(`${p.projectCode ?? ''} ${p.client ?? ''} ${p.legalName ?? ''} ${p.dealName ?? ''} ${p.invoiceNumber ?? ''}`).includes(q);
    });
    return ordenarFacturas(visibles, hoy, orden);
  }, [vistos, seleccion, busqueda, filtro, antiguedad, plazo, orden, hoy]);

  // Lo que tardan en pagar, de la factura al cobro: lo que más sirve para planear el flujo.
  const cobroTipico = useMemo(() => medianaDiasDeCobro(vistos.filter(p => tramoDe(p, hoy).tramo === 'cobrado')), [vistos, hoy]);
  // La tarjeta cuenta una moneda a la vez, pero la lista trae las dos: se dice cuántas son de la otra para que las cuentas cuadren.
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
    const c: Record<FiltroDeals, number> = { todos: resumenesVistos.length, falta_facturar: 0, terminados: 0, con_atraso: 0, completos: 0 };
    for (const f of ['falta_facturar', 'terminados', 'con_atraso', 'completos'] as const) c[f] = resumenesVistos.filter(r => cumpleFiltroDeal(r, f)).length;
    return c;
  }, [resumenesVistos]);
  const dealsFiltrados = useMemo(() => {
    const q = plano(busqueda.trim());
    return resumenesVistos.filter(r => cumpleFiltroDeal(r, filtroDeal)
      && (!q || plano(`${r.deal.name ?? ''} ${r.deal.client ?? ''} ${r.deal.projects.map(p => p.projectCode).join(' ')}`).includes(q)));
  }, [resumenesVistos, busqueda, filtroDeal]);
  const sinDeal = useMemo(() => procesos.filter(p => !p.dealId && tramoDe(p, hoy).tramo !== 'por_iniciar').length, [procesos, hoy]);

  // — Banner —
  // En «Por deal» solo aplican cliente y moneda, así que el banner suma con esos dos.
  const delBanner = useMemo(
    () => (vista === 'deal' ? aplicarFiltros(procesos, { ...SIN_FILTROS, clientes: filtros.clientes }, monedaElegida, hoy) : vistos),
    [vista, procesos, filtros.clientes, monedaElegida, vistos, hoy],
  );
  const banner = useMemo(() => resumenBanner(delBanner, hoy), [delBanner, hoy]);
  const cobroBanner = useMemo(() => medianaDiasDeCobro(delBanner.filter(p => tramoDe(p, hoy).tramo === 'cobrado')), [delBanner, hoy]);
  const facturasVentana = useMemo(() => (ventana ? delBanner.filter(p => cumpleSeleccion(p, ventana, hoy)) : []), [ventana, delBanner, hoy]);

  // Todo lo que está puesto, como fichas que se quitan una por una (en el banner, «Viendo solo: …»).
  const fichas: FichaActiva[] = [];
  for (const c of clientes.filter(x => filtros.clientes.includes(x.clave))) {
    fichas.push({ clave: `cliente-${c.clave}`, texto: c.nombre, onQuitar: () => ponerFiltros({ ...filtros, clientes: filtros.clientes.filter(k => k !== c.clave) }) });
  }
  if (monedaElegida) fichas.push({ clave: 'moneda', texto: monedaElegida === 'USD' ? 'Solo dólares' : 'Solo pesos', onQuitar: () => ponerMoneda(null) });
  if (vista === 'factura') {
    if (filtros.periodo !== 'todo') {
      const { desde, hasta } = rangoDelPeriodo(filtros, hoy);
      const texto = filtros.periodo === 'rango'
        ? [desde ? `Desde el ${fechaCorta(desde)}` : '', hasta ? `${desde ? 'hasta' : 'Hasta'} el ${fechaCorta(hasta)}` : ''].filter(Boolean).join(' ') || 'Fechas elegidas'
        : TEXTO_PERIODO[filtros.periodo];
      fichas.push({ clave: 'periodo', texto: `${texto}, por fecha de ${filtros.fecha === 'pago' ? 'pago' : 'factura'}`, onQuitar: () => ponerFiltros({ ...filtros, periodo: 'todo', desde: '', hasta: '' }) });
    }
    if (filtros.empresa) fichas.push({ clave: 'empresa', texto: empresas.find(e => e.id === filtros.empresa)?.name ?? 'Una empresa', onQuitar: () => ponerFiltros({ ...filtros, empresa: '' }) });
    if (seleccion) fichas.push({ clave: 'seleccion', texto: tituloSeleccion(seleccion, hoy), onQuitar: () => setSeleccion(null) });
    const textoFiltro = filtro !== 'todos' ? TEXTO_FILTRO_LISTA[filtro] : undefined;
    if (textoFiltro) {
      fichas.push({
        clave: 'filtro',
        texto: filtro === 'atrasado' && antiguedad ? TEXTO_GRUPO[antiguedad] : textoFiltro,
        onQuitar: () => cambiarFiltro('todos'),
      });
    }
    if (plazo) fichas.push({ clave: 'plazo', texto: TEXTO_GRUPO[plazo], onQuitar: () => setPlazo(null) });
  } else if (filtroDeal !== 'todos') {
    fichas.push({ clave: 'filtro-deal', texto: TEXTO_FILTRO_DEAL[filtroDeal] ?? filtroDeal, onQuitar: () => setFiltroDeal('todos') });
  }
  if (busqueda.trim()) fichas.push({ clave: 'busqueda', texto: `Busca «${busqueda.trim()}»`, onQuitar: () => setBusqueda('') });
  const quitarTodo = () => { setFiltros(SIN_FILTROS); setMonedaElegida(null); limpiarLista(); setFiltroDeal('todos'); };

  // La línea de filtros del Excel: qué lista es (la pantalla de entrada son solo las pendientes) y luego lo mismo que dicen las fichas del banner.
  const listaBase = vista === 'deal'
    ? (filtroDeal === 'todos' ? 'Todos los deals' : null)
    : (enPagadas ? null : seleccion ? 'Pendientes y pagadas' : filtro === 'todos' ? 'Pendientes' : null);
  const textoExcel = [listaBase, ...fichas.map(f => f.texto)].filter(Boolean).join('; ');

  const exportar = async () => {
    setExportando(true);
    try {
      const enVista = vista === 'deal' ? new Set(dealsFiltrados.map(r => r.deal.id)) : null;
      const nombre = await descargarExcelCobranza({
        vista,
        // En el mismo orden que la lista: por grupo (Atrasadas, Programadas, Por programar…) y dentro de cada grupo como se ve.
        facturas: enVista ? procesos.filter(p => p.dealId && enVista.has(p.dealId)) : agruparFacturas(filtrados, hoy, orden).flatMap(g => g.procesos),
        deals: vista === 'deal' ? dealsFiltrados : [],
        textoFiltros: textoExcel,
        total: vista === 'deal' ? resumenes.length : procesos.length,
        hoy,
      });
      toast.success(`Listo: ${nombre}`);
    } catch (e: unknown) {
      toast.error((e as Error)?.message || 'No se pudo armar el Excel');
    }
    setExportando(false);
  };

  // Este módulo solo aparece en el menú para Owner o Finanzas (Layout.tsx), pero el candado real está en cada endpoint.
  if (user && !puedeVerCobranza(user as any)) {
    return <div className="p-6"><p className="text-sm text-muted-foreground">No tienes permisos para ver este módulo.</p></div>;
  }

  const dealSeleccionado = dealAbierto ? resumenes.find(r => r.deal.id === dealAbierto)?.deal : undefined;
  const dealsPorFacturar = terminados.reduce((s, t) => s + t.cuenta, 0);
  const verEnFacturas = () => { setVista('factura'); setBusqueda(''); };

  return (
    <div className="p-4 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2"><Landmark className="w-5 h-5" style={{ color: TEAL }} /> Cobranza</h2>
          <LineaAlegra estado={alegra.estado} />
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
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

      {cargando ? (
        <Skeleton className="h-16 w-full rounded-lg" />
      ) : (
        <BannerCobranza
          banner={banner}
          moneda={moneda}
          cobro={cobroBanner}
          conFiltros={vista === 'deal' ? filtros.clientes.length > 0 || !!monedaElegida : hayFiltros(filtros, monedaElegida)}
          fichas={fichas}
          onQuitarTodo={quitarTodo}
          avisos={{ alegra: pendientesAlegra, dealsPorFacturar, porIniciar: cuentas.por_iniciar ?? 0 }}
          onPorCobrar={() => { verEnFacturas(); limpiarLista(); irA(lista.current); }}
          onVencido={() => setVentana({ tipo: 'viene', clave: 'vencido' })}
          onMes={mes => setVentana({ tipo: 'viene', clave: mes })}
          onDiasDePago={() => { verEnFacturas(); cambiarTipoGrafica('pago'); irA(grafica.current); }}
          onAlegra={() => setAlegraAbierta(true)}
          onDealsPorFacturar={() => { setVista('deal'); setFiltroDeal('terminados'); setBusqueda(''); irA(lista.current); }}
          onPorIniciar={() => { verEnFacturas(); limpiarLista(); cambiarFiltro('por_iniciar'); irA(lista.current); }}
        />
      )}

      {!cargando && (
        <BarraFiltros
          filtros={filtros} onFiltros={ponerFiltros} moneda={monedaElegida} onMoneda={ponerMoneda}
          clientes={clientes} empresas={empresas} porDeal={vista === 'deal'}
        />
      )}

      {/* En pantalla ancha, la tarjeta y la gráfica van lado a lado; en pantalla chica, una debajo de la otra y después la lista. */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        {!cargando && vista === 'factura' && (
          <>
            <div className="min-w-0">
              <ResumenPorCobrar
                procesos={vistos} hoy={hoy} moneda={moneda} onMoneda={ponerMoneda}
                filtro={filtro} onFiltro={f => { setSeleccion(null); cambiarFiltro(f); irA(lista.current); }}
                antiguedad={antiguedad} onAntiguedad={a => { setAntiguedad(a); if (a) { setSeleccion(null); irA(lista.current); } }}
                plazo={plazo} onPlazo={p => { setPlazo(p); if (p) { setSeleccion(null); irA(lista.current); } }}
              />
            </div>
            <div ref={grafica} className="min-w-0 scroll-mt-36">
              <GraficaCobranza
                procesos={vistos} hoy={hoy} moneda={moneda} tipo={tipoGrafica} onTipo={cambiarTipoGrafica}
                seleccion={seleccion} onElegir={setVentana} filtrada={hayFiltros(filtros, monedaElegida)}
              />
            </div>
          </>
        )}
        {!cargando && vista === 'deal' && (
          <div className="min-w-0 xl:col-span-2"><ResumenPorDeal resumen={global} otra={globalOtra} moneda={moneda} onMoneda={ponerMoneda} /></div>
        )}

        <section ref={lista} className="space-y-3 min-w-0 xl:col-span-2 scroll-mt-36">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              {vista === 'factura' ? (
                <div className="inline-flex rounded-lg border border-border p-0.5 text-xs font-medium" role="group" aria-label="Lista de facturas">
                  {([['todos', seleccion ? 'Todas' : 'Pendientes', cuentasLista.todos ?? 0], ['cobrado', 'Pagadas', cuentasLista.cobrado ?? 0]] as [FiltroLista, string, number][]).map(([f, texto, cuenta]) => {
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
                  ? `${filtrados.length} ${filtrados.length === 1 ? 'factura' : 'facturas'}${enOtraMoneda > 0 ? `, ${enOtraMoneda} en ${moneda === 'MXN' ? 'dólares' : 'pesos'}` : ''}, ${!orden ? (enPagadas ? 'las más recientes primero' : 'agrupadas por estado') : `agrupadas por estado y ordenadas ${descripcionOrden(orden)} en cada grupo`}`
                  : `${dealsFiltrados.length} ${dealsFiltrados.length === 1 ? 'deal' : 'deals'}, montos sin IVA, lo más urgente primero`}
              </span>
            </div>
            <div className="flex w-full sm:w-auto items-center gap-2">
              <div className="relative flex-1 sm:flex-none sm:w-64 min-w-0">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                <Input className="pl-9 h-9" placeholder={vista === 'factura' ? 'Buscar deal, cliente o folio...' : 'Buscar deal, cliente o proyecto...'} value={busqueda} onChange={e => setBusqueda(e.target.value)} />
              </div>
              <Button
                variant="outline" className="h-9 gap-1.5 flex-shrink-0" onClick={exportar}
                disabled={exportando || cargando || (vista === 'factura' ? filtrados.length === 0 : dealsFiltrados.length === 0)}
                title="Bajar a Excel lo que se ve en la lista, con los filtros puestos"
              >
                {exportando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                <span className="hidden sm:inline">Exportar a Excel</span><span className="sm:hidden">Excel</span>
              </Button>
            </div>
          </div>

          {vista === 'factura' && enPagadas ? (
            cobroTipico && (
              <p className="text-xs text-muted-foreground">
                La mitad de las facturas se pagó en <span className="font-semibold text-foreground">{cobroTipico.mediana} días</span> o menos, de la fecha de la factura al cobro (con {cobroTipico.cuenta} facturas que traen las dos fechas).
              </p>
            )
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {vista === 'factura'
                ? FICHAS.filter(f => f.id === 'todos' || f.id === filtro || (cuentasLista[f.id] ?? 0) > 0).map(f => (
                    <Ficha key={f.id} activa={filtro === f.id && !(f.id === 'atrasado' && antiguedad)} onClick={() => { cambiarFiltro(f.id); setAntiguedad(null); }} texto={f.texto} cuenta={cuentasLista[f.id] ?? 0} />
                  ))
                : FICHAS_DEAL.filter(f => f.id !== 'terminados' || filtroDeal === 'terminados' || cuentasDeal.terminados > 0).map(f => (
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
                  Vencidas de {TEXTO_ANTIGUEDAD[antiguedad]}<X className="w-3 h-3" aria-hidden />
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
                {enPagadas && !busqueda.trim() && fichas.length === 0 ? 'Todavía no hay facturas pagadas.' : 'Ninguna factura coincide con lo que está puesto arriba.'}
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

      <VentanaFacturas
        abierta={!!ventana}
        titulo={ventana ? tituloSeleccion(ventana, hoy) : ''}
        facturas={facturasVentana}
        hoy={hoy}
        onCerrar={() => setVentana(null)}
        onAbrirFactura={p => { setVentana(null); setFacturaAbierta(p.id); }}
        onVerEnLista={() => {
          verEnFacturas();
          setFiltro('todos'); setAntiguedad(null); setPlazo(null);
          setSeleccion(ventana);
          setVentana(null);
          irA(lista.current);
        }}
      />

      <Dialog open={alegraAbierta} onOpenChange={setAlegraAbierta}>
        <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto p-4 sm:p-6" aria-describedby={undefined}>
          <DialogHeader><DialogTitle className="sr-only">Facturas de AGC por revisar</DialogTitle></DialogHeader>
          {alegra.estado && pendientesAlegra > 0 && (
            <BandaAlegra pendientes={alegra.estado.pendientes} resolviendo={alegra.resolviendo} onResolver={alegra.resolver} procesos={procesos} hoy={hoy} />
          )}
        </DialogContent>
      </Dialog>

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
