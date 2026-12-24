import { useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, CalendarCheck, Check, ChevronDown, ChevronRight } from 'lucide-react';
import { fmtCurrency } from '@/lib/format';
import { EXITO, GOLD, GRIS, PELIGRO, TEAL } from '@/lib/toolColors';
import { lineaDePasos } from '@/lib/cobranza/lineaDePasos';
import { AYUDA_GRUPO, TEXTO_GRUPO, agruparFacturas, fechaConfirmada, fechaDeFila, type Grupo } from '@/lib/cobranza/grupos';
import { type ColumnaOrden, type Orden, type ProcesoResumen } from '@/lib/cobranza/resumen';
import { fechaCorta } from './tramos';

export interface ProcesoFila extends ProcesoResumen {
  id: string;
  client?: string;
  dealName?: string;
  invoiceNumber?: string;
  legalName?: string;
  dealId?: string;
  cancelledAt?: string;
  applicablePhases?: string[];
}

// Una línea de puntos del mismo ancho siempre, un punto por paso del proceso de ese cliente (src/lib/cobranza/lineaDePasos.ts).
// Debajo, a quién le toca («Nos toca» en azul relleno, «Cliente» en gris) y qué hacer en una o dos palabras. El nombre del paso va
// al pasar el mouse por los puntos. En lo cobrado, solo la línea con la palomita (el grupo ya dice «Cobradas»).
function LineaPasos({ p, grupo }: { p: ProcesoFila; grupo: Grupo }) {
  const l = lineaDePasos(p, { pagada: grupo === 'cobradas', atrasada: grupo === 'atrasadas', fechaConfirmada: fechaConfirmada(p) });
  const ultimo = l.pasos.length - 1;
  const avance = ultimo > 0 ? (l.estado === 'pagada' ? 1 : l.actual / ultimo) : 0;
  const ACENTO = l.estado === 'atrasada' ? PELIGRO : '#C9A227';
  return (
    <div className="min-w-0">
      <span className="sr-only">Va en: {l.paso}. </span>
      <div className="relative flex items-center justify-between w-[150px] h-4" title={l.estado === 'pagada' ? 'Pagada' : `Va en: ${l.paso} (paso ${l.actual + 1} de ${l.pasos.length})`} aria-hidden>
        <span className="absolute inset-x-1 top-1/2 -translate-y-1/2 h-0.5 rounded bg-border" />
        <span className="absolute left-1 top-1/2 -translate-y-1/2 h-0.5 rounded" style={{ width: `calc((100% - 8px) * ${avance})`, backgroundColor: TEAL }} />
        {l.pasos.map((paso, i) => {
          if (l.estado === 'pagada' && i === ultimo) {
            return <span key={paso} className="relative flex items-center justify-center w-4 h-4 rounded-full text-white" style={{ backgroundColor: EXITO }}><Check className="w-3 h-3" strokeWidth={3} /></span>;
          }
          if (l.estado !== 'pagada' && i === l.actual) {
            return <span key={paso} className="relative w-3.5 h-3.5 rounded-full border-[3px] border-background" style={{ backgroundColor: ACENTO, boxShadow: `0 0 0 1.5px ${ACENTO}` }} />;
          }
          const lleno = l.estado === 'pagada' || i < l.actual;
          return <span key={paso} className="relative w-2 h-2 rounded-full border-[1.5px]" style={lleno ? { backgroundColor: TEAL, borderColor: TEAL } : { backgroundColor: 'hsl(var(--background))', borderColor: 'hsl(var(--muted-foreground) / 0.45)' }} />;
        })}
      </div>
      {l.turno && l.accion && (
        <p className="flex items-center gap-1.5 mt-1 text-xs min-w-0">
          {l.turno === 'nosotros'
            ? <span className="shrink-0 rounded px-1.5 py-px text-[11px] font-semibold leading-4 text-white" style={{ backgroundColor: TEAL }}>Nos toca</span>
            : <span className="shrink-0 rounded border px-1.5 text-[11px] font-medium leading-4 text-muted-foreground" style={{ borderColor: 'hsl(var(--muted-foreground) / 0.4)' }}>Cliente</span>}
          <span className={`truncate ${l.turno === 'nosotros' ? 'font-medium' : 'text-muted-foreground'}`}>{l.accion}</span>
        </p>
      )}
    </div>
  );
}

// Cuándo se cobra: la fecha confirmada en negritas con su calendario; lo que solo tiene fecha por crédito no enseña fecha (src/lib/cobranza/grupos.ts).
function FechaCobro({ p, hoy, compacta = false }: { p: ProcesoFila; hoy: string; compacta?: boolean }) {
  const f = fechaDeFila(p, hoy, fechaCorta);
  const color = f.tono === 'rojo' ? PELIGRO : undefined;
  if (compacta) {
    return (
      <p className="text-xs" style={color ? { color } : undefined}>
        <span className={f.tono === 'gris' ? 'text-muted-foreground' : 'font-medium'}>{f.principal}</span>
        {f.detalle && <span className={color ? '' : 'text-muted-foreground'}>, {f.detalle}</span>}
      </p>
    );
  }
  return (
    <div style={color ? { color } : undefined}>
      <p className={`flex items-center gap-1.5 ${f.tono === 'gris' ? 'text-muted-foreground' : 'font-medium'}`}>
        {f.confirmada && f.tono !== 'rojo' && <CalendarCheck className="w-3.5 h-3.5 flex-shrink-0" style={{ color: TEAL }} aria-label="fecha confirmada" />}
        {f.principal}
      </p>
      {f.detalle && <p className={`text-xs mt-0.5 ${color ? '' : 'text-muted-foreground'}`}>{f.detalle}</p>}
    </div>
  );
}

// El color de cada grupo: el mismo lenguaje del banner y la gráfica. `tinta` es el color del título (el dorado puro no se lee sobre blanco).
const COLOR_GRUPO: Record<Grupo, { color: string; tinta: string }> = {
  atrasadas: { color: PELIGRO, tinta: PELIGRO },
  programadas: { color: TEAL, tinta: TEAL },
  por_programar: { color: GOLD, tinta: '#8A6500' },
  por_facturar: { color: GRIS, tinta: '#4B5563' },
  cobradas: { color: EXITO, tinta: EXITO },
};

/** El mismo ancho de columnas en todas las tarjetas, para que los grupos se lean como una sola lista. */
function Columnas() {
  return (
    <colgroup>
      <col />
      <col className="hidden lg:table-column w-[290px]" />
      <col className="hidden sm:table-column w-[215px]" />
      <col className="w-[116px] sm:w-[150px]" />
    </colgroup>
  );
}

// Un encabezado que se toca para reordenar la lista; el icono dice si esa columna manda y en qué dirección.
function Encabezado({ col, texto, orden, onOrden, derecha, className = '' }: {
  col: ColumnaOrden; texto: string; orden: Orden | null; onOrden: (c: ColumnaOrden) => void; derecha?: boolean; className?: string;
}) {
  const dir = orden?.col === col ? orden.dir : null;
  const Icono = dir === null ? ArrowUpDown : dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th
      aria-sort={dir === null ? 'none' : dir === 'asc' ? 'ascending' : 'descending'}
      className={`px-4 py-1 text-xs font-semibold text-muted-foreground ${derecha ? 'text-right' : 'text-left'} ${className}`}
    >
      <button
        type="button"
        onClick={() => onOrden(col)}
        className={`inline-flex items-center gap-1 rounded hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${dir === null ? '' : 'text-foreground'}`}
      >
        {texto}
        <Icono className={`w-3 h-3 ${dir === null ? 'opacity-40' : ''}`} aria-hidden />
      </button>
    </th>
  );
}

interface Props {
  procesos: ProcesoFila[];
  hoy: string;
  onAbrir: (p: ProcesoFila) => void;
  orden: Orden | null;
  onOrden: (c: ColumnaOrden) => void;
}

// Cada grupo es su propia tarjeta, con el encabezado pintado del color del grupo (Sergio pidió que la división entre grupos fuera más evidente).
// En pantalla mediana el avance baja debajo del cliente; en el celular también el cobro.
export default function TablaProcesos({ procesos, hoy, onAbrir, orden, onOrden }: Props) {
  const grupos = agruparFacturas(procesos, hoy, orden);
  // Lo cobrado, cuando sale junto con lo pendiente (al apartar una barra de la gráfica), va plegado al final; solo, se ve abierto.
  const [cobradasAbiertas, setCobradasAbiertas] = useState(false);
  const plegable = grupos.length > 1;
  return (
    <div className="space-y-4">
      {/* Los encabezados de columna van una sola vez, arriba de todas las tarjetas, y ordenan dentro de cada grupo. */}
      <table className="w-full table-fixed text-sm">
        <Columnas />
        <thead>
          <tr>
            <Encabezado col="cliente" texto="Cliente y factura" orden={orden} onOrden={onOrden} />
            <th className="hidden lg:table-cell text-left px-4 py-1 text-xs font-semibold text-muted-foreground">Avance</th>
            <Encabezado col="vencimiento" texto="Cobro" orden={orden} onOrden={onOrden} className="hidden sm:table-cell" />
            <Encabezado col="monto" texto="Monto con IVA" orden={orden} onOrden={onOrden} derecha />
          </tr>
        </thead>
      </table>
      {grupos.map(({ grupo, procesos: filas, totales }) => {
        const plegado = grupo === 'cobradas' && plegable && !cobradasAbiertas;
        const { color, tinta } = COLOR_GRUPO[grupo];
        const Flecha = plegado ? ChevronRight : ChevronDown;
        const titulo = (
          <span className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-left">
            <span className="text-[15px] font-semibold" style={{ color: tinta }}>{TEXTO_GRUPO[grupo]}</span>
            <span className="rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums text-white" style={{ backgroundColor: color === GOLD ? tinta : color }}>{filas.length}</span>
            <span className="text-xs text-muted-foreground">{AYUDA_GRUPO[grupo]}</span>
          </span>
        );
        return (
          <section key={grupo} aria-label={TEXTO_GRUPO[grupo]} className="rounded-xl border bg-card overflow-hidden" style={{ borderColor: `${color}55` }}>
            <div className="flex items-center gap-3 px-4 py-3" style={{ backgroundColor: `${color}${grupo === 'por_programar' ? '24' : '12'}` }}>
              {grupo === 'cobradas' && plegable ? (
                <button type="button" aria-expanded={!plegado} onClick={() => setCobradasAbiertas(v => !v)} className="flex items-center gap-1.5 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
                  <Flecha className="w-4 h-4" style={{ color: tinta }} aria-hidden />{titulo}
                </button>
              ) : titulo}
              {/* Pesos y dólares no se suman: cada moneda va en su renglón en el celular y con «+» en pantalla grande. */}
              <span className="ml-auto flex flex-col sm:flex-row items-end sm:gap-1 text-right text-[15px] font-semibold tabular-nums whitespace-nowrap" style={{ color: tinta }}>
                {totales.map((t, i) => <span key={t.currency}>{i > 0 && <span className="hidden sm:inline">+ </span>}{fmtCurrency(t.monto, t.currency)}</span>)}
              </span>
            </div>
            {!plegado && (
              <table className="w-full table-fixed text-sm">
                <Columnas />
                <tbody className="divide-y divide-border border-t" style={{ borderTopColor: `${color}33` }}>
                  {filas.map(p => <Fila key={p.id} p={p} grupo={grupo} hoy={hoy} onAbrir={onAbrir} />)}
                </tbody>
              </table>
            )}
          </section>
        );
      })}
    </div>
  );
}

function Fila({ p, grupo, hoy, onAbrir }: { p: ProcesoFila; grupo: Grupo; hoy: string; onAbrir: (p: ProcesoFila) => void }) {
  const cliente = p.client ?? p.legalName ?? p.dealName ?? p.projectCode?.trim() ?? 'Sin cliente';
  // La razón social solo se repite si dice algo distinto del nombre del cliente.
  const razon = p.legalName && p.legalName.trim().toLowerCase() !== cliente.trim().toLowerCase() ? p.legalName : undefined;
  const segunda = [p.invoiceNumber, razon, p.projectCode?.trim()].filter(Boolean).join(', ');
  const cobrada = grupo === 'cobradas';
  return (
    <tr
      className="hover:bg-muted/20 cursor-pointer transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2"
      tabIndex={0}
      onClick={() => onAbrir(p)}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onAbrir(p); } }}
    >
      <td className="px-4 py-2.5">
        <p className="leading-tight">
          <span className={`font-medium ${cobrada ? 'text-muted-foreground' : ''}`}>{cliente}</span>
          {p.dealName && p.dealName !== cliente && <span className="text-muted-foreground ml-1.5">{p.dealName}</span>}
        </p>
        {segunda && <p className="text-xs text-muted-foreground">{segunda}</p>}
        {/* En pantalla chica no caben las columnas de avance y cobro: van debajo del cliente. */}
        <div className="lg:hidden mt-1.5"><LineaPasos p={p} grupo={grupo} /></div>
        <div className="sm:hidden mt-1"><FechaCobro p={p} hoy={hoy} compacta /></div>
      </td>
      <td className="hidden lg:table-cell px-4 py-2.5"><LineaPasos p={p} grupo={grupo} /></td>
      <td className="hidden sm:table-cell px-4 py-2.5 whitespace-nowrap"><FechaCobro p={p} hoy={hoy} /></td>
      <td className={`px-4 py-2.5 text-right tabular-nums font-medium whitespace-nowrap ${cobrada ? 'text-muted-foreground' : ''}`}>{fmtCurrency(p.collectionAmount, p.currency)}</td>
    </tr>
  );
}
