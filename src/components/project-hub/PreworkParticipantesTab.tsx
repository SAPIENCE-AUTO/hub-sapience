import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ChevronDown, ChevronRight, Copy, Link2, Mail, UserPlus } from 'lucide-react';
import {
  getPreworkParticipantesCandidatos, preworkInvitarParticipantes, getPreworkParticipacionStatus,
} from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { getGroupColor } from '@/components/table/tableUtils';
import { LIGA_GENERAL_PREWORK, leerInvitadosAMano, textoDeEntrada, textoDeInvitacion } from '@/lib/prework/panel';
import { ParticipanteDetailDialog, type ParticipanteFila } from './ParticipanteDetailDialog';

interface Candidato {
  recruitmentRowId: string;
  participanteId?: string;
  nombre: string;
  email: string;
  boardName: string;
  grupo: string;
  grupoColorId?: string;
  yaAsignado: boolean;
  incluido: boolean;
  estadoParticipacion?: string;
}

const ESTADO_VARIANT: Record<string, 'default' | 'secondary' | 'outline' | 'destructive'> = {
  activo: 'default',
  pausado: 'secondary',
  completado: 'outline',
  abandono: 'destructive',
};

const groupKeyOf = (c: Pick<Candidato, 'boardName' | 'grupo'>) => `${c.boardName}::${c.grupo}`;

async function copiarAlPortapapeles(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    return false;
  }
}

/**
 * Invitar gente (desde los grupos de Reclutamiento o a mano, nombre y correo) y la lista de quienes ya están dentro: si ya
 * entraron, cuánto llevan, reenviar la invitación y, al abrir a alguien, sus entregas y follow-ups. Ya no hay contraseñas: la
 * persona entra en la liga general con su correo y recibe un código.
 */
export function PreworkParticipantesTab({ estudioId }: { estudioId?: string }) {
  const [candidatos, setCandidatos] = useState<Candidato[]>([]);
  const [loadingCandidatos, setLoadingCandidatos] = useState(true);
  const [selectedGroups, setSelectedGroups] = useState<Set<string>>(new Set());
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [inviting, setInviting] = useState(false);
  const [aMano, setAMano] = useState('');
  const [mostrarAMano, setMostrarAMano] = useState(false);
  const [reenviando, setReenviando] = useState<string | null>(null);

  const [activos, setActivos] = useState<ParticipanteFila[]>([]);
  const [loadingActivos, setLoadingActivos] = useState(true);
  const [detalle, setDetalle] = useState<ParticipanteFila | null>(null);

  const loadCandidatos = async () => {
    if (!estudioId) return;
    setLoadingCandidatos(true);
    try {
      const res = await getPreworkParticipantesCandidatos({ estudioId });
      setCandidatos((res.candidatos ?? []).filter((c: Candidato) => !c.yaAsignado));
    } finally {
      setLoadingCandidatos(false);
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { loadCandidatos(); }, [estudioId]);

  const loadActivos = async () => {
    if (!estudioId) return;
    setLoadingActivos(true);
    try {
      const res = await getPreworkParticipacionStatus({ estudioId });
      const nuevos: ParticipanteFila[] = res.participantes ?? [];
      setActivos(nuevos);
      if (detalle) setDetalle(nuevos.find(p => p.participanteId === detalle.participanteId) ?? null);
    } finally {
      setLoadingActivos(false);
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { loadActivos(); }, [estudioId]);

  const grupos = useMemo(() => {
    const map = new Map<string, { key: string; boardName: string; grupo: string; colorId?: string; items: Candidato[] }>();
    for (const c of candidatos) {
      const key = groupKeyOf(c);
      if (!map.has(key)) map.set(key, { key, boardName: c.boardName, grupo: c.grupo, colorId: c.grupoColorId, items: [] });
      map.get(key)!.items.push(c);
    }
    return [...map.values()];
  }, [candidatos]);

  // Un proyecto puede tener varios tableros de reclutamiento: los chips se agrupan por tablero para no mezclar grupos homónimos.
  const tableros = useMemo(() => {
    const map = new Map<string, typeof grupos>();
    for (const g of grupos) {
      if (!map.has(g.boardName)) map.set(g.boardName, []);
      map.get(g.boardName)!.push(g);
    }
    return [...map.entries()].map(([boardName, grupos]) => ({ boardName, grupos }));
  }, [grupos]);

  const toggleGroupVisible = (key: string) => {
    setSelectedGroups(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  const toggleCollapsed = (key: string) => {
    setCollapsedGroups(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  const toggleSelected = (rowId: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(rowId)) next.delete(rowId); else next.add(rowId);
      return next;
    });
  };

  const selectAllInGroup = (items: Candidato[], select: boolean) => {
    setSelected(prev => {
      const next = new Set(prev);
      for (const c of items) {
        if (select) next.add(c.recruitmentRowId); else next.delete(c.recruitmentRowId);
      }
      return next;
    });
  };

  const invitar = async (participantes: { nombre: string; email: string; recruitmentRowId?: string }[]) => {
    if (!estudioId || participantes.length === 0) return false;
    setInviting(true);
    try {
      const res = await preworkInvitarParticipantes({ estudioId, participantes });
      toast.success(`${textoDeInvitacion(res)}. Les llegó la liga general por correo.`);
      if (res.fallosEnvio?.length) toast.error(`No se pudo mandar el correo a: ${res.fallosEnvio.join(', ')}. Ya están dados de alta; pásales la liga por WhatsApp.`);
      loadCandidatos();
      loadActivos();
      return true;
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo invitar');
      return false;
    } finally {
      setInviting(false);
    }
  };

  const handleInvitarSeleccionados = async () => {
    const seleccionados = candidatos.filter(c => selected.has(c.recruitmentRowId));
    const ok = await invitar(seleccionados.map(c => ({ nombre: c.nombre, email: c.email, recruitmentRowId: c.recruitmentRowId })));
    if (ok) setSelected(new Set());
  };

  const leidos = useMemo(() => leerInvitadosAMano(aMano), [aMano]);

  const handleInvitarAMano = async () => {
    if (leidos.errores.length) { toast.error(leidos.errores[0]); return; }
    const ok = await invitar(leidos.invitados);
    if (ok) { setAMano(''); setMostrarAMano(false); }
  };

  const handleReenviar = async (p: ParticipanteFila) => {
    if (!estudioId) return;
    setReenviando(p.participanteId);
    try {
      const r = await preworkInvitarParticipantes({ estudioId, participantes: [{ nombre: p.nombre, email: p.email }] });
      if (r.fallosEnvio?.length) toast.error(`No se pudo mandar el correo a ${p.email}`);
      else toast.success(`Invitación reenviada a ${p.email}`);
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo reenviar');
    } finally {
      setReenviando(null);
    }
  };

  const handleCopiarLiga = async () => {
    if (await copiarAlPortapapeles(LIGA_GENERAL_PREWORK)) toast.success('Liga copiada. Pégala en el grupo de WhatsApp o en un correo.');
    else toast.error(`No se pudo copiar. La liga es ${LIGA_GENERAL_PREWORK}`);
  };

  const entraron = activos.filter((p) => p.fechaInicio).length;

  return (
    <div className="space-y-6 p-4">
      <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-[#0F3D4D] px-4 py-3 text-white">
        <Link2 className="h-4 w-4 text-[#F4C025]" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Liga general: {LIGA_GENERAL_PREWORK.replace(/^https?:\/\//, '')}</p>
          <p className="text-xs text-white/75">La misma para todos. Cada persona entra con su correo y recibe un código de 6 dígitos; no hay contraseñas.</p>
        </div>
        <Button type="button" size="sm" variant="secondary" className="bg-[#F4C025] text-[#0A303D] hover:bg-[#F4C025]/90" onClick={handleCopiarLiga}>
          <Copy className="mr-1.5 h-4 w-4" />Copiar liga
        </Button>
      </div>

      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">Invitar</h3>
            <p className="text-xs text-muted-foreground">
              Desde los grupos de Reclutamiento (elige el grupo y luego a la gente) o a mano, con nombre y correo.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setMostrarAMano((v) => !v)}>
              <UserPlus className="mr-1.5 h-4 w-4" />Invitar a mano
            </Button>
            <Button size="sm" className="bg-[#0F3D4D] hover:bg-[#0A303D]" onClick={handleInvitarSeleccionados} disabled={inviting || selected.size === 0}>
              {inviting ? 'Invitando…' : `Invitar seleccionados (${selected.size})`}
            </Button>
          </div>
        </div>

        {mostrarAMano && (
          <div className="space-y-2 rounded-lg border bg-muted/20 p-3">
            <p className="text-xs text-muted-foreground">Una persona por renglón: «Nombre, correo» (también sirve «Nombre &lt;correo&gt;» o solo el correo).</p>
            <Textarea
              value={aMano}
              onChange={(ev) => setAMano(ev.target.value)}
              rows={4}
              placeholder={'Mariana López, mariana@ejemplo.test\nJuan Pérez <juan@ejemplo.test>'}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                {leidos.invitados.length > 0 && `${leidos.invitados.length} persona${leidos.invitados.length === 1 ? '' : 's'} lista${leidos.invitados.length === 1 ? '' : 's'}`}
                {leidos.errores.length > 0 && <span className="text-[#D32222]"> · {leidos.errores[0]}</span>}
              </p>
              <Button size="sm" onClick={handleInvitarAMano} disabled={inviting || leidos.invitados.length === 0 || leidos.errores.length > 0}>
                {inviting ? 'Invitando…' : leidos.invitados.length ? `Invitar a ${leidos.invitados.length}` : 'Invitar'}
              </Button>
            </div>
          </div>
        )}

        {loadingCandidatos && <p className="text-sm text-muted-foreground">Cargando candidatos…</p>}

        {!loadingCandidatos && grupos.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No hay participantes nuevos con grupo asignado en Reclutamiento por invitar. Puedes invitar a mano.
          </p>
        )}

        {tableros.length > 0 && (
          <div className="space-y-2.5">
            {tableros.map(t => (
              <div key={t.boardName}>
                <p className="mb-1 text-xs font-semibold text-foreground">{t.boardName}</p>
                <div className="flex flex-wrap gap-1.5">
                  {t.grupos.map(g => {
                    const color = getGroupColor(g.colorId);
                    const active = selectedGroups.has(g.key);
                    return (
                      <button
                        type="button"
                        key={g.key}
                        onClick={() => toggleGroupVisible(g.key)}
                        className="flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors"
                        style={active
                          ? { background: color, borderColor: color, color: '#fff' }
                          : { borderColor: color, color }}
                      >
                        <span className="h-2 w-2 rounded-full" style={{ background: active ? '#fff' : color }} />
                        {g.grupo} <span className="opacity-70">({g.items.length})</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        {grupos.filter(g => selectedGroups.has(g.key)).map(g => {
          const color = getGroupColor(g.colorId);
          const collapsed = collapsedGroups.has(g.key);
          const todosSeleccionados = g.items.length > 0 && g.items.every(c => selected.has(c.recruitmentRowId));
          return (
            <div key={g.key} className="overflow-hidden rounded-md border">
              <div
                className="flex cursor-pointer items-center gap-2 px-3 py-2"
                style={{ borderLeft: `4px solid ${color}`, background: `color-mix(in srgb, ${color} 12%, transparent)` }}
                onClick={() => toggleCollapsed(g.key)}
              >
                {collapsed ? <ChevronRight className="h-4 w-4 flex-shrink-0" /> : <ChevronDown className="h-4 w-4 flex-shrink-0" />}
                <span className="text-sm font-semibold" style={{ color }}>{g.grupo}</span>
                <span className="text-xs text-muted-foreground">{g.boardName} · {g.items.length}</span>
                <button
                  type="button"
                  className="ml-auto text-xs font-medium underline-offset-2 hover:underline"
                  style={{ color }}
                  onClick={(e) => { e.stopPropagation(); selectAllInGroup(g.items, !todosSeleccionados); }}
                >
                  {todosSeleccionados ? 'Quitar selección' : 'Seleccionar todos'}
                </button>
              </div>
              {!collapsed && (
                <div className="divide-y">
                  {g.items.map(c => (
                    <div key={c.recruitmentRowId} className="flex items-center gap-3 px-3 py-2">
                      <Checkbox
                        checked={selected.has(c.recruitmentRowId)}
                        onCheckedChange={() => toggleSelected(c.recruitmentRowId)}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{c.nombre}</p>
                        <p className="truncate text-xs text-muted-foreground">{c.email}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="space-y-2 border-t pt-4">
        <div className="flex items-baseline justify-between">
          <h3 className="text-sm font-semibold">Personas ({activos.length})</h3>
          {activos.length > 0 && <span className="text-xs text-muted-foreground">{entraron} de {activos.length} ya entraron · el avance día por día está en Seguimiento</span>}
        </div>
        {loadingActivos && <p className="text-sm text-muted-foreground">Cargando…</p>}
        {!loadingActivos && activos.length === 0 && <p className="text-sm text-muted-foreground">Todavía no hay nadie invitado.</p>}
        {activos.length > 0 && (
          <div className="divide-y rounded-md border">
            <div className="hidden grid-cols-[1fr_7rem_8rem_6rem_2.5rem] gap-2 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground sm:grid">
              <span>Persona</span><span className="text-right">Avance</span><span className="text-right">Entró</span><span className="text-right">Estado</span><span />
            </div>
            {activos.map(p => (
              <div key={p.participanteId} className="grid grid-cols-[1fr_auto] items-center gap-2 px-3 py-2 hover:bg-muted/50 sm:grid-cols-[1fr_7rem_8rem_6rem_2.5rem]">
                <button type="button" onClick={() => setDetalle(p)} className="min-w-0 text-left">
                  <p className="truncate text-sm font-medium">{p.nombre}</p>
                  <p className="truncate text-xs text-muted-foreground">{p.email}</p>
                </button>
                <div className="text-right text-xs tabular-nums text-muted-foreground">
                  {p.misionesCompletadas}/{p.misionesAsignadas} <span className="hidden sm:inline">actividades</span>
                </div>
                <div className={`text-right text-[11px] ${p.fechaInicio ? 'text-[#257E55]' : 'text-[#DC7A09]'}`}>{textoDeEntrada(p)}</div>
                <div className="flex items-center justify-end gap-1">
                  <Badge variant={ESTADO_VARIANT[p.estadoParticipacion] ?? 'default'}>{p.estadoParticipacion}</Badge>
                  {!p.incluido && <Badge variant="outline">excluido</Badge>}
                </div>
                <div className="flex justify-end">
                  <Button
                    type="button" variant="ghost" size="icon" className="h-7 w-7" title="Reenviar invitación"
                    disabled={reenviando === p.participanteId} onClick={() => handleReenviar(p)}
                  >
                    <Mail className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <ParticipanteDetailDialog
        participante={detalle}
        open={!!detalle}
        onClose={() => setDetalle(null)}
        estudioId={estudioId ?? ''}
        onUpdated={() => loadActivos()}
      />
    </div>
  );
}
