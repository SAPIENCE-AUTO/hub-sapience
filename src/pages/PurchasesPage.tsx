// Órdenes de compra por pasos (Sergio, 24-dic-2026: «Me sigue pareciendo confuso o poco fácil de usar/ navegar (sobre todo en
// movil)»; con el dibujo de la propuesta, «Sí»). Es la etapa 2 del documento de cambios (L2 a L11):
// - La entrada dice qué te toca y cuántas ODC hay en cada paso (lo que les falta), con lo que suman por moneda.
// - En el celular cada paso se toca y abre sus órdenes en tarjetas; en la computadora los pasos van en una franja y abajo una tabla corta.
// - Un solo botón de filtros (proyecto, rubro, proveedor y fecha) que vale para los números y para la lista; se recuerdan.
// - Se baja solo lo que se ve, de 60 en 60 (getOdcPasos), en vez de las 3,400 ODC de golpe.
// Las reglas de los pasos están en src/lib/compras/pasos.ts; quién ve qué, en src/serverUtils/compras/lista.ts.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from 'zite-auth-sdk';
import {
  getOdcPasos, approvePurchaseOrder, deletePurchaseOrder, submitPurchaseOrder, rejectPurchaseOrder, sendPoEmail, preparePoEmail,
} from 'zite-endpoints-sdk';
import { ChevronLeft, Download, Loader2, Plus, Search, ShoppingCart, SquareCheck, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import POFormSheet from '../components/purchases/POFormSheet';
import PODetailSheet from '../components/purchases/PODetailSheet';
import { IconoPaso, PasosFranja, PasosLista, TeTocaAviso } from '../components/purchases/OdcPasosVista';
import { EncabezadoProyecto, OdcTabla, OdcTarjeta } from '../components/purchases/OdcListaVista';
import { FiltrosChips, FiltrosHoja, OrdenMenu, cuantosFiltros, textoDeFiltros } from '../components/purchases/OdcFiltros';
import { OdcSeleccion } from '../components/purchases/OdcSeleccion';
import { descargarExcelOdc } from '../components/purchases/excelOdc';
import { OdcPapeleraHoja, regresarDeLaPapelera } from '../components/purchases/OdcPapelera';
import type { ListaOdc, OdcFila, OpcionesFiltros, ResumenOdc } from '../components/purchases/odcTipos';
import { useProject } from '@/context/ProjectContext';
import { useRealtimePurchaseOrders } from '@/hooks/useRealtimePurchaseOrders';
import { CONSULTA_COMPACTA, useConsulta } from '@/hooks/usePantallaCompacta';
import { useAtrasCierra } from '@/hooks/useAtrasCierra';
import { fmtCurrency } from '../lib/format';
import {
  CLAVES_PASO, FILTROS_ENVIADAS, PERIODOS_PAGADAS, explicaPaso, hoyLocal, nombreDelPaso, ordenDeOmision, textoMontos,
  type ClavePaso, type FiltroEnviadas, type FiltrosOdc, type OrdenOdc, type PeriodoPagadas, type TeToca,
} from '../lib/compras/pasos';
import type { MiAprobacionOdc } from '../lib/compras/topes';

type MiAprobacion = MiAprobacionOdc;
type Modo = ClavePaso | 'todas';

/** Encabezado: cuánto apruebas y en qué áreas (A1, A2, A5). */
function resumenMiTope(mi: MiAprobacion | undefined, nivel: string, areas: string[]): string {
  if (!mi) return areas.length ? `Nivel ${nivel}, áreas: ${areas.join(', ')}` : `Nivel ${nivel}`;
  if (mi.libertadTotal) return 'Apruebas cualquier ODC, sin límite.';
  const conTope = Object.entries(mi.topes).filter(([, t]) => t.monto === null || t.monto > 0);
  if (conTope.length === 0) return areas.length ? `Creas ODC de ${areas.join(', ')} y las mandas a aprobación.` : 'Creas ODC y las mandas a aprobación.';
  const partes = conTope.map(([a, t]) => `${a} ${t.monto === null ? 'sin límite' : `hasta ${fmtCurrency(t.monto)}`}`);
  return `Apruebas: ${partes.join(', ')}. Lo que pase de ahí le llega a quien sigue.`;
}

// ── Lo que se recuerda entre visitas (L7) ────────────────────────────────────
const LLAVE_GUARDADO = 'odc-vista-pasos';
interface Guardado { paso?: ClavePaso; filtros?: FiltrosOdc; ordenes?: Partial<Record<Modo, OrdenOdc>>; agrupar?: boolean }
function leerGuardado(): Guardado {
  try { return JSON.parse(localStorage.getItem(LLAVE_GUARDADO) ?? '{}') as Guardado; } catch { return {}; }
}
const esPaso = (v: string | null | undefined): v is ClavePaso => !!v && (CLAVES_PASO as string[]).includes(v);
/** Sin vacíos, para mandar al servidor y comparar. */
function limpiar(f: FiltrosOdc): FiltrosOdc {
  const r: FiltrosOdc = {};
  if (f.proyectos?.length) r.proyectos = [...f.proyectos].sort();
  if (f.rubro) r.rubro = f.rubro;
  if (f.proveedor) r.proveedor = f.proveedor;
  if (f.desde) r.desde = f.desde;
  if (f.hasta) r.hasta = f.hasta;
  return r;
}
/** El paso con que abre la computadora la primera vez: lo que te toca, o el primero con algo que hacer. */
function pasoDeEntrada(teToca: TeToca, pasos: ResumenOdc['pasos']): ClavePaso {
  if (teToca.porAprobar) return 'por_aprobar';
  if (teToca.devueltas || teToca.borradores) return 'borrador';
  const con = (c: ClavePaso) => (pasos.find((p) => p.clave === c)?.cantidad ?? 0) > 0;
  return (['por_mandar', 'enviadas'] as ClavePaso[]).find(con) ?? 'pagada';
}
const POR_PARTE = 60;

export default function PurchasesPage() {
  const { user } = useAuth();
  const { projects } = useProject();
  const compacta = useConsulta(CONSULTA_COMPACTA);
  const [params, setParams] = useSearchParams();
  const pasoUrl = esPaso(params.get('paso')) ? (params.get('paso') as ClavePaso) : null;
  const arriba = useRef<HTMLDivElement>(null);

  const [guardado] = useState(leerGuardado);
  const [filtros, setFiltros] = useState<FiltrosOdc>(() => limpiar(guardado.filtros ?? {}));
  const [ordenes, setOrdenes] = useState<Partial<Record<Modo, OrdenOdc>>>(guardado.ordenes ?? {});
  const [agrupar, setAgrupar] = useState(!!guardado.agrupar);
  const [periodo, setPeriodo] = useState<PeriodoPagadas>('mes');
  const [parte, setParte] = useState<FiltroEnviadas>('todas');
  const [buscar, setBuscar] = useState('');
  const [buscarYa, setBuscarYa] = useState('');
  useEffect(() => { const t = setTimeout(() => setBuscarYa(buscar.trim()), 300); return () => clearTimeout(t); }, [buscar]);

  const [resumen, setResumen] = useState<ResumenOdc | null>(null);
  const [opciones, setOpciones] = useState<OpcionesFiltros>({ proyectos: [], proveedores: [], rubros: [] });
  const [suppliers, setSuppliers] = useState<{ id: string; supplierName: string }[]>([]);
  const [billingEntities, setBillingEntities] = useState<{ id: string; companyName: string }[]>([]);
  const [userLevel, setUserLevel] = useState('Creador');
  const [userCostCenters, setUserCostCenters] = useState<string[]>([]);
  const [miAprobacion, setMiAprobacion] = useState<MiAprobacion | undefined>(undefined);
  const [hoy, setHoy] = useState(hoyLocal());
  const [lista, setLista] = useState<ListaOdc | null>(null);
  const [cargandoLista, setCargandoLista] = useState(false);
  const [cargandoMas, setCargandoMas] = useState(false);
  const [error, setError] = useState(false);
  const [bajando, setBajando] = useState(false);

  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false);
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());
  const [seleccionando, setSeleccionando] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingPO, setEditingPO] = useState<OdcFila | null>(null);
  const [copiaDe, setCopiaDe] = useState<OdcFila | null>(null);
  const [detailPO, setDetailPO] = useState<OdcFila | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [papeleraAbierta, setPapeleraAbierta] = useState(false);
  const [approveTarget, setApproveTarget] = useState<OdcFila | null>(null);
  const [approving, setApproving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // En la computadora siempre hay un paso a la vista; en el celular, sin paso se ve la entrada.
  const pasoActivo: ClavePaso | null = pasoUrl ?? (compacta ? null : (esPaso(guardado.paso) ? guardado.paso : null));
  const modo: Modo | null = buscarYa ? 'todas' : pasoActivo;
  const orden: OrdenOdc | undefined = modo ? (ordenes[modo] ?? ordenDeOmision(modo)) : undefined;
  const consultaLista = useMemo(() => (modo ? {
    paso: modo,
    buscar: buscarYa || undefined,
    orden,
    periodo: modo === 'pagada' ? periodo : undefined,
    parte: modo === 'enviadas' && parte !== 'todas' ? parte : undefined,
    agrupar: agrupar && modo !== 'todas' ? true : undefined,
  } : null), [modo, buscarYa, orden, periodo, parte, agrupar]);
  const claveLista = JSON.stringify(consultaLista);
  const claveFiltros = JSON.stringify(limpiar(filtros));

  // ── Cargar ────────────────────────────────────────────────────────────────
  const consultaRef = useRef(consultaLista); consultaRef.current = consultaLista;
  const filtrosRef = useRef(filtros); filtrosRef.current = filtros;
  const listaRef = useRef(lista); listaRef.current = lista;
  const pedidoResumen = useRef(0);
  const pedidoLista = useRef(0);
  const primeraVez = useRef(true);

  const cargar = useCallback(async (que: { resumen: boolean; lista: boolean; mantener?: boolean }) => {
    const consulta = consultaRef.current;
    const conLista = que.lista && !!consulta;
    if (!que.resumen && !conLista) return;
    const nR = que.resumen ? ++pedidoResumen.current : 0;
    const nL = conLista ? ++pedidoLista.current : 0;
    const catalogos = primeraVez.current;
    if (conLista && !que.mantener) setCargandoLista(true);
    try {
      const d = await getOdcPasos({
        filtros: limpiar(filtrosRef.current),
        resumen: que.resumen || undefined,
        catalogos: catalogos || undefined,
        lista: conLista ? { ...consulta, desde: 0, limite: que.mantener ? Math.max(POR_PARTE, listaRef.current?.pos.length ?? 0) : POR_PARTE } : undefined,
      });
      if (catalogos && d.opciones) {
        primeraVez.current = false;
        setOpciones(d.opciones);
        if (d.suppliers) setSuppliers(d.suppliers);
        if (d.billingEntities) setBillingEntities(d.billingEntities);
      }
      setUserLevel(d.userLevel); setUserCostCenters(d.userCostCenters); setMiAprobacion(d.miAprobacion); setHoy(d.hoy);
      if (que.resumen && nR === pedidoResumen.current && d.resumen) setResumen(d.resumen);
      if (conLista && nL === pedidoLista.current && d.lista) { setLista(d.lista); setCargandoLista(false); }
      setError(false);
    } catch {
      if (conLista && nL === pedidoLista.current) setCargandoLista(false);
      setError(true);
    }
  }, []);

  // Al cambiar los filtros cambian los números y la lista; al cambiar de paso, orden o búsqueda, solo la lista.
  const antes = useRef<{ filtros: string; lista: string } | null>(null);
  useEffect(() => {
    const prev = antes.current;
    antes.current = { filtros: claveFiltros, lista: claveLista };
    const cambioFiltros = !prev || prev.filtros !== claveFiltros;
    const cambioLista = !prev || prev.lista !== claveLista;
    if (!cambioFiltros && !cambioLista) return;
    setSeleccion(new Set());
    if (cambioLista) { setSeleccionando(false); setLista(null); }
    void cargar({ resumen: cambioFiltros, lista: true });
  }, [claveFiltros, claveLista, cargar]);

  const recargar = useCallback(() => { void cargar({ resumen: true, lista: true, mantener: true }); }, [cargar]);

  const verMas = async () => {
    const consulta = consultaRef.current;
    if (!consulta || !lista) return;
    const n = pedidoLista.current;
    setCargandoMas(true);
    try {
      const d = await getOdcPasos({ filtros: limpiar(filtros), lista: { ...consulta, desde: lista.pos.length, limite: POR_PARTE } });
      if (n === pedidoLista.current && d.lista) setLista((l) => (l ? { ...d.lista, pos: [...l.pos, ...d.lista.pos] } : d.lista));
    } catch { toast.error('No se pudieron traer más ODC. Revisa tu conexión.'); }
    setCargandoMas(false);
  };

  // Lo que se recuerda (L7).
  useEffect(() => {
    try {
      const anterior = leerGuardado();
      const nuevo: Guardado = { paso: !compacta && pasoActivo ? pasoActivo : anterior.paso, filtros: limpiar(filtros), ordenes, agrupar };
      localStorage.setItem(LLAVE_GUARDADO, JSON.stringify(nuevo));
    } catch { /* sin espacio: no pasa nada */ }
  }, [compacta, pasoActivo, filtros, ordenes, agrupar]);

  // La computadora abre en lo que te toca la primera vez.
  useEffect(() => {
    if (compacta || pasoActivo || !resumen) return;
    const p = pasoDeEntrada(resumen.teToca, resumen.pasos);
    setParams((prev) => { const n = new URLSearchParams(prev); n.set('paso', p); return n; }, { replace: true });
  }, [compacta, pasoActivo, resumen, setParams]);

  // «Atrás» en el celular cierra la ventana abierta (la ODC, su formulario, filtros, papelera o una confirmación) en
  // vez de salir de la pantalla. Ver src/hooks/useAtrasCierra.ts.
  useAtrasCierra(
    !!detailPO || formOpen || filtrosAbiertos || papeleraAbierta || !!approveTarget || !!deleteId,
    () => { setDetailPO(null); setFormOpen(false); setFiltrosAbiertos(false); setPapeleraAbierta(false); setApproveTarget(null); setDeleteId(null); },
  );

  // Abrir una ODC por su id: la liga directa y, en la ventana de una ODC, su anticipo o su cierre (D6).
  const abrirOdc = (id: string) => {
    getOdcPasos({ lista: { id } })
      .then((d) => { const o = d.lista?.pos?.[0]; if (o) setDetailPO(o); else toast.error('Esa ODC no existe o no la puedes ver.'); })
      .catch(() => toast.error('No se pudo abrir la ODC.'));
  };

  // Liga directa (?abrir=<id>), desde el aviso del celular o una liga copiada: abre esa ODC.
  useEffect(() => {
    const abrir = params.get('abrir');
    if (!abrir) return;
    setParams((prev) => { const n = new URLSearchParams(prev); n.delete('abrir'); return n; }, { replace: true });
    abrirOdc(abrir);
    // Solo al entrar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Al día: cuando alguien cambia una ODC y, por si se pierde un aviso, cada 5 minutos.
  useRealtimePurchaseOrders({
    userEmail: user?.email ?? '',
    enabled: !!user,
    onChanged: () => { if (document.visibilityState === 'visible' && !formOpen) recargar(); },
  });
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === 'visible' && !formOpen) recargar(); }, 300_000);
    return () => clearInterval(id);
  }, [formOpen, recargar]);

  // El globito del menú: las aprobadas y canceladas que se ven ya están vistas.
  useEffect(() => {
    if (!lista?.pos.length) return;
    try {
      const vistas = new Set<string>(JSON.parse(localStorage.getItem('po-seen-ids') ?? '[]'));
      let cambio = false;
      for (const o of lista.pos) if ((o.status === 'Aprobada' || o.status === 'Cancelada') && !vistas.has(o.id)) { vistas.add(o.id); cambio = true; }
      if (cambio) { localStorage.setItem('po-seen-ids', JSON.stringify([...vistas])); window.dispatchEvent(new Event('po-seen-updated')); }
    } catch { /* sin espacio */ }
  }, [lista]);

  // ── Navegar ───────────────────────────────────────────────────────────────
  // En el celular, abrir un paso agrega un lugar al historial: el botón de atrás del teléfono regresa a los pasos.
  const empujado = useRef(false);
  const irAPaso = (p: ClavePaso) => {
    setBuscar(''); setBuscarYa('');
    if (compacta) {
      empujado.current = true;
      setParams((prev) => { const n = new URLSearchParams(prev); n.set('paso', p); return n; });
      arriba.current?.scrollIntoView({ block: 'start' });
    } else {
      setParams((prev) => { const n = new URLSearchParams(prev); n.set('paso', p); return n; }, { replace: true });
    }
  };
  const volver = () => {
    if (empujado.current) { empujado.current = false; window.history.back(); return; }
    setParams((prev) => { const n = new URLSearchParams(prev); n.delete('paso'); return n; }, { replace: true });
  };

  // ── Permisos ──────────────────────────────────────────────────────────────
  // Aprueba quien tiene tope en alguna de sus áreas (tabla de topes o excepción personal, ver src/lib/compras/topes.ts).
  const canApprove = miAprobacion
    ? miAprobacion.libertadTotal || Object.values(miAprobacion.topes).some((t) => t.monto === null || t.monto > 0)
    : userLevel === 'Aprobador' || userLevel === 'Finanzas' || userLevel === 'Socios';
  const canCreate = userLevel !== 'Visor';
  const nombreProyecto = useCallback((codigo: string) => projects.find((p) => p.projectCode === codigo)?.fullName ?? undefined, [projects]);

  // ── Acciones ──────────────────────────────────────────────────────────────
  const toggle = useCallback((id: string) => setSeleccion((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; }), []);
  const toggleVarias = useCallback((ids: string[], agregar: boolean) => setSeleccion((s) => {
    const n = new Set(s); ids.forEach((id) => (agregar ? n.add(id) : n.delete(id))); return n;
  }), []);
  const limpiarSeleccion = () => { setSeleccion(new Set()); setSeleccionando(false); };
  const elegidas = useMemo(() => (lista?.pos ?? []).filter((o) => seleccion.has(o.id)), [lista, seleccion]);
  const cambiarEnLista = (id: string, cambios: Partial<OdcFila>) =>
    setLista((l) => (l ? { ...l, pos: l.pos.map((o) => (o.id === id ? { ...o, ...cambios } : o)) } : l));
  const primerError = (r: PromiseSettledResult<unknown>[]) =>
    ((r.find((x) => x.status === 'rejected') as PromiseRejectedResult | undefined)?.reason as Error | undefined)?.message;

  const aprobarVarias = async (ods: OdcFila[]) => {
    const r = await Promise.allSettled(ods.map((o) => approvePurchaseOrder({ id: o.id })));
    const bien = r.filter((x) => x.status === 'fulfilled').length;
    if (bien) toast.success(`${bien} ${bien === 1 ? 'ODC aprobada' : 'ODC aprobadas'}`);
    if (bien < ods.length) toast.error(primerError(r) ?? 'Algunas no se pudieron aprobar');
    limpiarSeleccion(); recargar();
  };
  const mandarAAprobacion = async (ods: OdcFila[]) => {
    const r = await Promise.allSettled(ods.map((o) => submitPurchaseOrder({ id: o.id })));
    const hechas = r.filter((x): x is PromiseFulfilledResult<{ aprueban?: string[] }> => x.status === 'fulfilled');
    const aprueban = [...new Set(hechas.flatMap((x) => x.value?.aprueban ?? []))];
    if (hechas.length) toast.success(`${hechas.length} ${hechas.length === 1 ? 'ODC mandada' : 'ODC mandadas'} a aprobación${aprueban.length ? `. Les llegó aviso a: ${aprueban.join(', ')}` : ''}`);
    if (hechas.length < ods.length) toast.error(primerError(r) ?? 'Algunas no se pudieron mandar');
    limpiarSeleccion(); recargar();
  };
  const regresar = async (ods: OdcFila[], motivo: string) => {
    const r = await Promise.allSettled(ods.map((o) => rejectPurchaseOrder({ id: o.id, comments: motivo })));
    const bien = r.filter((x) => x.status === 'fulfilled').length;
    if (bien) toast.success(`${bien} ${bien === 1 ? 'ODC regresada' : 'ODC regresadas'} para corregir`);
    if (bien < ods.length) toast.error(primerError(r) ?? 'Algunas no se pudieron regresar');
    limpiarSeleccion(); recargar();
  };
  const borrarVarias = async (ods: OdcFila[]) => {
    const r = await Promise.allSettled(ods.map((o) => deletePurchaseOrder({ id: o.id })));
    const bien = r.filter((x) => x.status === 'fulfilled').length;
    if (bien) toast.success(`${bien} ${bien === 1 ? 'ODC se fue' : 'ODC se fueron'} a la papelera`, { action: { label: 'Ver papelera', onClick: () => setPapeleraAbierta(true) } });
    if (bien < ods.length) toast.error(primerError(r) ?? 'Algunas no se pudieron mandar a la papelera');
    limpiarSeleccion(); recargar();
  };
  const mandarCorreos = async (ods: OdcFila[], avance: (n: number) => void) => {
    let bien = 0; let mal = 0;
    for (let i = 0; i < ods.length; i++) {
      try {
        const borrador = await preparePoEmail({ poId: ods[i].id });
        await sendPoEmail({ poId: ods[i].id, recipientEmail: borrador.supplierEmail, subject: borrador.subject, body: borrador.body });
        bien++;
      } catch { mal++; }
      avance(i + 1);
    }
    if (bien) toast.success(`${bien} ${bien === 1 ? 'correo mandado' : 'correos mandados'}`);
    if (mal) toast.error(`${mal} ${mal === 1 ? 'correo no se pudo mandar' : 'correos no se pudieron mandar'}`);
    limpiarSeleccion(); recargar();
  };

  const handleApprove = async () => {
    if (!approveTarget) return;
    setApproving(true);
    try {
      await approvePurchaseOrder({ id: approveTarget.id });
      toast.success(`ODC ${approveTarget.poNumber} aprobada`);
      setDetailPO((prev) => (prev?.id === approveTarget.id ? { ...prev, status: 'Aprobada', enrichedStatus: 'Aprobada' } : prev));
      recargar();
    } catch (e: unknown) { toast.error((e as Error).message ?? 'No se pudo aprobar'); }
    setApproving(false); setApproveTarget(null);
  };
  const handleDelete = async () => {
    if (!deleteId) return;
    setDeleting(true);
    try {
      const r = await deletePurchaseOrder({ id: deleteId });
      // Deshacer: la regresa de la papelera en ese momento.
      toast.success('Se fue a la papelera', r?.papeleraId
        ? { action: { label: 'Deshacer', onClick: () => { regresarDeLaPapelera(r.papeleraId).then((x) => { if (x) recargar(); }); } } }
        : undefined);
      if (detailPO?.id === deleteId) setDetailPO(null);
      recargar();
    } catch (e: unknown) { toast.error((e as Error).message ?? 'No se pudo mandar a la papelera'); }
    setDeleting(false); setDeleteId(null);
  };

  const bajarExcel = async () => {
    if (!consultaLista) return;
    setBajando(true);
    try {
      const d = await getOdcPasos({ filtros: limpiar(filtros), lista: { ...consultaLista, desde: 0, limite: 10000 } });
      const lineaPeriodo = consultaLista.paso === 'pagada' ? `Pagadas: ${PERIODOS_PAGADAS.find((p) => p.clave === periodo)?.nombre.toLowerCase()}`
        : consultaLista.parte ? `Solo ${FILTROS_ENVIADAS.find((f) => f.clave === consultaLista.parte)?.nombre.toLowerCase()}` : '';
      await descargarExcelOdc({
        pos: d.lista?.pos ?? [], paso: consultaLista.paso, buscar: consultaLista.buscar,
        filtros: [textoDeFiltros(filtros, hoy), lineaPeriodo].filter(Boolean).join('; '),
        hoy, origen: window.location.origin,
      });
    } catch { toast.error('No se pudo armar el Excel'); }
    setBajando(false);
  };

  const openNew = () => { setEditingPO(null); setCopiaDe(null); setFormOpen(true); };
  const openEdit = (po: OdcFila) => { setDetailPO(null); setCopiaDe(null); setEditingPO(po); setFormOpen(true); };
  // D5: una ODC nueva copiada de otra (por ejemplo, incentivos de la siguiente ola).
  const openDuplicate = (po: OdcFila) => { setDetailPO(null); setEditingPO(null); setCopiaDe(po); setFormOpen(true); };
  const cambiarOrden = (o: OrdenOdc) => { if (modo) setOrdenes((x) => ({ ...x, [modo]: o })); };
  const ponerFiltros = (f: FiltrosOdc) => setFiltros(limpiar(f));
  const hayFiltros = cuantosFiltros(filtros) > 0;

  // ── Piezas ────────────────────────────────────────────────────────────────
  const cabeza = (
    <div className="flex items-start justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        {!compacta && (
          <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
            <ShoppingCart className="w-[18px] h-[18px] text-primary" />
          </div>
        )}
        <div className="min-w-0">
          <h1 className={`${compacta ? 'text-xl' : 'text-lg'} font-bold leading-tight`}>Órdenes de compra</h1>
          <p className="text-xs text-muted-foreground">{resumenMiTope(miAprobacion, userLevel, userCostCenters)}</p>
        </div>
      </div>
      {canCreate && (
        <Button onClick={openNew} className="gap-1.5 shrink-0 bg-[#0F3D4D] hover:bg-[#0F3D4D]/90 text-white">
          <Plus className="w-4 h-4" /> {compacta ? 'Nueva' : 'Nueva ODC'}
        </Button>
      )}
    </div>
  );

  const buscador = (
    <div className={`relative ${compacta ? '' : 'w-96'}`}>
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
      <Input className={`pl-9 pr-9 ${compacta ? 'h-11 text-base rounded-xl' : 'h-9 text-sm'}`} placeholder={compacta ? 'Número, proveedor o proyecto' : 'Buscar por número, proveedor o proyecto'}
        value={buscar} onChange={(e) => setBuscar(e.target.value)} enterKeyHint="search" aria-label="Buscar ODC" />
      {buscar && (
        <button onClick={() => { setBuscar(''); setBuscarYa(''); }} className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-muted-foreground hover:text-foreground" aria-label="Borrar la búsqueda">
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );

  const totalLinea = lista && (
    <p className="text-[13px] text-muted-foreground tabular-nums">
      {hayFiltros || buscarYa ? 'Lo filtrado: ' : ''}<span className="font-semibold text-foreground">{lista.total.toLocaleString('es-MX')} ODC</span>
      {lista.total > 0 && <>, <span className="font-semibold text-foreground">{textoMontos(lista.montos)}</span></>}
    </p>
  );

  const periodoPagadas = modo === 'pagada' && (
    <div className="inline-flex rounded-lg border border-border bg-muted/30 p-0.5">
      {PERIODOS_PAGADAS.map((p) => (
        <button key={p.clave} onClick={() => setPeriodo(p.clave)} aria-pressed={periodo === p.clave}
          className={`px-3 py-1 rounded-md text-xs font-medium ${periodo === p.clave ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
          {p.nombre}
        </button>
      ))}
    </div>
  );

  // Adentro de «Enviadas, pendientes de pago»: todas, sin factura (las que hay que perseguir) o con factura.
  const partesEnviadas = resumen?.pasos.find((p) => p.clave === 'enviadas')?.partes ?? [];
  const cuantasDeParte = (f: FiltroEnviadas) => f === 'todas'
    ? partesEnviadas.reduce((a, x) => a + x.cantidad, 0)
    : f === 'sin_factura'
      ? partesEnviadas.find((x) => x.clave === 'sin_factura')?.cantidad ?? 0
      : partesEnviadas.filter((x) => x.clave !== 'sin_factura').reduce((a, x) => a + x.cantidad, 0);
  const parteEnviadas = modo === 'enviadas' && (
    <div className={`inline-flex rounded-lg border border-border bg-muted/30 p-0.5 ${compacta ? 'w-full' : ''}`}>
      {FILTROS_ENVIADAS.map((f) => (
        <button key={f.clave} onClick={() => setParte(f.clave)} aria-pressed={parte === f.clave}
          className={`${compacta ? 'flex-1 py-1.5' : 'py-1'} px-3 rounded-md text-xs font-medium whitespace-nowrap ${parte === f.clave ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
          {f.nombre} <span className="tabular-nums font-semibold">{cuantasDeParte(f.clave).toLocaleString('es-MX')}</span>
        </button>
      ))}
    </div>
  );

  const vacio = lista && lista.total === 0 && !cargandoLista && (
    <div className="rounded-2xl border border-dashed border-border px-6 py-10 text-center">
      <p className="text-sm font-medium">
        {buscarYa ? `Ninguna ODC con «${buscarYa}»` : hayFiltros ? 'Ninguna ODC con estos filtros' : modo === 'pagada' && periodo !== 'todas' ? 'Ninguna pagada en este periodo' : modo === 'enviadas' && parte !== 'todas' ? `Ninguna ${parte === 'sin_factura' ? 'sin factura' : 'con factura'}` : 'No hay ODC en este paso'}
      </p>
      {hayFiltros && <Button variant="link" className="mt-1" onClick={() => setFiltros({})}>Quitar los filtros</Button>}
    </div>
  );

  const verMasBoton = lista?.hayMas && (
    <div className="flex justify-center pt-2">
      <Button variant="outline" onClick={verMas} disabled={cargandoMas} className="gap-1.5">
        {cargandoMas && <Loader2 className="w-4 h-4 animate-spin" />}
        Ver {Math.min(POR_PARTE, lista.total - lista.pos.length)} más (quedan {(lista.total - lista.pos.length).toLocaleString('es-MX')})
      </Button>
    </div>
  );

  const cargandoTarjetas = (
    <div className="space-y-2.5">{[1, 2, 3].map((i) => <Skeleton key={i} className={compacta ? 'h-32 w-full rounded-2xl' : 'h-12 w-full'} />)}</div>
  );

  const tarjetas = lista && (
    <div className={`space-y-2.5 ${cargandoLista ? 'opacity-60 transition-opacity' : ''}`}>
      {lista.pos.map((o, i) => {
        const nuevoGrupo = !!lista.grupos && (i === 0 || (lista.pos[i - 1].projectCode ?? '') !== (o.projectCode ?? ''));
        const g = nuevoGrupo ? lista.grupos?.find((x) => x.proyecto === (o.projectCode ?? '')) : undefined;
        return (
          <div key={o.id}>
            {nuevoGrupo && <EncabezadoProyecto proyecto={o.projectCode ?? ''} cantidad={g?.cantidad ?? 0} montos={g?.montos ?? []} nombre={nombreProyecto(o.projectCode ?? '')} />}
            <OdcTarjeta o={o} hoy={hoy} mostrarPaso={modo === 'todas'} seleccionando={seleccionando} seleccionada={seleccion.has(o.id)}
              onAbrir={setDetailPO} onToggle={toggle} />
          </div>
        );
      })}
    </div>
  );

  const errorAviso = error && (
    <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm flex items-center justify-between gap-3">
      <span>No se pudieron traer las ODC. Revisa tu conexión.</span>
      <Button size="sm" variant="outline" onClick={recargar}>Reintentar</Button>
    </div>
  );

  let cuerpo: ReactNode;
  if (compacta && modo && modo !== 'todas') {
    // ── Celular: las órdenes de un paso ─────────────────────────────────────
    cuerpo = (
      <div className="space-y-3">
        <div className="flex items-center gap-1 -ml-2">
          <button onClick={volver} className="p-2 rounded-lg text-[#0F3D4D] dark:text-white hover:bg-muted" aria-label="Volver a los pasos"><ChevronLeft className="w-6 h-6" /></button>
          <span className="mr-1.5"><IconoPaso clave={modo} tamano="sm" /></span>
          <h1 className="text-xl font-bold flex-1 min-w-0 leading-tight">{nombreDelPaso(modo)}</h1>
          {lista && <span className="rounded-full bg-[#0F3D4D]/[0.08] dark:bg-white/10 px-2.5 py-0.5 text-sm font-bold tabular-nums">{lista.total.toLocaleString('es-MX')}</span>}
        </div>
        {explicaPaso(modo) && <p className="text-xs text-muted-foreground -mt-1">{explicaPaso(modo)}</p>}
        <FiltrosChips filtros={filtros} onCambiar={ponerFiltros} onAbrir={() => setFiltrosAbiertos(true)}
          orden={orden} onOrden={cambiarOrden} ordenDeOmision={ordenDeOmision(modo)} agrupar={agrupar} onAgrupar={setAgrupar} />
        {periodoPagadas}
        {parteEnviadas}
        {totalLinea}
        {errorAviso}
        {cargandoLista && !lista ? cargandoTarjetas : (vacio || tarjetas)}
        {verMasBoton}
        {lista && lista.total > 0 && (
          <div className="flex items-center justify-between pt-1 text-sm font-semibold text-[#0F3D4D] dark:text-white">
            <button onClick={bajarExcel} disabled={bajando} className="inline-flex items-center gap-1.5 py-2">
              {bajando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} Bajar a Excel
            </button>
            <button onClick={() => (seleccionando ? limpiarSeleccion() : setSeleccionando(true))} className="inline-flex items-center gap-1.5 py-2">
              <SquareCheck className="w-4 h-4" /> {seleccionando ? 'Ya no seleccionar' : 'Seleccionar varias'}
            </button>
          </div>
        )}
      </div>
    );
  } else if (compacta) {
    // ── Celular: la entrada (o lo que se busca) ─────────────────────────────
    cuerpo = (
      <div className="space-y-3.5">
        {cabeza}
        {buscador}
        {errorAviso}
        {buscarYa ? (
          <>
            {totalLinea}
            {cargandoLista && !lista ? cargandoTarjetas : (vacio || tarjetas)}
            {verMasBoton}
          </>
        ) : (
          <>
            {resumen && <TeTocaAviso teToca={resumen.teToca} compacta onIr={irAPaso} />}
            <FiltrosChips filtros={filtros} onCambiar={ponerFiltros} onAbrir={() => setFiltrosAbiertos(true)} />
            {resumen
              ? <PasosLista pasos={resumen.pasos} onAbrir={irAPaso} papelera={resumen.papelera} onPapelera={() => setPapeleraAbierta(true)} />
              : <div className="space-y-2">{[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-12 w-full rounded-xl" />)}</div>}
          </>
        )}
      </div>
    );
  } else {
    // ── Computadora ─────────────────────────────────────────────────────────
    cuerpo = (
      <div className="space-y-4">
        {cabeza}
        <div className="flex items-center gap-2 flex-wrap">
          {buscador}
          <FiltrosChips filtros={filtros} onCambiar={ponerFiltros} onAbrir={() => setFiltrosAbiertos(true)} />
        </div>
        {errorAviso}
        {resumen && <TeTocaAviso teToca={resumen.teToca} compacta={false} onIr={irAPaso} />}
        {resumen
          ? <PasosFranja pasos={resumen.pasos} activo={buscarYa ? null : pasoActivo} onElegir={irAPaso} papelera={resumen.papelera} onPapelera={() => setPapeleraAbierta(true)} />
          : <div className="grid grid-cols-5 gap-2">{[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>}
        {modo && (
          <section className="space-y-2.5">
            <div className="flex items-end justify-between gap-4 flex-wrap">
              <div className="min-w-0">
                <h2 className="text-base font-bold flex items-center gap-2">{modo !== 'todas' && <IconoPaso clave={modo} tamano="sm" />}{modo === 'todas' ? `Resultados de «${buscarYa}»` : nombreDelPaso(modo)}</h2>
                {explicaPaso(modo) && <p className="text-xs text-muted-foreground">{explicaPaso(modo)}</p>}
                <div className="mt-1">{totalLinea}</div>
              </div>
              <div className="flex items-center gap-2">
                {periodoPagadas}
                {parteEnviadas}
                {orden && <OrdenMenu orden={orden} onOrden={cambiarOrden} agrupar={modo !== 'todas' ? agrupar : undefined} onAgrupar={modo !== 'todas' ? setAgrupar : undefined} />}
                {lista && lista.total > 0 && (
                  <Button variant="outline" size="sm" className="gap-1.5 h-8" onClick={bajarExcel} disabled={bajando}>
                    {bajando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />} Bajar a Excel
                  </Button>
                )}
              </div>
            </div>
            {cargandoLista && !lista ? cargandoTarjetas : (vacio || (lista && (
              <div className={cargandoLista ? 'opacity-60 transition-opacity' : ''}>
                <OdcTabla pos={lista.pos} hoy={hoy} mostrarPaso={modo === 'todas'} seleccion={seleccion} puedeSeleccionar
                  onAbrir={setDetailPO} onToggle={toggle} onToggleVarias={toggleVarias} grupos={lista.grupos} nombreProyecto={nombreProyecto} />
              </div>
            )))}
            {verMasBoton}
          </section>
        )}
      </div>
    );
  }

  return (
    <div ref={arriba} className={compacta ? `px-4 pt-3 ${elegidas.length ? 'pb-44' : 'pb-24'}` : 'p-6'}>
      {cuerpo}

      {elegidas.length > 0 && (
        <OdcSeleccion elegidas={elegidas} puedeAprobar={canApprove} nivel={userLevel} email={user?.email ?? ''} compacta={compacta}
          onBorrar={borrarVarias} onAprobar={aprobarVarias} onMandarAAprobacion={mandarAAprobacion} onRechazar={regresar}
          onMandarCorreos={mandarCorreos}
          onPdfs={(cambios) => setLista((l) => (l ? { ...l, pos: l.pos.map((o) => (cambios[o.id] ? { ...o, pdfUrl: cambios[o.id], hasPdf: true } : o)) } : l))}
          onLimpiar={limpiarSeleccion} />
      )}

      <OdcPapeleraHoja abierta={papeleraAbierta} onCerrar={() => setPapeleraAbierta(false)} compacta={compacta} onRegresada={() => recargar()} />

      <FiltrosHoja abierta={filtrosAbiertos} onCerrar={() => setFiltrosAbiertos(false)} filtros={filtros}
        onAplicar={ponerFiltros} opciones={opciones} compacta={compacta} nombreProyecto={nombreProyecto} />

      <PODetailSheet po={detailPO} open={!!detailPO} onClose={() => setDetailPO(null)}
        canApprove={canApprove} userLevel={userLevel} userEmail={user?.email ?? ''} userCostCenters={userCostCenters}
        onEdit={openEdit}
        onDuplicate={openDuplicate}
        onAbrirOtra={abrirOdc}
        onApprove={(po) => setApproveTarget(po)}
        onDelete={(po) => { setDetailPO(null); setDeleteId(po.id); }}
        onUpdate={(id, changes) => {
          cambiarEnLista(id, changes);
          setDetailPO((prev) => (prev?.id === id ? { ...prev, ...changes } : prev));
          recargar();
        }}
      />

      <POFormSheet open={formOpen} onClose={() => setFormOpen(false)} onSaved={recargar}
        po={editingPO} copiaDe={copiaDe} suppliers={suppliers} userCostCenters={userCostCenters}
        billingEntities={billingEntities} miAprobacion={miAprobacion} userEmail={user?.email ?? ''}
      />

      <AlertDialog open={!!approveTarget} onOpenChange={(v) => { if (!v) setApproveTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Aprobar esta ODC?</AlertDialogTitle>
            <AlertDialogDescription>
              ODC {approveTarget?.poNumber} de <strong>{approveTarget?.supplierName}</strong> por {fmtCurrency(approveTarget?.totalAmount, approveTarget?.currency ?? undefined)}.
              Queda <strong>aprobada</strong>.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={approving}>No</AlertDialogCancel>
            <AlertDialogAction onClick={handleApprove} disabled={approving} className="bg-emerald-600 hover:bg-emerald-700">
              {approving ? 'Aprobando...' : 'Sí, aprobar'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleteId} onOpenChange={(v) => { if (!v) setDeleteId(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Mandar esta ODC a la papelera?</AlertDialogTitle>
            <AlertDialogDescription>Sale de la lista. Desde la papelera (en «Aparte») se puede regresar igual que estaba.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>No</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} disabled={deleting} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {deleting ? 'Mandando...' : 'Sí, a la papelera'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
