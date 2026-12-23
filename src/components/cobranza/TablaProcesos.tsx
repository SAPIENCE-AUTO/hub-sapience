import { useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, CalendarCheck, Check, ChevronDown, ChevronRight } from 'lucide-react';
import { fmtCurrency } from '@/lib/format';
import { EXITO, GOLD, GRIS, PELIGRO, TEAL } from '@/lib/toolColors';
import { lineaDePasos } from '@/lib/cobranza/lineaDePasos';
import { AYUDA_GRUPO, TEXTO_GRUPO, agruparFacturas, fechaDeFila, type Grupo } from '@/lib/cobranza/grupos';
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
// Debajo, el paso en que va y lo que sigue; en lo cobrado, solo la línea con la palomita (el grupo ya dice «Cobradas»).
function LineaPasos({ p, grupo }: { p: ProcesoFila; grupo: Grupo }) {
  const l = lineaDePasos(p, { pagada: grupo === 'cobradas', atrasada: grupo === 'atrasadas' });
  const ultimo = l.pasos.length - 1;
  const avance = ultimo > 0 ? (l.estado === 'pagada' ? 1 : l.actual / ultimo) : 0;
  const ACENTO = l.estado === 'atrasada' ? PELIGRO : '#C9A227';
  return (
    <div className="min-w-0">
      <div className="relative flex items-center justify-between w-[150px] h-4" title={`Paso ${l.actual + 1} de ${l.pasos.length}`} aria-hidden>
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
      {(l.titulo || l.sigue) && (
        <p className="text-xs mt-1 md:truncate">
          {l.titulo
            ? <><span className="font-medium">{l.titulo}</span>{l.sigue && <span className="text-muted-foreground"> → {l.sigue}</span>}</>
            : <span className="text-muted-foreground">Sigue: {l.sigue}</span>}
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

const PUNTO_GRUPO: Record<Grupo, string> = { atrasadas: PELIGRO, programadas: TEAL, por_programar: GOLD, por_facturar: GRIS, cobradas: EXITO };

// Un encabezado que se toca para reordenar la lista; el icono dice si esa columna manda y en qué dirección.
function Encabezado({ col, texto, orden, onOrden, derecha, className = '' }: {
  col: ColumnaOrden; texto: string; orden: Orden | null; onOrden: (c: ColumnaOrden) => void; derecha?: boolean; className?: string;
}) {
  const dir = orden?.col === col ? orden.dir : null;
  const Icono = dir === null ? ArrowUpDown : dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th
      aria-sort={dir === null ? 'none' : dir === 'asc' ? 'ascending' : 'descending'}
      className={`px-4 py-2.5 text-xs font-semibold text-muted-foreground ${derecha ? 'text-right' : 'text-left'} ${className}`}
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

// En pantalla chica el vencimiento pasa debajo del cliente y la fase se esconde (se ve al abrir la factura), para que quepan el monto y los días.
export default function TablaProcesos({ procesos, hoy, onAbrir, orden, onOrden }: Props) {
  const grupos = agruparFacturas(procesos, hoy, orden);
  // Lo cobrado, cuando sale junto con lo pendiente (al apartar una barra de la gráfica), va plegado al final; solo, se ve abierto.
  const [cobradasAbiertas, setCobradasAbiertas] = useState(false);
  const plegable = grupos.length > 1;
  return (
    <div className="border border-border rounded-xl overflow-x-auto bg-card">
      <table className="w-full text-sm">
        <thead className="bg-muted/40">
          <tr>
            <Encabezado col="cliente" texto="Cliente y factura" orden={orden} onOrden={onOrden} />
            <th className="hidden md:table-cell text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground">Avance</th>
            <Encabezado col="vencimiento" texto="Cobro" orden={orden} onOrden={onOrden} className="hidden sm:table-cell" />
            <Encabezado col="monto" texto="Monto con IVA" orden={orden} onOrden={onOrden} derecha />
          </tr>
        </thead>
        {grupos.map(({ grupo, procesos: filas, totales }) => {
          const plegado = grupo === 'cobradas' && plegable && !cobradasAbiertas;
          const rojo = grupo === 'atrasadas';
          const Flecha = plegado ? ChevronRight : ChevronDown;
          const encabezado = (
            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-left">
              <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: PUNTO_GRUPO[grupo] }} aria-hidden />
              <span className="font-semibold" style={rojo ? { color: PELIGRO } : undefined}>{TEXTO_GRUPO[grupo]}</span>
              <span className="text-xs text-muted-foreground">{filas.length} {filas.length === 1 ? 'factura' : 'facturas'}, {AYUDA_GRUPO[grupo]}</span>
            </span>
          );
          return (
            <tbody key={grupo} className="divide-y divide-border border-t border-border">
              <tr style={{ backgroundColor: rojo ? 'rgba(211, 34, 34, 0.06)' : 'hsl(var(--muted) / 0.35)' }}>
                <td colSpan={4} className="px-4 py-2">
                  <div className="flex items-center gap-3">
                    {grupo === 'cobradas' && plegable ? (
                      <button type="button" aria-expanded={!plegado} onClick={() => setCobradasAbiertas(v => !v)} className="flex items-center gap-1 rounded hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
                        <Flecha className="w-4 h-4 text-muted-foreground" aria-hidden />{encabezado}
                      </button>
                    ) : encabezado}
                    {/* Pesos y dólares no se suman: cada moneda va en su renglón en el celular y con «+» en pantalla grande. */}
                    <span className="ml-auto flex flex-col sm:flex-row items-end sm:gap-1 text-right font-semibold tabular-nums whitespace-nowrap" style={rojo ? { color: PELIGRO } : undefined}>
                      {totales.map((t, i) => <span key={t.currency}>{i > 0 && <span className="hidden sm:inline">+ </span>}{fmtCurrency(t.monto, t.currency)}</span>)}
                    </span>
                  </div>
                </td>
              </tr>
              {!plegado && filas.map(p => <Fila key={p.id} p={p} grupo={grupo} hoy={hoy} onAbrir={onAbrir} />)}
            </tbody>
          );
        })}
      </table>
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
        <div className="md:hidden mt-1.5"><LineaPasos p={p} grupo={grupo} /></div>
        <div className="sm:hidden mt-1"><FechaCobro p={p} hoy={hoy} compacta /></div>
      </td>
      <td className="hidden md:table-cell px-4 py-2.5"><LineaPasos p={p} grupo={grupo} /></td>
      <td className="hidden sm:table-cell px-4 py-2.5 whitespace-nowrap"><FechaCobro p={p} hoy={hoy} /></td>
      <td className={`px-4 py-2.5 text-right tabular-nums font-medium whitespace-nowrap ${cobrada ? 'text-muted-foreground' : ''}`}>{fmtCurrency(p.collectionAmount, p.currency)}</td>
    </tr>
  );
}
