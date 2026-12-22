import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { toast } from 'sonner';
import {
  getPreworkRespuestas, getPreworkMisiones, getPreworkParticipacionStatus, getPreworkPerfilesEstudio, updatePreworkAsignacion, transcribirPreworkRespuesta,
} from 'zite-endpoints-sdk';
import { AlignLeft, Camera, ChevronLeft, ChevronRight, ExternalLink, LayoutGrid, MessageSquareText, Mic, RefreshCw, Search, Star, Video, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useRealtimePreworkModerador } from '@/hooks/useRealtimePrework';
import {
  DIMENSIONES, agruparPorPregunta, buscarEnMaterial, camposDeEntrega, camposDeFoto, camposDeGrabacion, camposDeTexto, entregasConDia, filtrarMaterial,
  fotosDeEntregas, grabacionesDeEntregas, opcionesDePerfil, textosDeEntregas, textoDeDuracion, textoDeHace,
  type Entrega, type FiltroMaterial, type FotoMaterial, type GrabacionMaterial, type GrupoPregunta, type MisionPanel, type ParticipanteSeguimiento, type Perfil,
} from '@/lib/prework/panel';
import { RespuestaDetailDialog } from '../RespuestaDetailDialog';
import { Exportar } from './Exportar';
import { FilaEntrega } from './FilaEntrega';
import { FAMILIA } from './colores';
import { NEUTRAL } from '@/lib/toolColors';

type Vista = 'fotos' | 'grabaciones' | 'textos' | 'todo';
const ICONO_VISTA: Record<Vista, LucideIcon> = { fotos: Camera, grabaciones: Mic, textos: AlignLeft, todo: LayoutGrid };
const VISTAS: { id: Vista; label: string }[] = [
  { id: 'fotos', label: 'Fotos' }, { id: 'grabaciones', label: 'Voz y video' }, { id: 'textos', label: 'Texto' }, { id: 'todo', label: 'Todo' },
];
const ALL = '__all__';
// Las ligas firmadas de fotos y grabaciones duran 10 minutos: se vuelven a pedir antes de que venzan mientras la pestaña está abierta.
const CADA_CUANTO_RECARGAR_MS = 9 * 60_000;

const ORO = '#F4C025';

/** Una imagen con liga firmada: si la liga ya venció (o no vino), ofrece recargar en vez de dejar un cuadro roto. */
function Imagen({ url, alt, className, onRecargar }: { url?: string; alt: string; className: string; onRecargar: () => void }) {
  const [vencida, setVencida] = useState(false);
  // Al recargar llega una liga nueva: se vuelve a intentar.
  useEffect(() => { setVencida(false); }, [url]);
  if (!url || vencida) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-muted/40 p-2 text-center text-[11px] text-muted-foreground">
        {vencida ? 'La liga venció' : 'Sin liga'}
        <Button type="button" variant="outline" size="sm" className="h-6 px-2 text-[11px]" onClick={(ev) => { ev.stopPropagation(); onRecargar(); }}>
          <RefreshCw className="mr-1 h-3 w-3" />Recargar
        </Button>
      </div>
    );
  }
  return <img src={url} alt={alt} onError={() => setVencida(true)} className={className} />;
}

/** La estrella de «inspirador» (a quién llevarse a la sesión), rellena cuando la persona ya la tiene. */
function Estrella({ activa, className = 'h-4 w-4' }: { activa: boolean; className?: string }) {
  return <Star className={`${className} ${activa ? 'fill-[#F4C025] text-[#F4C025]' : 'text-muted-foreground'}`} />;
}

function TarjetaFoto({ f, inspirador, onAbrir, onRecargar }: { f: FotoMaterial; inspirador: boolean; onAbrir: () => void; onRecargar: () => void }) {
  return (
    <div className="space-y-1">
      <button type="button" onClick={onAbrir} className="relative block aspect-square w-full overflow-hidden rounded-lg border bg-muted" title="Ver en grande">
        <Imagen url={f.url} alt={f.linea ?? f.pasoTitulo} className="h-full w-full object-cover" onRecargar={onRecargar} />
        {inspirador && <Star className="absolute right-1.5 top-1.5 h-4 w-4 fill-[#F4C025] text-[#F4C025] drop-shadow" />}
        {f.oscura && <span className="absolute left-1.5 top-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-medium text-white">Muy oscura</span>}
        <span className="absolute inset-x-0 bottom-0 truncate bg-black/55 px-2 py-1 text-left text-[11px] text-white">{f.participanteNombre} · Día {f.dia}</span>
      </button>
      {f.linea && <p className="line-clamp-2 text-xs italic text-muted-foreground">«{f.linea}»</p>}
    </div>
  );
}

/**
 * La sección «Material» del panel del equipo: todo lo que ha llegado, por tipo. Fotos en galería (clic → en grande, con la
 * línea que escribió la persona y la estrella), notas de voz y video con su transcripción, lo escrito y elegido agrupado por
 * pregunta, y la lista de cada entrega completa. Los mismos filtros (misión, persona, día, perfil de Reclutamiento, solo
 * inspiradores) y la búsqueda de una palabra sirven para las cuatro vistas; «Bajar» saca lo que se ve (zip, PowerPoint, Excel)
 * o las fichas de todos.
 */
export function MaterialTab({ estudioId, estudioNombre }: { estudioId: string; estudioNombre?: string }) {
  const [entregas, setEntregas] = useState<Entrega[]>([]);
  const [misiones, setMisiones] = useState<MisionPanel[]>([]);
  const [personas, setPersonas] = useState<ParticipanteSeguimiento[]>([]);
  const [perfiles, setPerfiles] = useState<Perfil[]>([]);
  const [inspiradores, setInspiradores] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [vista, setVista] = useState<Vista>('fotos');
  const [filtro, setFiltro] = useState<FiltroMaterial>({});
  const [busqueda, setBusqueda] = useState('');
  // Lo abierto se guarda por clave/id, no por objeto: al recargar (ligas nuevas, transcripción) se vuelve a buscar en la lista fresca.
  const [fotoAbierta, setFotoAbierta] = useState<string | null>(null);
  const [detalleId, setDetalleId] = useState<string | null>(null);
  const [transcribiendo, setTranscribiendo] = useState<string | null>(null);

  const cargar = useCallback(async (silencioso = false) => {
    if (!estudioId) return;
    if (!silencioso) setLoading(true);
    try {
      const [r, m, p, pf] = await Promise.all([
        getPreworkRespuestas({ estudioId }),
        getPreworkMisiones({ estudioId }),
        getPreworkParticipacionStatus({ estudioId }),
        // El perfil sale de Reclutamiento y puede no existir: sin él solo falta el filtro «Perfil».
        getPreworkPerfilesEstudio({ estudioId }).catch(() => ({ perfiles: [] })),
      ]);
      const gente: ParticipanteSeguimiento[] = p.participantes ?? [];
      setEntregas(r.respuestas ?? []);
      setMisiones(m.misiones ?? []);
      setPersonas(gente);
      setPerfiles(pf.perfiles ?? []);
      setInspiradores(new Set(gente.filter((x) => x.inspirador).map((x) => x.participanteId)));
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo cargar el material');
    } finally {
      setLoading(false);
    }
  }, [estudioId]);
  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => {
    const t = setInterval(() => cargar(true), CADA_CUANTO_RECARGAR_MS);
    return () => clearInterval(t);
  }, [cargar]);
  useRealtimePreworkModerador({ estudioId, onRespuestaNueva: () => cargar(true) });

  const diaDe = useCallback((misionId: string) => misiones.find((m) => m.id === misionId)?.dia, [misiones]);
  const perfilPorId = useMemo(() => new Map(perfiles.map((p) => [p.participanteId, p])), [perfiles]);
  const perfilDe = useCallback((id: string) => perfilPorId.get(id), [perfilPorId]);

  // Primero los filtros (misión, persona, día, perfil, estrella), luego la palabra buscada, en las cuatro vistas.
  const fotos = useMemo(() => buscarEnMaterial(filtrarMaterial(fotosDeEntregas(entregas, diaDe), filtro, perfilDe, inspiradores), busqueda, camposDeFoto), [entregas, diaDe, filtro, perfilDe, inspiradores, busqueda]);
  const grabaciones = useMemo(
    () => buscarEnMaterial(filtrarMaterial(grabacionesDeEntregas(entregas, diaDe), filtro, perfilDe, inspiradores), busqueda, camposDeGrabacion),
    [entregas, diaDe, filtro, perfilDe, inspiradores, busqueda],
  );
  const textos = useMemo(() => buscarEnMaterial(filtrarMaterial(textosDeEntregas(entregas, diaDe), filtro, perfilDe, inspiradores), busqueda, camposDeTexto), [entregas, diaDe, filtro, perfilDe, inspiradores, busqueda]);
  const todo = useMemo(() => buscarEnMaterial(filtrarMaterial(entregasConDia(entregas, diaDe), filtro, perfilDe, inspiradores), busqueda, camposDeEntrega), [entregas, diaDe, filtro, perfilDe, inspiradores, busqueda]);
  const conteo: Record<Vista, number> = { fotos: fotos.length, grabaciones: grabaciones.length, textos: textos.length, todo: todo.length };

  // Las opciones de los filtros salen de lo que hay: misiones por día y orden, personas en alfabético, los días con entregas.
  const misionesOrdenadas = useMemo(() => [...misiones].sort((a, b) => a.dia - b.dia || a.orden - b.orden), [misiones]);
  const porPregunta = useMemo(() => agruparPorPregunta(textos, misionesOrdenadas.map((m) => m.id)), [textos, misionesOrdenadas]);
  const personasOrdenadas = useMemo(() => [...personas].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')), [personas]);
  const dias = useMemo(() => [...new Set(entregas.map((e) => diaDe(e.misionId) ?? 1))].sort((a, b) => a - b), [entregas, diaDe]);
  const opcionesPerfil = useMemo(() => opcionesDePerfil(perfiles), [perfiles]);
  const hayFiltro = !!(filtro.misionId || filtro.participanteId || filtro.dia !== undefined || filtro.perfil || filtro.soloInspiradores || busqueda);
  const quitarFiltros = () => { setFiltro({}); setBusqueda(''); };

  // El lightbox recorre la lista filtrada; si la foto abierta deja de estar (cambió un filtro), se cierra.
  const indiceAbierto = fotoAbierta ? fotos.findIndex((f) => f.clave === fotoAbierta) : -1;
  const foto = indiceAbierto >= 0 ? fotos[indiceAbierto] : null;
  useEffect(() => { if (fotoAbierta && indiceAbierto === -1) setFotoAbierta(null); }, [fotoAbierta, indiceAbierto]);
  const irA = (delta: -1 | 1) => {
    const i = indiceAbierto + delta;
    if (i >= 0 && i < fotos.length) setFotoAbierta(fotos[i].clave);
  };
  const teclas = (ev: KeyboardEvent<HTMLDivElement>) => {
    if (ev.key === 'ArrowLeft') { ev.preventDefault(); irA(-1); }
    if (ev.key === 'ArrowRight') { ev.preventDefault(); irA(1); }
  };

  const detalle = detalleId ? entregas.find((e) => e.id === detalleId) ?? null : null;

  const toggleInspirador = async (participanteId: string, nombre: string) => {
    const tenia = inspiradores.has(participanteId);
    try {
      await updatePreworkAsignacion({ estudioId, participanteId, inspirador: !tenia });
      setInspiradores((prev) => { const n = new Set(prev); if (tenia) n.delete(participanteId); else n.add(participanteId); return n; });
      toast.success(tenia ? `${nombre} ya no lleva estrella` : `${nombre}: para llevar a la sesión`);
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo guardar la estrella');
    }
  };

  const transcribir = async (entregaId: string) => {
    setTranscribiendo(entregaId);
    try {
      const r = await transcribirPreworkRespuesta({ respuestaId: entregaId });
      // sinVoz: grabaciones en las que no se escuchó nada (no hay transcripción ni la va a haber).
      const transcritos = Number(r.transcritos ?? 0);
      const sinVoz = Number(r.sinVoz ?? 0);
      if (transcritos > 0 && sinVoz > 0) toast.success(`Transcripción lista; ${sinVoz === 1 ? 'una grabación no tenía voz' : `${sinVoz} grabaciones no tenían voz`}`);
      else if (sinVoz > 0) toast.info('La grabación no tiene voz: no hay nada que transcribir');
      else if (transcritos > 0) toast.success('Transcripción lista');
      else toast.info('No había nada nuevo que transcribir');
      cargar(true);
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo transcribir');
    } finally {
      setTranscribiendo(null);
    }
  };

  const recargar = () => cargar(true);
  const listaVacia = conteo[vista] === 0;
  // Lo que se baja con los filtros puestos: las entregas de la lista «Todo» (misión, persona, día, perfil, estrella y palabra).
  // Las fichas son de todas las personas invitadas, hayan entregado o no.
  const datosExcel = () => ({ estudio: estudioNombre ?? 'Prework', entregas: todo, misiones, personas, perfiles });

  return (
    <div className="space-y-4 p-4">
      <p className="text-xs text-muted-foreground">Todo lo que ha llegado: fotos, notas de voz y video, lo escrito por pregunta y cada entrega completa.</p>

      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-md border p-0.5">
            {/* Cada vista con el color de su familia de material, el mismo de las pastillas del Plan: fotos azul, voz y video
                dorado, texto teal; «Todo» neutro. */}
            {VISTAS.map((v) => {
              const f = v.id === 'todo' ? null : FAMILIA[v.id];
              const elegida = vista === v.id;
              const Icono = ICONO_VISTA[v.id];
              return (
                <button
                  type="button" key={v.id} onClick={() => setVista(v.id)}
                  aria-pressed={elegida}
                  className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs transition-colors ${elegida ? 'font-semibold' : 'font-medium text-muted-foreground hover:bg-muted'}`}
                  style={elegida ? { backgroundColor: f?.color ?? NEUTRAL, color: f?.sobreColor ?? '#fff' } : undefined}
                >
                  <Icono className="h-3.5 w-3.5" style={!elegida && f ? { color: f.tinta } : undefined} aria-hidden />
                  {v.label} · {conteo[v.id]}
                </button>
              );
            })}
          </div>
          {hayFiltro && (
            <Button type="button" variant="link" size="sm" className="h-auto px-0 text-xs" onClick={quitarFiltros}>Quitar filtros</Button>
          )}
        </div>
        {!loading && entregas.length > 0 && (
          <Exportar
            estudioId={estudioId} estudioNombre={estudioNombre ?? 'Prework'} entregasVisibles={todo} datosExcel={datosExcel} hayFiltro={hayFiltro}
            conteo={{ fotos: fotos.length, grabaciones: grabaciones.length, textos: textos.length, personas: personas.length }}
          />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Select value={filtro.misionId ?? ALL} onValueChange={(v) => setFiltro((f) => ({ ...f, misionId: v === ALL ? undefined : v }))}>
          <SelectTrigger className="h-8 w-56 text-xs"><SelectValue placeholder="Misión" /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Todas las misiones</SelectItem>
            {misionesOrdenadas.map((m) => (
              <SelectItem key={m.id} value={m.id}>Día {m.dia} · {m.titulo}{m.estado === 'archivada' ? ' (archivada)' : ''}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={filtro.participanteId ?? ALL} onValueChange={(v) => setFiltro((f) => ({ ...f, participanteId: v === ALL ? undefined : v }))}>
          <SelectTrigger className="h-8 w-44 text-xs"><SelectValue placeholder="Persona" /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Todas las personas</SelectItem>
            {personasOrdenadas.map((p) => <SelectItem key={p.participanteId} value={p.participanteId}>{p.nombre}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filtro.dia === undefined ? ALL : String(filtro.dia)} onValueChange={(v) => setFiltro((f) => ({ ...f, dia: v === ALL ? undefined : Number(v) }))}>
          <SelectTrigger className="h-8 w-32 text-xs"><SelectValue placeholder="Día" /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Todos los días</SelectItem>
            {dias.map((d) => <SelectItem key={d} value={String(d)}>Día {d}</SelectItem>)}
          </SelectContent>
        </Select>
        {opcionesPerfil.length > 0 && (
          <Select value={filtro.perfil ?? ALL} onValueChange={(v) => setFiltro((f) => ({ ...f, perfil: v === ALL ? undefined : v }))}>
            <SelectTrigger className="h-8 w-44 text-xs"><SelectValue placeholder="Perfil" /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todo perfil</SelectItem>
              {DIMENSIONES.filter((d) => opcionesPerfil.some((o) => o.dimension === d.key)).map((d) => (
                <SelectGroup key={d.key}>
                  <SelectLabel>{d.label}</SelectLabel>
                  {opcionesPerfil.filter((o) => o.dimension === d.key).map((o) => <SelectItem key={o.clave} value={o.clave}>{o.valor}</SelectItem>)}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        )}
        <Button
          type="button" size="sm" variant="outline"
          className={`h-8 text-xs ${filtro.soloInspiradores ? 'border-[#F4C025] bg-[#F4C025] text-[#0A303D] hover:bg-[#F4C025]/90 hover:text-[#0A303D]' : ''}`}
          onClick={() => setFiltro((f) => ({ ...f, soloInspiradores: f.soloInspiradores ? undefined : true }))}
        >
          <Star className={`mr-1.5 h-3.5 w-3.5 ${filtro.soloInspiradores ? 'fill-[#0A303D]' : ''}`} />Solo inspiradores
        </Button>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            value={busqueda}
            onChange={(ev) => setBusqueda(ev.target.value)}
            placeholder="Buscar una palabra en todo…"
            title="Busca en las transcripciones, lo escrito, las líneas de las fotos, los nombres y las misiones; sin acentos ni mayúsculas"
            className="h-8 w-52 rounded-md border bg-transparent pl-7 pr-2 text-xs outline-none focus:border-primary"
          />
        </div>
      </div>

      {loading && <p className="text-sm text-muted-foreground">Cargando…</p>}
      {!loading && entregas.length === 0 && <p className="text-sm text-muted-foreground">Todavía no hay entregas.</p>}
      {!loading && entregas.length > 0 && listaVacia && <p className="text-sm text-muted-foreground">Nada con estos filtros.</p>}

      {!loading && vista === 'fotos' && fotos.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {fotos.map((f) => (
            <TarjetaFoto key={f.clave} f={f} inspirador={inspiradores.has(f.participanteId)} onAbrir={() => setFotoAbierta(f.clave)} onRecargar={recargar} />
          ))}
        </div>
      )}

      {!loading && vista === 'grabaciones' && grabaciones.length > 0 && (
        <div className="divide-y rounded-md border">
          {grabaciones.map((g) => (
            <RenglonGrabacion
              key={g.clave} g={g} inspirador={inspiradores.has(g.participanteId)}
              transcribiendo={transcribiendo === g.entregaId}
              onAbrir={() => setDetalleId(g.entregaId)} onTranscribir={() => transcribir(g.entregaId)} onRecargar={recargar}
            />
          ))}
        </div>
      )}

      {!loading && vista === 'textos' && porPregunta.length > 0 && (
        <div className="space-y-4">
          {porPregunta.map((g) => <GrupoTexto key={g.clave} g={g} inspiradores={inspiradores} onAbrir={setDetalleId} />)}
        </div>
      )}

      {!loading && vista === 'todo' && todo.length > 0 && (
        <div className="divide-y rounded-md border">
          {todo.map((e) => <FilaEntrega key={e.id} r={e} onAbrir={() => setDetalleId(e.id)} />)}
        </div>
      )}

      {/* El lightbox se esconde mientras está abierta la entrega completa, para no apilar dos ventanas. */}
      <Dialog open={!!foto && !detalle} onOpenChange={(v) => { if (!v) setFotoAbierta(null); }}>
        <DialogContent className="max-w-4xl" onKeyDown={teclas}>
          {foto && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  {foto.participanteNombre}
                  {inspiradores.has(foto.participanteId) && <Estrella activa />}
                </DialogTitle>
              </DialogHeader>
              <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_16rem]">
                <div className="relative overflow-hidden rounded-lg bg-black">
                  <div className="flex max-h-[70vh] min-h-[16rem] w-full items-center justify-center">
                    <Imagen url={foto.url} alt={foto.linea ?? foto.pasoTitulo} className="max-h-[70vh] w-full object-contain" onRecargar={recargar} />
                  </div>
                  {foto.oscura && <span className="absolute left-2 top-2 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-medium text-white">Muy oscura</span>}
                  {indiceAbierto > 0 && (
                    <button type="button" aria-label="Foto anterior" onClick={() => irA(-1)} className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/50 p-1.5 text-white hover:bg-black/70">
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                  )}
                  {indiceAbierto < fotos.length - 1 && (
                    <button type="button" aria-label="Foto siguiente" onClick={() => irA(1)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/50 p-1.5 text-white hover:bg-black/70">
                      <ChevronRight className="h-5 w-5" />
                    </button>
                  )}
                  <span className="absolute bottom-2 right-2 rounded bg-black/50 px-1.5 py-0.5 text-[10px] text-white">{indiceAbierto + 1} de {fotos.length}</span>
                </div>
                <div className="space-y-3 text-sm">
                  <div className="space-y-0.5">
                    <p className="text-xs text-muted-foreground">Día {foto.dia} · {foto.misionTitulo}</p>
                    <p className="text-xs text-muted-foreground">{foto.pasoTitulo} (foto {foto.indice} de {foto.total})</p>
                    {foto.entregadaAt && <p className="text-xs text-muted-foreground">Entregó {textoDeHace(foto.entregadaAt)}</p>}
                  </div>
                  {foto.linea ? <p className="italic leading-relaxed">«{foto.linea}»</p> : <p className="text-xs italic text-muted-foreground">Sin línea de texto</p>}
                  <div className="flex flex-col items-start gap-1.5 border-t pt-3">
                    <Button
                      type="button" size="sm" variant="outline" className="h-8 text-xs"
                      onClick={() => toggleInspirador(foto.participanteId, foto.participanteNombre)}
                    >
                      <Estrella activa={inspiradores.has(foto.participanteId)} className="mr-1.5 h-3.5 w-3.5" />
                      {inspiradores.has(foto.participanteId) ? 'Inspirador' : 'Llevar a la sesión'}
                    </Button>
                    <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={() => setDetalleId(foto.entregaId)}>Ver la entrega completa</Button>
                    {foto.url && (
                      <a href={foto.url} target="_blank" rel="noreferrer" className="inline-flex items-center text-xs text-[#0F3D4D] underline-offset-2 hover:underline">
                        <ExternalLink className="mr-1 h-3.5 w-3.5" />Abrir en grande
                      </a>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <RespuestaDetailDialog
        respuesta={detalle}
        open={!!detalle}
        onClose={() => setDetalleId(null)}
        estudioId={estudioId}
        onUpdated={recargar}
      />
    </div>
  );
}

/** Una nota de voz o un video: quién y cuándo, el reproductor y la transcripción (o por qué no la hay). */
function RenglonGrabacion({ g, inspirador, transcribiendo, onAbrir, onTranscribir, onRecargar }: {
  g: GrabacionMaterial;
  inspirador: boolean;
  transcribiendo: boolean;
  onAbrir: () => void;
  onTranscribir: () => void;
  onRecargar: () => void;
}) {
  const Icono = g.tipo === 'audio' ? Mic : Video;
  const duracion = textoDeDuracion(g.segundos);
  return (
    <div className="space-y-2 px-3 py-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
        <Icono className="h-4 w-4 text-[#0F3D4D]" />
        <button type="button" className="font-medium underline-offset-2 hover:underline" onClick={onAbrir}>{g.participanteNombre}</button>
        {inspirador && <Star className="h-3.5 w-3.5" style={{ fill: ORO, color: ORO }} />}
        <span className="text-xs text-muted-foreground">· Día {g.dia} · {g.misionTitulo}{duracion ? ` · ${duracion}` : ''}</span>
      </div>
      {g.url ? (
        g.tipo === 'audio'
          ? <audio controls src={g.url} className="h-9 w-full max-w-md" />
          : <video controls src={g.url} className="max-h-56 rounded-md border bg-black" />
      ) : (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          Sin liga para reproducir
          <Button type="button" variant="outline" size="sm" className="h-6 px-2 text-[11px]" onClick={onRecargar}><RefreshCw className="mr-1 h-3 w-3" />Recargar</Button>
        </div>
      )}
      {g.transcripcion
        ? <p className="whitespace-pre-wrap rounded-md border bg-muted/30 p-2 text-sm">«{g.transcripcion}»</p>
        : g.sinVoz
          ? <p className="text-xs text-amber-700">Sin sonido: no se escuchó nada</p>
          : (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              Sin transcribir
              <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-[11px]" disabled={transcribiendo} onClick={onTranscribir}>
                {transcribiendo ? 'Transcribiendo…' : 'Transcribir'}
              </Button>
            </div>
          )}
      <p className="text-[11px] text-muted-foreground">{g.pasoTitulo} · {textoDeHace(g.entregadaAt)}</p>
    </div>
  );
}

const NOMBRE_TIPO_TEXTO: Record<GrupoPregunta['tipo'], string> = { texto: 'Escribieron', escala: 'Calificaron', opciones: 'Eligieron', ordenar: 'Ordenaron', linea: 'Con sus fotos' };

/** Una pregunta (misión → paso) con lo que contestó cada persona, para leer las respuestas una junto a otra. */
function GrupoTexto({ g, inspiradores, onAbrir }: { g: GrupoPregunta; inspiradores: Set<string>; onAbrir: (entregaId: string) => void }) {
  return (
    <section className="rounded-md border">
      <header className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 border-b bg-muted/30 px-3 py-2">
        <MessageSquareText className="h-4 w-4 self-center text-[#0F3D4D]" />
        <span className="text-sm font-medium">{g.pasoTitulo}</span>
        <span className="text-xs text-muted-foreground">· Día {g.dia} · {g.misionTitulo} · {NOMBRE_TIPO_TEXTO[g.tipo]} · {g.textos.length}</span>
      </header>
      <div className="divide-y">
        {g.textos.map((t) => (
          <div key={t.clave} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-3 py-2 text-sm">
            <button type="button" className="font-medium underline-offset-2 hover:underline" onClick={() => onAbrir(t.entregaId)}>{t.participanteNombre}</button>
            {inspiradores.has(t.participanteId) && <Star className="h-3.5 w-3.5 self-center" style={{ fill: ORO, color: ORO }} />}
            <span className={`min-w-0 flex-1 whitespace-pre-wrap ${g.tipo === 'texto' || g.tipo === 'linea' ? 'italic' : ''}`}>{g.tipo === 'texto' || g.tipo === 'linea' ? `«${t.texto}»` : t.texto}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
