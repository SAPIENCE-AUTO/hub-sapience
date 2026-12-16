import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { getPreworkRespuestas, getPreworkMisiones, getPreworkTags, getPreworkPerfilesEstudio, analizarPreworkEstudio } from 'zite-endpoints-sdk';
import { Sparkles, Square } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { getGroupColor } from '@/components/table/tableUtils';
import { resumenDeEntrega, textoDeHace, type AnalisisEstudio } from '@/lib/prework/panel';
import { Progreso } from '../propuestas/PasoUi';
import { useLlamadaLarga } from '../propuestas/useLlamadaLarga';
import { RespuestaDetailDialog, type Respuesta } from './RespuestaDetailDialog';
import { COLOR_ESTADO_ENTREGA, ICONO_PASO } from './prework/iconos';
import { useRealtimePreworkModerador } from '@/hooks/useRealtimePrework';

interface MisionOpt { id: string; titulo: string }
interface TagOpt { id: string; nombre: string }
interface Perfil { participanteId: string; genero?: string; edad?: string; nse?: string; region?: string }

type Dimension = 'genero' | 'edad' | 'nse' | 'region';
const DIMENSIONES: { key: Dimension; label: string }[] = [
  { key: 'genero', label: 'Género' }, { key: 'edad', label: 'Edad' },
  { key: 'nse', label: 'NSE' }, { key: 'region', label: 'Región' },
];

type Vista = 'lista' | 'mision' | 'persona';
const VISTAS: { id: Vista; label: string }[] = [
  { id: 'lista', label: 'Por entrega' }, { id: 'mision', label: 'Por misión' }, { id: 'persona', label: 'Por persona' },
];

// Colores para valores de perfil (género/edad/NSE/región): la misma paleta validada de grupos (GROUP_COLORS/getGroupColor,
// la de Gantt/Timeline) en orden fijo de aparición, nunca al azar.
const PERFIL_COLOR_IDS = ['blue-2', 'orange-2', 'green-2', 'purple-2', 'red-2', 'yellow-2', 'blue-4', 'orange-4', 'green-4', 'purple-4'];

const ALL = '__all__';
const SIN_COMPARAR = '__none__';

function FilaEntrega({ r, mostrarMision, mostrarPersona, onAbrir }: { r: Respuesta; mostrarMision: boolean; mostrarPersona: boolean; onAbrir: () => void }) {
  const iconos = [...new Set((r.pasos ?? []).map((p) => p.tipo))].slice(0, 4);
  return (
    <button type="button" onClick={onAbrir} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/50">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">
          {mostrarMision && r.misionTitulo}
          {mostrarMision && mostrarPersona && <span className="font-normal text-muted-foreground"> · </span>}
          {mostrarPersona && <span className={mostrarMision ? 'font-normal text-muted-foreground' : ''}>{r.participanteNombre}</span>}
          <span className="font-normal text-muted-foreground"> · {textoDeHace(r.entregadaAt)}</span>
        </p>
        <p className="truncate text-xs text-muted-foreground">{resumenDeEntrega(r)}</p>
      </div>
      <span className="hidden items-center gap-0.5 sm:flex">
        {iconos.map((t) => { const I = ICONO_PASO[t]; return <I key={t} className="h-3.5 w-3.5 text-muted-foreground" />; })}
      </span>
      <div className="hidden items-center gap-1 md:flex">
        {r.tags.slice(0, 3).map(t => <Badge key={t.id} variant="secondary" className="text-[10px]">{t.nombre}</Badge>)}
      </div>
      <span className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase text-white" style={{ backgroundColor: COLOR_ESTADO_ENTREGA[r.estado] ?? '#8b93a1' }}>{r.estado}</span>
    </button>
  );
}

/** Un título chico de sección dentro de la tarjeta del análisis. */
function TituloAnalisis({ children }: { children: React.ReactNode }) {
  return <p className="text-xs font-semibold uppercase tracking-wide text-[#0F3D4D]">{children}</p>;
}

/** Un renglón «**Nombre:** lo que se vio» de las listas del análisis. */
function RenglonAnalisis({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <li className="text-sm leading-snug">
      <span className="font-semibold">{titulo}:</span> {texto}
    </li>
  );
}

/** Lo que contestó analizarPreworkEstudio, en una tarjeta: el resumen, por misión y por persona (dos columnas en pantalla ancha), temas, lo que no se pudo leer y a qué dar seguimiento. */
function AnalisisDelEstudio({ analisis }: { analisis: AnalisisEstudio }) {
  const porMision = analisis.porMision ?? [];
  const porPersona = analisis.porPersona ?? [];
  const temas = analisis.temas ?? [];
  const sinLeer = analisis.sinLeer ?? [];
  const alertas = analisis.alertas ?? [];
  return (
    <div className="space-y-4 rounded-lg border bg-muted/20 p-4">
      {analisis.resumenGeneral && <p className="text-sm leading-relaxed">{analisis.resumenGeneral}</p>}
      {(porMision.length > 0 || porPersona.length > 0) && (
        <div className="grid gap-4 md:grid-cols-2">
          {porMision.length > 0 && (
            <section className="space-y-1.5">
              <TituloAnalisis>Por misión</TituloAnalisis>
              <ul className="space-y-1.5">{porMision.map((m, i) => <RenglonAnalisis key={i} titulo={m.mision} texto={m.loQueSeVe} />)}</ul>
            </section>
          )}
          {porPersona.length > 0 && (
            <section className="space-y-1.5">
              <TituloAnalisis>Por persona</TituloAnalisis>
              <ul className="space-y-1.5">{porPersona.map((p, i) => <RenglonAnalisis key={i} titulo={p.persona} texto={p.loQueDice} />)}</ul>
            </section>
          )}
        </div>
      )}
      {temas.length > 0 && (
        <section className="space-y-1.5">
          <TituloAnalisis>Temas</TituloAnalisis>
          <ul className="space-y-1.5">{temas.map((t, i) => <RenglonAnalisis key={i} titulo={t.tema} texto={t.detalle} />)}</ul>
        </section>
      )}
      {sinLeer.length > 0 && (
        <section className="space-y-1.5">
          <TituloAnalisis>No se pudo leer</TituloAnalisis>
          <ul className="list-disc space-y-0.5 pl-4 text-sm text-amber-700">{sinLeer.map((s, i) => <li key={i}>{s}</li>)}</ul>
        </section>
      )}
      {alertas.length > 0 && (
        <section className="space-y-1.5">
          <TituloAnalisis>Para dar seguimiento</TituloAnalisis>
          <ul className="list-disc space-y-0.5 pl-4 text-sm">{alertas.map((a, i) => <li key={i}>{a}</li>)}</ul>
        </section>
      )}
    </div>
  );
}

/** Las entregas del estudio: filtros, análisis con IA, segmentación por perfil y la lista (por entrega, por misión o por persona). */
export function PreworkRespuestasTab({ estudioId }: { estudioId?: string }) {
  const [respuestas, setRespuestas] = useState<Respuesta[]>([]);
  const [misiones, setMisiones] = useState<MisionOpt[]>([]);
  const [tags, setTags] = useState<TagOpt[]>([]);
  const [perfiles, setPerfiles] = useState<Perfil[]>([]);
  const [loading, setLoading] = useState(true);
  const [misionId, setMisionId] = useState(ALL);
  const [estado, setEstado] = useState(ALL);
  const [tagId, setTagId] = useState(ALL);
  const [vista, setVista] = useState<Vista>('lista');
  const [selected, setSelected] = useState<Respuesta | null>(null);
  // El análisis del estudio con IA: corre en streaming (tarda minutos) con el avance, «Detener» y el error en claro.
  const [analisis, setAnalisis] = useState<AnalisisEstudio | null>(null);
  const [errorAnalisis, setErrorAnalisis] = useState<string | null>(null);
  const llamada = useLlamadaLarga();
  const actual = useRef<{ cancelar: () => void } | null>(null);

  const [filtroPerfil, setFiltroPerfil] = useState<Record<Dimension, Set<string>>>({
    genero: new Set(), edad: new Set(), nse: new Set(), region: new Set(),
  });
  const [compararPor, setCompararPor] = useState<Dimension | typeof SIN_COMPARAR>(SIN_COMPARAR);

  const load = async (syncSelectedId?: string) => {
    if (!estudioId) return;
    setLoading(true);
    try {
      const res = await getPreworkRespuestas({
        estudioId,
        misionId: misionId !== ALL ? misionId : undefined,
        estado: estado !== ALL ? estado : undefined,
        tagId: tagId !== ALL ? tagId : undefined,
      });
      const nuevas: Respuesta[] = res.respuestas ?? [];
      setRespuestas(nuevas);
      if (syncSelectedId) setSelected(nuevas.find(r => r.id === syncSelectedId) ?? null);
    } catch (err) {
      toast.error((err as Error).message || 'No se pudieron cargar las entregas');
    } finally {
      setLoading(false);
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [estudioId, misionId, estado, tagId]);

  useEffect(() => {
    if (!estudioId) return;
    getPreworkMisiones({ estudioId }).then(res => setMisiones((res.misiones ?? []).map((m: { id: string; titulo: string }) => ({ id: m.id, titulo: m.titulo })))).catch(() => undefined);
    getPreworkTags({ estudioId }).then(res => setTags(res.tags ?? [])).catch(() => undefined);
    getPreworkPerfilesEstudio({ estudioId }).then(res => setPerfiles(res.perfiles ?? [])).catch(() => undefined);
  }, [estudioId]);

  useRealtimePreworkModerador({ estudioId, onRespuestaNueva: () => load() });

  const perfilPorParticipante = useMemo(() => new Map(perfiles.map(p => [p.participanteId, p])), [perfiles]);

  const valoresPorDimension = useMemo(() => {
    const result: Record<Dimension, string[]> = { genero: [], edad: [], nse: [], region: [] };
    const vistos: Record<Dimension, Set<string>> = { genero: new Set(), edad: new Set(), nse: new Set(), region: new Set() };
    for (const r of respuestas) {
      const p = perfilPorParticipante.get(r.participanteId);
      if (!p) continue;
      for (const { key } of DIMENSIONES) {
        const valor = p[key];
        if (valor && !vistos[key].has(valor)) { vistos[key].add(valor); result[key].push(valor); }
      }
    }
    return result;
  }, [respuestas, perfilPorParticipante]);

  const colorForValor = (dim: Dimension, valor: string) => {
    const idx = valoresPorDimension[dim].indexOf(valor);
    return getGroupColor(PERFIL_COLOR_IDS[idx % PERFIL_COLOR_IDS.length]);
  };

  const toggleFiltroPerfil = (dim: Dimension, valor: string) => {
    setFiltroPerfil(prev => {
      const next = new Set(prev[dim]);
      if (next.has(valor)) next.delete(valor); else next.add(valor);
      return { ...prev, [dim]: next };
    });
  };

  const respuestasFiltradas = useMemo(() => respuestas.filter(r => {
    const p = perfilPorParticipante.get(r.participanteId);
    for (const { key } of DIMENSIONES) {
      const activos = filtroPerfil[key];
      if (activos.size === 0) continue;
      if (!p?.[key] || !activos.has(p[key]!)) return false;
    }
    return true;
  }), [respuestas, perfilPorParticipante, filtroPerfil]);

  const grupos = useMemo(() => {
    if (vista === 'lista') return null;
    const map = new Map<string, { titulo: string; detalle: string; items: Respuesta[] }>();
    for (const r of respuestasFiltradas) {
      const key = vista === 'mision' ? r.misionId : r.participanteId;
      if (!map.has(key)) map.set(key, { titulo: vista === 'mision' ? r.misionTitulo : r.participanteNombre, detalle: vista === 'mision' ? '' : r.participanteEmail, items: [] });
      map.get(key)!.items.push(r);
    }
    return [...map.values()];
  }, [vista, respuestasFiltradas]);

  const comparacion = useMemo(() => {
    if (compararPor === SIN_COMPARAR) return null;
    const grupos = new Map<string, Respuesta[]>();
    for (const r of respuestasFiltradas) {
      const valor = perfilPorParticipante.get(r.participanteId)?.[compararPor];
      if (!valor) continue;
      if (!grupos.has(valor)) grupos.set(valor, []);
      grupos.get(valor)!.push(r);
    }
    return [...grupos.entries()].map(([valor, rs]) => {
      const tagCounts = new Map<string, number>();
      for (const r of rs) {
        for (const t of r.tags) tagCounts.set(t.nombre, (tagCounts.get(t.nombre) ?? 0) + 1);
      }
      const topTag = [...tagCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      return {
        valor,
        totalRespuestas: rs.length,
        participantesUnicos: new Set(rs.map(r => r.participanteId)).size,
        topTag,
      };
    }).sort((a, b) => b.totalRespuestas - a.totalRespuestas);
  }, [compararPor, respuestasFiltradas, perfilPorParticipante]);

  const dimensionesComparables = DIMENSIONES.filter(d => valoresPorDimension[d.key].length >= 2);

  // Igual que «Armar con IA»: el endpoint va reportando pasos; si lo detienen no es error y no se avisa nada.
  const analizarEstudio = async () => {
    if (!estudioId) return;
    setErrorAnalisis(null);
    try {
      const l = analizarPreworkEstudio({ estudioId });
      actual.current = l;
      const res = (await llamada.correr(l)) as AnalisisEstudio;
      if (!res || typeof res.resumenGeneral !== 'string') throw new Error('La IA no devolvió el análisis. Vuelve a intentarlo.');
      setAnalisis(res);
    } catch (e) {
      if ((e as { code?: string }).code !== 'DETENIDO') setErrorAnalisis((e as Error).message || 'No se pudo analizar el estudio.');
    } finally {
      actual.current = null;
    }
  };

  return (
    <div className="space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={misionId} onValueChange={setMisionId}>
            <SelectTrigger className="w-44"><SelectValue placeholder="Misión" /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todas las misiones</SelectItem>
              {misiones.map(m => <SelectItem key={m.id} value={m.id}>{m.titulo}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={estado} onValueChange={setEstado}>
            <SelectTrigger className="w-36"><SelectValue placeholder="Estado" /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todos los estados</SelectItem>
              <SelectItem value="pendiente">Pendiente</SelectItem>
              <SelectItem value="entregada">Entregada</SelectItem>
              <SelectItem value="revisada">Revisada</SelectItem>
            </SelectContent>
          </Select>
          <Select value={tagId} onValueChange={setTagId}>
            <SelectTrigger className="w-36"><SelectValue placeholder="Tag" /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todos los tags</SelectItem>
              {tags.map(t => <SelectItem key={t.id} value={t.id}>{t.nombre}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {llamada.corriendo ? (
          <Button size="sm" variant="outline" onClick={() => actual.current?.cancelar()}>
            <Square className="mr-1.5 h-3.5 w-3.5" />Detener
          </Button>
        ) : (
          <Button size="sm" variant="outline" onClick={analizarEstudio} disabled={!estudioId}>
            <Sparkles className="mr-1.5 h-4 w-4 text-[#F4C025]" />Analizar el estudio con IA
          </Button>
        )}
      </div>

      {llamada.corriendo && <Progreso pasos={llamada.pasos} segundos={llamada.segundos} />}
      {errorAnalisis && !llamada.corriendo && (
        <p className="rounded-md border border-[#C0392B]/30 bg-[#C0392B]/5 px-3 py-2 text-sm text-[#C0392B]">{errorAnalisis}</p>
      )}
      {analisis && <AnalisisDelEstudio analisis={analisis} />}

      {DIMENSIONES.some(d => valoresPorDimension[d.key].length > 0) && (
        <div className="space-y-2 rounded-md border p-3">
          <p className="text-xs font-medium text-muted-foreground">Segmentar por perfil (de Reclutamiento)</p>
          {DIMENSIONES.filter(d => valoresPorDimension[d.key].length > 0).map(d => (
            <div key={d.key} className="flex flex-wrap items-center gap-1.5">
              <span className="w-14 text-xs text-muted-foreground">{d.label}</span>
              {valoresPorDimension[d.key].map(valor => {
                const color = colorForValor(d.key, valor);
                const active = filtroPerfil[d.key].has(valor);
                return (
                  <button
                    type="button"
                    key={valor}
                    onClick={() => toggleFiltroPerfil(d.key, valor)}
                    className="rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors"
                    style={active ? { background: color, borderColor: color, color: '#fff' } : { borderColor: color, color }}
                  >
                    {valor}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}

      {dimensionesComparables.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <p className="text-xs font-medium text-muted-foreground">Comparar por:</p>
            <Select value={compararPor} onValueChange={(v) => setCompararPor(v as Dimension | typeof SIN_COMPARAR)}>
              <SelectTrigger className="h-7 w-36 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={SIN_COMPARAR}>Sin comparar</SelectItem>
                {dimensionesComparables.map(d => <SelectItem key={d.key} value={d.key}>{d.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {comparacion && (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {comparacion.map(c => (
                <div key={c.valor} className="rounded-md border p-3">
                  <p className="text-sm font-semibold" style={{ color: colorForValor(compararPor as Dimension, c.valor) }}>{c.valor}</p>
                  <p className="text-xs text-muted-foreground">{c.totalRespuestas} entrega(s) · {c.participantesUnicos} persona(s)</p>
                  {c.topTag && <p className="text-xs text-muted-foreground">Tag más frecuente: {c.topTag}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1 rounded-md border p-0.5">
          {VISTAS.map((v) => (
            <button
              type="button" key={v.id} onClick={() => setVista(v.id)}
              className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${vista === v.id ? 'bg-[#0F3D4D] text-white' : 'text-muted-foreground hover:bg-muted'}`}
            >
              {v.label}
            </button>
          ))}
        </div>
        <Button size="sm" variant="ghost" className="text-xs" onClick={() => load()} disabled={loading}>Recargar</Button>
      </div>

      {loading && <p className="text-sm text-muted-foreground">Cargando…</p>}
      {!loading && respuestasFiltradas.length === 0 && <p className="text-sm text-muted-foreground">No hay entregas con estos filtros.</p>}

      {!grupos && respuestasFiltradas.length > 0 && (
        <div className="divide-y rounded-md border">
          {respuestasFiltradas.map(r => <FilaEntrega key={r.id} r={r} mostrarMision mostrarPersona onAbrir={() => setSelected(r)} />)}
        </div>
      )}

      {grupos && grupos.map((g) => (
        <section key={g.titulo + g.detalle} className="space-y-1.5">
          <div className="flex items-baseline gap-2">
            <h4 className="text-sm font-bold text-[#0F3D4D]">{g.titulo}</h4>
            {g.detalle && <span className="text-xs text-muted-foreground">{g.detalle}</span>}
            <span className="text-xs text-muted-foreground">· {g.items.length} entrega{g.items.length === 1 ? '' : 's'}</span>
          </div>
          <div className="divide-y rounded-md border">
            {g.items.map(r => <FilaEntrega key={r.id} r={r} mostrarMision={vista !== 'mision'} mostrarPersona={vista !== 'persona'} onAbrir={() => setSelected(r)} />)}
          </div>
        </section>
      ))}

      <RespuestaDetailDialog
        respuesta={selected}
        open={!!selected}
        onClose={() => setSelected(null)}
        estudioId={estudioId ?? ''}
        onUpdated={() => { if (selected) load(selected.id); }}
      />
    </div>
  );
}
