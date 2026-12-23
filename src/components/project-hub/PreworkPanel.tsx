import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { getPreworkEstudios, createPreworkEstudio, updatePreworkEstudio } from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ArrowLeft, CalendarDays, Images, Languages, ListChecks, Plus, Smartphone, Sparkles, Users, type LucideIcon } from 'lucide-react';
import { IDIOMAS, NOMBRE_IDIOMA, type Idioma } from '@/lib/prework/idioma';
import { ordenarEstudios, type ResumenDeEstudio } from '@/lib/prework/panel';
import { NEUTRAL, TEAL } from '@/lib/toolColors';
import { EstudioCard, IconoDeEstudio, PildoraDeEstudio } from './prework/EstudioCard';
import { COLOR_SITUACION, FONDO_ACTIVO, FONDO_INACTIVO, TINTA_ACTIVO, TINTA_INACTIVO } from './prework/colores';
import { PreworkParticipantesTab } from './PreworkParticipantesTab';
import { PreworkMisionesTab } from './PreworkMisionesTab';
import { SeguimientoTab } from './prework/SeguimientoTab';
import { MaterialTab } from './prework/MaterialTab';
import { AnalisisTab } from './prework/AnalisisTab';

type InnerTab = 'plan' | 'personas' | 'seguimiento' | 'material' | 'analisis';
const SECCIONES_VALIDAS: InnerTab[] = ['plan', 'personas', 'seguimiento', 'material', 'analisis'];

// Cinco secciones en el orden en que se usa un prework: primero se arma el plan (las misiones por día), luego se invita a la
// gente, durante el estudio se sigue quién va al día (Seguimiento), se mira lo que llega (Material: fotos, voz y video, cada
// entrega) y al final se pide el análisis con IA. Cada una tiene un solo trabajo; antes «Entregas» mezclaba todo.
const INNER_TABS: { id: InnerTab; label: string; titulo: string; icono: LucideIcon }[] = [
  { id: 'plan', label: 'Plan', titulo: 'Las misiones por día', icono: CalendarDays },
  { id: 'personas', label: 'Personas', titulo: 'Invitar y la liga de entrada', icono: Users },
  { id: 'seguimiento', label: 'Seguimiento', titulo: 'Quién va al día, persona por día', icono: ListChecks },
  { id: 'material', label: 'Material', titulo: 'Fotos, voz y video, y cada entrega', icono: Images },
  { id: 'analisis', label: 'Análisis', titulo: 'Resumen del estudio con IA', icono: Sparkles },
];

const AYUDA_ACTIVO = 'Activo: la gente lo ve en sharpli.mx y le llegan los recordatorios. Inactivo: no lo ve y no le llega nada.';

/**
 * Contenedor de Prework dentro de Tools. Un proyecto puede tener varios "Prework" (estudios), cada uno con su propio nombre,
 * participantes y misiones, independientes entre sí (p. ej. "Oleada 1" y "Oleada 2" del mismo proyecto). La entrada muestra
 * cada estudio en una tarjeta (21-dic-2026: «me aparecen en lista y es confuso»): si está activo, el idioma, el plan, la gente,
 * cómo va y la última entrega. Al elegir uno se entra a sus cinco secciones: Plan, Personas, Seguimiento, Material y Análisis.
 */
export function PreworkPanel({ proyectoId, inicial }: {
  proyectoId?: string;
  /** Abrir directo un prework y una de sus secciones (por ejemplo, desde la columna «Prework» de Reclutamiento). Se aplica una vez. */
  inicial?: { estudioId?: string | null; seccion?: string | null };
}) {
  const [estudios, setEstudios] = useState<ResumenDeEstudio[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [innerTab, setInnerTab] = useState<InnerTab>('plan');
  const inicialAplicado = useRef(false);
  const [nuevaAbierta, setNuevaAbierta] = useState(false);
  const [nuevoNombre, setNuevoNombre] = useState('');
  const [nuevoIdioma, setNuevoIdioma] = useState<Idioma>('es');
  const [creando, setCreando] = useState(false);

  const load = async () => {
    if (!proyectoId) {
      setLoading(false);
      return;
    }
    try {
      const res = await getPreworkEstudios({ proyectoId });
      const lista: ResumenDeEstudio[] = (res.estudios ?? []).map((e: ResumenDeEstudio) => ({ ...e, idioma: e.idioma ?? 'es' }));
      setEstudios(lista);
      setError(null);
      if (!inicialAplicado.current && inicial?.estudioId) {
        inicialAplicado.current = true;
        if (lista.some((e) => e.id === inicial.estudioId)) {
          const seccion = SECCIONES_VALIDAS.find((t) => t === inicial.seccion) ?? 'plan';
          setInnerTab(seccion);
          setSelectedId(inicial.estudioId);
        }
      }
    } catch (err) {
      setError((err as Error).message || 'No se pudo cargar el Prework de este proyecto');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    setLoading(true);
    setSelectedId(null);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proyectoId]);

  const ordenados = useMemo(() => ordenarEstudios(estudios), [estudios]);
  const selected = selectedId ? estudios.find((e) => e.id === selectedId) ?? null : null;
  const vacio = !loading && !error && estudios.length === 0;

  const abrir = (id: string) => {
    setInnerTab('plan');
    setSelectedId(id);
  };
  // Los números de las pestañas y de las tarjetas se refrescan al cambiar de sección y al volver a la entrada, para que lo que se
  // hizo adentro (publicar una misión, invitar a alguien) se vea sin recargar.
  const irA = (tab: InnerTab) => {
    setInnerTab(tab);
    void load();
  };
  const volver = () => {
    setSelectedId(null);
    void load();
  };

  const crear = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!proyectoId || !nuevoNombre.trim() || creando) return;
    setCreando(true);
    try {
      const r = await createPreworkEstudio({ proyectoId, nombre: nuevoNombre.trim(), idioma: nuevoIdioma });
      setNuevaAbierta(false);
      setNuevoNombre('');
      setNuevoIdioma('es');
      await load();
      abrir(r.id);
      toast.success('Prework creado. Empieza por armar su plan.');
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo crear el prework');
    } finally {
      setCreando(false);
    }
  };

  // El idioma se puede cambiar después (por ejemplo, un estudio creado en español que resulta ser para Brasil); lo que ya
  // está escrito en las misiones no se traduce solo: cambia lo que ve el participante en el portal y los correos, y en qué
  // idioma salen las plantillas y lo que arma la IA de aquí en adelante.
  const cambiarIdioma = async (estudio: ResumenDeEstudio, idioma: Idioma) => {
    if (idioma === estudio.idioma) return;
    try {
      await updatePreworkEstudio({ id: estudio.id, idioma });
      toast.success(`El prework corre en ${NOMBRE_IDIOMA[idioma].toLowerCase()}. Las misiones que ya existen no se traducen solas.`);
      void load();
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo cambiar el idioma');
    }
  };

  // Activo o inactivo se cambia dentro del estudio, con su explicación (antes bastaba un clic en la pastilla de la lista).
  const cambiarActivo = async (estudio: ResumenDeEstudio, activo: boolean) => {
    setEstudios((prev) => prev.map((e) => (e.id === estudio.id ? { ...e, activo } : e)));
    try {
      await updatePreworkEstudio({ id: estudio.id, activo });
      toast.success(activo ? 'Activo: la gente lo ve en sharpli.mx y le llegan los recordatorios.' : 'Inactivo: la gente ya no lo ve y no le llega ningún recordatorio.');
      void load();
    } catch (err) {
      setEstudios((prev) => prev.map((e) => (e.id === estudio.id ? { ...e, activo: estudio.activo } : e)));
      toast.error((err as Error).message || 'No se pudo actualizar');
    }
  };

  if (selected) {
    // El número de cada pestaña: lo que hay adentro. En Seguimiento, solo si hay gente atrasada, en rojo y con su nombre en la
    // ayuda (no depende solo del color).
    const conteo: Partial<Record<InnerTab, { n: number; color?: string; titulo: string }>> = {
      plan: { n: selected.misionesPublicadas + selected.misionesBorrador, titulo: 'misiones en el plan, publicadas o en borrador' },
      personas: { n: selected.totalParticipantes, titulo: 'personas invitadas' },
      seguimiento: { n: selected.seguimiento.atrasadas, color: COLOR_SITUACION.atrasada, titulo: selected.seguimiento.atrasadas === 1 ? 'persona atrasada' : 'personas atrasadas' },
      material: { n: selected.entregas, titulo: selected.entregas === 1 ? 'entrega' : 'entregas' },
    };
    const tinta = selected.activo ? TINTA_ACTIVO : TINTA_INACTIVO;
    return (
      <div className="flex h-full flex-col overflow-hidden">
        <div className="flex-shrink-0 border-b" style={{ backgroundColor: selected.activo ? FONDO_ACTIVO : FONDO_INACTIVO }}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-3">
            <Button variant="ghost" size="sm" onClick={volver} className="-ml-2 gap-1.5 hover:bg-white/70" style={{ color: tinta }}>
              <ArrowLeft className="h-4 w-4" /> Prework
            </Button>
            <IconoDeEstudio activo={selected.activo} chico />
            <h2 className="min-w-0 truncate text-lg font-bold" style={{ color: selected.activo ? TEAL : NEUTRAL }}>{selected.nombre}</h2>
            <PildoraDeEstudio activo={selected.activo} />
            <div className="ml-auto flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-1.5" title="El idioma en que lo ve el participante (portal, correos, plantillas y lo que arma la IA)">
                <Languages className="h-4 w-4" style={{ color: tinta }} aria-hidden />
                <Select value={selected.idioma} onValueChange={(v) => void cambiarIdioma(selected, v as Idioma)}>
                  <SelectTrigger aria-label="Idioma del prework" className="h-8 w-[8rem] bg-white text-[13px]"><SelectValue /></SelectTrigger>
                  <SelectContent>{IDIOMAS.map((i) => <SelectItem key={i} value={i}>{NOMBRE_IDIOMA[i]}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-[13px] font-medium" style={{ color: tinta }} title={AYUDA_ACTIVO}>
                <Switch
                  checked={selected.activo}
                  onCheckedChange={(v) => void cambiarActivo(selected, v)}
                  aria-label="Prework activo"
                  className="data-[state=checked]:bg-[#257E55]"
                />
                {selected.activo ? 'Activo' : 'Inactivo'}
              </label>
            </div>
          </div>
          {/* Fichas de carpeta: la sección en la que estás es blanca y se une con lo de abajo. Cinco no caben en un celular: la fila
              se desliza en vez de cortarse. */}
          <nav className="-mb-px mt-2 flex gap-1 overflow-x-auto whitespace-nowrap px-3" aria-label="Secciones del prework">
            {INNER_TABS.map((tab) => {
              const active = innerTab === tab.id;
              const Icono = tab.icono;
              const c = conteo[tab.id];
              return (
                <button
                  key={tab.id}
                  type="button"
                  title={tab.titulo}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => irA(tab.id)}
                  className={`flex shrink-0 items-center gap-1.5 rounded-t-lg border px-3 py-2 text-[13px] transition-colors ${
                    active
                      ? 'border-border border-b-background bg-background font-semibold text-[#0F3D4D]'
                      : 'border-transparent font-medium hover:bg-white/60'
                  }`}
                  style={active ? undefined : { color: tinta }}
                >
                  <Icono className="h-4 w-4" aria-hidden />
                  {tab.label}
                  {c && c.n > 0 && (
                    <span
                      className="min-w-[20px] rounded-full px-1.5 py-px text-center text-[11px] font-semibold tabular-nums"
                      style={c.color ? { backgroundColor: c.color, color: '#fff' } : active ? { backgroundColor: TEAL, color: '#fff' } : { backgroundColor: 'rgba(255,255,255,.75)' }}
                      title={`${c.n} ${c.titulo}`}
                    >
                      {c.n}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto">
          {innerTab === 'plan' && <PreworkMisionesTab estudioId={selected.id} idioma={selected.idioma} />}
          {innerTab === 'personas' && <PreworkParticipantesTab estudioId={selected.id} />}
          {innerTab === 'seguimiento' && <SeguimientoTab estudioId={selected.id} estudioNombre={selected.nombre} />}
          {innerTab === 'material' && <MaterialTab estudioId={selected.id} estudioNombre={selected.nombre} />}
          {innerTab === 'analisis' && <AnalisisTab estudioId={selected.id} />}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-2xl">
          <h2 className="text-lg font-bold" style={{ color: TEAL }}>Prework</h2>
          <p className="text-[13px] text-muted-foreground">
            Actividades que la gente hace desde su celular antes de la sesión: fotos, notas de voz, video y preguntas. Un proyecto
            puede tener varios, por ejemplo uno por oleada.
          </p>
        </div>
        {/* Sin ningún prework, el botón va solo en el aviso de abajo para no repetirlo. */}
        {!vacio && (
          <Button onClick={() => setNuevaAbierta(true)} disabled={!proyectoId} style={{ backgroundColor: TEAL }} className="gap-1.5 text-white hover:opacity-90">
            <Plus className="h-4 w-4" /> Nuevo prework
          </Button>
        )}
      </div>

      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          <span>{error}</span>
          <Button size="sm" variant="outline" className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => { setLoading(true); void load(); }}>
            Reintentar
          </Button>
        </div>
      )}

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Cargando">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-[232px] w-full rounded-xl" />)}
        </div>
      ) : vacio ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed px-6 py-12 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-muted">
            <Smartphone className="h-5 w-5" style={{ color: TEAL }} aria-hidden />
          </span>
          <p className="mt-3 text-sm font-semibold">Todavía no hay prework en este proyecto</p>
          <p className="mt-1 max-w-md text-[13px] text-muted-foreground">
            Crea uno, arma su plan de actividades por día e invita a la gente. Cada quien entra desde su celular en sharpli.mx/prework.
          </p>
          <Button onClick={() => setNuevaAbierta(true)} disabled={!proyectoId} style={{ backgroundColor: TEAL }} className="mt-4 gap-1.5 text-white hover:opacity-90">
            <Plus className="h-4 w-4" /> Nuevo prework
          </Button>
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {ordenados.map((e) => (
            <li key={e.id}>
              <EstudioCard estudio={e} onAbrir={() => abrir(e.id)} />
            </li>
          ))}
        </ul>
      )}

      <Dialog open={nuevaAbierta} onOpenChange={(o) => { if (!creando) setNuevaAbierta(o); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Nuevo prework</DialogTitle>
            <DialogDescription>Después le armas el plan de actividades y le invitas a la gente.</DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void crear(e)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="prework-nombre">Nombre</Label>
              <Input id="prework-nombre" autoFocus value={nuevoNombre} maxLength={120} placeholder="Ej. Oleada 1" onChange={(e) => setNuevoNombre(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="prework-idioma">Idioma del participante</Label>
              <Select value={nuevoIdioma} onValueChange={(v) => setNuevoIdioma(v as Idioma)}>
                <SelectTrigger id="prework-idioma"><SelectValue /></SelectTrigger>
                <SelectContent>{IDIOMAS.map((i) => <SelectItem key={i} value={i}>{NOMBRE_IDIOMA[i]}</SelectItem>)}</SelectContent>
              </Select>
              <p className="text-[12px] text-muted-foreground">
                Es lo que ve la gente: el portal, los correos, las plantillas y lo que arma la IA. El panel del equipo siempre está en español.
              </p>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setNuevaAbierta(false)} disabled={creando}>Cancelar</Button>
              <Button type="submit" disabled={!nuevoNombre.trim() || creando} style={{ backgroundColor: TEAL }} className="text-white hover:opacity-90">
                {creando ? 'Creando…' : 'Crear'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
