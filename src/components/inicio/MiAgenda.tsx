import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from 'zite-auth-sdk';
import { getMiAgenda, getMeetingRecordings } from 'zite-endpoints-sdk';
import { AlertTriangle, CalendarDays, CalendarRange, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, FileText, List, Loader2, Lock, MapPin } from 'lucide-react';
import { toast } from 'sonner';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { useProject } from '../../context/ProjectContext';
import AddNotetakerButton from '../minutas/AddNotetakerButton';
import LinkMeetingRecordingPopover, { DEAL_LINK_ALLOWED_EMAILS } from '../minutas/LinkMeetingRecordingPopover';
import MeetingRecordingDetailDialog, { type MeetingRecording } from '../minutas/MeetingRecordingDetailDialog';
import { getMeetingPipeline } from '../minutas/meetingPipeline';
import SemanaAgenda from './SemanaAgenda';
import {
  citasPorDia, diaEnMexico, hora, momentoDe, moverSemana, nombreDelDia, semanaDe, textoDeLaSemana, type CitaDeAgenda,
} from '../../lib/agenda';

// «Mi agenda» del Inicio (docs/inicio.md): tu semana con las citas de Outlook y las sesiones del Hub donde estás asignado. En cada junta con liga
// de Teams o Zoom vive lo que antes estaba en la sección Notetaker: unirse, mandar el Notetaker, ver cómo va la grabación, abrir la minuta y
// vincularla a un proyecto o deal. Sergio, 23 dic 2026: «es casi como mirarlo ahí pero bajo el concepto de calendario personal».

type Semana = ReturnType<typeof semanaDe>;
type Forma = 'lista' | 'semana';

// Se recuerda la última forma elegida en este aparato. La primera vez: semana en la computadora, lista en el celular (la semana no cabe parada).
function formaInicial(): Forma {
  try {
    const guardada = localStorage.getItem('agenda-forma');
    if (guardada === 'lista' || guardada === 'semana') return guardada;
  } catch { /* sin almacenamiento */ }
  return typeof window !== 'undefined' && window.innerWidth >= 768 ? 'semana' : 'lista';
}

// «Ver las de mis proyectos» (Sergio, 23 dic 2026: «A con opción de ver las del equipo»): de entrada solo las sesiones donde te asignaron; con el
// interruptor, también las demás de los proyectos donde estás en el equipo. Se recuerda en este aparato.
function equipoInicial(): boolean {
  try { return localStorage.getItem('agenda-equipo') === '1'; } catch { return false; }
}

function EstadoGrabacion({ cita }: { cita: CitaDeAgenda }) {
  const pasos = getMeetingPipeline(cita.recording!);
  const [texto, clase] = pasos.some((p) => p.state === 'error')
    ? ['Error al transcribir', 'bg-destructive/10 text-destructive']
    : pasos.every((p) => p.state === 'done')
      ? ['Minuta lista', 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300']
      : ['Procesando grabación', 'bg-primary/10 text-primary'];
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${clase}`}>{texto}</span>;
}

function FilaCita({ cita, ahora, allowDeals, alCambiar, alAbrirMinuta, alAbrirProyecto }: {
  cita: CitaDeAgenda;
  ahora: number;
  allowDeals: boolean;
  alCambiar: () => void;
  alAbrirMinuta: (id: string) => void;
  alAbrirProyecto: (codigo: string) => void;
}) {
  const momento = cita.todoElDia ? 'antes' : momentoDe(cita, ahora);
  const pasada = momento === 'despues';
  const esHub = !!cita.hub;
  const delEquipo = !!cita.hub?.delEquipo;
  const puedeUnirse = !!cita.joinUrl && !pasada;
  const puedeNotetaker = !!cita.joinUrl && !cita.recording && !pasada;

  return (
    <div className={`flex gap-3 rounded-xl border bg-card p-3 shadow-sm ${momento === 'en-curso' ? 'border-primary ring-1 ring-primary/30' : 'border-border'} ${pasada && !cita.recording ? 'opacity-60' : ''}`}>
      <div className="w-[4.25rem] shrink-0 pt-0.5 text-right tabular-nums">
        {cita.todoElDia ? (
          <span className="text-xs font-semibold text-muted-foreground">Todo el día</span>
        ) : (
          <>
            <p className="text-sm font-bold leading-tight text-foreground">{hora(cita.start)}</p>
            <p className="text-[11px] leading-tight text-muted-foreground">{hora(cita.end)}</p>
          </>
        )}
      </div>
      <div className={`w-1 shrink-0 rounded-full ${delEquipo ? 'bg-amber-200 dark:bg-amber-500/40' : esHub ? 'bg-amber-400' : cita.tipo === 'grabacion' ? 'bg-muted-foreground/30' : 'bg-primary'}`} />
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {momento === 'en-curso' && (
            <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-300" /> En curso
            </span>
          )}
          {esHub && (
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${delEquipo ? 'border border-dashed border-amber-400 text-amber-900 dark:text-amber-200' : 'bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-200'}`}>
              Sesión del Hub
            </span>
          )}
          {delEquipo && <span className="text-[11px] text-muted-foreground">No te asignaron</span>}
          {cita.provider && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold capitalize text-muted-foreground">{cita.provider}</span>}
          {cita.tipo === 'grabacion' && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">Grabación de tu proyecto</span>}
          {cita.recording && <EstadoGrabacion cita={cita} />}
          {pasada && cita.joinUrl && !cita.recording && <span className="text-[11px] text-muted-foreground">Sin grabar</span>}
        </div>
        {/* Sesión del Hub: proyecto, evento y perfil (Sergio, 23 dic 2026), el proyecto a golpe de vista. Casi ningún proyecto tiene nombre
            aparte del código (42 de 51 con sesiones recientes), así que manda el código; el nombre se agrega solo si es distinto. */}
        <div className="space-y-0.5">
          {cita.hub && (cita.hub.projectCode || cita.hub.proyecto) && (
            <p className="text-xs leading-snug text-amber-800 dark:text-amber-300">
              <span className="font-black uppercase tracking-wide">{cita.hub.projectCode ?? cita.hub.proyecto}</span>
              {cita.hub.projectCode && cita.hub.proyecto && cita.hub.proyecto.trim().toUpperCase() !== cita.hub.projectCode.trim().toUpperCase() && (
                <span className="font-medium text-muted-foreground"> {cita.hub.proyecto}</span>
              )}
            </p>
          )}
          <p className="flex items-start gap-1.5 text-sm font-semibold leading-snug text-foreground">
            {cita.privada && <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="Privada" />}
            <span className="min-w-0 break-words">{cita.subject}</span>
          </p>
          {cita.hub?.perfil && (
            <p className="text-xs leading-snug text-foreground/80"><span className="font-semibold">Perfil:</span> {cita.hub.perfil}</p>
          )}
        </div>
        {cita.lugar && (
          <p className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
            <MapPin className="h-3 w-3 shrink-0" /><span className="truncate">{cita.lugar}</span>
          </p>
        )}
        {(puedeUnirse || puedeNotetaker || cita.recording || cita.hub?.projectCode) && (
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {puedeUnirse && (
              <a
                href={cita.joinUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Unirse
              </a>
            )}
            {puedeNotetaker && <AddNotetakerButton session={{ subject: cita.subject, start: cita.start, end: cita.end, joinUrl: cita.joinUrl, graphEventId: cita.graphEventId }} onChanged={alCambiar} />}
            {cita.recording && (
              <>
                <button
                  type="button"
                  onClick={() => alAbrirMinuta(cita.recording!.id)}
                  className="inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                >
                  <FileText className="h-3.5 w-3.5" /> Ver minuta
                </button>
                <LinkMeetingRecordingPopover
                  recordingId={cita.recording.id}
                  projectId={cita.recording.project?.[0]}
                  dealId={cita.recording.deal?.[0]}
                  allowDeals={allowDeals}
                  onLinked={alCambiar}
                />
              </>
            )}
            {cita.hub?.projectCode && (
              <button
                type="button"
                onClick={() => alAbrirProyecto(cita.hub!.projectCode!)}
                className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
              >
                Abrir proyecto
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function MiAgenda() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { setSelectedProject } = useProject();
  const allowDeals = !!user?.email && DEAL_LINK_ALLOWED_EMAILS.includes(user.email);
  const [semana, setSemana] = useState<Semana>(() => semanaDe(Date.now()));
  const [citas, setCitas] = useState<CitaDeAgenda[] | null>(null);
  const [calendarioDisponible, setCalendarioDisponible] = useState(true);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState(false);
  const [ahora, setAhora] = useState(() => Date.now());
  const [minuta, setMinuta] = useState<MeetingRecording | null>(null);
  const [abriendoMinuta, setAbriendoMinuta] = useState(false);
  const [verAnteriores, setVerAnteriores] = useState(false);
  const [forma, setForma] = useState<Forma>(formaInicial);
  const [conEquipo, setConEquipo] = useState<boolean>(equipoInicial);
  const ultimoPedido = useRef(0);
  const cambiarForma = (f: Forma) => {
    setForma(f);
    try { localStorage.setItem('agenda-forma', f); } catch { /* sin almacenamiento */ }
  };
  const cambiarEquipo = (v: boolean) => {
    setConEquipo(v);
    try { localStorage.setItem('agenda-equipo', v ? '1' : '0'); } catch { /* sin almacenamiento */ }
  };

  useEffect(() => { setVerAnteriores(false); }, [semana]);

  const cargar = useCallback((conIndicador: boolean) => {
    const pedido = ++ultimoPedido.current;
    if (conIndicador) setCargando(true);
    getMiAgenda({ desde: semana.desde.toISOString(), hasta: semana.hasta.toISOString(), equipo: conEquipo })
      .then((r: { citas: CitaDeAgenda[]; calendarioDisponible: boolean }) => {
        if (pedido !== ultimoPedido.current) return; // llegó tarde: mientras tanto se pidió otra semana o se movió el interruptor
        setCitas(r.citas);
        setCalendarioDisponible(r.calendarioDisponible !== false);
        setError(false);
      })
      .catch(() => { if (pedido === ultimoPedido.current) { setError(true); setCitas((prev) => prev ?? []); } })
      .finally(() => { if (pedido === ultimoPedido.current) setCargando(false); });
  }, [semana, conEquipo]);

  // Como el Notetaker: se refresca cada minuto mientras está abierta (así se ve avanzar la grabación y se rescatan transcripciones atoradas).
  useEffect(() => {
    if (!user?.id) return;
    cargar(true);
    const id = setInterval(() => cargar(false), 60_000);
    return () => clearInterval(id);
  }, [cargar, user?.id]);

  useEffect(() => {
    const id = setInterval(() => setAhora(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const porDia = useMemo(() => citasPorDia(citas ?? [], semana.dias), [citas, semana]);
  const hoy = diaEnMexico(ahora);
  const esEstaSemana = semana.dias.includes(hoy);
  // Lunes a viernes siempre; sábado y domingo solo si traen algo. En la semana de hoy, los días que ya pasaron se pliegan en un botón para que
  // «Hoy» quede arriba (sobre todo en el celular); con un toque se abren, con sus grabaciones y minutas.
  const conCitas = (d: string) => (porDia.get(d)?.length ?? 0) > 0;
  const diasDeLaSemana = semana.dias.filter((d, i) => i < 5 || conCitas(d));
  const anteriores = esEstaSemana ? diasDeLaSemana.filter((d) => d < hoy) : [];
  const citasAnteriores = anteriores.reduce((n, d) => n + (porDia.get(d)?.length ?? 0), 0);
  const diasVisibles = verAnteriores ? diasDeLaSemana : diasDeLaSemana.filter((d) => !anteriores.includes(d));

  const abrirMinuta = async (id: string) => {
    setAbriendoMinuta(true);
    try {
      const r = await getMeetingRecordings({ id });
      setMinuta(r.recordings[0] ?? null);
    } catch {
      toast.error('No se pudo abrir la minuta');
    } finally {
      setAbriendoMinuta(false);
    }
  };
  const abrirProyecto = (codigo: string) => {
    setSelectedProject(codigo);
    navigate(`/operacion/proyectos/${codigo}`);
  };

  return (
    <div className={`space-y-4 ${forma === 'lista' ? 'max-w-3xl' : ''}`}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center overflow-hidden rounded-md border border-border bg-card">
          <button type="button" onClick={() => setSemana((s) => moverSemana(s, -1))} className="px-2 py-1.5 hover:bg-muted" aria-label="Semana anterior">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setSemana(semanaDe(Date.now()))}
            disabled={esEstaSemana}
            className="border-x border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted disabled:text-muted-foreground disabled:hover:bg-transparent"
          >
            Esta semana
          </button>
          <button type="button" onClick={() => setSemana((s) => moverSemana(s, 1))} className="px-2 py-1.5 hover:bg-muted" aria-label="Semana siguiente">
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        <span className="text-sm font-semibold tabular-nums text-foreground">{textoDeLaSemana(semana.dias)}</span>
        {cargando && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
        {/* El interruptor y «Lista | Semana» van juntos: en el celular, en su propio renglón; en la computadora, a la derecha. */}
        <div className="flex w-full items-center justify-between gap-3 sm:ml-auto sm:w-auto">
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-muted-foreground">
            <Switch checked={conEquipo} onCheckedChange={cambiarEquipo} aria-label="Ver también las sesiones de mis proyectos" />
            Ver las de mis proyectos
          </label>
          <div className="flex items-center overflow-hidden rounded-md border border-border bg-card" role="group" aria-label="Cómo ver la agenda">
            {([['lista', 'Lista', List], ['semana', 'Semana', CalendarRange]] as const).map(([id, texto, Icono], i) => (
              <button
                key={id}
                type="button"
                onClick={() => cambiarForma(id)}
                aria-pressed={forma === id}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold ${i ? 'border-l border-border' : ''} ${forma === id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
              >
                <Icono className="h-3.5 w-3.5" /> {texto}
              </button>
            ))}
          </div>
        </div>
      </div>

      {citas !== null && !calendarioDisponible && (
        <div role="status" className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>No se pudo leer tu calendario de Outlook en este momento. Por ahora solo se ven tus sesiones del Hub y las grabaciones; se vuelve a intentar cada minuto.</span>
        </div>
      )}
      {error && (
        <p className="text-sm text-muted-foreground">No pudimos cargar tu agenda. Se vuelve a intentar en un minuto.</p>
      )}

      {citas === null ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => <Skeleton key={i} className="h-20 rounded-xl" />)}
        </div>
      ) : forma === 'semana' ? (
        <SemanaAgenda
          dias={semana.dias}
          porDia={porDia}
          ahora={ahora}
          tarjeta={(c) => (
            <FilaCita
              cita={c}
              ahora={ahora}
              allowDeals={allowDeals}
              alCambiar={() => cargar(false)}
              alAbrirMinuta={abrirMinuta}
              alAbrirProyecto={abrirProyecto}
            />
          )}
        />
      ) : (
        <div className="space-y-5">
          {anteriores.length > 0 && !verAnteriores && (
            <button
              type="button"
              onClick={() => setVerAnteriores(true)}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-border px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <ChevronDown className="h-3.5 w-3.5" />
              {anteriores.length === 1 ? 'Ver ayer' : `Ver los días anteriores de esta semana`}
              {citasAnteriores > 0 ? ` (${citasAnteriores} ${citasAnteriores === 1 ? 'cita' : 'citas'})` : ''}
            </button>
          )}
          {diasVisibles.map((dia) => {
            const delDia = porDia.get(dia) ?? [];
            const { titulo, fecha } = nombreDelDia(dia, ahora);
            const esHoy = dia === hoy;
            return (
              <section key={dia} className="space-y-2">
                <h2 className="flex items-baseline gap-2">
                  <span className={`text-sm font-black ${esHoy ? 'text-primary' : 'text-foreground'}`}>{titulo}</span>
                  <span className="text-xs text-muted-foreground">{fecha}</span>
                </h2>
                {delDia.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-border px-3 py-2.5 text-xs text-muted-foreground">Nada agendado.</p>
                ) : (
                  <div className="space-y-2">
                    {delDia.map((c) => (
                      <FilaCita
                        key={`${dia}-${c.key}`}
                        cita={c}
                        ahora={ahora}
                        allowDeals={allowDeals}
                        alCambiar={() => cargar(false)}
                        alAbrirMinuta={abrirMinuta}
                        alAbrirProyecto={abrirProyecto}
                      />
                    ))}
                  </div>
                )}
              </section>
            );
          })}
          {citas.length === 0 && !error && (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <CalendarDays className="h-3.5 w-3.5" /> No tienes citas esta semana.
            </p>
          )}
        </div>
      )}

      {abriendoMinuta && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/60">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      )}
      <MeetingRecordingDetailDialog recording={minuta} open={!!minuta} onClose={() => setMinuta(null)} />
    </div>
  );
}
