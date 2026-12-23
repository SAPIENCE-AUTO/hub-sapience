import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from 'zite-auth-sdk';
import { getInicioProyectos } from 'zite-endpoints-sdk';
import { ArrowRight, CalendarClock, CalendarDays, FolderOpen, LayoutGrid, Search } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { useProject } from '../../context/ProjectContext';
import MiAgenda from './MiAgenda';
import { buscarProyectos, textoProximaSesion, textoUltimaVisita, visitaDeHoy, type ProyectoDelInicio } from '../../lib/inicio';

// El home del Hub (docs/inicio.md): las tarjetas de tus proyectos en curso, el último que abriste primero, y un buscador
// para saltar a cualquier proyecto. Sergio, 23 dic 2026: «¿y si hacemos un home con tarjetas de proyectos más recientes?
// (solo los activos)». Reclutamiento conserva su Dashboard (RecruitmentDashboard).

function saludo() {
  const h = new Date().getHours();
  if (h < 12) return 'Buenos días';
  if (h < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

const ESTADO_PUNTO: Record<string, string> = {
  'En curso': 'bg-emerald-500',
  'Stand by': 'bg-amber-400',
  Finalizado: 'bg-muted-foreground/40',
  Cancelado: 'bg-destructive/60',
};

function TarjetaProyecto({ p, alAbrir }: { p: ProyectoDelInicio; alAbrir: () => void }) {
  const hoy = visitaDeHoy(p.ultimaVisita);
  return (
    <button
      type="button"
      onClick={alAbrir}
      className="group flex min-h-[156px] flex-col overflow-hidden rounded-xl border border-border bg-card text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <div className="flex items-center justify-between gap-2 bg-primary px-4 py-2.5 text-primary-foreground">
        <span className="max-w-[60%] truncate text-sm font-bold tracking-wide">{p.projectCode}</span>
        <span className={`flex shrink-0 items-center gap-1.5 text-[11px] ${hoy ? 'font-semibold' : 'text-primary-foreground/75'}`}>
          {hoy && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />}
          {textoUltimaVisita(p.ultimaVisita)}
        </span>
      </div>
      <div className="min-w-0 px-4 pt-3">
        <p className="line-clamp-2 font-semibold leading-snug text-foreground">{p.fullName || p.projectCode}</p>
        {p.client && <p className="mt-0.5 truncate text-sm text-muted-foreground">{p.client}</p>}
      </div>
      <div className="mt-auto flex items-center gap-2 px-4 pb-3 pt-3 text-xs">
        {p.proximaSesion ? (
          <span className="flex min-w-0 items-center gap-1.5 rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-900 dark:bg-amber-500/15 dark:text-amber-200" title={p.proximaSesionNombre}>
            <CalendarClock className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Sesión: {textoProximaSesion(p.proximaSesion)}</span>
          </span>
        ) : (
          <span className="text-muted-foreground">Sin sesiones en 2 semanas</span>
        )}
        {p.miPapel && <span className="ml-auto shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">{p.miPapel}</span>}
      </div>
    </button>
  );
}

function Buscador() {
  const navigate = useNavigate();
  const { projects, setSelectedProject } = useProject();
  const [texto, setTexto] = useState('');
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  const resultados = useMemo(() => buscarProyectos(projects as any[], texto), [projects, texto]);

  useEffect(() => {
    const fuera = (e: MouseEvent) => { if (caja.current && !caja.current.contains(e.target as Node)) setAbierto(false); };
    document.addEventListener('mousedown', fuera);
    return () => document.removeEventListener('mousedown', fuera);
  }, []);

  const abrir = (codigo: string) => {
    setSelectedProject(codigo);
    navigate(`/operacion/proyectos/${codigo}`);
  };

  return (
    <div ref={caja} className="relative w-full sm:max-w-sm">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <input
        value={texto}
        onChange={(e) => { setTexto(e.target.value); setAbierto(true); }}
        onFocus={() => setAbierto(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && resultados[0]?.projectCode) abrir(resultados[0].projectCode);
          if (e.key === 'Escape') { setAbierto(false); (e.target as HTMLInputElement).blur(); }
        }}
        placeholder="Buscar cualquier proyecto…"
        aria-label="Buscar cualquier proyecto"
        className="h-10 w-full rounded-lg border border-border bg-card pl-9 pr-3 text-sm outline-none transition-colors placeholder:text-muted-foreground focus:border-primary/50 focus:ring-2 focus:ring-primary/20"
      />
      {abierto && texto.trim() && (
        <div className="absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded-lg border border-border bg-popover shadow-lg">
          {resultados.length === 0 ? (
            <p className="px-3 py-3 text-sm text-muted-foreground">Ningún proyecto con «{texto.trim()}».</p>
          ) : (
            resultados.map((p: any) => (
              <button
                key={p.id}
                type="button"
                onClick={() => abrir(p.projectCode)}
                className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-muted"
              >
                <span className={`h-2 w-2 shrink-0 rounded-full ${ESTADO_PUNTO[p.status ?? ''] ?? 'bg-emerald-500'}`} />
                <span className="shrink-0 text-xs font-bold text-foreground">{p.projectCode}</span>
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{p.fullName}</span>
                {p.status && p.status !== 'En curso' && <span className="shrink-0 text-[10px] text-muted-foreground">{p.status}</span>}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export type VistaDelInicio = 'proyectos' | 'agenda';

/** Las dos pestañas del Inicio. La elegida va en la dirección (?vista=agenda), así una liga puede abrir directo la agenda. */
export function PestanasDelInicio({ vista, alCambiar, primera = 'Mis proyectos' }: { vista: VistaDelInicio; alCambiar: (v: VistaDelInicio) => void; primera?: string }) {
  const opciones: { id: VistaDelInicio; texto: string; icono: typeof LayoutGrid }[] = [
    { id: 'proyectos', texto: primera, icono: LayoutGrid },
    { id: 'agenda', texto: 'Mi agenda', icono: CalendarDays },
  ];
  return (
    <div role="tablist" className="inline-flex rounded-lg border border-border bg-muted/60 p-0.5">
      {opciones.map(({ id, texto, icono: Icono }) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={vista === id}
          onClick={() => alCambiar(id)}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold transition-colors ${
            vista === id ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Icono className="h-4 w-4" /> {texto}
        </button>
      ))}
    </div>
  );
}

export function useVistaDelInicio(): [VistaDelInicio, (v: VistaDelInicio) => void] {
  const [params, setParams] = useSearchParams();
  const vista: VistaDelInicio = params.get('vista') === 'agenda' ? 'agenda' : 'proyectos';
  const cambiar = (v: VistaDelInicio) => {
    const siguiente = new URLSearchParams(params);
    if (v === 'agenda') siguiente.set('vista', 'agenda'); else siguiente.delete('vista');
    setParams(siguiente, { replace: true });
  };
  return [vista, cambiar];
}

export default function InicioProyectos() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { setSelectedProject } = useProject();
  const [proyectos, setProyectos] = useState<ProyectoDelInicio[] | null>(null);
  const [error, setError] = useState(false);
  const [vista, cambiarVista] = useVistaDelInicio();

  useEffect(() => {
    if (!user?.id) return;
    let vivo = true;
    getInicioProyectos({})
      .then((r: { proyectos: ProyectoDelInicio[] }) => { if (vivo) setProyectos(r.proyectos); })
      .catch(() => { if (vivo) { setError(true); setProyectos([]); } });
    return () => { vivo = false; };
  }, [user?.id]);

  const nombre = user?.firstName?.split(' ')[0] ?? '';
  const abrir = (codigo: string) => {
    setSelectedProject(codigo);
    navigate(`/operacion/proyectos/${codigo}`);
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-black text-balance">{saludo()}{nombre ? `, ${nombre}` : ''}</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {vista === 'agenda'
              ? 'Tu semana: juntas de Outlook y sesiones del Hub donde estás asignado.'
              : 'Tus proyectos en curso, el último que abriste primero.'}
          </p>
        </div>
        <Buscador />
      </div>

      <PestanasDelInicio vista={vista} alCambiar={cambiarVista} />

      {vista === 'agenda' ? (
        <MiAgenda />
      ) : proyectos === null ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((i) => <Skeleton key={i} className="h-[156px] rounded-xl" />)}
        </div>
      ) : proyectos.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-6 py-10 text-center">
          <FolderOpen className="h-6 w-6 text-muted-foreground/60" />
          <p className="text-sm text-muted-foreground">
            {error
              ? 'No pudimos cargar tus proyectos. Recarga la página en un momento.'
              : 'No tienes proyectos en curso. Busca uno arriba o abre la lista de proyectos.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {proyectos.map((p) => <TarjetaProyecto key={p.id} p={p} alAbrir={() => abrir(p.projectCode)} />)}
        </div>
      )}

      {vista === 'proyectos' && (
        <button
          type="button"
          onClick={() => navigate('/operacion/proyectos')}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
        >
          Ver todos los proyectos <ArrowRight className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
