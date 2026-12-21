import type { EstadoDeAvisos } from '@/lib/prework/avisos';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { getPreworkRespuestas, getPreworkSeguimientos, createPreworkSeguimiento, updatePreworkAsignacion, preworkInvitarParticipantes } from 'zite-endpoints-sdk';
import { Mail } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { ETIQUETA_FOLLOW_UP, estadoDeFollowUp, resumenDeEntrega, textoDeEntrada, textoDeHace } from '@/lib/prework/panel';
import { RespuestaDetailDialog, type Respuesta } from './RespuestaDetailDialog';
import { COLOR_ESTADO_ENTREGA } from './prework/iconos';

export interface ParticipanteFila {
  participanteId: string;
  nombre: string;
  email: string;
  incluido: boolean;
  estadoParticipacion: string;
  fechaInicio?: string;
  misionesAsignadas: number;
  misionesCompletadas: number;
  ultimaActividad?: string;
  /** La estrella de Seguimiento y Material. */
  inspirador?: boolean;
  /** Los recordatorios automáticos que le han llegado (src/lib/prework/avisos.ts). */
  avisos?: EstadoDeAvisos;
}

const ESTADOS = ['activo', 'pausado', 'completado', 'abandono'] as const;

/**
 * Una sola persona: si ya entró y cuánto lleva, todas sus entregas (cada una abre el detalle paso por paso), reenviar la
 * invitación, y el historial de follow-ups con uno nuevo.
 */
export function ParticipanteDetailDialog({
  participante, open, onClose, estudioId, onUpdated,
}: {
  participante: ParticipanteFila | null;
  open: boolean;
  onClose: () => void;
  estudioId: string;
  onUpdated: () => void;
}) {
  const [respuestas, setRespuestas] = useState<Respuesta[]>([]);
  const [seguimientos, setSeguimientos] = useState<{ id: string; misionTitulo?: string; mensaje: string; leido: boolean; respuestaParticipante?: string; respondidoAt?: string; createdAt: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedRespuesta, setSelectedRespuesta] = useState<Respuesta | null>(null);
  const [nuevoMensaje, setNuevoMensaje] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [reenviando, setReenviando] = useState(false);

  const cargar = async (syncSelectedId?: string) => {
    if (!participante) return;
    setLoading(true);
    try {
      const [r, s] = await Promise.all([
        getPreworkRespuestas({ estudioId, participanteId: participante.participanteId }),
        getPreworkSeguimientos({ estudioId, participanteId: participante.participanteId }),
      ]);
      const nuevas: Respuesta[] = r.respuestas ?? [];
      setRespuestas(nuevas);
      setSeguimientos(s.seguimientos ?? []);
      if (syncSelectedId) setSelectedRespuesta(nuevas.find((x) => x.id === syncSelectedId) ?? null);
    } finally {
      setLoading(false);
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (open) cargar(); }, [open, participante?.participanteId]);

  if (!participante) return null;

  const handleEstadoChange = async (estadoParticipacion: string) => {
    try {
      await updatePreworkAsignacion({ estudioId, participanteId: participante.participanteId, estadoParticipacion });
      onUpdated();
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo actualizar el status');
    }
  };

  const handleIncluidoChange = async (incluido: boolean) => {
    try {
      await updatePreworkAsignacion({ estudioId, participanteId: participante.participanteId, incluido });
      onUpdated();
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo actualizar');
    }
  };

  const handleReenviar = async () => {
    setReenviando(true);
    try {
      const r = await preworkInvitarParticipantes({ estudioId, participantes: [{ nombre: participante.nombre, email: participante.email }] });
      if (r.fallosEnvio?.length) toast.error(`No se pudo mandar el correo a ${participante.email}`);
      else toast.success(`Invitación reenviada a ${participante.email}`);
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo reenviar');
    } finally {
      setReenviando(false);
    }
  };

  const handleEnviarSeguimiento = async () => {
    if (!nuevoMensaje.trim()) return;
    setEnviando(true);
    try {
      await createPreworkSeguimiento({ estudioId, participanteId: participante.participanteId, mensaje: nuevoMensaje.trim() });
      setNuevoMensaje('');
      toast.success('Follow-up enviado');
      cargar();
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo enviar el follow-up');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <>
      <Dialog open={open && !selectedRespuesta} onOpenChange={(v) => !v && onClose()}>
        <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
          <DialogHeader><DialogTitle>{participante.nombre}</DialogTitle></DialogHeader>

          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-xs text-muted-foreground">{participante.email}</p>
                <p className="text-xs text-muted-foreground">
                  {textoDeEntrada(participante)}
                  {' · '}{participante.misionesCompletadas} de {participante.misionesAsignadas} actividades
                  {participante.ultimaActividad ? ` · última entrega ${textoDeHace(participante.ultimaActividad)}` : ''}
                </p>
                <Button type="button" variant="link" size="sm" className="h-auto px-0 text-xs" disabled={reenviando} onClick={handleReenviar}>
                  <Mail className="mr-1 h-3.5 w-3.5" />{reenviando ? 'Reenviando…' : 'Reenviar invitación'}
                </Button>
              </div>
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Checkbox checked={participante.incluido} onCheckedChange={(v) => handleIncluidoChange(v === true)} />
                  Incluido
                </label>
                <Select value={participante.estadoParticipacion} onValueChange={handleEstadoChange}>
                  <SelectTrigger className="h-8 w-32 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {ESTADOS.map(e => <SelectItem key={e} value={e}>{e}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">Entregas</p>
              {loading && <p className="text-sm text-muted-foreground">Cargando…</p>}
              {!loading && respuestas.length === 0 && <p className="text-sm text-muted-foreground">Todavía no ha entregado nada.</p>}
              <div className="divide-y rounded-md border">
                {respuestas.map(r => (
                  <button
                    type="button"
                    key={r.id}
                    onClick={() => setSelectedRespuesta(r)}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-muted/50"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{r.misionTitulo} <span className="font-normal text-muted-foreground">· {textoDeHace(r.entregadaAt)}</span></p>
                      <p className="truncate text-xs text-muted-foreground">{resumenDeEntrega(r)}</p>
                    </div>
                    <span className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase text-white" style={{ backgroundColor: COLOR_ESTADO_ENTREGA[r.estado] ?? '#8b93a1' }}>{r.estado}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 border-t pt-3">
              <p className="text-xs font-medium text-muted-foreground">Follow-ups</p>
              {seguimientos.map(s => (
                <div key={s.id} className="rounded-md border p-2 text-sm">
                  <p>{s.mensaje}</p>
                  {s.misionTitulo && <p className="text-[11px] text-muted-foreground">sobre: {s.misionTitulo}</p>}
                  {s.respuestaParticipante && (
                    <p className="mt-1 rounded bg-muted/40 px-2 py-1 text-xs text-[#0F3D4D]"><span className="font-medium">Contestó:</span> {s.respuestaParticipante}</p>
                  )}
                  <p className="text-[11px] text-muted-foreground">
                    {new Date(s.createdAt).toLocaleString('es-MX')} · {ETIQUETA_FOLLOW_UP[estadoDeFollowUp(s)]}{s.respondidoAt ? ` ${textoDeHace(s.respondidoAt)}` : ''}
                  </p>
                </div>
              ))}
              <Textarea
                value={nuevoMensaje}
                onChange={(e) => setNuevoMensaje(e.target.value)}
                placeholder="Escribe un mensaje…"
                rows={2}
              />
              <Button size="sm" onClick={handleEnviarSeguimiento} disabled={enviando || !nuevoMensaje.trim()}>
                {enviando ? 'Enviando…' : 'Enviar follow-up'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <RespuestaDetailDialog
        respuesta={selectedRespuesta}
        open={!!selectedRespuesta}
        onClose={() => setSelectedRespuesta(null)}
        estudioId={estudioId}
        onUpdated={() => cargar(selectedRespuesta?.id)}
      />
    </>
  );
}
