// Las órdenes de un paso: tarjetas en el celular y una tabla corta en la computadora. Cada una lleva una línea de puntos con
// los cinco momentos de una ODC (creada, aprobada, mandada, con factura, pagada), como la de Cobranza, y dice qué le falta y
// desde cuándo (queLeFalta en src/lib/compras/pasos.ts), en rojo si ya se atrasó. Solo dibuja.
import { Check } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { fmtCurrency } from '../../lib/format';
import { fechaCorta, lineaDeOdc, nombreDelPaso, queLeFalta, textoMontos, HITOS_ODC, PASOS, type MontoMoneda, type Tono } from '../../lib/compras/pasos';
import { COLOR_RUBRO, rubroCorto, type OdcFila } from './odcTipos';
import { IconoPaso } from './OdcPasosVista';

const TEAL = '#0F3D4D';
const EXITO = '#257E55';
const PELIGRO = '#D32222';
const DORADO = '#C9A227';

/** Los cinco momentos de la ODC en puntos: lo hecho en azul, donde va en dorado (rojo si se atrasó) y lo pagado con palomita verde.
 *  Las que van aparte (moderación, equipo, Monday) y las canceladas no siguen ese camino: no llevan línea. */
export function LineaPuntos({ o, hoy }: { o: OdcFila; hoy: string }) {
  if (!PASOS.some((p) => p.clave === o.paso)) return null;
  const l = lineaDeOdc(o, hoy, o.paso);
  if (!l) return null;
  const ultimo = HITOS_ODC.length - 1;
  const avance = l.estado === 'pagada' ? 1 : l.actual / ultimo;
  const acento = l.estado === 'atrasada' ? PELIGRO : DORADO;
  return (
    <span className="inline-block">
      <span className="sr-only">{l.texto}. </span>
      <span className="relative flex items-center justify-between w-[124px] h-4" title={HITOS_ODC.map((h, i) => `${i <= l.actual ? '✓' : '○'} ${h}`).join('\n')} aria-hidden>
        <span className="absolute inset-x-1 top-1/2 -translate-y-1/2 h-0.5 rounded bg-border" />
        <span className="absolute left-1 top-1/2 -translate-y-1/2 h-0.5 rounded" style={{ width: `calc((100% - 8px) * ${avance})`, backgroundColor: TEAL }} />
        {HITOS_ODC.map((h, i) => {
          if (l.estado === 'pagada' && i === ultimo) {
            return <span key={h} className="relative flex items-center justify-center w-4 h-4 rounded-full text-white" style={{ backgroundColor: EXITO }}><Check className="w-3 h-3" strokeWidth={3} /></span>;
          }
          if (l.estado !== 'pagada' && i === l.actual) {
            return <span key={h} className="relative w-3.5 h-3.5 rounded-full border-[3px] border-card" style={{ backgroundColor: acento, boxShadow: `0 0 0 1.5px ${acento}` }} />;
          }
          const lleno = l.estado === 'pagada' || i < l.actual;
          return <span key={h} className="relative w-2 h-2 rounded-full border-[1.5px]" style={lleno ? { backgroundColor: TEAL, borderColor: TEAL } : { backgroundColor: 'hsl(var(--card))', borderColor: 'hsl(var(--muted-foreground) / 0.45)' }} />;
        })}
      </span>
    </span>
  );
}

const COLOR_TONO: Record<Tono, string> = {
  normal: 'text-muted-foreground',
  alerta: 'text-destructive font-semibold',
  bien: 'text-emerald-700 dark:text-emerald-400',
};

/** Las marcas chiquitas junto al número: devuelta, anticipo o cierre, y si es solo para consultar. */
function Marcas({ o }: { o: OdcFila }) {
  const devuelta = o.status === 'Borrador' && !!o.rejectionReason;
  return (
    <>
      {devuelta && <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-destructive/10 text-destructive leading-none">Devuelta</span>}
      {o.orderType === 'Anticipo' && <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300 leading-none">Anticipo</span>}
      {o.orderType === 'Cierre' && <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300 leading-none">Cierre</span>}
      {o.readOnly && <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-muted text-muted-foreground leading-none">Solo consulta</span>}
    </>
  );
}

function PasoChip({ o }: { o: OdcFila }) {
  const enCamino = PASOS.some((p) => p.clave === o.paso);
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
      {enCamino ? <span className="scale-[0.6] -m-1.5"><IconoPaso clave={o.paso} tamano="sm" /></span> : <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/50" />}
      {nombreDelPaso(o.paso)}
    </span>
  );
}

export function OdcTarjeta({ o, hoy, mostrarPaso, seleccionando, seleccionada, onAbrir, onToggle }: {
  o: OdcFila; hoy: string; mostrarPaso: boolean; seleccionando: boolean; seleccionada: boolean;
  onAbrir: (o: OdcFila) => void; onToggle: (id: string) => void;
}) {
  const falta = queLeFalta(o, hoy, o.paso);
  return (
    <div role="button" tabIndex={0}
      onClick={() => (seleccionando ? onToggle(o.id) : onAbrir(o))}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); seleccionando ? onToggle(o.id) : onAbrir(o); } }}
      className={`rounded-2xl border bg-card px-4 py-3 flex flex-col gap-1.5 cursor-pointer active:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${seleccionada ? 'border-[#0F3D4D] ring-1 ring-[#0F3D4D]/30 dark:border-white/50' : 'border-border'}`}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="flex items-center gap-1.5 flex-wrap min-w-0">
          <span className="font-mono text-xs text-muted-foreground">{o.poNumber}</span>
          <Marcas o={o} />
        </span>
        <span className="font-bold text-base tabular-nums whitespace-nowrap">{fmtCurrency(o.totalAmount, o.currency)}</span>
      </div>
      <p className="font-semibold text-[15px] leading-snug break-words">{o.supplierName || 'Sin proveedor'}</p>
      {o.serviceDescription && <p className="text-xs text-muted-foreground line-clamp-2 -mt-1">{o.serviceDescription}</p>}
      <div className="flex items-center gap-1.5 flex-wrap">
        {o.projectCode && <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#0F3D4D]/[0.07] text-[#0F3D4D] dark:bg-white/10 dark:text-white/85">{o.projectCode}</span>}
        {o.category && <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${COLOR_RUBRO[o.category] ?? COLOR_RUBRO.Otros}`}>{rubroCorto(o.category)}</span>}
        {mostrarPaso && <PasoChip o={o} />}
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-dashed border-border pt-2 mt-0.5">
        <span className="min-w-0 flex flex-col gap-1">
          <LineaPuntos o={o} hoy={hoy} />
          <span className={`text-[13px] leading-snug ${COLOR_TONO[falta.tono]}`}>{falta.texto}</span>
        </span>
        {seleccionando
          ? <Checkbox checked={seleccionada} onCheckedChange={() => onToggle(o.id)} onClick={(e) => e.stopPropagation()} className="w-5 h-5 shrink-0" aria-label={`Seleccionar ${o.poNumber}`} />
          : <span className="shrink-0 rounded-lg border border-[#0F3D4D] text-[#0F3D4D] dark:border-white/60 dark:text-white text-xs font-bold px-2.5 py-1">Abrir</span>}
      </div>
    </div>
  );
}

/** El encabezado de un proyecto cuando se agrupa por proyecto. */
export function EncabezadoProyecto({ proyecto, cantidad, montos, nombre }: { proyecto: string; cantidad: number; montos: MontoMoneda[]; nombre?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 px-1 pt-3 pb-1">
      <span className="min-w-0 truncate">
        <span className="font-bold text-sm">{proyecto || 'Sin proyecto'}</span>
        {nombre && <span className="text-xs text-muted-foreground"> {nombre}</span>}
      </span>
      <span className="text-xs text-muted-foreground tabular-nums whitespace-nowrap">{cantidad.toLocaleString('es-MX')} ODC, {textoMontos(montos)}</span>
    </div>
  );
}

export function OdcTabla({ pos, hoy, mostrarPaso, seleccion, puedeSeleccionar, onAbrir, onToggle, onToggleVarias, grupos, nombreProyecto }: {
  pos: OdcFila[]; hoy: string; mostrarPaso: boolean; seleccion: Set<string>; puedeSeleccionar: boolean;
  onAbrir: (o: OdcFila) => void; onToggle: (id: string) => void; onToggleVarias: (ids: string[], agregar: boolean) => void;
  grupos?: { proyecto: string; cantidad: number; montos: MontoMoneda[] }[];
  nombreProyecto: (codigo: string) => string | undefined;
}) {
  const todas = pos.length > 0 && pos.every((o) => seleccion.has(o.id));
  const algunas = pos.some((o) => seleccion.has(o.id));
  const resumenDe = new Map((grupos ?? []).map((g) => [g.proyecto, g]));
  const columnas = puedeSeleccionar ? 7 : 6;
  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-card">
      <table className="w-full min-w-[900px] text-sm">
        <thead className="bg-muted/40 border-b border-border">
          <tr className="text-left text-xs font-semibold text-muted-foreground">
            {puedeSeleccionar && (
              <th className="pl-4 pr-1 py-2.5 w-8">
                <Checkbox checked={todas} onCheckedChange={() => onToggleVarias(pos.map((o) => o.id), !todas)} className={algunas && !todas ? 'opacity-60' : ''} aria-label="Seleccionar todas las que se ven" />
              </th>
            )}
            <th className="px-3 py-2.5 whitespace-nowrap">ODC</th>
            <th className="px-3 py-2.5">Proveedor y concepto</th>
            <th className="px-3 py-2.5 whitespace-nowrap">Proyecto y rubro</th>
            <th className="px-3 py-2.5">Cómo va</th>
            <th className="px-3 py-2.5 text-right whitespace-nowrap">Monto</th>
            <th className="px-3 py-2.5 whitespace-nowrap">Creada por</th>
          </tr>
        </thead>
        <tbody>
          {pos.map((o, i) => {
            const falta = queLeFalta(o, hoy, o.paso);
            const nuevoGrupo = grupos && (i === 0 || (pos[i - 1].projectCode ?? '') !== (o.projectCode ?? ''));
            const g = nuevoGrupo ? resumenDe.get(o.projectCode ?? '') : undefined;
            return [
              nuevoGrupo ? (
                <tr key={`g-${o.projectCode ?? ''}-${i}`} className="bg-muted/30 border-b border-border">
                  <td colSpan={columnas} className="px-4 py-1.5">
                    <EncabezadoProyecto proyecto={o.projectCode ?? ''} cantidad={g?.cantidad ?? 0} montos={g?.montos ?? []} nombre={nombreProyecto(o.projectCode ?? '')} />
                  </td>
                </tr>
              ) : null,
              <tr key={o.id} onClick={() => onAbrir(o)}
                className={`border-b border-border last:border-0 cursor-pointer hover:bg-muted/30 ${seleccion.has(o.id) ? 'bg-primary/5' : ''}`}>
                {puedeSeleccionar && (
                  <td className="pl-4 pr-1 py-2.5 align-top" onClick={(e) => e.stopPropagation()}>
                    <Checkbox checked={seleccion.has(o.id)} onCheckedChange={() => onToggle(o.id)} aria-label={`Seleccionar ${o.poNumber}`} />
                  </td>
                )}
                <td className="px-3 py-2.5 align-top whitespace-nowrap">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-xs font-medium text-muted-foreground">{o.poNumber}</span>
                    <Marcas o={o} />
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">{fechaCorta(o.issueDate, hoy)}</div>
                </td>
                <td className="px-3 py-2.5 align-top max-w-[320px]">
                  <div className="font-medium leading-snug">{o.supplierName || 'Sin proveedor'}</div>
                  {o.serviceDescription && <div className="text-xs text-muted-foreground truncate">{o.serviceDescription}</div>}
                </td>
                <td className="px-3 py-2.5 align-top whitespace-nowrap">
                  <div className="text-xs font-semibold">{o.projectCode ?? 'Sin proyecto'}</div>
                  {o.category && <span className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium border ${COLOR_RUBRO[o.category] ?? COLOR_RUBRO.Otros}`}>{rubroCorto(o.category)}</span>}
                </td>
                <td className="px-3 py-2.5 align-top">
                  <LineaPuntos o={o} hoy={hoy} />
                  <div className={`text-[13px] leading-snug ${COLOR_TONO[falta.tono]}`}>{falta.texto}</div>
                  {mostrarPaso && <PasoChip o={o} />}
                </td>
                <td className="px-3 py-2.5 align-top text-right font-semibold tabular-nums whitespace-nowrap">{fmtCurrency(o.totalAmount, o.currency)}</td>
                <td className="px-3 py-2.5 align-top text-xs text-muted-foreground whitespace-nowrap">{o.createdByName ?? o.createdBy?.split('@')[0] ?? ''}</td>
              </tr>,
            ];
          })}
        </tbody>
      </table>
    </div>
  );
}
