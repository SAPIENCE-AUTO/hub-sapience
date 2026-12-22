import { useCallback, useEffect, useMemo, useState, type ElementType, type ReactNode } from 'react';
import { useAuth } from 'zite-auth-sdk';
import { getPagosManagement } from 'zite-endpoints-sdk';
import { toast } from 'sonner';
import { FileSpreadsheet, FolderKanban, FolderOpen, HandCoins, Handshake, Info, Loader2, Search, SearchX, Users } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { CLASE_BOTON_SUAVE } from '@/components/payments/estilos';
import { AgregarProyectoDialog, type OpcionProyecto } from '@/components/pagosManagement/AgregarProyectoDialog';
import { BuscadorSelect } from '@/components/pagosManagement/BuscadorSelect';
import { descargarExcelPagos } from '@/components/pagosManagement/excel';
import { RepartoDialog } from '@/components/pagosManagement/RepartoDialog';
import { TablaDeals } from '@/components/pagosManagement/TablaDeals';
import { TablaPersonas } from '@/components/pagosManagement/TablaPersonas';
import { TablaRepartos } from '@/components/pagosManagement/TablaRepartos';
import { AvisoBanner, FONDO_BANNER, PestanasBanner, SegmentadoBanner, SelectBanner, TileBanner, colorDePersona, tinte } from '@/components/pagosManagement/estilo';
import { ETIQUETA_ESTADO, ETIQUETA_ESTADO_DEAL, fmtMontos } from '@/components/pagosManagement/formato';
import { PERIODOS, type Periodo } from '@/lib/indicadores/reclutamiento';
import { motivoDelError } from '@/lib/payments/errores';
import { textoDeFiltros } from '@/lib/pagosManagement/exportar';
import { SIN_CLIENTE, SIN_FECHA, TODOS, aniosDe, clientesDe, conPersona, descripcionDelAlcance, enAlcance, haySinCliente, mensajeSinResultados, personasDe, textoDeLoQueSuman } from '@/lib/pagosManagement/filtros';
import {
  MONEDAS, acumuladoPorPersona, estadoDeDeal, estadoReparto, normalizarNombre, resumenDeDeal, rubrosPorOmision, totalesDeDeals, totalesDePersonas, totalesPorMoneda,
  type EstadoDeal, type EstadoReparto, type PagosManagement, type ProyectoDisponible, type ProyectoManagement, type TotalesManagement,
} from '@/lib/pagosManagement/reparto';
import { cn } from '@/lib/utils';
import { EXITO, GOLD, INFO, TEAL } from '@/lib/toolColors';

// Función cosmética: el candado de verdad está en el servidor (serverUtils/pagosManagement/acceso.ts).
const PERMITIDOS = ['sergio@sapience.com.mx'];

type Vista = 'proyectos' | 'deals' | 'personas';
const hoyLocal = () => new Date().toLocaleDateString('en-CA'); // AAAA-MM-DD en la zona de quien mira

/** Un proyecto que todavía no tiene reparto ni monto de management en su deal, listo para abrirlo: con el Management por omisión, a la espera de un monto. */
const proyectoNuevo = (p: ProyectoDisponible): ProyectoManagement => ({
  repartoId: null, projectId: p.projectId, codigo: p.codigo, nombre: p.nombre, cliente: p.cliente, estado: p.estado, inicio: p.inicio, dealNombre: p.dealNombre,
  rubrosDeal: p.rubrosDeal, monedaDeal: p.monedaDeal, rubros: rubrosPorOmision(), moneda: p.monedaDeal, personas: [], eliminado: false,
  dealId: p.dealId, dealVinculadoId: p.dealVinculadoId, dealVinculadoNombre: p.dealVinculadoNombre, dealAsignadoId: p.dealAsignadoId, dealFragmentado: p.dealFragmentado,
  dealSinCotizacionIncluida: p.dealSinCotizacionIncluida,
});

const CLASE_FILTRO = 'h-9 rounded-[10px] border bg-background px-2.5 text-xs font-semibold outline-none focus:ring-2 focus:ring-[#0F3D4D]/40';
/** Un filtro que ya está puesto se ve teñido de teal, para saber de un vistazo qué está recortando la lista. */
const CLASE_FILTRO_PUESTO = 'border-[#0F3D4D] bg-[#0F3D4D]/10 text-[#0F3D4D]';
/**
 * «Todos» en las listas con búsqueda de cliente y de persona: es una opción más de la lista (con su palomita) y se ve con el mismo color que lo demás, en vez del
 * gris de «nada elegido». Se traduce a TODOS (vacío) antes de guardarlo.
 */
const TODOS_EN_LISTA = '__todos__';
const aLista = (v: string): string => (v === TODOS ? TODOS_EN_LISTA : v);
const deLista = (v: string): string => (v === TODOS_EN_LISTA ? TODOS : v);

/** «2 proyectos se pasan de 100 %: $3,000 de más»; nada si ninguno se pasa. Un proyecto que se pasó no le resta a lo que falta en otro: se avisa aparte. */
const textoDeExcedidos = (t: TotalesManagement): string | undefined => (t.proyectosExcedidos === 0 ? undefined
  : `${t.proyectosExcedidos} ${t.proyectosExcedidos === 1 ? 'proyecto se pasa' : 'proyectos se pasan'} de 100 %${MONEDAS.some((m) => t.excedido[m] > 0.004) ? `: ${fmtMontos(t.excedido)} de más` : ''}`);

/** Lo que se ve cuando una lista no tiene nada que mostrar. */
function Vacio({ icono: Icono, children }: { icono: ElementType<{ className?: string }>; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2.5 rounded-xl border border-dashed bg-card px-6 py-12 text-center">
      <span className="flex h-11 w-11 items-center justify-center rounded-xl" style={{ backgroundColor: tinte(TEAL, 0.1), color: TEAL }}><Icono className="h-5 w-5" /></span>
      <p className="max-w-md text-sm text-muted-foreground">{children}</p>
    </div>
  );
}

export default function PagosManagementPage() {
  const { user } = useAuth();
  const permitido = PERMITIDOS.includes(((user as { email?: string } | undefined)?.email ?? '').toLowerCase());

  const [datos, setDatos] = useState<PagosManagement | undefined>();
  const [cargando, setCargando] = useState(true);
  const [vista, setVista] = useState<Vista>('proyectos');
  const [periodo, setPeriodo] = useState<Periodo>('12m');
  /** Un año elegido (AAAA o SIN_FECHA): manda sobre el periodo. TODOS = manda el periodo. */
  const [anio, setAnio] = useState<string>(TODOS);
  /** El cliente elegido (su llave, SIN_CLIENTE o TODOS): recorta todo lo de la pantalla, igual que el año. */
  const [cliente, setCliente] = useState<string>(TODOS);
  /** La persona elegida (su llave o TODOS): solo recorta la lista de proyectos. */
  const [persona, setPersona] = useState<string>(TODOS);
  const [busqueda, setBusqueda] = useState('');
  const [estado, setEstado] = useState<'todos' | EstadoReparto>('todos');
  const [filtroDeal, setFiltroDeal] = useState<'todos' | 'sin'>('todos');
  const [estadoDeal, setEstadoDeal] = useState<'todos' | EstadoDeal>('todos');
  const [abierto, setAbierto] = useState<ProyectoManagement | null>(null);
  /** El deal con el que se abre el reparto de un proyecto que todavía no sale de él (al agregarlo desde la pestaña de Deals). */
  const [dealAlAbrir, setDealAlAbrir] = useState<string | null>(null);
  /** Agregando un proyecto a un deal: elegir cuál. */
  const [agregando, setAgregando] = useState<{ dealId: string } | null>(null);
  /** Armando el Excel de lo que se ve. */
  const [exportando, setExportando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      setDatos(await getPagosManagement({}));
    } catch (e) {
      toast.error(motivoDelError(e, 'No se pudieron cargar los pagos de management'));
    }
    setCargando(false);
  }, []);
  useEffect(() => { if (permitido) void cargar(); else setCargando(false); }, [permitido, cargar]);

  // Todos los proyectos, con o sin reparto, del más reciente al más viejo: ahí se registra y se asigna cada uno a su deal.
  const todos = useMemo<ProyectoManagement[]>(
    () => (datos ? [...datos.proyectos, ...(datos.disponibles ?? []).map(proyectoNuevo)].sort((a, b) => (b.inicio ?? '').localeCompare(a.inicio ?? '') || a.codigo.localeCompare(b.codigo)) : []),
    [datos],
  );
  // Cuánto de lo cotizado de cada deal ya se repartió entre proyectos. No depende del periodo: la bolsa de un deal se va gastando con los meses.
  const resumenes = useMemo(() => (datos ? (datos.deals ?? []).map((g) => resumenDeDeal(g, datos.proyectos, datos.disponibles ?? [])) : []), [datos]);
  const asignados = useMemo<Record<string, number>>(() => Object.fromEntries(resumenes.map((r) => [r.deal.dealId, r.asignado])), [resumenes]);

  const hoy = hoyLocal();
  // Lo que cuenta en pantalla: lo del año elegido (o, si no hay, lo del periodo) y del cliente elegido. Las cifras, los conteos y los acumulados salen de aquí.
  const alcance = useMemo(() => ({ periodo, anio, cliente, hoy }), [periodo, anio, cliente, hoy]);
  const proyectosEnAlcance = useMemo(() => enAlcance(todos, alcance), [todos, alcance]);
  const acumulados = useMemo(() => acumuladoPorPersona(proyectosEnAlcance), [proyectosEnAlcance]);
  // Los deals del alcance (por su fecha de aprobación y su cliente).
  const dealsEnAlcance = useMemo(() => enAlcance(resumenes.map((r) => ({ r, inicio: r.deal.inicio, cliente: r.deal.cliente })), alcance).map((x) => x.r), [resumenes, alcance]);

  // Lo que se puede elegir en los filtros: todos los clientes, años y personas que hay (no solo los del alcance), para cambiar de uno a otro sin quitar antes lo elegido.
  const fuentes = useMemo(() => [...todos, ...(datos?.deals ?? [])], [todos, datos]);
  const clientes = useMemo(() => clientesDe(fuentes), [fuentes]);
  const hayDeSinCliente = useMemo(() => haySinCliente(fuentes), [fuentes]);
  const anios = useMemo(() => aniosDe(fuentes), [fuentes]);
  const personasConReparto = useMemo(() => personasDe(datos?.proyectos ?? []), [datos]);
  const opcionesCliente = useMemo(
    () => [{ valor: TODOS_EN_LISTA, texto: 'Todos los clientes' }, ...clientes.map((c) => ({ valor: c.clave, texto: c.nombre })), ...(hayDeSinCliente ? [{ valor: SIN_CLIENTE, texto: 'Sin cliente' }] : [])],
    [clientes, hayDeSinCliente],
  );
  const opcionesPersona = useMemo(
    () => [{ valor: TODOS_EN_LISTA, texto: 'Todas las personas' }, ...personasConReparto.map((p) => ({ valor: p.clave, texto: p.nombre, extra: p.externo ? 'Externa' : undefined }))],
    [personasConReparto],
  );
  const opcionesAnio = useMemo(
    () => [...anios.anios.map((a) => ({ valor: a, etiqueta: a })), ...(anios.haySinFecha ? [{ valor: SIN_FECHA, etiqueta: 'Sin fecha' }] : [])],
    [anios],
  );
  const nombreCliente = cliente === SIN_CLIENTE ? 'Sin cliente' : clientes.find((c) => c.clave === cliente)?.nombre;
  const nombrePersona = personasConReparto.find((p) => p.clave === persona)?.nombre;

  const textoBusqueda = normalizarNombre(busqueda);
  const proyectosVisibles = useMemo(
    () => proyectosEnAlcance.filter((p) => (estado === 'todos' || estadoReparto(p.personas) === estado) && (filtroDeal === 'todos' || (!p.dealId && !p.eliminado)) && conPersona(p, persona)
      && (!textoBusqueda || normalizarNombre(`${p.codigo} ${p.cliente ?? ''} ${p.nombre ?? ''} ${p.dealNombre ?? ''}`).includes(textoBusqueda))),
    [proyectosEnAlcance, estado, filtroDeal, persona, textoBusqueda],
  );
  const dealsVisibles = useMemo(
    () => dealsEnAlcance.filter((r) => (estadoDeal === 'todos' || estadoDeDeal(r) === estadoDeal)
      && (!textoBusqueda || normalizarNombre(`${r.deal.nombre} ${r.deal.cliente ?? ''} ${r.proyectos.map((p) => p.codigo).join(' ')}`).includes(textoBusqueda))),
    [dealsEnAlcance, estadoDeal, textoBusqueda],
  );
  const personasVisibles = useMemo(() => acumulados.filter((a) => !textoBusqueda || normalizarNombre(a.nombre).includes(textoBusqueda)), [acumulados, textoBusqueda]);

  // Las cifras de arriba suman solo lo que queda en la lista, con los filtros y la búsqueda puestos (Sergio, 2026-12-21: «la suma de lo que está filtrado…
  // para no ver todo»). Los conteos de las pestañas y lo que acumula cada persona siguen siendo los del alcance.
  const totales = useMemo(() => totalesPorMoneda(proyectosVisibles), [proyectosVisibles]);
  const totalesDeals = useMemo(() => totalesDeDeals(dealsVisibles), [dealsVisibles]);
  const totalesPersonas = useMemo(() => totalesDePersonas(personasVisibles), [personasVisibles]);
  // Con una persona elegida, una cifra más: lo que le toca a ella en los proyectos que se ven.
  const deLaPersona = useMemo(
    () => (persona === TODOS ? undefined : acumuladoPorPersona(proyectosVisibles).find((a) => a.clave === persona)?.porMoneda ?? { MXN: 0, USD: 0, EUR: 0 }),
    [persona, proyectosVisibles],
  );
  // En la vista Personas la lista es de personas: ahí el aviso sigue hablando de los proyectos del periodo.
  const totalesAlcance = useMemo(() => totalesPorMoneda(proyectosEnAlcance), [proyectosEnAlcance]);
  const avisoExcedido = textoDeExcedidos(vista === 'personas' ? totalesAlcance : totales);
  const avisoDealsExcedidos = totalesDeals.dealsExcedidos === 0 ? undefined
    : `${totalesDeals.dealsExcedidos} ${totalesDeals.dealsExcedidos === 1 ? 'deal se pasa' : 'deals se pasan'} de lo cotizado${MONEDAS.some((m) => totalesDeals.excedido[m] > 0.004) ? `: ${fmtMontos(totalesDeals.excedido)} de más` : ''}`;

  if (!permitido) return <div className="p-6 text-sm text-muted-foreground">Esta sección no está habilitada para tu usuario.</div>;

  const abrir = (p: ProyectoManagement, dealInicial: string | null = null) => { setDealAlAbrir(dealInicial); setAbierto(p); };
  const cerrarReparto = () => { setAbierto(null); setDealAlAbrir(null); };
  const guardado = () => { cerrarReparto(); void cargar(); };
  const abrirPorId = (projectId: string) => { const p = todos.find((x) => x.projectId === projectId); if (p) abrir(p); };

  // Al agregar un proyecto a un deal se pueden elegir todos los que todavía no salen de él.
  const dealPorAgregar = agregando ? datos?.deals.find((g) => g.dealId === agregando.dealId) : undefined;
  const opcionesParaAgregar: OpcionProyecto[] = agregando
    ? todos.filter((p): p is ProyectoManagement & { projectId: string } => !p.eliminado && !!p.projectId && p.dealId !== agregando.dealId)
    : [];
  const elegirParaAgregar = (projectId: string) => {
    const dealId = agregando?.dealId ?? null;
    setAgregando(null);
    const p = todos.find((x) => x.projectId === projectId);
    if (p) abrir(p, dealId);
  };

  const subtitulo = cargando ? 'Cargando…' : !datos ? 'No se pudo cargar'
    : descripcionDelAlcance({ vista, cantidad: vista === 'deals' ? dealsEnAlcance.length : proyectosEnAlcance.length, anio, cliente, nombreCliente });

  const aviso = vista === 'deals' ? avisoDealsExcedidos : avisoExcedido;

  // Lo que se ve en la barra de búsqueda: cuántos hay y, si hay algo puesto, cuántos quedan y cómo quitarlo. El año no cuenta aquí: va junto al periodo, arriba.
  const hayFiltros = busqueda.trim() !== '' || cliente !== TODOS || (vista === 'proyectos' && (estado !== 'todos' || filtroDeal !== 'todos' || persona !== TODOS)) || (vista === 'deals' && estadoDeal !== 'todos');
  const quitarFiltros = () => { setBusqueda(''); setEstado('todos'); setFiltroDeal('todos'); setEstadoDeal('todos'); setCliente(TODOS); setPersona(TODOS); };
  const [singular, plural] = vista === 'deals' ? ['deal', 'deals'] : vista === 'personas' ? ['persona', 'personas'] : ['proyecto', 'proyectos'];
  const enLaVista = vista === 'deals' ? dealsEnAlcance.length : vista === 'personas' ? acumulados.length : proyectosEnAlcance.length;
  const queQuedan = vista === 'deals' ? dealsVisibles.length : vista === 'personas' ? personasVisibles.length : proyectosVisibles.length;
  const textoCuenta = queQuedan === enLaVista ? `${enLaVista} ${enLaVista === 1 ? singular : plural}` : `Mostrando ${queQuedan} de ${enLaVista}`;
  const lineaDeSuma = textoDeLoQueSuman({ vista, quedan: queQuedan, total: enLaVista });
  const cuatroCifras = vista === 'proyectos' && !!deLaPersona;

  // El Excel de lo que se ve, con los filtros puestos (Sergio, 2026-12-21: «poder exportar también en excel (lindo) los datos que están filtrados»).
  const exportar = async () => {
    setExportando(true);
    try {
      const filtros = textoDeFiltros({
        periodo, anio,
        cliente: cliente === TODOS ? undefined : cliente === SIN_CLIENTE ? 'sin cliente' : nombreCliente,
        persona: vista === 'proyectos' && persona !== TODOS ? nombrePersona : undefined,
        estado: vista === 'proyectos' && estado !== 'todos' ? ETIQUETA_ESTADO[estado] : undefined,
        soloSinDeal: vista === 'proyectos' && filtroDeal === 'sin',
        estadoDeal: vista === 'deals' && estadoDeal !== 'todos' ? ETIQUETA_ESTADO_DEAL[estadoDeal] : undefined,
        busqueda,
      });
      await descargarExcelPagos({
        vista, filtros, total: enLaVista,
        // En la vista Personas, de dónde sale lo de cada una se busca en todos los proyectos del alcance.
        proyectos: vista === 'personas' ? proyectosEnAlcance : proyectosVisibles,
        deals: dealsVisibles,
        personas: personasVisibles,
        persona: vista === 'proyectos' && persona !== TODOS && nombrePersona ? { clave: persona, nombre: nombrePersona } : undefined,
      }, hoy);
      toast.success(`Listo: se bajó el Excel con ${queQuedan} ${queQuedan === 1 ? singular : plural}.`);
    } catch (e) {
      console.error('No se pudo armar el Excel de pagos de management', e);
      toast.error('No se pudo armar el Excel. Intenta de nuevo.');
    }
    setExportando(false);
  };

  return (
    <div className="mx-auto max-w-[1200px] p-6 pb-24">
      {/* Banner: qué es esta pantalla, el periodo, las tres cifras de la vista elegida y las pestañas para cambiar de vista. */}
      <header className="mb-4 overflow-hidden rounded-2xl text-white shadow-md" style={{ background: FONDO_BANNER }}>
        <div className={cn('px-6 pt-5', !datos && 'pb-6')}>
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
            <div className="flex min-w-0 items-center gap-3.5">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl shadow-sm" style={{ backgroundColor: GOLD, color: TEAL }}><HandCoins className="h-6 w-6" /></span>
              <div className="min-w-0">
                <h1 className="text-2xl font-bold leading-tight tracking-tight">Pagos de análisis / management</h1>
                <p className="mt-0.5 text-sm text-white/70">{subtitulo}</p>
              </div>
            </div>
            {datos && (
              <SegmentadoBanner<Periodo>
                etiqueta="Periodo"
                valor={anio === TODOS ? periodo : null}
                onCambio={(p) => { setPeriodo(p); setAnio(TODOS); }}
                opciones={PERIODOS.map((p) => ({ valor: p.valor, etiqueta: p.etiqueta }))}
                extra={opcionesAnio.length > 0 ? <SelectBanner etiqueta="Año" valor={anio} onCambio={setAnio} placeholder="Otro año" opciones={opcionesAnio} /> : undefined}
              />
            )}
          </div>

          {cargando && (
            <div className="mt-5 grid grid-cols-1 gap-3 pb-6 sm:grid-cols-3">{[1, 2, 3].map((i) => <div key={i} className="h-[76px] animate-pulse rounded-xl bg-white/10" />)}</div>
          )}

          {datos && (
            <>
              <div className={cn('mt-5 grid grid-cols-1 gap-3', cuatroCifras ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3')}>
                {vista === 'deals' ? (
                  <>
                    <TileBanner etiqueta="Cotizado" valor={fmtMontos(totalesDeals.cotizado)} color={GOLD} claseValor="text-xl" />
                    <TileBanner etiqueta="Repartido en proyectos" valor={fmtMontos(totalesDeals.asignado)} color={EXITO} claseValor="text-xl" />
                    <TileBanner etiqueta="Por asignar" valor={fmtMontos(totalesDeals.porAsignar)} color={INFO} claseValor="text-xl" />
                  </>
                ) : vista === 'personas' ? (
                  <>
                    <TileBanner etiqueta="Acumulado" valor={fmtMontos(totalesPersonas.acumulado)} color={EXITO} claseValor="text-xl" />
                    <TileBanner etiqueta="Personas del equipo" valor={fmtMontos(totalesPersonas.equipo)} claseValor="text-xl" />
                    <TileBanner etiqueta="Externas" valor={fmtMontos(totalesPersonas.externas)} claseValor="text-xl" />
                  </>
                ) : (
                  <>
                    <TileBanner etiqueta="Presupuestado" valor={fmtMontos(totales.presupuestado)} color={GOLD} claseValor="text-xl" />
                    <TileBanner etiqueta="Repartido" valor={fmtMontos(totales.repartido)} color={EXITO} claseValor="text-xl" />
                    <TileBanner etiqueta="Por repartir" valor={fmtMontos(totales.porRepartir)} color={INFO} claseValor="text-xl" />
                    {cuatroCifras && deLaPersona && (
                      <TileBanner etiqueta={`Le toca a ${nombrePersona ?? 'esta persona'}`} valor={fmtMontos(deLaPersona)} color={colorDePersona(nombrePersona ?? '')} claseValor="text-xl" />
                    )}
                  </>
                )}
              </div>
              {lineaDeSuma && <p className="mt-2 text-xs font-medium text-white/80">{lineaDeSuma}</p>}
              {aviso && <div className="mt-3"><AvisoBanner>{aviso}</AvisoBanner></div>}
            </>
          )}
        </div>

        {datos && (
          <div className="mt-4 border-t border-white/10 px-3 sm:px-5">
            <PestanasBanner<Vista>
              etiqueta="Vista"
              valor={vista}
              onCambio={setVista}
              opciones={[
                { valor: 'proyectos', etiqueta: 'Proyectos', icono: FolderKanban, cuenta: proyectosEnAlcance.length },
                { valor: 'deals', etiqueta: 'Deals', icono: Handshake, cuenta: dealsEnAlcance.length },
                { valor: 'personas', etiqueta: 'Personas', icono: Users, cuenta: acumulados.length },
              ]}
            />
          </div>
        )}
      </header>

      {cargando && <Skeleton className="h-72 rounded-xl" />}

      {!cargando && !datos && (
        <div className="flex flex-col items-center gap-3 rounded-xl border bg-card px-6 py-14 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl" style={{ backgroundColor: TEAL }}><HandCoins className="h-5 w-5 text-white" /></div>
          <p className="text-sm font-semibold">No se pudieron cargar los pagos de management</p>
          <button type="button" className={CLASE_BOTON_SUAVE} onClick={() => { setCargando(true); void cargar(); }}>Reintentar</button>
        </div>
      )}

      {datos && (
        <>
          {datos.sinTablas && (
            <p role="alert" className="mb-4 rounded-lg border border-[hsl(38_92%_80%)] bg-[hsl(38_92%_94%)] px-3 py-2 text-xs font-medium text-[hsl(32_92%_28%)]">
              Faltan las tablas de este módulo en la base de datos: se puede ver, pero todavía no guardar repartos.
            </p>
          )}

          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border bg-card px-3 py-2.5 shadow-sm">
            <div className="relative min-w-[14rem] flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                aria-label={vista === 'personas' ? 'Buscar persona' : vista === 'deals' ? 'Buscar deal' : 'Buscar proyecto'}
                placeholder={vista === 'personas' ? 'Buscar persona' : vista === 'deals' ? 'Buscar deal, cliente o proyecto' : 'Buscar proyecto, cliente o deal'}
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                className={cn('h-9 w-full rounded-[10px] border bg-background pl-8 pr-3 text-xs outline-none focus:ring-2 focus:ring-[#0F3D4D]/40', busqueda.trim() !== '' && CLASE_FILTRO_PUESTO)}
              />
            </div>
            <BuscadorSelect
              etiqueta="Cliente"
              valor={aLista(cliente)}
              textoElegido={cliente === TODOS ? 'Todos los clientes' : nombreCliente ?? 'Cliente'}
              placeholder="Todos los clientes"
              placeholderBusqueda="Buscar cliente"
              sinResultados="Ningún cliente coincide."
              grupos={[{ opciones: opcionesCliente }]}
              onElegir={(v) => setCliente(deLista(v))}
              anchoLista="w-64"
              className={cn(CLASE_FILTRO, 'w-48', cliente !== TODOS && CLASE_FILTRO_PUESTO)}
            />
            {vista === 'proyectos' && personasConReparto.length > 0 && (
              <BuscadorSelect
                etiqueta="Persona"
                valor={aLista(persona)}
                textoElegido={persona === TODOS ? 'Todas las personas' : nombrePersona ?? 'Persona'}
                placeholder="Todas las personas"
                placeholderBusqueda="Buscar persona"
                sinResultados="Nadie coincide."
                grupos={[{ opciones: opcionesPersona }]}
                onElegir={(v) => setPersona(deLista(v))}
                anchoLista="w-64"
                className={cn(CLASE_FILTRO, 'w-48', persona !== TODOS && CLASE_FILTRO_PUESTO)}
              />
            )}
            {vista === 'proyectos' && (
              <>
                <select aria-label="Estado del reparto" value={estado} onChange={(e) => setEstado(e.target.value as 'todos' | EstadoReparto)} className={cn(CLASE_FILTRO, estado !== 'todos' && CLASE_FILTRO_PUESTO)}>
                  <option value="todos">Todos los repartos</option>
                  {(Object.keys(ETIQUETA_ESTADO) as EstadoReparto[]).map((e) => <option key={e} value={e}>{ETIQUETA_ESTADO[e]}</option>)}
                </select>
                <select aria-label="Deal del proyecto" value={filtroDeal} onChange={(e) => setFiltroDeal(e.target.value as 'todos' | 'sin')} className={cn(CLASE_FILTRO, filtroDeal !== 'todos' && CLASE_FILTRO_PUESTO)}>
                  <option value="todos">Con y sin deal</option>
                  <option value="sin">Sin deal</option>
                </select>
              </>
            )}
            {vista === 'deals' && (
              <select aria-label="Cuánto está repartido" value={estadoDeal} onChange={(e) => setEstadoDeal(e.target.value as 'todos' | EstadoDeal)} className={cn(CLASE_FILTRO, estadoDeal !== 'todos' && CLASE_FILTRO_PUESTO)}>
                <option value="todos">Todos los deals</option>
                {(Object.keys(ETIQUETA_ESTADO_DEAL) as EstadoDeal[]).map((e) => <option key={e} value={e}>{ETIQUETA_ESTADO_DEAL[e]}</option>)}
              </select>
            )}
            <div className="ml-auto flex flex-wrap items-center justify-end gap-x-3 gap-y-2 text-xs text-muted-foreground">
              {hayFiltros && <button type="button" onClick={quitarFiltros} className="whitespace-nowrap font-semibold text-foreground underline-offset-2 hover:underline">Quitar filtros</button>}
              <span className="whitespace-nowrap font-semibold tabular-nums">{textoCuenta}</span>
              <button
                type="button"
                onClick={() => void exportar()}
                disabled={exportando || queQuedan === 0}
                className={CLASE_BOTON_SUAVE}
                title={queQuedan === 0 ? 'No hay nada que exportar con estos filtros' : `Baja a Excel ${queQuedan === enLaVista ? 'lo que se ve' : `los ${queQuedan} que se ven`}, con los filtros puestos`}
              >
                {exportando ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden />}
                {exportando ? 'Armando el Excel…' : 'Exportar a Excel'}
              </button>
            </div>
          </div>

          {vista === 'proyectos' && (
            proyectosVisibles.length === 0 ? (
              <Vacio icono={proyectosEnAlcance.length === 0 ? FolderOpen : SearchX}>
                {proyectosEnAlcance.length === 0 ? mensajeSinResultados({ vista: 'proyectos', anio, cliente }) : 'Ningún proyecto coincide con lo que buscas.'}
              </Vacio>
            ) : (
              <TablaRepartos proyectos={proyectosVisibles} onAbrir={(p) => abrir(p)} />
            )
          )}

          {vista === 'deals' && (
            dealsVisibles.length === 0 ? (
              <Vacio icono={dealsEnAlcance.length === 0 ? FolderOpen : SearchX}>
                {dealsEnAlcance.length === 0 ? mensajeSinResultados({ vista: 'deals', anio, cliente }) : 'Ningún deal coincide con lo que buscas.'}
              </Vacio>
            ) : (
              <TablaDeals resumenes={dealsVisibles} onAbrirProyecto={abrirPorId} onAgregar={(dealId) => setAgregando({ dealId })} puedeAgregar={!datos.sinTablas} />
            )
          )}

          {vista === 'personas' && (
            personasVisibles.length === 0 ? (
              <Vacio icono={acumulados.length === 0 ? FolderOpen : SearchX}>
                {acumulados.length === 0 ? mensajeSinResultados({ vista: 'personas', anio, cliente }) : 'Ninguna persona coincide con lo que buscas.'}
              </Vacio>
            ) : (
              <TablaPersonas personas={personasVisibles} />
            )
          )}

          <div className="mt-4 flex gap-3 rounded-xl border px-4 py-3" style={{ backgroundColor: tinte(INFO, 0.06), borderColor: tinte(INFO, 0.25) }}>
            <Info className="mt-0.5 h-4 w-4 shrink-0" style={{ color: INFO }} />
            <p className="text-xs leading-relaxed text-muted-foreground">
              El presupuesto de un proyecto empieza con el Management de su deal (costo, sin markup); se le pueden sumar otros rubros de la cotización y todos los montos se pueden cambiar proyecto por proyecto. Cada persona lleva un porcentaje de ese presupuesto y su monto se calcula con el presupuesto de hoy. Un deal puede repartirse entre varios proyectos: a cada uno se le asigna su deal y se escribe cuánto se lleva; en Deals se ve qué porcentaje de lo cotizado ya está repartido. El periodo cuenta por la fecha de inicio del proyecto (en Deals, por la de aprobación del deal). Si eliges un año, manda sobre el periodo. Las cifras de arriba suman solo lo que se ve en la lista, así que cualquier filtro o búsqueda las cambia; el año y el cliente cambian además los conteos de las pestañas y lo que acumula cada persona. Si eliges una persona, una cuarta cifra dice cuánto le toca en lo que se ve. «Exportar a Excel» baja lo que se ve, con los filtros puestos y los totales arriba.
            </p>
          </div>
        </>
      )}

      <RepartoDialog
        proyecto={abierto}
        deals={datos?.deals ?? []}
        asignados={asignados}
        dealInicial={dealAlAbrir}
        usuarios={datos?.usuarios ?? []}
        externos={datos?.externos ?? []}
        onCerrar={cerrarReparto}
        onGuardado={guardado}
      />
      <AgregarProyectoDialog
        abierto={!!agregando}
        opciones={opcionesParaAgregar}
        descripcion={dealPorAgregar ? `Elige el proyecto que se lleva management de ${dealPorAgregar.nombre}.` : undefined}
        onElegir={elegirParaAgregar}
        onCerrar={() => setAgregando(null)}
      />
    </div>
  );
}
