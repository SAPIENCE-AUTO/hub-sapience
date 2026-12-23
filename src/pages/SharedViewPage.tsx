import React, { useEffect, useState, useRef, useCallback, createContext, useContext } from 'react';
import { useParams } from 'react-router-dom';
import { getSharedViewData, GetSharedViewDataOutputType } from 'zite-endpoints-sdk';
import { StatusBadge } from '../components/StatusBadge';
import { Skeleton } from '@/components/ui/skeleton';
import { Share2, Users, ChevronDown, ChevronRight, RefreshCw, ChevronsDownUp, ChevronsUpDown } from 'lucide-react';
import { getGroupColor } from '../components/table/tableUtils';
import { NdaPill } from '@/components/nda/NdaPill';
import { NDA_AYUDA, fechaMx, type EstadoNda } from '@/lib/nda';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { CircleHelp } from 'lucide-react';
import { BotonPrework, LeyendaPrework } from '@/components/prework/reclutamiento/PreworkPastilla';
import { PreworkFilaDialog, type DetallePrework } from '@/components/prework/reclutamiento/PreworkFilaDialog';
import { hoyMexico } from '@/lib/prework/panel';
import type { PreworkDeFila } from '@/lib/prework/reclutamiento';


type Row = NonNullable<GetSharedViewDataOutputType['rows']>[0];
type DynCol = NonNullable<GetSharedViewDataOutputType['dynamicColumns']>[0];
type GroupInfo = NonNullable<GetSharedViewDataOutputType['groups']>[0] & {
  eventDate?: string;
  durationHours?: number;
  location?: string;
};

const FIXED_COL_LABELS: Record<string, string> = {
  participantName: 'Participante',
  email: 'Email',
  phone: 'Teléfono',
  idNumber: 'ID / Doc',
  status: 'Estado',
  nda: 'NDA',
  prework: 'Prework',
};

// La columna «Prework» abre el detalle de una persona; la celda no sabe de la página, así que el botón llega por aquí.
const AbrirPrework = createContext<(row: Row, fila: PreworkDeFila) => void>(() => {});

function CeldaPrework({ row }: { row: Row }) {
  const abrir = useContext(AbrirPrework);
  const filas = (row.prework ?? []) as PreworkDeFila[];
  if (!filas.length) return null;
  const hoy = hoyMexico();
  return (
    <div className="flex min-w-[215px] flex-col items-start gap-1">
      {filas.map(f => <BotonPrework key={f.estudioId} fila={f} hoy={hoy} onAbrir={() => abrir(row, f)} />)}
    </div>
  );
}

function CellValue({ col, row, compacta = false }: { col: string; row: Row; dynCols: DynCol[]; compacta?: boolean }) {
  if (col === 'status') return <StatusBadge status={row.status} />;
  // Cómo va en el prework: un punto por día; se toca para ver el detalle (solo lectura, sin el nombre de las misiones).
  if (col === 'prework') return <CeldaPrework row={row} />;
  if (col === 'nda') {
    // Solo se ve el estado (Enviado, Abrió, Firmado, Rechazó): aquí no hay botón ni detalle, no se puede mandar ni cambiar nada.
    const estado = row.ndaEstado as EstadoNda | undefined;
    if (!estado) return null;
    return <NdaPill estado={estado} title={`${NDA_AYUDA[estado]}${row.ndaFecha ? ` · ${fechaMx(row.ndaFecha)}` : ''}`} />;
  }
  // En el celular el tamaño y el corte los pone la celda (el nombre en dos renglones, lo demás en uno) y el teléfono se marca.
  const clase = compacta ? 'text-[13px] text-foreground' : 'text-sm text-foreground truncate';
  if (FIXED_COL_LABELS[col]) {
    const val = (row as unknown as Record<string, string | undefined>)[col] ?? '';
    if (compacta && col === 'phone' && val.trim()) {
      return <a href={`tel:${val.replace(/[^\d+]/g, '')}`} className="text-[13px] text-primary">{val}</a>;
    }
    return <span className={clase}>{val}</span>;
  }
  const val = row.dynamicValues?.[col] ?? '';
  return <span className={clase}>{val}</span>;
}

const COLOR_ID_TO_VAR: Record<string, string> = {
  // New 6×5 system
  'red-1': '--group-red-1', 'red-2': '--group-red-2', 'red-3': '--group-red-3', 'red-4': '--group-red-4', 'red-5': '--group-red-5',
  'orange-1': '--group-orange-1', 'orange-2': '--group-orange-2', 'orange-3': '--group-orange-3', 'orange-4': '--group-orange-4', 'orange-5': '--group-orange-5',
  'yellow-1': '--group-yellow-1', 'yellow-2': '--group-yellow-2', 'yellow-3': '--group-yellow-3', 'yellow-4': '--group-yellow-4', 'yellow-5': '--group-yellow-5',
  'green-1': '--group-green-1', 'green-2': '--group-green-2', 'green-3': '--group-green-3', 'green-4': '--group-green-4', 'green-5': '--group-green-5',
  'blue-1': '--group-blue-1', 'blue-2': '--group-blue-2', 'blue-3': '--group-blue-3', 'blue-4': '--group-blue-4', 'blue-5': '--group-blue-5',
  'purple-1': '--group-purple-1', 'purple-2': '--group-purple-2', 'purple-3': '--group-purple-3', 'purple-4': '--group-purple-4', 'purple-5': '--group-purple-5',
  // Backward compat
  chart1: '--group-blue-2', chart2: '--group-green-2', chart3: '--group-orange-2',
  chart4: '--group-purple-2', chart5: '--group-blue-1', primary: '--group-blue-3',
  destructive: '--group-red-3', muted: '--group-blue-5',
  'group-pink': '--group-red-1', 'group-yellow': '--group-yellow-2', 'group-lime': '--group-green-1',
  'group-teal': '--group-green-3', 'group-indigo': '--group-blue-4', 'group-amber': '--group-orange-2',
  'group-rose': '--group-red-2', 'group-emerald': '--group-green-2', 'group-sky': '--group-blue-1',
  'group-violet': '--group-purple-2', 'group-fuchsia': '--group-purple-1', 'group-slate': '--group-blue-5',
};

const CDMX_TZ = 'America/Mexico_City';

function formatEventSchedule(group: GroupInfo): string | null {
  if (!group.eventDate) return null;
  try {
    const d = new Date(group.eventDate);
    // Force CDMX timezone so external users always see the correct local time
    const rawDate = new Intl.DateTimeFormat('es-MX', {
      timeZone: CDMX_TZ, weekday: 'short', day: 'numeric', month: 'short',
    }).format(d);
    const datePart = rawDate.replace(/\./g, '').replace(/\s+/g, ' ').trim();
    const rawTime = new Intl.DateTimeFormat('es-MX', {
      timeZone: CDMX_TZ, hour: 'numeric', minute: '2-digit', hour12: true,
    }).format(d);
    const timePart = rawTime
      .replace(/\s*a\.\s*m\./i, ' AM')
      .replace(/\s*p\.\s*m\./i, ' PM')
      .trim();
    const durPart = group.durationHours != null
      ? (group.durationHours < 1
        ? `${Math.round(group.durationHours * 60)} min`
        : `${group.durationHours} hrs`)
      : null;
    const locPart = group.location?.trim() || null;
    return ['📅 ' + datePart, timePart, durPart, locPart].filter(Boolean).join(' · ');
  } catch { return null; }
}

function GroupHeader({
  group, count, isExpanded, onToggle, colCount, compacta = false,
}: {
  group: GroupInfo | null;
  count: number;
  isExpanded: boolean;
  onToggle: () => void;
  colCount: number;
  compacta?: boolean;
}) {
  const isNone = !group;
  const color = isNone ? '#374151' : getGroupColor(group?.colorId);
  const cssVar = group?.colorId ? (COLOR_ID_TO_VAR[group.colorId] ?? '--muted-foreground') : '--muted-foreground';
  const pastelBg = isNone
    ? '#374151'
    : `color-mix(in srgb, hsl(var(${cssVar})) 12%, hsl(var(--card)))`;

  const scheduleLine = group ? formatEventSchedule(group) : null;

  return (
    <tr>
      <td
        colSpan={colCount + (compacta ? 0 : 1)}
        style={{
          position: 'sticky',
          top: compacta ? ALTO_TITULOS_COMPACTA : 41,
          zIndex: 10,
          background: pastelBg,
          borderLeft: `4px solid ${color}`,
          borderBottom: '1px solid hsl(var(--border) / 0.2)',
        }}
      >
        {/* En el celular el nombre del grupo se queda a la vista aunque la tabla se deslice de lado, y la fecha baja de renglón. */}
        <div
          className={`px-3 py-2 cursor-pointer select-none${isNone ? ' text-white' : ''}${compacta ? ' sticky left-0 w-max max-w-[100vw]' : ''}`}
          onClick={onToggle}
        >
        <div className="flex items-center gap-2 min-w-0">
          <span className={`flex-shrink-0 ${isNone ? 'text-white/70' : 'text-muted-foreground'}`}>
            {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </span>
          <div
            className="w-2.5 h-2.5 rounded-full flex-shrink-0"
            style={{
              backgroundColor: isNone ? undefined : color,
              border: isNone ? '1.5px dashed rgba(255,255,255,0.5)' : undefined,
            }}
          />
          {/* Group name */}
          <span className={`font-black text-sm ${compacta ? 'min-w-0 truncate' : 'flex-shrink-0'}`} title={group?.name ?? 'Sin grupo'}>
            {group?.name ?? 'Sin grupo'}
          </span>
          {/* Count badge — right after name */}
          <span className={`text-xs px-1.5 py-0.5 rounded-full flex-shrink-0 border ${
            isNone
              ? 'bg-white/20 border-white/20 text-white'
              : 'text-muted-foreground bg-background border-border/40'
          }`}>
            {count}
          </span>
          {/* Event schedule badge — after count */}
          {scheduleLine && !compacta && (
            <span
              className="text-xs font-bold text-foreground whitespace-nowrap px-2 py-0.5 rounded-full bg-background/60 border border-border/30 flex-shrink truncate min-w-0"
              title={scheduleLine}
            >
              {scheduleLine}
            </span>
          )}
          {!compacta && <div className="flex-1" />}
        </div>
        {scheduleLine && compacta && (
          <p className="mt-0.5 truncate pl-[42px] text-xs font-bold text-foreground" title={scheduleLine}>{scheduleLine}</p>
        )}
        </div>
      </td>
    </tr>
  );
}

const IDX_COL_WIDTH = 40;
const NAME_COL_WIDTH = 200;

// ── En el celular, parado o de lado ────────────────────────────────────────────────────────────────────────────────────
// La liga se arma como una app: el encabezado se achica, la tabla llena lo que queda de la pantalla y se desliza dentro de su
// caja (así los títulos de las columnas y el nombre siempre se ven), sin la columna del número, con el nombre más angosto y en
// dos renglones, letra un poco más chica, una sombra en el nombre cuando la tabla ya se deslizó y un difuminado en la orilla
// derecha mientras haya más columnas. En la computadora todo sigue igual.
const CONSULTA_COMPACTA = '(max-width: 767px), (max-height: 500px)';
const CONSULTA_ANGOSTA = '(max-width: 479px)';
const ALTO_TITULOS_COMPACTA = 36; // la fila de títulos mide h-9

function useConsulta(consulta: string) {
  const [si, setSi] = useState(() => typeof window !== 'undefined' && window.matchMedia(consulta).matches);
  useEffect(() => {
    const m = window.matchMedia(consulta);
    const cambio = () => setSi(m.matches);
    cambio();
    m.addEventListener('change', cambio);
    return () => m.removeEventListener('change', cambio);
  }, [consulta]);
  return si;
}

type Diseno = { compacta: boolean; nombreW: number };
const DISENO_NORMAL: Diseno = { compacta: false, nombreW: NAME_COL_WIDTH };

function TableRow({ row, idx, visibleCols, dynCols, diseno = DISENO_NORMAL }: {
  row: Row; idx: number; visibleCols: string[]; dynCols: DynCol[]; diseno?: Diseno;
}) {
  const { compacta, nombreW } = diseno;
  return (
    <tr className={`group border-b border-border/50 hover:bg-muted/30 transition-colors ${compacta ? 'h-11' : 'h-12'}`}>
      {!compacta && (
      <td
        className="px-4 text-xs text-muted-foreground/50 tabular-nums overflow-hidden bg-card group-hover:bg-[color-mix(in_srgb,hsl(var(--muted))_30%,hsl(var(--card)))]"
        style={{ position: 'sticky', left: 0, zIndex: 5, width: IDX_COL_WIDTH, minWidth: IDX_COL_WIDTH }}
      >
        {idx}
      </td>
      )}
      {visibleCols.map((col, i) => {
        // El nombre solo se congela cuando es la primera columna visible —
        // el offset de `left` asume que va justo después del índice, así que
        // forzarlo en cualquier otra posición desalinearía la columna al hacer scroll.
        const isFrozenName = i === 0 && col === 'participantName';
        return (
          <td
            key={col}
            className={`${compacta ? 'px-2.5' : 'px-4'} overflow-hidden${isFrozenName ? ' bg-card group-hover:bg-[color-mix(in_srgb,hsl(var(--muted))_30%,hsl(var(--card)))] border-r border-border/40' : ''}`}
            style={isFrozenName
              ? { position: 'sticky', left: compacta ? 0 : IDX_COL_WIDTH, zIndex: 5, width: nombreW, minWidth: nombreW, ...(compacta ? { maxWidth: nombreW, boxShadow: 'var(--sombra-fija)' } : {}) }
              : undefined}
          >
            <div className={!compacta
              ? 'whitespace-normal break-words min-w-[120px]'
              : isFrozenName
                ? 'line-clamp-2 break-words font-medium leading-tight'
                : col === 'prework' || col === 'nda' || col === 'status'
                  ? 'whitespace-nowrap'
                  : 'min-w-[64px] max-w-[200px] truncate'}>
              <CellValue col={col} row={row} dynCols={dynCols} compacta={compacta} />
            </div>
          </td>
        );
      })}
    </tr>
  );
}

export default function SharedViewPage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<GetSharedViewDataOutputType | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set(['__none__']));
  const [preworkDetalle, setPreworkDetalle] = useState<{ row: Row; fila: PreworkDeFila } | null>(null);
  const compacta = useConsulta(CONSULTA_COMPACTA);
  const angosta = useConsulta(CONSULTA_ANGOSTA);
  const diseno: Diseno = compacta ? { compacta: true, nombreW: angosta ? 128 : 168 } : DISENO_NORMAL;
  // En el celular: si la tabla ya se deslizó (sombra en el nombre) y si queda algo a la derecha (difuminado en la orilla).
  const cajaRef = useRef<HTMLDivElement>(null);
  const [orilla, setOrilla] = useState({ izq: false, der: false });
  const medirOrilla = useCallback(() => {
    const el = cajaRef.current;
    if (!el) return;
    const izq = el.scrollLeft > 2;
    const der = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setOrilla(prev => (prev.izq === izq && prev.der === der ? prev : { izq, der }));
  }, []);
  useEffect(() => {
    medirOrilla();
    window.addEventListener('resize', medirOrilla);
    return () => window.removeEventListener('resize', medirOrilla);
  }, [medirOrilla, data, loading, compacta, expandedGroups]);
  const abrirPrework = useCallback((row: Row, fila: PreworkDeFila) => setPreworkDetalle({ row, fila }), []);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [secsSince, setSecsSince] = useState(0);
  const seenGroupIds = useRef<Set<string>>(new Set(['__none__']));
  const lastFetchedAt = useRef<number>(0);

  const fetchData = useCallback((opts?: { silent?: boolean }) => {
    if (!token) return Promise.resolve();
    if (opts?.silent) setRefreshing(true);
    return getSharedViewData({ token }).then(d => {
      setData(d);
      setLastUpdated(new Date());
      setSecsSince(0);
      lastFetchedAt.current = Date.now();

      if (d.groups?.length) {
        const newIds = d.groups.map(g => g.id);
        setExpandedGroups(prev => {
          const next = new Set(prev);
          newIds.forEach(id => {
            if (!seenGroupIds.current.has(id)) next.add(id);
          });
          newIds.forEach(id => seenGroupIds.current.add(id));
          return next;
        });
      }
    }).finally(() => { if (opts?.silent) setRefreshing(false); });
  }, [token]);

  // Initial load
  useEffect(() => {
    fetchData().then(() => setLoading(false)).catch(() => setLoading(false));
  }, [fetchData]);

  // "X sec ago" counter — ticks every second (no workflow runs)
  useEffect(() => {
    const tickId = setInterval(() => setSecsSince(s => s + 1), 1000);
    return () => clearInterval(tickId);
  }, []);

  // Refetch when tab becomes visible again (guard: 30s since last fetch)
  useEffect(() => {
    const onVisChange = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetchedAt.current >= 300_000) {
        fetchData({ silent: true }).catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVisChange);
    return () => document.removeEventListener('visibilitychange', onVisChange);
  }, [fetchData]);

  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        <div className="border-b border-border bg-card px-6 py-5">
          <Skeleton className="h-6 w-56 mb-2" />
          <Skeleton className="h-4 w-80" />
        </div>
        <div className="max-w-7xl mx-auto px-6 py-8 space-y-2">
          <Skeleton className="h-10 w-full rounded-lg" />
          {[1, 2, 3, 4, 5, 6].map(i => <Skeleton key={i} className="h-12 w-full rounded" />)}
        </div>
      </div>
    );
  }

  if (!data?.found) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center p-10 max-w-sm">
          <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center mx-auto mb-4">
            <Share2 className="w-7 h-7 text-muted-foreground/50" />
          </div>
          <h1 className="text-xl font-semibold mb-2">Vista no disponible</h1>
          <p className="text-muted-foreground text-sm leading-relaxed">
            Este link no existe o ha sido desactivado por quien lo creó.
          </p>
        </div>
      </div>
    );
  }

  const visibleCols = data.visibleColumns ?? ['participantName', 'email', 'phone', 'status'];
  const dynCols = data.dynamicColumns ?? [];
  const rows = data.rows ?? [];
  const groups = data.groups ?? [];

  const getColLabel = (col: string): string => {
    if (FIXED_COL_LABELS[col]) return FIXED_COL_LABELS[col];
    return dynCols.find(d => d.id === col)?.label ?? col;
  };

  const toggleGroup = (id: string) => {
    setExpandedGroups(prev => {
      const n = new Set(prev);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  };

  const rowsByGroup: Record<string, Row[]> = { __none__: [] };
  for (const g of groups) rowsByGroup[g.id] = [];
  for (const row of rows) {
    const gid = row.groupId;
    if (gid && rowsByGroup[gid]) rowsByGroup[gid].push(row);
    else rowsByGroup.__none__.push(row);
  }

  const noneRows = rowsByGroup.__none__!;
  const showNoneSection = noneRows.length > 0;

  let globalIdx = 0;
  const colCount = visibleCols.length;

  const tableHeader = (
    <thead>
      <tr className={`bg-muted border-b border-border ${compacta ? 'h-9' : 'h-11'}`} style={{ position: 'sticky', top: 0, zIndex: 20 }}>
        {!compacta && (
        <th
          className="text-left px-4 text-xs font-semibold text-muted-foreground tabular-nums bg-muted"
          style={{ position: 'sticky', top: 0, left: 0, zIndex: 30, width: IDX_COL_WIDTH, minWidth: IDX_COL_WIDTH }}
        >
          #
        </th>
        )}
        {visibleCols.map((col, i) => {
          const isFrozenName = i === 0 && col === 'participantName';
          return (
            <th
              key={col}
              className={`text-left ${compacta ? 'px-2.5' : 'px-4'} text-xs font-semibold text-muted-foreground whitespace-nowrap${isFrozenName ? ' bg-muted border-r border-border/40' : ''}`}
              style={isFrozenName
                ? { position: 'sticky', top: 0, left: compacta ? 0 : IDX_COL_WIDTH, zIndex: 30, width: diseno.nombreW, minWidth: diseno.nombreW, ...(compacta ? { maxWidth: diseno.nombreW, boxShadow: 'var(--sombra-fija)' } : {}) }
                : undefined}
            >
              {col === 'prework' ? (
                <span className="inline-flex items-center gap-1.5">
                  {getColLabel(col)}
                  <Popover>
                    <PopoverTrigger asChild>
                      <button type="button" aria-label="Qué significa cada punto"
                        className="rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        <CircleHelp className="w-3.5 h-3.5" />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-72 p-3">
                      <LeyendaPrework />
                    </PopoverContent>
                  </Popover>
                </span>
              ) : getColLabel(col)}
            </th>
          );
        })}
      </tr>
    </thead>
  );

  const secsLabel = secsSince < 60
    ? `hace ${secsSince} seg`
    : `hace ${Math.floor(secsSince / 60)} min`;

  // El detalle de una persona al tocar su punto de Prework: el mismo de la tabla del equipo, sin «Abrir en Prework» y con el
  // teléfono solo si la vista lo muestra.
  const estudioDelDetalle = preworkDetalle ? data.preworkEstudios?.find(e => e.id === preworkDetalle.fila.estudioId) : undefined;
  const detallePrework: DetallePrework | null = preworkDetalle && estudioDelDetalle ? {
    fila: preworkDetalle.fila,
    estudio: estudioDelDetalle,
    cuantos: data.preworkEstudios?.length ?? 1,
    nombre: preworkDetalle.row.participantName || 'Sin nombre',
    ...(visibleCols.includes('phone') && preworkDetalle.row.phone ? { telefono: preworkDetalle.row.phone } : {}),
  } : null;

  return (
    <AbrirPrework.Provider value={abrirPrework}>
    <div className={compacta ? 'h-[100dvh] bg-background flex flex-col overflow-hidden' : 'min-h-screen bg-background flex flex-col'}>
      {/* ── Header ── */}
      {compacta ? (
      <header className="border-b border-border bg-card flex-shrink-0 px-3 py-2">
        <div className="flex items-center gap-1 min-w-0">
          <h1 className="min-w-0 flex-1 truncate text-base font-semibold text-foreground">{data.viewName}</h1>
          <span className="mr-1 flex flex-shrink-0 items-center gap-1 text-xs text-muted-foreground" title={`${rows.length} ${rows.length === 1 ? 'participante' : 'participantes'}`}>
            <Users className="w-3.5 h-3.5" />
            <span className="font-medium text-foreground">{rows.length}</span>
          </span>
          {groups.length > 0 && rows.length > 0 && (
            <>
              <button type="button" aria-label="Expandir todos" title="Expandir todos" onClick={() => setExpandedGroups(new Set(groups.map(g => g.id)))}
                className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground">
                <ChevronsUpDown className="w-4 h-4" />
              </button>
              <button type="button" aria-label="Contraer todos" title="Contraer todos" onClick={() => setExpandedGroups(new Set())}
                className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground">
                <ChevronsDownUp className="w-4 h-4" />
              </button>
            </>
          )}
          {rows.length > 0 && (
            <button type="button" aria-label="Actualizar" title={lastUpdated ? `Actualizar (última vez ${secsLabel})` : 'Actualizar'}
              disabled={refreshing || secsSince < 5} onClick={() => fetchData({ silent: true }).catch(() => {})}
              className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-md bg-destructive text-destructive-foreground hover:bg-destructive/90 disabled:opacity-50">
              <RefreshCw className={`w-4 h-4${refreshing ? ' animate-spin' : ''}`} />
            </button>
          )}
        </div>
        <div className="mt-0.5 flex items-center gap-2 min-w-0 text-[11px] text-muted-foreground">
          {data.projectCode && (
            <span className="font-mono bg-primary/10 text-primary px-1.5 rounded font-medium flex-shrink-0">{data.projectCode}</span>
          )}
          <span className="truncate">Tablero: <span className="font-medium text-foreground">{data.boardName}</span></span>
        </div>
      </header>
      ) : (
      <header className="border-b border-border bg-card flex-shrink-0">
        <div className="max-w-7xl mx-auto px-6 py-5 flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              {data.projectCode && (
                <span className="font-mono text-xs bg-primary/10 text-primary px-2 py-0.5 rounded font-medium">
                  {data.projectCode}
                </span>
              )}
              <span className="text-xs text-muted-foreground">
                Tablero: <span className="font-medium text-foreground">{data.boardName}</span>
              </span>
            </div>
            <h1 className="text-xl font-semibold text-foreground">{data.viewName}</h1>
          </div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground flex-shrink-0">
            <Users className="w-4 h-4" />
            <span className="font-medium text-foreground">{rows.length}</span>
            <span>{rows.length === 1 ? 'participante' : 'participantes'}</span>
          </div>
        </div>
      </header>
      )}

      {/* ── Table ── */}
      <main className={compacta ? 'flex-1 min-h-0 flex flex-col w-full' : 'flex-1 max-w-7xl mx-auto w-full px-6 py-6'}>
        {rows.length > 0 && !compacta && (
          <div className="flex items-center gap-1 mb-3">
            {groups.length > 0 && (
              <>
                <button
                  onClick={() => setExpandedGroups(new Set(groups.map(g => g.id)))}
                  className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground px-2.5 py-1 rounded-md hover:bg-muted/60 transition-colors"
                >
                  <ChevronsUpDown className="w-3.5 h-3.5" />
                  Expandir todos
                </button>
                <button
                  onClick={() => setExpandedGroups(new Set())}
                  className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground px-2.5 py-1 rounded-md hover:bg-muted/60 transition-colors"
                >
                  <ChevronsDownUp className="w-3.5 h-3.5" />
                  Contraer todos
                </button>
              </>
            )}
            <div className="ml-auto flex items-center gap-3">
              {lastUpdated && (
                <span className="text-xs text-muted-foreground/60">
                  Última actualización: {secsLabel}
                </span>
              )}
              <button
                disabled={refreshing || secsSince < 5}
                onClick={() => fetchData({ silent: true }).catch(() => {})}
                className="flex items-center gap-1.5 bg-destructive text-destructive-foreground hover:bg-destructive/90 px-3 py-1.5 rounded-md text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <RefreshCw className={`w-3.5 h-3.5${refreshing ? ' animate-spin' : ''}`} />
                Actualizar
              </button>
            </div>
          </div>
        )}
        {rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <Users className="w-10 h-10 text-muted-foreground/20 mb-3" />
            <p className="text-base font-medium text-muted-foreground">Sin participantes</p>
            <p className="text-sm text-muted-foreground/60 mt-1">
              No hay registros que coincidan con los filtros configurados.
            </p>
          </div>
        ) : (
          <div className={compacta ? 'relative flex-1 min-h-0' : 'rounded-xl border border-border overflow-hidden shadow-sm'}>
            <div
              ref={cajaRef}
              onScroll={compacta ? medirOrilla : undefined}
              className={compacta ? 'h-full overflow-auto overscroll-contain' : 'overflow-x-auto'}
              style={compacta ? { ['--sombra-fija' as string]: orilla.izq ? '4px 0 6px -4px rgba(15, 61, 77, 0.35)' : 'none' } : undefined}
            >
              <table
                className="min-w-full text-sm"
                style={{ borderCollapse: 'separate', borderSpacing: 0 }}
              >
                {tableHeader}
                <tbody>
                  {showNoneSection && (
                    <React.Fragment key="__none__">
                      <GroupHeader
                        group={null}
                        count={noneRows.length}
                        isExpanded={expandedGroups.has('__none__')}
                        onToggle={() => toggleGroup('__none__')}
                        colCount={colCount}
                        compacta={compacta}
                      />
                      {expandedGroups.has('__none__') && noneRows.map(row => {
                        globalIdx++;
                        return (
                          <TableRow key={row.id} row={row} idx={globalIdx} visibleCols={visibleCols} dynCols={dynCols} diseno={diseno} />
                        );
                      })}
                    </React.Fragment>
                  )}
                  {groups.map(group => {
                    const groupRows = rowsByGroup[group.id] ?? [];
                    const isExpanded = expandedGroups.has(group.id);
                    return (
                      <React.Fragment key={group.id}>
                        <GroupHeader
                          group={group}
                          count={groupRows.length}
                          isExpanded={isExpanded}
                          onToggle={() => toggleGroup(group.id)}
                          colCount={colCount}
                          compacta={compacta}
                        />
                        {isExpanded && groupRows.map(row => {
                          globalIdx++;
                          return (
                            <TableRow key={row.id} row={row} idx={globalIdx} visibleCols={visibleCols} dynCols={dynCols} diseno={diseno} />
                          );
                        })}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {compacta && orilla.der && (
              <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-background to-transparent" />
            )}
          </div>
        )}
      </main>

      {/* ── Footer ── (en el celular no cabe: la tabla ocupa la pantalla) */}
      {!compacta && (
      <footer className="border-t border-border bg-card py-3 px-6 flex-shrink-0">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <p className="text-xs text-muted-foreground flex items-center gap-1.5">
            <Share2 className="w-3 h-3" />
            Vista de solo lectura
          </p>
          <p className="text-xs text-muted-foreground/50">{rows.length} registro{rows.length !== 1 ? 's' : ''}</p>
        </div>
      </footer>
      )}

      <PreworkFilaDialog detalle={detallePrework} onClose={() => setPreworkDetalle(null)} projectCode={data.projectCode ?? ''} puedeAbrir={false} hoy={hoyMexico()} />
    </div>
    </AbrirPrework.Provider>
  );
}
