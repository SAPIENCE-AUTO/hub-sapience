import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { getPreworkMisiones, createPreworkMision, updatePreworkMision } from 'zite-endpoints-sdk';
import { Archive, CalendarDays, ChevronDown, Clock, Eye, Plus, Repeat, Send, Sparkles, Wand2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { PLAN_TRES_DIAS, plantilla, plantillas } from '@/lib/prework/plantillas';
import { NOMBRE_IDIOMA, type Idioma } from '@/lib/prework/idioma';
import { PASOS, minutosDePasos, type TipoPaso } from '@/lib/prework/tipos';
import { TEAL } from '@/lib/toolColors';
import {
  editorDesdeMision, editorDesdePlantilla, editorVacio, ETIQUETA_ESTADO, etiquetaDeDia, misionConEstado, misionesDelPlanDeTresDias,
  planDeMisiones, textoDeDia, textoDeEntregas, tiposDeMision, ultimoDia, type EditorEstado, type MisionPanel, type MisionParaGuardar,
} from '@/lib/prework/panel';
import { ArmarConIA } from './prework/ArmarConIA';
import { BajarGuia } from './prework/BajarGuia';
import { EditorMision } from './prework/EditorMision';
import { COLOR_ESTADO_MISION, ICONO_PASO } from './prework/iconos';
import { FAMILIA, FAMILIA_DE_PASO, FONDO_ACTIVO, FONDO_DIA, TINTA_ACTIVO } from './prework/colores';

// 'en-CA' da YYYY-MM-DD; con la hora de México para no adelantar el día desde media tarde (UTC-6).
const hoyMexico = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });

function PastillaEstado({ estado }: { estado: string }) {
  return (
    <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white" style={{ backgroundColor: COLOR_ESTADO_MISION[estado] ?? '#8b93a1' }}>
      {ETIQUETA_ESTADO[estado as keyof typeof ETIQUETA_ESTADO] ?? estado}
    </span>
  );
}

/** Lo que pide un paso, del color de su familia de material (fotos azul, voz y video dorado, texto teal), con su ícono y su nombre. */
function PastillaMaterial({ tipo }: { tipo: TipoPaso }) {
  const f = FAMILIA[FAMILIA_DE_PASO[tipo]];
  const Icono = ICONO_PASO[tipo];
  return (
    <span className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold" style={{ backgroundColor: f.fondo, color: f.tinta }}>
      <Icono className="h-3.5 w-3.5" aria-hidden />
      {PASOS[tipo].nombre}
    </span>
  );
}

const CLASE_PROPIEDAD = 'inline-flex items-center gap-1 rounded-full border bg-white px-2 py-0.5 text-[10px] font-semibold text-muted-foreground';

function TarjetaMision({ m, onAbrir, onPublicar, onArchivar }: { m: MisionPanel; onAbrir: () => void; onPublicar: () => void; onArchivar: () => void }) {
  const tipos = tiposDeMision(m);
  const minutos = m.pasos.length ? minutosDePasos(m.pasos) : 0;
  // Un borrador todavía no lo ve nadie: borde punteado y fondo un poco gris, además de su pastilla.
  const borrador = m.estado === 'borrador';
  return (
    <div className={`flex flex-col rounded-lg border shadow-sm transition-shadow hover:shadow-md ${borrador ? 'border-dashed border-[#8b93a1] bg-white/70' : 'bg-white'}`}>
      {/* Un botón centra su contenido a lo alto: en una fila con tarjetas más altas, el texto se quedaría a media tarjeta. */}
      <button type="button" onClick={onAbrir} className="flex flex-1 flex-col justify-start gap-2 p-3 text-left">
        <div className="flex items-start justify-between gap-2">
          <p className="text-sm font-semibold leading-5">{m.titulo || 'Sin título'}</p>
          <PastillaEstado estado={m.estado} />
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {tipos.length ? tipos.map((t) => <PastillaMaterial key={t} tipo={t} />) : <span className="text-xs text-muted-foreground">Sin pasos</span>}
          {minutos > 0 && (
            <span className="ml-0.5 inline-flex items-center gap-1 text-[11px] text-muted-foreground">
              <Clock className="h-3 w-3" aria-hidden />{minutos} min
            </span>
          )}
        </div>
        {m.instruccion && <p className="line-clamp-2 text-xs text-muted-foreground">{m.instruccion}</p>}
        {(m.permiteVarias || m.visibilidad === 'social' || m.modoProgramacion === 'fecha_fija') && (
          <div className="flex flex-wrap items-center gap-1.5">
            {m.permiteVarias && <span className={CLASE_PROPIEDAD}><Repeat className="h-3 w-3" />Diario</span>}
            {m.visibilidad === 'social' && <span className={CLASE_PROPIEDAD}><Eye className="h-3 w-3" />Los demás la ven</span>}
            {m.modoProgramacion === 'fecha_fija' && <span className={CLASE_PROPIEDAD}><CalendarDays className="h-3 w-3" />{etiquetaDeDia(m).replace(/^Día \d+ · /, '')}</span>}
          </div>
        )}
      </button>
      <div className="flex items-center justify-between border-t px-3 py-1.5 text-xs text-muted-foreground">
        <span>{borrador && m.entregas === 0 ? 'Nadie la ve todavía' : textoDeEntregas(m)}</span>
        <div className="flex items-center gap-1">
          {m.estado === 'borrador' && (
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs font-semibold text-[#257E55] hover:text-[#257E55]" onClick={onPublicar}>
              <Send className="mr-1 h-3 w-3" />Publicar
            </Button>
          )}
          {m.estado !== 'archivada' && (
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={onArchivar} title="Archivar">
              <Archive className="h-3.5 w-3.5" />
            </Button>
          )}
          {m.estado === 'archivada' && (
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={onPublicar}>Volver a publicar</Button>
          )}
        </div>
      </div>
    </div>
  );
}

/** El plan del estudio: las misiones por día, el editor de pasos, las plantillas y el prework de tres días de siempre. */
export function PreworkMisionesTab({ estudioId, idioma = 'es' }: { estudioId?: string; idioma?: Idioma }) {
  const [misiones, setMisiones] = useState<MisionPanel[]>([]);
  const [loading, setLoading] = useState(true);
  const [editor, setEditor] = useState<EditorEstado | null>(null);
  const [confirmarPlan, setConfirmarPlan] = useState(false);
  const [armarIA, setArmarIA] = useState(false);
  const [armando, setArmando] = useState(false);

  const load = async () => {
    if (!estudioId) return;
    setLoading(true);
    try {
      const res = await getPreworkMisiones({ estudioId });
      setMisiones(res.misiones ?? []);
    } catch (err) {
      toast.error((err as Error).message || 'No se pudieron cargar las misiones');
    } finally {
      setLoading(false);
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [estudioId]);

  const plan = useMemo(() => planDeMisiones(misiones), [misiones]);
  const diaNuevo = Math.max(1, ultimoDia(misiones));

  const guardar = async (mision: MisionParaGuardar, id?: string) => {
    if (!estudioId) return;
    try {
      if (id) {
        await updatePreworkMision({ id, mision });
        toast.success(mision.estado === 'publicada' ? 'Misión guardada y publicada' : 'Misión guardada');
      } else {
        await createPreworkMision({ estudioId, mision });
        toast.success(mision.estado === 'publicada' ? 'Misión creada y publicada' : 'Misión creada como borrador');
      }
      setEditor(null);
      load();
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo guardar la misión');
    }
  };

  const cambiarEstado = async (m: MisionPanel, estado: 'publicada' | 'archivada') => {
    try {
      await updatePreworkMision({ id: m.id, mision: misionConEstado(m, estado) });
      toast.success(estado === 'publicada' ? `«${m.titulo}» publicada` : `«${m.titulo}» archivada`);
      setEditor(null);
      load();
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo cambiar el estado');
    }
  };

  const armarPlan = async () => {
    if (!estudioId) return;
    setArmando(true);
    let creadas = 0;
    try {
      for (const mision of misionesDelPlanDeTresDias(idioma)) {
        await createPreworkMision({ estudioId, mision });
        creadas++;
      }
      toast.success(`Se crearon ${creadas} misiones como borrador, en 3 días. Revísalas y publícalas cuando estén listas.`);
    } catch (err) {
      toast.error(`${creadas ? `Se crearon ${creadas}; ` : ''}${(err as Error).message || 'No se pudo armar el plan'}`);
    } finally {
      setArmando(false);
      setConfirmarPlan(false);
      load();
    }
  };

  const hoy = hoyMexico();

  return (
    <div className="space-y-5 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Plan</h3>
          <p className="text-xs text-muted-foreground">Lo que cada persona recibe por día. Las de «Día N» cuentan desde que cada quien entra.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {estudioId && <BajarGuia estudioId={estudioId} disabled={!misiones.length} size="sm" />}
          {/* «Bajar la guía» (Word o PDF del plan), «Armar» (con IA, el plan de 3 días o una plantilla) y crear desde cero. Las plantillas y el plan salen en el idioma del estudio. */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" size="sm"><Wand2 className="mr-1.5 h-4 w-4" />Armar<ChevronDown className="ml-1.5 h-3.5 w-3.5 opacity-60" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-96 w-80 overflow-y-auto">
              <DropdownMenuItem className="flex-col items-start gap-0.5 py-2" disabled={!estudioId} onClick={() => setArmarIA(true)}>
                <span className="inline-flex items-center gap-1.5 text-sm font-medium"><Sparkles className="h-4 w-4 text-[#F4C025]" />Armar con IA</span>
                <span className="text-xs text-muted-foreground">Desde el brief, la propuesta o el kick-off</span>
              </DropdownMenuItem>
              <DropdownMenuItem className="flex-col items-start gap-0.5 py-2" onClick={() => setConfirmarPlan(true)}>
                <span className="inline-flex items-center gap-1.5 text-sm font-medium"><CalendarDays className="h-4 w-4" />Armar el plan de 3 días</span>
                <span className="text-xs text-muted-foreground">El prework de siempre: refri, desayuno, momento de consumo…</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Desde una plantilla</DropdownMenuLabel>
              {plantillas(idioma).map((p) => (
                <DropdownMenuItem key={p.clave} className="flex-col items-start gap-0.5 py-2" onClick={() => setEditor(editorDesdePlantilla(p, diaNuevo, hoy))}>
                  <span className="text-sm font-medium">{p.nombre}</span>
                  <span className="text-xs text-muted-foreground">{p.para}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button type="button" size="sm" className="bg-[#0F3D4D] hover:bg-[#0A303D]" onClick={() => setEditor(editorVacio(diaNuevo, hoy))}>
            <Plus className="mr-1.5 h-4 w-4" />Nueva misión
          </Button>
        </div>
      </div>

      {loading && <p className="text-sm text-muted-foreground">Cargando…</p>}
      {!loading && misiones.length === 0 && (
        <div className="rounded-lg border border-dashed p-6 text-center">
          <p className="text-sm font-medium">Todavía no hay misiones.</p>
          <p className="mt-1 text-xs text-muted-foreground">Empieza con «Armar» (con IA, el plan de 3 días o una plantilla) o crea una misión desde cero.</p>
        </div>
      )}

      {plan.dias.map((g) => (
        <section key={g.dia} className="overflow-hidden rounded-xl border" style={{ backgroundColor: FONDO_DIA }}>
          <div className="flex items-center gap-3 border-b px-3 py-2.5" style={{ backgroundColor: FONDO_ACTIVO }}>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-base font-bold text-white" style={{ backgroundColor: TEAL }} aria-hidden>
              {g.dia}
            </span>
            <div className="min-w-0">
              <h4 className="text-sm font-bold text-[#0F3D4D]">
                {g.titulo}
                {g.detalle && <span className="font-medium" style={{ color: TINTA_ACTIVO }}> · {g.detalle}</span>}
              </h4>
              <p className="text-xs" style={{ color: TINTA_ACTIVO }}>{textoDeDia(g.misiones)}</p>
            </div>
          </div>
          <div className="grid gap-3 p-3 md:grid-cols-2 xl:grid-cols-3">
            {g.misiones.map((m) => (
              <TarjetaMision
                key={m.id}
                m={m}
                onAbrir={() => setEditor(editorDesdeMision(m, hoy))}
                onPublicar={() => cambiarEstado(m, 'publicada')}
                onArchivar={() => cambiarEstado(m, 'archivada')}
              />
            ))}
          </div>
        </section>
      ))}

      {plan.archivadas.length > 0 && (
        <section className="overflow-hidden rounded-xl border bg-muted/30">
          <h4 className="flex items-center gap-2 border-b bg-muted/60 px-3 py-2 text-sm font-bold text-muted-foreground">
            <Archive className="h-4 w-4" aria-hidden />Archivadas ({plan.archivadas.length})
          </h4>
          <div className="grid gap-3 p-3 opacity-80 md:grid-cols-2 xl:grid-cols-3">
            {plan.archivadas.map((m) => (
              <TarjetaMision key={m.id} m={m} onAbrir={() => setEditor(editorDesdeMision(m, hoy))} onPublicar={() => cambiarEstado(m, 'publicada')} onArchivar={() => undefined} />
            ))}
          </div>
        </section>
      )}

      {estudioId && <ArmarConIA estudioId={estudioId} idioma={idioma} open={armarIA} onClose={() => setArmarIA(false)} onCreadas={load} />}

      <EditorMision
        inicial={editor}
        open={!!editor}
        onClose={() => setEditor(null)}
        onGuardar={guardar}
        onArchivar={async (id) => { const m = misiones.find((x) => x.id === id); if (m) await cambiarEstado(m, 'archivada'); }}
      />

      <AlertDialog open={confirmarPlan} onOpenChange={(v) => { if (!armando) setConfirmarPlan(v); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Armar el plan de 3 días</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>Se crean estas misiones como borrador (las revisas y publicas después):</p>
                <ul className="space-y-1">
                  {PLAN_TRES_DIAS.map((d) => (
                    <li key={d.dia}><span className="font-semibold text-foreground">Día {d.dia}:</span> {d.claves.map((c) => plantilla(c)?.nombre ?? c).join(' y ')}</li>
                  ))}
                </ul>
                {misiones.length > 0 && <p>Las misiones que ya tienes no se tocan.</p>}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={armando}>Cancelar</AlertDialogCancel>
            <AlertDialogAction disabled={armando} onClick={(ev) => { ev.preventDefault(); armarPlan(); }} className="bg-[#0F3D4D] hover:bg-[#0A303D]">
              {armando ? 'Creando…' : 'Crear las 6 misiones'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
