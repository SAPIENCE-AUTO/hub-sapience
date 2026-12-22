import { useMemo } from 'react';
import { BarChart, Bar, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, ReferenceLine } from 'recharts';
import { fmtCurrency } from '@/lib/format';
import { ALERTA, EXITO, GOLD, INFO, PELIGRO, TEAL_2 } from '@/lib/toolColors';
import { fmtCompacto, serieMensual, type Moneda, type ProcesoResumen } from '@/lib/cobranza/resumen';

const SERIES = [
  { clave: 'cobrado', texto: 'Cobrado', color: EXITO },
  { clave: 'atrasado', texto: 'Atrasado', color: PELIGRO },
  { clave: 'semana', texto: 'Esta semana', color: ALERTA },
  { clave: 'porVencer', texto: 'Por vencer', color: INFO },
] as const;

const etiquetaMes = (mes: string) => new Date(`${mes}-02T12:00:00`).toLocaleDateString('es-MX', { month: 'short', year: '2-digit' });

function TooltipMes({ active, payload, label, moneda }: { active?: boolean; payload?: { dataKey: string; value: number }[]; label?: string; moneda: Moneda }) {
  if (!active || !payload?.length) return null;
  const filas = SERIES.map(s => ({ ...s, valor: payload.find(p => p.dataKey === s.clave)?.value ?? 0 })).filter(f => f.valor > 0);
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-sm space-y-1">
      <p className="font-semibold">{label}</p>
      {filas.map(f => (
        <p key={f.clave} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted-foreground"><span className="inline-block h-2 w-2 rounded-sm" style={{ backgroundColor: f.color }} />{f.texto}</span>
          <span className="tabular-nums font-medium">{fmtCurrency(f.valor, moneda)}</span>
        </p>
      ))}
    </div>
  );
}

interface Props {
  procesos: ProcesoResumen[];
  hoy: string;
  moneda: Moneda;
  /** El mes tocado (YYYY-MM): los demás se atenúan. */
  mes: string | null;
  onMes: (mes: string) => void;
  /** Hay filtros puestos: cambia el aviso de gráfica vacía. */
  filtrada: boolean;
}

// Lo cobrado y lo que falta por cobrar, mes a mes y con los mismos colores que la barra y la lista; «Hoy» marca el mes actual.
export default function GraficaMensual({ procesos, hoy, moneda, mes, onMes, filtrada }: Props) {
  const datos = useMemo(() => serieMensual(procesos, hoy, moneda).map(p => ({ ...p, label: etiquetaMes(p.mes) })), [procesos, hoy, moneda]);
  const mesActual = etiquetaMes(hoy.slice(0, 7));

  if (datos.length === 0) {
    return (
      <div className="rounded-xl border border-border bg-card px-5 py-8 text-center text-sm text-muted-foreground h-full flex items-center justify-center">
        {filtrada ? 'Nada que graficar con estos filtros.' : 'Sin fechas de pago capturadas todavía: la gráfica se llena conforme se registran facturas con fecha de pago.'}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border bg-card px-5 py-4 h-full">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-sm font-semibold">Cobranza por mes <span className="text-xs font-normal text-muted-foreground ml-1">{moneda === 'MXN' ? 'pesos' : 'dólares'} con IVA, según fecha de pago. Toca un mes para ver sus facturas</span></p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {SERIES.map(s => <span key={s.clave} className="inline-flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: s.color }} />{s.texto}</span>)}
        </div>
      </div>
      <div className="mt-3">
        <ResponsiveContainer width="100%" height={210}>
          <BarChart data={datos} margin={{ top: 18, right: 8, left: 0, bottom: 0 }} barCategoryGap="32%">
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
            <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" tickLine={false} />
            <YAxis tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" tickFormatter={fmtCompacto} width={58} tickLine={false} axisLine={false} />
            <Tooltip content={<TooltipMes moneda={moneda} />} cursor={{ fill: 'hsl(var(--muted) / 0.5)' }} />
            <ReferenceLine x={mesActual} stroke={GOLD} strokeDasharray="3 3" strokeWidth={1.5} label={{ value: 'Hoy', position: 'top', fill: TEAL_2, fontSize: 11 }} />
            {SERIES.map((s, i) => (
              <Bar key={s.clave} dataKey={s.clave} stackId="mes" fill={s.color} name={s.texto} stroke="hsl(var(--card))" strokeWidth={1.5} radius={i === SERIES.length - 1 ? [3, 3, 0, 0] : undefined} cursor="pointer" onClick={(d: any) => { const m = d?.payload?.mes ?? d?.mes; if (m) onMes(m); }}>
                {datos.map(d => <Cell key={d.mes} fillOpacity={!mes || d.mes === mes ? 1 : 0.3} />)}
              </Bar>
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
