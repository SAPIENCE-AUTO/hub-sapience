import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  createDinamica, deleteDinamica, deleteDinamicaActividad, duplicateDinamica, duplicateDinamicaActividad, getDinamicaDetalle, getDinamicaResultados, getDinamicas,
  setDinamicaActividadEstado, setDinamicaEstado,
} from 'zite-endpoints-sdk';
import { ArrowLeft, Copy, CopyPlus, ExternalLink, Maximize2, Pencil, Play, Plus, QrCode, Square, Trash2, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { EXITO, EstadoPill, GRIS, INFO, TEAL } from '@/lib/toolColors';
import { NOMBRE_TIPO, type Config, type ConfigCalificar, type EstadoActividad, type TipoActividad } from '@/lib/dinamicas/tipos';
import type { Resumen } from '@/lib/dinamicas/resumen';
import { nombreDeCopia } from '@/lib/dinamicas/copiar';
import { agrupacionValida, opcionesDeAgrupar, type Agrupar } from '@/lib/dinamicas/agrupar';
import { EditorActividad, type ActividadEditable } from '@/components/dinamicas/EditorActividad';
import { ResultadosAgrupados, SelectorAgrupar } from '@/components/dinamicas/ResultadosAgrupados';
import { DialogoPersona } from '@/components/dinamicas/DialogoPersona';
import { DialogoDuplicarActividad, DialogoDuplicarDinamica } from '@/components/dinamicas/DialogosDuplicar';
import ProyeccionDinamica from '@/components/dinamicas/Proyeccion';
import { DialogoQr, PantallaQr } from '@/components/dinamicas/QrDinamica';

interface SesionFila { id: string; codigo: string; nombre: string; cliente?: string; estado: string; actividades: number; participantes: number }
interface ActividadFila { id: string; orden: number; tipo: TipoActividad; titulo: string; config: Config; estado: EstadoActividad; respuestas: number; hermanas?: number }
interface Detalle { id: string; codigo: string; nombre: string; cliente?: string; estado: string; participantes: number; actividades: ActividadFila[] }
interface Resultado { found: boolean; actividad?: { id: string; titulo: string; tipo: TipoActividad; estado: string }; participantes?: number; resumen?: Resumen }
type PorBorrar = { tipo: 'actividad' | 'dinamica'; id: string; nombre: string };

const COLOR_ESTADO_ACTIVIDAD: Record<EstadoActividad, string> = { abierta: EXITO, cerrada: INFO, pendiente: GRIS };
const TEXTO_ESTADO_ACTIVIDAD: Record<EstadoActividad, string> = { abierta: 'Abierta', cerrada: 'Cerrada', pendiente: 'Sin abrir' };

function PildoraActividad({ estado }: { estado: EstadoActividad }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white" style={{ backgroundColor: COLOR_ESTADO_ACTIVIDAD[estado] }}>
      <span className="h-1.5 w-1.5 rounded-full bg-white/80" />{TEXTO_ESTADO_ACTIVIDAD[estado]}
    </span>
  );
}

/**
 * Dinámicas (Tools): actividades en vivo para sesiones de grupo. El facilitador arma una dinámica con actividades (calificar, ordenar, elegir), comparte el link, abre una
 * actividad a la vez y ve cómo contesta la gente (se actualiza cada pocos segundos); también puede proyectar los resultados a pantalla completa. Puede duplicar una actividad o
 * una dinámica entera (sin respuestas), ver lo que contestó cada persona y elegir cómo agrupar los resultados: todos juntos, por persona, por sesión o por muestra.
 */
export default function DinamicasDashboardPage({ proyectoId }: { proyectoId?: string } = {}) {
  const [sesiones, setSesiones] = useState<SesionFila[]>([]);
  const [cargando, setCargando] = useState(true);
  const [errorLista, setErrorLista] = useState('');
  const [seleccionada, setSeleccionada] = useState<string | null>(null);
  const [detalle, setDetalle] = useState<Detalle | null>(null);
  const [actividadId, setActividadId] = useState<string | null>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [editor, setEditor] = useState<{ abierto: boolean; actividad?: ActividadEditable }>({ abierto: false });
  const [proyectando, setProyectando] = useState(false);
  const [qrAbierto, setQrAbierto] = useState(false);
  const [qrProyectado, setQrProyectado] = useState(false);
  const [nuevaAbierta, setNuevaAbierta] = useState(false);
  const [nuevoNombre, setNuevoNombre] = useState('');
  const [nuevoCliente, setNuevoCliente] = useState('');
  const [creando, setCreando] = useState(false);
  const [porBorrar, setPorBorrar] = useState<PorBorrar | null>(null);
  const [confirmacion, setConfirmacion] = useState('');
  const [agrupar, setAgrupar] = useState<Agrupar>('todos');
  const [personaAbierta, setPersonaAbierta] = useState<string | null>(null);
  const [porDuplicar, setPorDuplicar] = useState<ActividadFila | null>(null);
  const [duplicandoActividad, setDuplicandoActividad] = useState(false);
  const [duplicarDinamicaAbierta, setDuplicarDinamicaAbierta] = useState(false);
  const [duplicandoDinamica, setDuplicandoDinamica] = useState(false);

  const cargarLista = useCallback(async () => {
    try {
      const r = await getDinamicas({ proyectoId });
      setSesiones(r.sesiones ?? []);
      setErrorLista('');
    } catch (e) {
      setErrorLista((e as Error)?.message || 'No se pudieron cargar las dinámicas.');
    }
    setCargando(false);
  }, [proyectoId]);
  useEffect(() => { void cargarLista(); }, [cargarLista]);

  const cargarDetalle = useCallback(async (id: string) => {
    try {
      const r = await getDinamicaDetalle({ id });
      if (r.found) setDetalle({ id: r.id, codigo: r.codigo, nombre: r.nombre, cliente: r.cliente, estado: r.estado, participantes: r.participantes ?? 0, actividades: r.actividades ?? [] });
      else { setSeleccionada(null); setDetalle(null); }
    } catch { /* se reintenta en el siguiente ciclo */ }
  }, []);
  useEffect(() => {
    if (!seleccionada) { setDetalle(null); setActividadId(null); return; }
    void cargarDetalle(seleccionada);
    const t = setInterval(() => { if (document.visibilityState === 'visible') void cargarDetalle(seleccionada); }, 3000);
    return () => clearInterval(t);
  }, [seleccionada, cargarDetalle]);

  // La actividad que se está viendo: la abierta, si hay una; si no, la que ya estaba, o la primera.
  useEffect(() => {
    if (!detalle) return;
    const lista = detalle.actividades;
    if (actividadId && lista.some((a) => a.id === actividadId)) return;
    setActividadId((lista.find((a) => a.estado === 'abierta') ?? lista[0])?.id ?? null);
  }, [detalle, actividadId]);

  useEffect(() => {
    setResultado(null);
    if (!actividadId) return;
    let vigente = true;
    const cargar = async () => {
      try { const r = await getDinamicaResultados({ actividadId }); if (vigente) setResultado(r); } catch { /* se reintenta */ }
    };
    void cargar();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void cargar(); }, 2500);
    return () => { vigente = false; clearInterval(t); };
  }, [actividadId]);

  const refrescar = () => { if (seleccionada) void cargarDetalle(seleccionada); };
  const falla = (e: unknown, texto: string) => toast.error((e as Error)?.message || texto);

  const crear = async () => {
    if (!nuevoNombre.trim()) return;
    setCreando(true);
    try {
      const r = await createDinamica({ nombre: nuevoNombre.trim(), cliente: nuevoCliente.trim() || undefined, proyectoId });
      setNuevaAbierta(false); setNuevoNombre(''); setNuevoCliente('');
      await cargarLista();
      setSeleccionada(r.id);
    } catch (e) { falla(e, 'No se pudo crear la dinámica'); }
    setCreando(false);
  };

  const cambiarActividad = async (a: ActividadFila, estado: EstadoActividad) => {
    try { await setDinamicaActividadEstado({ id: a.id, estado }); if (estado === 'abierta') setActividadId(a.id); refrescar(); } catch (e) { falla(e, 'No se pudo cambiar la actividad'); }
  };
  const cambiarDinamica = async (estado: 'en_vivo' | 'cerrada') => {
    if (!detalle) return;
    try { await setDinamicaEstado({ id: detalle.id, estado }); refrescar(); } catch (e) { falla(e, 'No se pudo cambiar la dinámica'); }
  };
  const copiar = async () => {
    if (!detalle) return;
    const url = `${window.location.origin}/d/${detalle.codigo}`;
    try { await navigator.clipboard.writeText(url); toast.success('Link copiado'); } catch { toast.message(url); }
  };
  const borrar = async () => {
    if (!porBorrar) return;
    try {
      if (porBorrar.tipo === 'actividad') { await deleteDinamicaActividad({ id: porBorrar.id }); refrescar(); }
      else { await deleteDinamica({ id: porBorrar.id }); setSeleccionada(null); await cargarLista(); }
      toast.success('Borrado');
    } catch (e) { falla(e, 'No se pudo borrar'); }
    setPorBorrar(null); setConfirmacion('');
  };
  // Duplicar una actividad (sin respuestas). En esta dinámica, la copia queda a la vista; en otra, se avisa y se puede ir ahí.
  const duplicarActividad = async (destino: string | undefined) => {
    if (!porDuplicar || !detalle) return;
    setDuplicandoActividad(true);
    try {
      const r = await duplicateDinamicaActividad({ id: porDuplicar.id, sesionId: destino });
      setPorDuplicar(null);
      void cargarLista();
      if (!destino || destino === detalle.id) {
        await cargarDetalle(detalle.id);
        setActividadId(r.id);
        toast.success(`Duplicada: «${r.titulo}»`);
      } else {
        const nombre = sesiones.find((s) => s.id === destino)?.nombre ?? 'la otra dinámica';
        toast.success(`Copiada a «${nombre}»`, { action: { label: 'Ir ahí', onClick: () => setSeleccionada(destino) } });
      }
    } catch (e) { falla(e, 'No se pudo duplicar la actividad'); }
    setDuplicandoActividad(false);
  };
  // Duplicar la dinámica completa: queda como borrador con su propio link y se abre.
  const duplicarEstaDinamica = async (nombre: string) => {
    if (!detalle) return;
    setDuplicandoDinamica(true);
    try {
      const r = await duplicateDinamica({ id: detalle.id, nombre });
      setDuplicarDinamicaAbierta(false);
      await cargarLista();
      setSeleccionada(r.id);
      toast.success(`Dinámica duplicada: «${r.nombre}» (${r.actividades} ${r.actividades === 1 ? 'actividad' : 'actividades'})`);
    } catch (e) { falla(e, 'No se pudo duplicar la dinámica'); }
    setDuplicandoDinamica(false);
  };

  // ── lista de dinámicas ─────────────────────────────────────────────────────
  if (!seleccionada || !detalle) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">Dinámicas</h2>
            <p className="text-[13px] text-muted-foreground">Actividades en vivo para sesiones de grupo: calificar muestras, ordenar y elegir, desde el celular.</p>
          </div>
          <Button onClick={() => setNuevaAbierta(true)} style={{ backgroundColor: TEAL }} className="gap-1.5 text-white hover:opacity-90"><Plus className="h-4 w-4" /> Nueva dinámica</Button>
        </div>

        {errorLista && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{errorLista}</p>}
        {cargando && <p className="text-sm text-muted-foreground">Cargando…</p>}
        {!cargando && !errorLista && sesiones.length === 0 && (
          <div className="rounded-xl border border-dashed px-6 py-12 text-center">
            <p className="text-sm font-semibold">Todavía no hay dinámicas</p>
            <p className="mt-1 text-[13px] text-muted-foreground">Crea una, agrégale actividades y comparte el link con la gente en la sesión.</p>
          </div>
        )}
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {sesiones.map((s) => (
            <li key={s.id}>
              <button type="button" onClick={() => setSeleccionada(s.id)} className="flex h-full w-full flex-col gap-2 rounded-xl border bg-card p-4 text-left shadow-sm transition-colors hover:bg-muted/40">
                <span className="flex items-start justify-between gap-3">
                  <span className="text-[15px] font-bold leading-snug">{s.nombre}</span>
                  <EstadoPill estado={s.estado} />
                </span>
                {s.cliente && <span className="text-[13px] text-muted-foreground">{s.cliente}</span>}
                <span className="mt-auto flex items-center gap-3 text-[12px] text-muted-foreground">
                  <span>{s.actividades} {s.actividades === 1 ? 'actividad' : 'actividades'}</span>
                  <span className="flex items-center gap-1"><Users className="h-3.5 w-3.5" /> {s.participantes}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>

        <Dialog open={nuevaAbierta} onOpenChange={(o) => { if (!creando) setNuevaAbierta(o); }}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Nueva dinámica</DialogTitle>
              <DialogDescription>Es el conjunto de actividades de una sesión. Después le agregas las actividades.</DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1.5"><Label htmlFor="din-nombre">Nombre</Label><Input id="din-nombre" autoFocus value={nuevoNombre} maxLength={120} onChange={(e) => setNuevoNombre(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void crear(); }} placeholder="Grupo 1, perfil sensorial" /></div>
              <div className="space-y-1.5"><Label htmlFor="din-cliente">Cliente (opcional)</Label><Input id="din-cliente" value={nuevoCliente} maxLength={120} onChange={(e) => setNuevoCliente(e.target.value)} /></div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setNuevaAbierta(false)} disabled={creando}>Cancelar</Button>
              <Button onClick={crear} disabled={!nuevoNombre.trim() || creando} style={{ backgroundColor: TEAL }} className="text-white hover:opacity-90">{creando ? 'Creando…' : 'Crear'}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  // ── una dinámica ───────────────────────────────────────────────────────────
  const actividad = detalle.actividades.find((a) => a.id === actividadId);
  const enlace = `${window.location.origin}/d/${detalle.codigo}`;
  const total = resultado?.resumen?.total ?? 0;
  const opcionesAgrupar = actividad
    ? opcionesDeAgrupar({ tipo: actividad.tipo, muestras: actividad.tipo === 'calificar' ? (actividad.config as ConfigCalificar).muestras.length : 0, hermanas: actividad.hermanas ?? 0 })
    : [];
  const agruparActual = agrupacionValida(agrupar, opcionesAgrupar);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Button variant="ghost" size="sm" onClick={() => setSeleccionada(null)} className="gap-1.5"><ArrowLeft className="h-4 w-4" /> Dinámicas</Button>
          <h2 className="truncate text-lg font-bold">{detalle.nombre}</h2>
          <EstadoPill estado={detalle.estado} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" className="gap-1.5" disabled={!actividad} onClick={() => setProyectando(true)}><Maximize2 className="h-4 w-4" /> Proyectar</Button>
          <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setDuplicarDinamicaAbierta(true)}><CopyPlus className="h-4 w-4" /> Duplicar dinámica</Button>
          {detalle.estado === 'cerrada'
            ? <Button variant="outline" size="sm" onClick={() => cambiarDinamica('en_vivo')}>Reabrir dinámica</Button>
            : <Button variant="outline" size="sm" onClick={() => cambiarDinamica('cerrada')}>Terminar dinámica</Button>}
          <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => setPorBorrar({ tipo: 'dinamica', id: detalle.id, nombre: detalle.nombre })} aria-label="Borrar dinámica"><Trash2 className="h-4 w-4" /></Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border bg-muted/30 px-4 py-2.5">
        <span className="text-[13px] font-semibold">Link para los celulares</span>
        <code className="rounded bg-background px-2 py-1 text-[13px]">{enlace}</code>
        <Button variant="outline" size="sm" className="h-7 gap-1.5" onClick={copiar}><Copy className="h-3.5 w-3.5" /> Copiar</Button>
        <a href={enlace} target="_blank" rel="noreferrer" className="inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[13px] font-medium hover:bg-muted"><ExternalLink className="h-3.5 w-3.5" /> Abrir</a>
        <Button variant="outline" size="sm" className="h-7 gap-1.5" onClick={() => setQrAbierto(true)}><QrCode className="h-3.5 w-3.5" /> QR</Button>
        <span className="ml-auto flex items-center gap-1.5 text-[13px] text-muted-foreground"><Users className="h-4 w-4" /> {detalle.participantes} {detalle.participantes === 1 ? 'persona entró' : 'personas entraron'}</span>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <section aria-label="Actividades" className="space-y-2">
          {detalle.actividades.length === 0 && (
            <div className="rounded-xl border border-dashed px-4 py-8 text-center text-[13px] text-muted-foreground">Esta dinámica todavía no tiene actividades.</div>
          )}
          {detalle.actividades.map((a) => {
            const viendo = a.id === actividadId;
            return (
              <div key={a.id} className={`rounded-xl border bg-card p-3 shadow-sm ${viendo ? 'ring-2 ring-[#0F3D4D]' : ''}`}>
                <button type="button" onClick={() => setActividadId(a.id)} className="block w-full text-left" aria-label={`Ver resultados de ${a.titulo}`}>
                  <span className="flex items-start justify-between gap-3">
                    <span className="text-[14px] font-semibold leading-snug"><span className="mr-1.5 text-muted-foreground">{a.orden}.</span>{a.titulo}</span>
                    <PildoraActividad estado={a.estado} />
                  </span>
                  <span className="mt-1 flex items-center gap-2 text-[12px] text-muted-foreground">
                    <span className="rounded bg-muted px-1.5 py-0.5 font-semibold text-foreground/70">{NOMBRE_TIPO[a.tipo]}</span>
                    <span>{a.respuestas} {a.respuestas === 1 ? 'respuesta' : 'respuestas'}</span>
                  </span>
                </button>
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  {a.estado === 'abierta'
                    ? <Button size="sm" variant="outline" className="h-8 gap-1.5" onClick={() => cambiarActividad(a, 'cerrada')}><Square className="h-3.5 w-3.5" /> Cerrar</Button>
                    : <Button size="sm" className="h-8 gap-1.5 text-white hover:opacity-90" style={{ backgroundColor: TEAL }} onClick={() => cambiarActividad(a, 'abierta')}><Play className="h-3.5 w-3.5" /> {a.estado === 'cerrada' ? 'Reabrir' : 'Abrir'}</Button>}
                  <Button size="sm" variant="ghost" className="h-8 gap-1.5" onClick={() => setEditor({ abierto: true, actividad: a })}><Pencil className="h-3.5 w-3.5" /> Editar</Button>
                  <Button size="sm" variant="ghost" className="h-8 gap-1.5" onClick={() => setPorDuplicar(a)}><CopyPlus className="h-3.5 w-3.5" /> Duplicar</Button>
                  <Button size="sm" variant="ghost" className="ml-auto h-8 text-destructive hover:text-destructive" onClick={() => setPorBorrar({ tipo: 'actividad', id: a.id, nombre: a.titulo })} aria-label={`Borrar ${a.titulo}`}><Trash2 className="h-3.5 w-3.5" /></Button>
                </div>
              </div>
            );
          })}
          <Button variant="outline" className="w-full gap-1.5 border-dashed" onClick={() => setEditor({ abierto: true })}><Plus className="h-4 w-4" /> Nueva actividad</Button>
        </section>

        <section aria-label="Resultados" className="min-h-[200px] rounded-xl border bg-card p-5 shadow-sm">
          {!actividad ? (
            <p className="text-sm text-muted-foreground">Crea una actividad para ver aquí cómo contesta la gente.</p>
          ) : (
            <>
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">Actividad {actividad.orden}, {NOMBRE_TIPO[actividad.tipo]}</p>
                  <h3 className="text-[17px] font-bold leading-snug">{actividad.titulo}</h3>
                </div>
                <p className="text-[13px] tabular-nums text-muted-foreground"><b className="text-foreground">{total}</b>{resultado?.participantes ? ` de ${resultado.participantes}` : ''} {total === 1 ? 'contestó' : 'contestaron'}</p>
              </div>
              <div className="mb-4"><SelectorAgrupar key={actividad.id} opciones={opcionesAgrupar} valor={agruparActual} onCambio={setAgrupar} /></div>
              <ResultadosAgrupados actividadId={actividad.id} agrupar={agruparActual} resumen={resultado?.resumen} onVerPersona={setPersonaAbierta} />
            </>
          )}
        </section>
      </div>

      <EditorActividad
        abierto={editor.abierto} sesionId={detalle.id} actividad={editor.actividad}
        onCerrar={() => setEditor((e) => ({ ...e, abierto: false }))}
        onGuardado={() => { setEditor((e) => ({ ...e, abierto: false })); refrescar(); }}
      />

      {proyectando && actividad && (
        <ProyeccionDinamica codigo={detalle.codigo} nombre={detalle.nombre} actividades={detalle.actividades} inicialId={actividad.id} onSalir={() => setProyectando(false)} onCambio={refrescar} />
      )}

      <DialogoPersona participanteId={personaAbierta} onCerrar={() => setPersonaAbierta(null)} />
      <DialogoDuplicarActividad
        actividad={porDuplicar} otras={sesiones.filter((x) => x.id !== detalle.id).map((x) => ({ id: x.id, nombre: x.nombre }))}
        duplicando={duplicandoActividad} onCerrar={() => setPorDuplicar(null)} onDuplicar={duplicarActividad}
      />
      <DialogoDuplicarDinamica
        abierto={duplicarDinamicaAbierta} nombreInicial={nombreDeCopia(detalle.nombre, sesiones.map((x) => x.nombre), 120)}
        duplicando={duplicandoDinamica} onCerrar={() => setDuplicarDinamicaAbierta(false)} onDuplicar={duplicarEstaDinamica}
      />

      <DialogoQr
        abierto={qrAbierto} onCerrar={() => setQrAbierto(false)} enlace={enlace} codigo={detalle.codigo} nombre={detalle.nombre}
        onCopiar={copiar} onProyectar={() => { setQrAbierto(false); setQrProyectado(true); }}
      />
      {qrProyectado && <PantallaQr enlace={enlace} nombre={detalle.nombre} onSalir={() => setQrProyectado(false)} />}

      <AlertDialog open={!!porBorrar} onOpenChange={(o) => { if (!o) { setPorBorrar(null); setConfirmacion(''); } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{porBorrar?.tipo === 'dinamica' ? '¿Borrar toda la dinámica?' : '¿Borrar esta actividad?'}</AlertDialogTitle>
            <AlertDialogDescription>
              «{porBorrar?.nombre}» se borra junto con {porBorrar?.tipo === 'dinamica' ? 'todas sus actividades, personas y respuestas' : 'todas sus respuestas'}. No se puede deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {porBorrar?.tipo === 'dinamica' && (
            <div className="space-y-1.5"><Label htmlFor="din-borrar">Escribe BORRAR para confirmar</Label><Input id="din-borrar" value={confirmacion} onChange={(e) => setConfirmacion(e.target.value)} /></div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={borrar} disabled={porBorrar?.tipo === 'dinamica' && confirmacion.trim().toUpperCase() !== 'BORRAR'} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Borrar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
