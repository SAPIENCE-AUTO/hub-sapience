import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Check, FileText, Mail, MessageSquare, Star } from 'lucide-react';
import {
  createPreworkSeguimiento, getPreworkMisiones, getPreworkParticipacionStatus, getPreworkPerfilesEstudio, getPreworkRespuestas,
  preworkInvitarParticipantes, updatePreworkAsignacion,
} from 'zite-endpoints-sdk';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useRealtimePreworkModerador } from '@/hooks/useRealtimePrework';
import {
  armarSeguimiento, ETIQUETA_DIA, ETIQUETA_SITUACION, hoyMexico, textoDeHace, textoDeResumenSeguimiento,
  type DiaSeguimiento, type Entrega, type FilaSeguimiento, type MisionPanel, type Perfil, type Situacion,
} from '@/lib/prework/panel';
import { ParticipanteDetailDialog, type ParticipanteFila } from '../ParticipanteDetailDialog';
import { BotonFichasPdf, FichaDialog } from './FichaDialog';

const COLOR_SITUACION: Record<Exclude<Situacion, 'fuera'>, string> = { atrasada: '#C0392B', al_dia: '#257E55', sin_entrar: '#8b93a1' };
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

const LEYENDA: { estado: DiaSeguimiento['estado']; d: DiaSeguimiento }[] = (['entrego', 'parcial', 'pendiente', 'futuro', 'sin_entrar'] as const)
  .map((estado) => ({ estado, d: { dia: 0, estado, abiertas: 0, entregadas: 0, pendientes: [] } }));

/**
 * La sección «Seguimiento»: cada persona por día (entregó todo, una parte, pendiente, todavía no se abre, no ha entrado), con
 * su situación (al día, atrasada, sin entrar, fuera), la estrella de «inspirador», reenviar la invitación a quien no ha
 * entrado, un follow-up por persona y la ficha de una página (sus fotos y lo que dijo, para llevarla a la sesión). La lógica
 * está en armarSeguimiento y ficha.ts (src/lib/prework/); aquí solo se dibuja.
 */
export function SeguimientoTab({ estudioId, estudioNombre }: { estudioId: string; estudioNombre?: string }) {
  const [participantes, setParticipantes] = useState<ParticipanteFila[]>([]);
  const [misiones, setMisiones] = useState<MisionPanel[]>([]);
  const [entregas, setEntregas] = useState<Entrega[]>([]);
  const [perfiles, setPerfiles] = useState<Perfil[]>([]);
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
      const [s, m, r, pf] = await Promise.all([
        getPreworkParticipacionStatus({ estudioId }),
        getPreworkMisiones({ estudioId }),
        getPreworkRespuestas({ estudioId }),
        // El perfil sale de Reclutamiento y puede no existir: sin él la ficha va sin sus pastillas.
        getPreworkPerfilesEstudio({ estudioId }).catch(() => ({ perfiles: [] })),
      ]);
      setParticipantes(s.participantes ?? []);
      setMisiones(m.misiones ?? []);
      setEntregas(r.respuestas ?? []);
      setPerfiles(pf.perfiles ?? []);
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo cargar el seguimiento');
    } finally {
      setLoading(false);
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { cargar(); }, [estudioId]);
  useRealtimePreworkModerador({ estudioId, onRespuestaNueva: () => cargar() });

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
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo enviar el follow-up');
    } finally {
      setEnviando(false);
    }
  };

  // Las misiones que a esa persona le faltan (sin repetir), para elegir sobre cuál va el follow-up.
  const pendientesDe = (fila: FilaSeguimiento) => {
    const vistas = new Set<string>();
    return fila.dias.flatMap((d) => d.pendientes).filter((p) => (vistas.has(p.id) ? false : (vistas.add(p.id), true)));
  };

  const { resumen, dias, filas } = seguimiento;
  const tarjetas: { rotulo: string; valor: number; rojo?: boolean }[] = [
    { rotulo: 'Personas', valor: resumen.personas },
    { rotulo: 'Al día', valor: resumen.alDia },
    { rotulo: 'Atrasadas', valor: resumen.atrasadas, rojo: resumen.atrasadas > 0 },
    { rotulo: 'Sin entrar', valor: resumen.sinEntrar },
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
            {tarjetas.map((t) => (
              <div key={t.rotulo} className="rounded-md border bg-muted/20 px-3 py-2">
                <p className={`text-2xl font-bold tabular-nums ${t.rojo ? 'text-[#C0392B]' : 'text-[#0F3D4D]'}`}>{t.valor}</p>
                <p className="text-xs text-muted-foreground">{t.rotulo}</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{textoDeResumenSeguimiento(resumen)}</p>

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
              {pendientesDe(followUp).length > 0 && (
                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">Sobre qué misión</p>
                  <Select value={misionFollowUp} onValueChange={setMisionFollowUp}>
                    <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={SIN_MISION}>Sin misión en particular</SelectItem>
                      {pendientesDe(followUp).map((p) => <SelectItem key={p.id} value={p.id}>{p.titulo}</SelectItem>)}
                    </SelectContent>
                  </Select>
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
