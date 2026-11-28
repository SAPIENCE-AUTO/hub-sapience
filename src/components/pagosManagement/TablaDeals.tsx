import { Fragment, useState } from 'react';
import { CalendarDays, ChevronDown, ChevronRight, Plus } from 'lucide-react';
import { CLASE_BOTON_SUAVE, TEXTO_ALERTA } from '@/components/payments/estilos';
import { estadoDeDeal, type ResumenDeal } from '../../lib/pagosManagement/reparto';
import { TEAL } from '../../lib/toolColors';
import { COLOR_ESTADO_DEAL, COLOR_ESTADO_REPARTO, ETIQUETA_ESTADO, ETIQUETA_ESTADO_DEAL, fmtFecha, fmtMonto, fmtPct, fmtUnidades } from './formato';
import { BarraProgreso, CLASE_TH, ENCABEZADO_TABLA, Pildora, PildoraEstadoDeal, PildoraEstadoReparto, PuntoColor, tinte } from './estilo';

const CODIGOS_VISIBLES = 3;

/** Cuánto de lo cotizado ya está repartido entre proyectos: la píldora con el estado, la barra con el porcentaje y cuánto queda (o cuánto se pasa). */
function EstadoYBarraDeal({ resumen }: { resumen: ResumenDeal }) {
  const estado = estadoDeDeal(resumen);
  const color = COLOR_ESTADO_DEAL[estado];
  const moneda = resumen.deal.moneda;
  return (
    <div className="space-y-1.5" title={ETIQUETA_ESTADO_DEAL[estado]}>
      <PildoraEstadoDeal estado={estado} />
      <div className="flex items-center gap-2">
        <BarraProgreso pct={resumen.porcentaje} color={color} alto="h-2.5" className="w-28 shrink-0" />
        <span className="whitespace-nowrap text-xs font-bold tabular-nums" style={{ color }}>{fmtPct(resumen.porcentaje)}</span>
      </div>
      <p className="text-[11px] tabular-nums text-muted-foreground" style={estado === 'excedido' ? { color: TEXTO_ALERTA, fontWeight: 600 } : undefined}>
        {estado === 'excedido' ? `Se pasa ${fmtMonto(-resumen.disponible, moneda)}` : estado === 'completo' ? 'Todo repartido' : `Quedan ${fmtMonto(resumen.disponible, moneda)}`}
      </p>
    </div>
  );
}

/**
 * Los deals con Management cotizado: cuánto de lo cotizado ya está repartido entre proyectos (el porcentaje) y qué proyectos lo forman. La franja de color de la
 * izquierda es el estado del deal. Tocar un renglón muestra sus proyectos, con lo que se lleva cada uno; desde ahí se abre un proyecto o se le asigna otro al deal.
 */
export function TablaDeals({ resumenes, onAbrirProyecto, onAgregar, puedeAgregar }: {
  resumenes: ResumenDeal[];
  onAbrirProyecto: (projectId: string) => void;
  onAgregar: (dealId: string) => void;
  puedeAgregar: boolean;
}) {
  const [abiertos, setAbiertos] = useState<ReadonlySet<string>>(new Set());
  const alternar = (id: string) => setAbiertos((actual) => {
    const nuevo = new Set(actual);
    if (nuevo.has(id)) nuevo.delete(id); else nuevo.add(id);
    return nuevo;
  });

  return (
    <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
      <div className="max-h-[620px] overflow-auto">
        <table className="w-full min-w-[860px] border-collapse text-[13px]">
          <thead>
            <tr>
              {['Deal', 'Cotizado', 'Repartido en proyectos', 'Proyectos'].map((t, i) => (
                <th key={t} scope="col" style={ENCABEZADO_TABLA} className={`${CLASE_TH} ${i === 1 ? 'text-right' : 'text-left'}`}>{t}</th>
              ))}
              <th scope="col" style={ENCABEZADO_TABLA} className="sticky top-0 z-10 w-8 border-b" />
            </tr>
          </thead>
          <tbody>
            {resumenes.map((r) => {
              const id = r.deal.dealId;
              const abierto = abiertos.has(id);
              const color = COLOR_ESTADO_DEAL[estadoDeDeal(r)];
              return (
                <Fragment key={id}>
                  <tr onClick={() => alternar(id)} className={`cursor-pointer border-b transition-colors hover:bg-[#0F3D4D]/[0.04] ${abierto ? 'bg-[#0F3D4D]/[0.04]' : ''}`}>
                    <td className="px-4 py-3" style={{ boxShadow: `inset 4px 0 0 ${color}` }}>
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <button type="button" aria-expanded={abierto} onClick={(e) => { e.stopPropagation(); alternar(id); }} className="text-left text-sm font-bold hover:underline">{r.deal.nombre}</button>
                        {r.deal.cliente && <span className="text-xs text-muted-foreground">{r.deal.cliente}</span>}
                      </div>
                      {(r.deal.unidades.length > 0 || r.deal.inicio) && (
                        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          {r.deal.inicio && <Pildora color={TEAL} title="Fecha de aprobación del deal"><CalendarDays className="h-3 w-3" />{fmtFecha(r.deal.inicio)}</Pildora>}
                          {r.deal.unidades.length > 0 && <span className="text-[11px] tabular-nums text-muted-foreground">{fmtUnidades(r.deal.unidades, r.deal.moneda)}</span>}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right text-[15px] font-bold tabular-nums">{fmtMonto(r.deal.cotizado, r.deal.moneda)}</td>
                    <td className="px-4 py-3"><EstadoYBarraDeal resumen={r} /></td>
                    <td className="px-4 py-3">
                      {r.proyectos.length === 0 ? (
                        <span className="text-muted-foreground">Sin proyectos</span>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {r.proyectos.slice(0, CODIGOS_VISIBLES).map((p) => (
                            <span key={p.projectId} className="inline-flex items-center gap-1.5 rounded-full border bg-background px-2 py-0.5 text-xs font-semibold shadow-sm" title={`Reparto: ${ETIQUETA_ESTADO[p.estadoReparto]}`}>
                              <PuntoColor color={COLOR_ESTADO_REPARTO[p.estadoReparto]} className="h-2 w-2" />{p.codigo}
                            </span>
                          ))}
                          {r.proyectos.length > CODIGOS_VISIBLES && (
                            <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground" title={r.proyectos.slice(CODIGOS_VISIBLES).map((p) => p.codigo).join(', ')}>+{r.proyectos.length - CODIGOS_VISIBLES}</span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-2 py-3 text-muted-foreground">{abierto ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</td>
                  </tr>
                  {abierto && (
                    <tr className="border-b" style={{ backgroundColor: tinte(TEAL, 0.04) }}>
                      <td colSpan={5} className="px-4 py-3.5 pl-8">
                        {r.proyectos.length === 0 ? (
                          <p className="text-xs text-muted-foreground">Todavía ningún proyecto se lleva management de este deal.</p>
                        ) : (
                          <ul className="max-w-2xl divide-y overflow-hidden rounded-xl border bg-card shadow-sm">
                            {r.proyectos.map((p) => (
                              <li key={p.projectId}>
                                <button type="button" onClick={() => onAbrirProyecto(p.projectId)} className="flex w-full items-center gap-3 px-3.5 py-2 text-left text-[13px] transition-colors hover:bg-[#0F3D4D]/[0.04]" style={{ boxShadow: `inset 4px 0 0 ${COLOR_ESTADO_REPARTO[p.estadoReparto]}` }}>
                                  <span className="min-w-0 flex-1 break-words font-bold leading-tight">{p.codigo}</span>
                                  <PildoraEstadoReparto estado={p.estadoReparto} />
                                  <span className="min-w-[5.5rem] shrink-0 text-right font-bold tabular-nums">{p.monto > 0 ? fmtMonto(p.monto, r.deal.moneda) : <span className="font-normal text-muted-foreground">Sin monto</span>}</span>
                                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                        {puedeAgregar && (
                          <div className="mt-2.5">
                            <button type="button" className={CLASE_BOTON_SUAVE} onClick={() => onAgregar(id)}><Plus className="h-3.5 w-3.5" />Agregar proyecto</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
