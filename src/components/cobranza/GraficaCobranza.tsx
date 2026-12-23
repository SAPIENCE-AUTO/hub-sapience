import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmtCurrency } from '@/lib/format';
import { EXITO, GOLD, INFO, PELIGRO, ALERTA, TEAL, TEAL_2 } from '@/lib/toolColors';
import { fmtCompacto, serieMensual, type Moneda, type ProcesoResumen } from '@/lib/cobranza/resumen';
import {
  TIPOS_GRAFICA, cifraCorta, mesCorto, nombreMes, serieAntiguedad, serieDiasDePago, serieLoQueViene, seriePorCliente, ventanaDeMeses,
  TEXTO_GRUPO, type ProcesoTablero, type Seleccion, type TipoGrafica,
} from '@/lib/cobranza/tablero';

interface Props {
  procesos: (ProcesoResumen & ProcesoTablero)[];
  hoy: string;
  moneda: Moneda;
  tipo: TipoGrafica;
  onTipo: (t: TipoGrafica) => void;
  /** Lo que está apartado en la lista (las demás barras se atenúan). */
  seleccion: Seleccion | null;
  onElegir: (s: Seleccion) => void;
  /** Hay filtros puestos: cambia el aviso de gráfica vacía. */
  filtrada: boolean;
}

const EJE = { fontSize: 11, fill: 'hsl(var(--muted-foreground))' };
const nombreMoneda = (m: Moneda) => (m === 'MXN' ? 'pesos' : 'dólares');

interface FilaTooltip { texto: string; valor: string; color?: string }

function CajaTooltip({ titulo, filas, pie }: { titulo: string; filas: FilaTooltip[]; pie?: string }) {
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-sm space-y-1 max-w-[260px]">
      <p className="font-semibold">{titulo}</p>
      {filas.map(f => (
        <p key={f.texto} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            {f.color && <span className="inline-block h-2 w-2 rounded-sm" style={{ backgroundColor: f.color }} />}{f.texto}
          </span>
          <span className="tabular-nums font-medium">{f.valor}</span>
        </p>
      ))}
      {pie && <p className="text-muted-foreground pt-0.5">{pie}</p>}
    </div>
  );
}

function Leyenda({ series }: { series: { texto: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {series.map(s => <span key={s.texto} className="inline-flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: s.color }} />{s.texto}</span>)}
    </div>
  );
}

/** La cifra en la punta de la barra, en un solo renglón (la etiqueta de recharts la parte al ancho de la barra: «$3.6 / M»). */
function etiqueta(posicion: 'top' | 'right', texto: (v: number) => string) {
  return (props: any) => {
    const v = Number(props.value);
    if (!(v > 0)) return null;
    const x = Number(props.x), y = Number(props.y), w = Number(props.width), h = Number(props.height);
    return posicion === 'top'
      ? <text x={x + w / 2} y={y - 5} textAnchor="middle" fontSize={11} fill="hsl(var(--foreground))">{texto(v)}</text>
      : <text x={x + w + 5} y={y + h / 2} dominantBaseline="central" fontSize={11} fill="hsl(var(--foreground))">{texto(v)}</text>;
  };
}

/** El total de cada barra va en la punta: sobre lo por vencer si tiene, si no sobre lo vencido. */
function conEtiquetas<T extends { vencido: number; porVencer: number }>(barras: T[]) {
  return barras.map(b => {
    const total = b.vencido + b.porVencer;
    return { ...b, total, etqPorVencer: b.porVencer > 0 ? total : 0, etqVencido: b.porVencer > 0 ? 0 : total };
  });
}

function Vacio({ texto }: { texto: string }) {
  return <div className="flex h-full min-h-[220px] items-center justify-center px-6 text-center text-sm text-muted-foreground">{texto}</div>;
}

// La gráfica de arriba de Cobranza en cinco tipos (docs/cobranza.md, «Gráfica»). Tocar una barra (en celular también) abre la ventana con sus facturas;
// la pantalla decide qué hacer con lo tocado (`onElegir`). Los colores son los mismos de la lista: rojo vencido, azul por vencer, verde cobrado.
export default function GraficaCobranza({ procesos, hoy, moneda, tipo, onTipo, seleccion, onElegir, filtrada }: Props) {
  const [todoElHistorial, setTodoElHistorial] = useState(false);
  const ayuda = TIPOS_GRAFICA.find(t => t.id === tipo)!.ayuda;
  const mesHoy = hoy.slice(0, 7);

  const mensual = useMemo(() => {
    const serie = serieMensual(procesos, hoy, moneda).map(p => ({ ...p, etiqueta: mesCorto(p.mes) }));
    return todoElHistorial ? { serie, recortada: false } : ventanaDeMeses(serie, hoy);
  }, [procesos, hoy, moneda, todoElHistorial]);
  const viene = useMemo(() => serieLoQueViene(procesos, hoy, moneda), [procesos, hoy, moneda]);
  const clientes = useMemo(() => seriePorCliente(procesos, hoy, moneda), [procesos, hoy, moneda]);
  const antiguedad = useMemo(() => serieAntiguedad(procesos, hoy, moneda), [procesos, hoy, moneda]);
  const pago = useMemo(() => serieDiasDePago(procesos, hoy), [procesos, hoy]);

  // Lo apartado en la lista se ve fuerte; lo demás, atenuado.
  const opacidad = (activa: boolean) => (!seleccion || seleccion.tipo !== tipo ? 1 : activa ? 1 : 0.3);

  let cuerpo: React.ReactNode;
  let leyenda: { texto: string; color: string }[] = [];
  let nota: React.ReactNode = null;
  // Las de barras verticales crecen hasta llenar el recuadro (en pantalla ancha va junto a la tarjeta); las de clientes miden según cuántos hay.
  const llena = tipo === 'mes' || tipo === 'viene' || tipo === 'antiguedad';

  if (tipo === 'mes') {
    leyenda = [{ texto: 'Cobrado', color: EXITO }, { texto: 'Vencido', color: PELIGRO }, { texto: 'Esta semana', color: ALERTA }, { texto: 'Por vencer', color: INFO }];
    const datos = mensual.serie;
    const sel = seleccion?.tipo === 'mes' ? seleccion.mes : null;
    const elegir = (d?: (typeof datos)[number]) => { if (d) onElegir({ tipo: 'mes', mes: d.mes, moneda }); };
    cuerpo = datos.length === 0 ? <Vacio texto={filtrada ? 'Nada que graficar con estos filtros.' : 'Todavía no hay facturas con fecha de pago.'} /> : (
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={datos} margin={{ top: 18, right: 8, left: 0, bottom: 0 }} barCategoryGap="28%"
          onClick={(e: any) => elegir(datos.find(x => x.etiqueta === e?.activeLabel))}
          style={{ cursor: 'pointer', outline: 'none' }}
        >
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey="etiqueta" tick={EJE} stroke="hsl(var(--border))" tickLine={false} interval="preserveStartEnd" minTickGap={8} />
          <YAxis tick={EJE} tickFormatter={fmtCompacto} width={58} tickLine={false} axisLine={false} />
          <Tooltip cursor={{ fill: 'hsl(var(--muted) / 0.5)' }} content={({ active, payload }: any) => {
            if (!active || !payload?.length) return null;
            const d = payload[0].payload as (typeof datos)[number];
            const filas = [
              { texto: 'Cobrado', v: d.cobrado, color: EXITO }, { texto: 'Vencido', v: d.atrasado, color: PELIGRO },
              { texto: 'Esta semana', v: d.semana, color: ALERTA }, { texto: 'Por vencer', v: d.porVencer, color: INFO },
            ].filter(f => f.v > 0).map(f => ({ texto: f.texto, valor: fmtCurrency(f.v, moneda), color: f.color }));
            return <CajaTooltip titulo={nombreMes(d.mes, true)} filas={filas} pie="Toca para ver sus facturas" />;
          }} />
          <ReferenceLine x={mesCorto(mesHoy)} stroke={GOLD} strokeDasharray="3 3" strokeWidth={1.5} label={{ value: 'Hoy', position: 'top', fill: TEAL_2, fontSize: 11 }} />
          {(['cobrado', 'atrasado', 'semana', 'porVencer'] as const).map((clave, i) => (
            <Bar key={clave} dataKey={clave} onClick={(b: any) => elegir(b?.payload)} stackId="m" fill={[EXITO, PELIGRO, ALERTA, INFO][i]} stroke="hsl(var(--card))" strokeWidth={1} radius={i === 3 ? [3, 3, 0, 0] : undefined}>
              {datos.map(d => <Cell key={d.mes} fillOpacity={opacidad(d.mes === sel)} />)}
            </Bar>
          ))}
        </BarChart>
      </ResponsiveContainer>
    );
    nota = (mensual.recortada || todoElHistorial) && (
      <button type="button" onClick={() => setTodoElHistorial(v => !v)} className="text-xs underline underline-offset-2" style={{ color: TEAL }}>
        {todoElHistorial ? 'Ver solo 12 meses atrás y 6 adelante' : 'Ver todo el historial'}
      </button>
    );
  } else if (tipo === 'viene') {
    leyenda = [{ texto: 'Vencido', color: PELIGRO }, { texto: 'Por vencer', color: INFO }];
    const datos = conEtiquetas(viene.barras);
    const sel = seleccion?.tipo === 'viene' ? seleccion.clave : null;
    const hayAlgo = datos.some(d => d.total > 0);
    const elegir = (d?: (typeof datos)[number]) => { if (d && d.cuenta > 0) onElegir({ tipo: 'viene', clave: d.clave, moneda }); };
    cuerpo = !hayAlgo ? <Vacio texto={filtrada ? 'Nada por cobrar con estos filtros.' : 'Nada por cobrar.'} /> : (
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={datos} margin={{ top: 22, right: 8, left: 0, bottom: 0 }} barCategoryGap="22%"
          onClick={(e: any) => elegir(datos.find(x => x.etiqueta === e?.activeLabel))}
          style={{ cursor: 'pointer', outline: 'none' }}
        >
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey="etiqueta" tick={EJE} stroke="hsl(var(--border))" tickLine={false} interval={0} />
          <YAxis tick={EJE} tickFormatter={fmtCompacto} width={58} tickLine={false} axisLine={false} />
          <Tooltip cursor={{ fill: 'hsl(var(--muted) / 0.5)' }} content={({ active, payload }: any) => {
            if (!active || !payload?.length) return null;
            const d = payload[0].payload as (typeof datos)[number];
            const titulo = d.clave === 'vencido' ? 'Todo lo vencido' : d.clave === 'despues' ? 'Después' : d.clave === mesHoy ? `Lo que queda de ${nombreMes(d.clave)}` : nombreMes(d.clave, true);
            return <CajaTooltip titulo={titulo} filas={[{ texto: `${d.cuenta} ${d.cuenta === 1 ? 'factura' : 'facturas'}`, valor: fmtCurrency(d.total, moneda) }]} pie={d.cuenta ? 'Toca para ver cuáles' : undefined} />;
          }} />
          <Bar dataKey="vencido" onClick={(b: any) => elegir(b?.payload)} stackId="v" fill={PELIGRO}>
            {datos.map(d => <Cell key={d.clave} fillOpacity={opacidad(d.clave === sel)} />)}
            <LabelList dataKey="etqVencido" content={etiqueta('top', v => cifraCorta(v, moneda))} />
          </Bar>
          <Bar dataKey="porVencer" onClick={(b: any) => elegir(b?.payload)} stackId="v" fill={INFO} radius={[3, 3, 0, 0]}>
            {datos.map(d => <Cell key={d.clave} fillOpacity={opacidad(d.clave === sel)} />)}
            <LabelList dataKey="etqPorVencer" content={etiqueta('top', v => cifraCorta(v, moneda))} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    );
    if (viene.sinFecha.cuenta > 0) nota = <span className="text-xs text-muted-foreground">Sin fecha de pago: {fmtCurrency(viene.sinFecha.monto, moneda)} en {viene.sinFecha.cuenta} {viene.sinFecha.cuenta === 1 ? 'factura' : 'facturas'} (no entran en la gráfica).</span>;
  } else if (tipo === 'cliente') {
    leyenda = [{ texto: 'Vencido', color: PELIGRO }, { texto: 'Por vencer', color: INFO }];
    const datos = conEtiquetas(clientes).map(c => ({ ...c, etiqueta: c.cliente }));
    const sel = seleccion?.tipo === 'cliente' ? seleccion.nombre : null;
    const alto = Math.max(160, datos.length * 30 + 24);
    const elegir = (d?: (typeof datos)[number]) => { if (d) onElegir({ tipo: 'cliente', claves: d.claves, nombre: d.cliente, moneda }); };
    cuerpo = datos.length === 0 ? <Vacio texto={filtrada ? 'Nada por cobrar con estos filtros.' : 'Nada por cobrar.'} /> : (
      <ResponsiveContainer width="100%" height={alto}>
        <BarChart
          data={datos} layout="vertical" margin={{ top: 4, right: 72, left: 0, bottom: 0 }} barCategoryGap="24%"
          onClick={(e: any) => elegir(datos.find(x => x.etiqueta === e?.activeLabel))}
          style={{ cursor: 'pointer', outline: 'none' }}
        >
          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="hsl(var(--border))" />
          <XAxis type="number" tick={EJE} tickFormatter={fmtCompacto} tickLine={false} axisLine={false} />
          <YAxis type="category" dataKey="etiqueta" tick={EJE} width={118} tickLine={false} axisLine={false} interval={0}
            tickFormatter={(v: string) => (v.length > 17 ? `${v.slice(0, 16)}…` : v)} />
          <Tooltip cursor={{ fill: 'hsl(var(--muted) / 0.5)' }} content={({ active, payload }: any) => {
            if (!active || !payload?.length) return null;
            const d = payload[0].payload as (typeof datos)[number];
            const filas = [{ texto: 'Vencido', v: d.vencido, color: PELIGRO }, { texto: 'Por vencer', v: d.porVencer, color: INFO }]
              .filter(f => f.v > 0).map(f => ({ texto: f.texto, valor: fmtCurrency(f.v, moneda), color: f.color }));
            return <CajaTooltip titulo={d.cliente} filas={filas} pie={`${d.cuenta} ${d.cuenta === 1 ? 'factura' : 'facturas'}. Toca para ver cuáles`} />;
          }} />
          <Bar dataKey="vencido" onClick={(b: any) => elegir(b?.payload)} stackId="c" fill={PELIGRO}>
            {datos.map(d => <Cell key={d.clave} fillOpacity={opacidad(d.cliente === sel)} />)}
            <LabelList dataKey="etqVencido" content={etiqueta('right', v => cifraCorta(v, moneda))} />
          </Bar>
          <Bar dataKey="porVencer" onClick={(b: any) => elegir(b?.payload)} stackId="c" fill={INFO} radius={[0, 3, 3, 0]}>
            {datos.map(d => <Cell key={d.clave} fillOpacity={opacidad(d.cliente === sel)} />)}
            <LabelList dataKey="etqPorVencer" content={etiqueta('right', v => cifraCorta(v, moneda))} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    );
  } else if (tipo === 'antiguedad') {
    leyenda = [{ texto: 'Vencido, hace cuántos días', color: PELIGRO }, { texto: 'Por vencer, en cuántos días', color: INFO }];
    const datos = conEtiquetas(antiguedad);
    const sel = seleccion?.tipo === 'antiguedad' ? seleccion.grupo : null;
    const elegir = (d?: (typeof datos)[number]) => { if (d && d.cuenta > 0) onElegir({ tipo: 'antiguedad', grupo: d.grupo, moneda }); };
    cuerpo = !datos.some(d => d.total > 0) ? <Vacio texto={filtrada ? 'Nada por cobrar con estos filtros.' : 'Nada por cobrar.'} /> : (
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={datos} margin={{ top: 22, right: 8, left: 0, bottom: 0 }} barCategoryGap="22%"
          onClick={(e: any) => elegir(datos.find(x => x.etiqueta === e?.activeLabel))}
          style={{ cursor: 'pointer', outline: 'none' }}
        >
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey="etiqueta" tick={{ ...EJE, fontSize: 10 }} stroke="hsl(var(--border))" tickLine={false} interval={0} />
          <YAxis tick={EJE} tickFormatter={fmtCompacto} width={58} tickLine={false} axisLine={false} />
          <ReferenceLine x="En 0-30" stroke={GOLD} strokeDasharray="3 3" strokeWidth={1.5} label={{ value: 'Hoy', position: 'top', fill: TEAL_2, fontSize: 11 }} ifOverflow="extendDomain" />
          <Tooltip cursor={{ fill: 'hsl(var(--muted) / 0.5)' }} content={({ active, payload }: any) => {
            if (!active || !payload?.length) return null;
            const d = payload[0].payload as (typeof datos)[number];
            return <CajaTooltip titulo={TEXTO_GRUPO[d.grupo]} filas={[{ texto: `${d.cuenta} ${d.cuenta === 1 ? 'factura' : 'facturas'}`, valor: fmtCurrency(d.total, moneda) }]} pie={d.cuenta ? 'Toca para ver cuáles' : undefined} />;
          }} />
          <Bar dataKey="vencido" onClick={(b: any) => elegir(b?.payload)} stackId="a" fill={PELIGRO}>
            {datos.map(d => <Cell key={d.grupo} fillOpacity={opacidad(d.grupo === sel)} />)}
            <LabelList dataKey="etqVencido" content={etiqueta('top', v => cifraCorta(v, moneda))} />
          </Bar>
          <Bar dataKey="porVencer" onClick={(b: any) => elegir(b?.payload)} stackId="a" fill={INFO} radius={[3, 3, 0, 0]}>
            {datos.map(d => <Cell key={d.grupo} fillOpacity={opacidad(d.grupo === sel)} />)}
            <LabelList dataKey="etqPorVencer" content={etiqueta('top', v => cifraCorta(v, moneda))} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    );
  } else {
    leyenda = [{ texto: 'Lo típico de cada cliente (la mitad de sus facturas)', color: TEAL }, { texto: 'Lo típico de todos', color: GOLD }];
    const datos = pago.barras.map(b => ({ ...b, etiqueta: b.cliente }));
    const sel = seleccion?.tipo === 'pago' ? seleccion.clave : null;
    const alto = Math.max(160, datos.length * 26 + 30);
    const elegir = (d?: (typeof datos)[number]) => { if (d) onElegir({ tipo: 'pago', clave: d.clave, nombre: d.cliente }); };
    cuerpo = datos.length === 0 ? <Vacio texto="Todavía no hay facturas cobradas con fecha de factura y de cobro." /> : (
      <div className={datos.length > 12 ? 'max-h-[340px] overflow-y-auto pr-1' : undefined}>
        <ResponsiveContainer width="100%" height={alto}>
          <BarChart
            data={datos} layout="vertical" margin={{ top: 16, right: 72, left: 0, bottom: 0 }} barCategoryGap="22%"
            onClick={(e: any) => elegir(datos.find(x => x.etiqueta === e?.activeLabel))}
            style={{ cursor: 'pointer', outline: 'none' }}
          >
            <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="hsl(var(--border))" />
            <XAxis type="number" tick={EJE} tickLine={false} axisLine={false} tickFormatter={(v: number) => `${v} d`} />
            <YAxis type="category" dataKey="etiqueta" tick={EJE} width={118} tickLine={false} axisLine={false} interval={0}
              tickFormatter={(v: string) => (v.length > 17 ? `${v.slice(0, 16)}…` : v)} />
            {pago.general && <ReferenceLine x={pago.general.mediana} stroke={GOLD} strokeWidth={2} strokeDasharray="4 3" label={{ value: `Todos: ${pago.general.mediana} días`, position: 'top', fill: TEAL_2, fontSize: 11 }} />}
            <Tooltip cursor={{ fill: 'hsl(var(--muted) / 0.5)' }} content={({ active, payload }: any) => {
              if (!active || !payload?.length) return null;
              const d = payload[0].payload as (typeof datos)[number];
              return (
                <CajaTooltip
                  titulo={d.cliente}
                  filas={[{ texto: 'La mitad pagó en', valor: `${d.mediana} días o menos` }, { texto: 'La más rápida y la más lenta', valor: `${d.minimo} y ${d.maximo} días` }]}
                  pie={`Con ${d.cuenta} ${d.cuenta === 1 ? 'factura cobrada' : 'facturas cobradas'}. Toca para ver cuáles`}
                />
              );
            }} />
            <Bar dataKey="mediana" onClick={(b: any) => elegir(b?.payload)} fill={TEAL} radius={[0, 3, 3, 0]}>
              {datos.map(d => <Cell key={d.clave} fillOpacity={opacidad(d.clave === sel)} />)}
              <LabelList dataKey="mediana" content={etiqueta('right', v => `${v} días`)} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border bg-card px-4 sm:px-5 py-4 h-full flex flex-col gap-3">
      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar -mx-1 px-1" role="tablist" aria-label="Tipo de gráfica">
        {TIPOS_GRAFICA.map(t => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tipo === t.id}
            onClick={() => onTipo(t.id)}
            className={`flex-shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${tipo === t.id ? 'text-white' : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'}`}
            style={tipo === t.id ? { backgroundColor: TEAL } : undefined}
          >{t.texto}</button>
        ))}
      </div>
      <div className="space-y-1.5">
        <p className="text-xs text-muted-foreground">
          {ayuda[0].toUpperCase() + ayuda.slice(1)}{tipo === 'pago' ? '' : `, en ${nombreMoneda(moneda)} con IVA`}. Toca una barra para ver sus facturas.
        </p>
        <Leyenda series={leyenda} />
      </div>
      <div className={llena ? 'flex-1 min-h-[220px]' : 'min-h-0'}>{cuerpo}</div>
      {nota && <div>{nota}</div>}
    </div>
  );
}
