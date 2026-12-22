import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, Bell, BellOff, Check, CircleDashed, FileText, Mail, MessageSquare, Star, Users, type LucideIcon } from 'lucide-react';
import { TEXTO_RECORDATORIOS, textoDeAvisos, type EstadoDeAvisos } from '@/lib/prework/avisos';
import {
  createPreworkSeguimiento, getPreworkMisiones, getPreworkParticipacionStatus, getPreworkPerfilesEstudio, getPreworkRespuestas, getPreworkSeguimientos,
  preworkInvitarParticipantes, updatePreworkAsignacion,
} from 'zite-endpoints-sdk';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useRealtimePreworkModerador } from '@/hooks/useRealtimePrework';
import {
  armarSeguimiento, ETIQUETA_DIA, ETIQUETA_SITUACION, hoyMexico, misionesParaFollowUp, textoDeFollowUps, textoDeHace, textoDeResumenSeguimiento,
  type DiaSeguimiento, type Entrega, type FilaSeguimiento, type FollowUp, type MisionPanel, type Perfil, type Situacion,
} from '@/lib/prework/panel';
import { ParticipanteDetailDialog, type ParticipanteFila } from '../ParticipanteDetailDialog';
import { BotonFichasPdf, FichaDialog } from './FichaDialog';
import { COLOR_SITUACION } from './colores';

// Los colores de cómo va cada persona salen de ./colores, los mismos de las tarjetas de la entrada de Prework.
const SIN_MISION = '__ninguna__';

/** Un punto por día: entregó todo (verde con palomita), una parte (media de oro), pendiente (anillo rojo), todavía no se abre (gris) o no ha entrado (guion). */
function PuntoDia({ d }: { d: DiaSeguimiento }) {
  const etiqueta = ETIQUETA_DIA[d.estado];
  const falta = d.pendientes.length ? `Falta: ${d.pendientes.map((p) => p.titulo).join(', ')}` : '';
  const punto = (() => {
    switch (d.estado) {
      case 'entrego':
        return <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#257E55]"><Check className="h-3 w-3 text-white" strokeWidth={3} /></span>;
      case 'parcial':
        // Media: la mitad de oro y la otra en blanco, con el contorno de oro.
        return <span className="inline-block h-5 w-5 rounded-full" style={{ background: 'linear-gradient(90deg, #F4C025 50%, #fff 50%)', border: '2px solid #F4C025' }} />;
      case 'pendiente':
        return <span className="inline-block h-5 w-5 rounded-full border-2 border-[#C0392B]" />;
      case 'futuro':
        return <span className="inline-block h-2.5 w-2.5 rounded-full bg-muted-foreground/30" />;
      default:
        return <span className="text-sm text-muted-foreground">—</span>;
    }
  })();
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex h-6 w-6 cursor-default items-center justify-center" title={`${etiqueta}${falta ? ` · ${falta}` : ''}`} aria-label={etiqueta}>{punto}</span>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-xs text-xs">
        <p className="font-medium">{etiqueta}{d.abiertas > 0 && d.estado !== 'entrego' ? ` (${d.entregadas} de ${d.abiertas})` : ''}</p>
        {falta && <p className="text-muted-foreground">{falta}</p>}
      </TooltipContent>
    </Tooltip>
  );
}

function PastillaSituacion({ s }: { s: Situacion }) {
  if (s === 'fuera') return <Badge variant="outline">{ETIQUETA_SITUACION.fuera}</Badge>;
  return (
    <span className="inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white" style={{ backgroundColor: COLOR_SITUACION[s] }}>
      {ETIQUETA_SITUACION[s]}
    </span>
  );
}

/** Debajo del correo: cómo va el último follow-up de esa persona (contestó, visto, sin ver). Nada si no le han mandado ninguno. */
function LineaFollowUp({ followUps, participanteId }: { followUps: FollowUp[]; participanteId: string }) {
  const f = textoDeFollowUps(followUps, participanteId);
  if (!f) return null;
  const color = f.estado === 'contesto' ? 'font-medium text-[#0F3D4D]' : f.estado === 'sin_ver' ? 'text-[#B7791F]' : 'text-muted-foreground';
  // Con tope de ancho: si no, una respuesta larga ensancha la columna fija de «Persona» y tapa las demás.
  return (
    <p className={`flex max-w-[240px] items-center gap-1 text-[11px] ${color}`} title={f.texto} data-followup={f.estado}>
      <MessageSquare className="h-3 w-3 shrink-0" /><span className="truncate">{f.texto}</span>
    </p>
  );
}

/** Debajo del follow-up: los recordatorios automáticos que le han llegado, o «Dejó de contestar» cuando ya no se le mandan. */
function LineaAvisos({ avisos }: { avisos?: EstadoDeAvisos }) {
  const a = textoDeAvisos(avisos);
  if (!a) return null;
  const color = a.estado === 'dejo' ? 'font-medium text-[#B42318]' : 'text-muted-foreground';
  return (
    <p className={`flex max-w-[240px] items-center gap-1 text-[11px] ${color}`} title={a.ayuda} data-avisos={a.estado}>
      {a.estado === 'dejo' ? <BellOff className="h-3 w-3 shrink-0" /> : <Bell className="h-3 w-3 shrink-0" />}
      <span className="truncate">{a.texto}</span>
    </p>
  );
}

const LEYENDA: { estado: DiaSeguimiento['estado']; d: DiaSeguimiento }[] = (['entrego', 'parcial', 'pendiente', 'futuro', 'sin_entrar'] as const)
  .map((estado) => ({ estado, d: { dia: 0, estado, abiertas: 0, entregadas: 0, pendientes: [] } }));

/**
 * La sección «Seguimiento»: cada persona por día (entregó todo, una parte, pendiente, todavía no se abre, no ha entrado), con
 * su situación (al día, atrasada, sin entrar, fuera), la estrella de «inspirador», reenviar la invitación a quien no ha
 * entrado, un follow-up por persona (sobre una misión que le falta o que ya entregó; la persona lo lee al abrir esa misión en
 * su celular y puede contestar: debajo de su correo se ve si lo vio y qué contestó, al momento, por realtime) y la ficha de
 * una página (sus fotos y lo que dijo, para llevarla a la sesión). La lógica está en armarSeguimiento, textoDeFollowUps y
 * ficha.ts (src/lib/prework/); aquí solo se dibuja.
 */
export function SeguimientoTab({ estudioId, estudioNombre }: { estudioId: string; estudioNombre?: string }) {
  const [participantes, setParticipantes] = useState<ParticipanteFila[]>([]);
  const [misiones, setMisiones] = useState<MisionPanel[]>([]);
  const [entregas, setEntregas] = useState<Entrega[]>([]);
  const [perfiles, setPerfiles] = useState<Perfil[]>([]);
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);
  const [loading, setLoading] = useState(true);
  const [detalle, setDetalle] = useState<ParticipanteFila | null>(null);
  const [ficha, setFicha] = useState<ParticipanteFila | null>(null);
  const [reenviando, setReenviando] = useState<string | null>(null);
  const [cambiandoEstrella, setCambiandoEstrella] = useState<string | null>(null);
  // El follow-up: a quién, sobre qué misión (opcional) y el mensaje.
  const [followUp, setFollowUp] = useState<FilaSeguimiento | null>(null);
  const [misionFollowUp, setMisionFollowUp] = useState(SIN_MISION);
  const [mensaje, setMensaje] = useState('');
  const [enviando, setEnviando] = useState(false);

  const cargar = async () => {
    setLoading(true);
    try {
      const [s, m, r, pf, fu] = await Promise.all([
        getPreworkParticipacionStatus({ estudioId }),
        getPreworkMisiones({ estudioId }),
        getPreworkRespuestas({ estudioId }),
        // El perfil sale de Reclutamiento y puede no existir: sin él la ficha va sin sus pastillas.
        getPreworkPerfilesEstudio({ estudioId }).catch(() => ({ perfiles: [] })),
        // Los follow-ups de todo el estudio, para la línea de cada fila; si fallan, la cuadrícula carga igual.
        getPreworkSeguimientos({ estudioId }).catch(() => ({ seguimientos: [] })),
      ]);
      setParticipantes(s.participantes ?? []);
      setMisiones(m.misiones ?? []);
      setEntregas(r.respuestas ?? []);
      setPerfiles(pf.perfiles ?? []);
      setFollowUps(fu.seguimientos ?? []);
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo cargar el seguimiento');
    } finally {
      setLoading(false);
    }
  };
  const recargarFollowUps = async () => {
    try {
      const r = await getPreworkSeguimientos({ estudioId });
      setFollowUps(r.seguimientos ?? []);
    } catch { /* se queda lo de antes */ }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { cargar(); }, [estudioId]);
  useRealtimePreworkModerador({
    estudioId,
    onRespuestaNueva: () => cargar(),
    // La persona leyó o contestó un follow-up: la línea de su fila cambia al momento, y si contestó se avisa.
    onSeguimiento: (e) => {
      void recargarFollowUps();
      if (e.tipo === 'respondido') {
        const quien = participantes.find((p) => p.participanteId === e.participanteId)?.nombre ?? 'Alguien';
        toast.success(`${quien} contestó tu follow-up`);
      }
    },
  });

  const entregasLigeras = useMemo(() => entregas.map((x) => ({ participanteId: x.participanteId, misionId: x.misionId })), [entregas]);
  const seguimiento = useMemo(() => armarSeguimiento(participantes, misiones, entregasLigeras, hoyMexico()), [participantes, misiones, entregasLigeras]);
  const perfilDe = (participanteId: string) => perfiles.find((p) => p.participanteId === participanteId);
  const hayPublicadas = misiones.some((m) => m.estado === 'publicada');

  const toggleEstrella = async (fila: FilaSeguimiento) => {
    const nuevo = !fila.inspirador;
    setCambiandoEstrella(fila.participanteId);
    // Optimista: la estrella cambia al instante y se regresa si el servidor dice que no.
    setParticipantes((prev) => prev.map((p) => (p.participanteId === fila.participanteId ? { ...p, inspirador: nuevo } : p)));
    try {
      await updatePreworkAsignacion({ estudioId, participanteId: fila.participanteId, inspirador: nuevo });
      toast.success(nuevo ? `${fila.nombre}: marcada para llevar a la sesión` : `${fila.nombre}: ya sin estrella`);
    } catch (err) {
      setParticipantes((prev) => prev.map((p) => (p.participanteId === fila.participanteId ? { ...p, inspirador: !nuevo } : p)));
      toast.error((err as Error).message || 'No se pudo cambiar la estrella');
    } finally {
      setCambiandoEstrella(null);
    }
  };

  const reenviar = async (fila: FilaSeguimiento) => {
    setReenviando(fila.participanteId);
    try {
      const r = await preworkInvitarParticipantes({ estudioId, participantes: [{ nombre: fila.nombre, email: fila.email }] });
      if (r.fallosEnvio?.length) toast.error(`No se pudo mandar el correo a ${fila.email}`);
      else toast.success(`Invitación reenviada a ${fila.email}`);
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo reenviar');
    } finally {
      setReenviando(null);
    }
  };

  const abrirFollowUp = (fila: FilaSeguimiento) => {
    setFollowUp(fila);
    setMisionFollowUp(SIN_MISION);
    setMensaje('');
  };

  const enviarFollowUp = async () => {
    if (!followUp || !mensaje.trim()) return;
    setEnviando(true);
    try {
      await createPreworkSeguimiento({
        estudioId, participanteId: followUp.participanteId, misionId: misionFollowUp !== SIN_MISION ? misionFollowUp : undefined, mensaje: mensaje.trim(),
      });
      toast.success('Follow-up enviado');
      setFollowUp(null);
      void recargarFollowUps();
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo enviar el follow-up');
    } finally {
      setEnviando(false);
    }
  };

  // Sobre qué misión puede ir el follow-up: las que a esa persona le faltan y las que ya entregó.
  const opcionesFollowUp = followUp ? misionesParaFollowUp(followUp, misiones, entregasLigeras) : null;

  const { resumen, dias, filas } = seguimiento;
  // Cada número con el color de su situación, el mismo de las tarjetas de la entrada y de la barra (teal para el total), y su
  // ícono, para que no dependa solo del color. Atrasadas se pinta de rojo solo cuando hay alguien atrasado.
  const tarjetas: { rotulo: string; valor: number; color: string; icono: LucideIcon; rojo?: boolean }[] = [
    { rotulo: 'Personas', valor: resumen.personas, color: '#0F3D4D', icono: Users },
    { rotulo: 'Al día', valor: resumen.alDia, color: COLOR_SITUACION.al_dia, icono: Check },
    { rotulo: 'Atrasadas', valor: resumen.atrasadas, color: COLOR_SITUACION.atrasada, icono: AlertTriangle, rojo: resumen.atrasadas > 0 },
    { rotulo: 'Sin entrar', valor: resumen.sinEntrar, color: COLOR_SITUACION.sin_entrar, icono: CircleDashed },
  ];

  return (
    <div className="space-y-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Seguimiento</h3>
          <p className="text-xs text-muted-foreground">Quién va al día, quién se atrasó y quién no ha entrado, día por día. Los días de «Día N» cuentan desde que cada quien entra.</p>
        </div>
        {!loading && entregas.length > 0 && (
          <BotonFichasPdf estudioId={estudioId}>
            <FileText className="mr-1.5 h-3.5 w-3.5" />Fichas de todos (PDF)
          </BotonFichasPdf>
        )}
      </div>

      {loading && <p className="text-sm text-muted-foreground">Cargando…</p>}

      {!loading && (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {tarjetas.map((t) => {
              const Icono = t.icono;
              return (
                <div
                  key={t.rotulo}
                  className="flex items-center gap-3 rounded-lg border bg-white px-3 py-2.5"
                  style={t.rojo ? { borderColor: `${t.color}55`, backgroundColor: 'hsl(0 72% 97%)' } : undefined}
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white" style={{ backgroundColor: t.color }} aria-hidden>
                    <Icono className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className={`text-2xl font-bold leading-none tabular-nums ${t.rojo ? 'text-[#C0392B]' : 'text-[#0F3D4D]'}`}>{t.valor}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{t.rotulo}</p>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">{textoDeResumenSeguimiento(resumen)}</p>
          <p className="flex items-start gap-1 text-xs text-muted-foreground"><Bell className="mt-0.5 h-3 w-3 shrink-0" />{TEXTO_RECORDATORIOS}</p>

          {!hayPublicadas && <p className="text-sm text-muted-foreground">Todavía no hay misiones publicadas: publica el plan para ver el avance.</p>}
          {participantes.length === 0 && <p className="text-sm text-muted-foreground">Todavía no hay nadie invitado.</p>}

          {hayPublicadas && participantes.length > 0 && (
            <TooltipProvider delayDuration={200}>
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-muted/30 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      <th className="sticky left-0 bg-muted/30 px-3 py-2 text-left">Persona</th>
                      {dias.map((d) => <th key={d} className="px-2 py-2 text-center">Día {d}</th>)}
                      <th className="px-2 py-2 text-right">Entregas</th>
                      <th className="px-2 py-2 text-right">Última actividad</th>
                      <th className="px-2 py-2 text-right">Situación</th>
                      <th className="px-2 py-2 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filas.map((fila) => {
                      const original = participantes.find((p) => p.participanteId === fila.participanteId) ?? null;
                      return (
                        <tr key={fila.participanteId} className={`border-t hover:bg-muted/40 ${fila.situacion === 'fuera' ? 'opacity-60' : ''}`}>
                          <td className="sticky left-0 bg-white px-3 py-2">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                className="flex-shrink-0 rounded p-0.5 hover:bg-muted"
                                title={fila.inspirador ? 'Inspirador' : 'Llevar a la sesión'}
                                aria-label={fila.inspirador ? 'Inspirador: quitar la estrella' : 'Llevar a la sesión: poner la estrella'}
                                disabled={cambiandoEstrella === fila.participanteId}
                                onClick={() => toggleEstrella(fila)}
                              >
                                <Star className="h-4 w-4" style={fila.inspirador ? { color: '#F4C025', fill: '#F4C025' } : { color: '#8b93a1' }} />
                              </button>
                              <button type="button" className="min-w-0 text-left" onClick={() => original && setDetalle(original)}>
                                <p className="truncate font-semibold">{fila.nombre}</p>
                                <p className="truncate text-xs text-muted-foreground">{fila.email}</p>
                                <LineaFollowUp followUps={followUps} participanteId={fila.participanteId} />
                                <LineaAvisos avisos={original?.avisos} />
                              </button>
                            </div>
                          </td>
                          {fila.dias.map((d) => (
                            <td key={d.dia} className="px-2 py-2 text-center"><PuntoDia d={d} /></td>
                          ))}
                          <td className="px-2 py-2 text-right text-xs tabular-nums text-muted-foreground">{fila.entregadas}/{fila.abiertas}</td>
                          <td className="px-2 py-2 text-right text-xs text-muted-foreground whitespace-nowrap">{fila.ultimaActividad ? textoDeHace(fila.ultimaActividad) : '—'}</td>
                          <td className="px-2 py-2 text-right"><PastillaSituacion s={fila.situacion} /></td>
                          <td className="px-2 py-2">
                            <div className="flex items-center justify-end gap-1">
                              {fila.situacion === 'sin_entrar' && (
                                <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" title="Reenviar invitación" disabled={reenviando === fila.participanteId} onClick={() => reenviar(fila)}>
                                  <Mail className="mr-1 h-3.5 w-3.5" />{reenviando === fila.participanteId ? 'Reenviando…' : 'Reenviar invitación'}
                                </Button>
                              )}
                              <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" title="Mandarle un follow-up" onClick={() => abrirFollowUp(fila)}>
                                <MessageSquare className="mr-1 h-3.5 w-3.5" />Follow-up
                              </Button>
                              {fila.entregadas > 0 && (
                                <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" title="Su ficha: fotos y lo que dijo, día por día" onClick={() => original && setFicha(original)}>
                                  <FileText className="mr-1 h-3.5 w-3.5" />Ficha
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {LEYENDA.map(({ estado, d }) => (
                  <span key={estado} className="inline-flex items-center gap-1.5"><PuntoDia d={d} />{ETIQUETA_DIA[estado]}</span>
                ))}
              </div>
            </TooltipProvider>
          )}
        </>
      )}

      <ParticipanteDetailDialog
        participante={detalle}
        open={!!detalle}
        onClose={() => setDetalle(null)}
        estudioId={estudioId}
        onUpdated={() => cargar()}
      />

      <FichaDialog
        open={!!ficha}
        onClose={() => setFicha(null)}
        estudioId={estudioId}
        estudioNombre={estudioNombre ?? 'Prework'}
        persona={ficha}
        entregas={entregas}
        misiones={misiones}
        perfil={ficha ? perfilDe(ficha.participanteId) : undefined}
      />

      <Dialog open={!!followUp} onOpenChange={(v) => { if (!v && !enviando) setFollowUp(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Follow-up a {followUp?.nombre}</DialogTitle>
          </DialogHeader>
          {followUp && (
            <div className="space-y-3">
              {opcionesFollowUp && (opcionesFollowUp.pendientes.length > 0 || opcionesFollowUp.entregadas.length > 0) && (
                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">Sobre qué misión</p>
                  <Select value={misionFollowUp} onValueChange={setMisionFollowUp}>
                    <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={SIN_MISION}>Sin misión en particular</SelectItem>
                      {opcionesFollowUp.pendientes.length > 0 && (
                        <SelectGroup>
                          <SelectLabel className="text-[11px]">Le faltan</SelectLabel>
                          {opcionesFollowUp.pendientes.map((p) => <SelectItem key={p.id} value={p.id}>{p.titulo}</SelectItem>)}
                        </SelectGroup>
                      )}
                      {opcionesFollowUp.entregadas.length > 0 && (
                        <SelectGroup>
                          <SelectLabel className="text-[11px]">Ya entregó</SelectLabel>
                          {opcionesFollowUp.entregadas.map((p) => <SelectItem key={p.id} value={p.id}>{p.titulo}</SelectItem>)}
                        </SelectGroup>
                      )}
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground">
                    {misionFollowUp === SIN_MISION ? 'Lo lee en «Hoy» de su celular y puede contestar ahí.' : 'Lo lee al abrir esa misión en su celular, junto con lo que mandó, y puede contestar.'}
                  </p>
                </div>
              )}
              <Textarea value={mensaje} onChange={(e) => setMensaje(e.target.value)} placeholder="Escribe un mensaje…" rows={3} autoFocus />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" disabled={enviando} onClick={() => setFollowUp(null)}>Cancelar</Button>
                <Button type="button" size="sm" className="bg-[#0F3D4D] hover:bg-[#0A303D]" disabled={enviando || !mensaje.trim()} onClick={enviarFollowUp}>
                  {enviando ? 'Enviando…' : 'Enviar follow-up'}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
