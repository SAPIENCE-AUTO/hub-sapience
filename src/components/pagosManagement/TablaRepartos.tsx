import { AlertTriangle, ChevronRight, Link2 } from 'lucide-react';
import { costoDealDe, esEditado, estadoReparto, etiquetaRubros, montosDe, presupuestoDe, sumaPorcentajes, type ProyectoManagement } from '../../lib/pagosManagement/reparto';
import { ALERTA, GRIS, INFO } from '../../lib/toolColors';
import { COLOR_ESTADO_REPARTO, fmtFecha, fmtMonto, fmtPct } from './formato';
import { Avatar, BarraProgreso, CLASE_TH, ENCABEZADO_TABLA, Pildora, PildoraEstadoReparto } from './estilo';
import { PildoraLineas } from './LineasCotizadas';

const PERSONAS_VISIBLES = 3;

/** El estado del reparto de un proyecto: la píldora con su nombre y, si ya hay algo repartido, la barra con el porcentaje. */
function EstadoYBarra({ proyecto }: { proyecto: ProyectoManagement }) {
  const estado = estadoReparto(proyecto.personas);
  if (estado === 'sinRepartir') return <PildoraEstadoReparto estado={estado} />;
  const color = COLOR_ESTADO_REPARTO[estado];
  const suma = sumaPorcentajes(proyecto.personas);
  return (
    <div className="space-y-1.5">
      <PildoraEstadoReparto estado={estado} />
      <div className="flex items-center gap-2">
        <BarraProgreso pct={suma} color={color} alto="h-2.5" className="w-28 shrink-0" />
        <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-bold tabular-nums" style={{ color }}>
          {estado === 'excedido' && <AlertTriangle className="h-3 w-3" aria-label="Se pasa de 100 %" />}
          {fmtPct(suma)}
        </span>
      </div>
    </div>
  );
}

/** Los proyectos con su presupuesto, cuánto va repartido y entre quién. La franja de color de la izquierda es el estado del reparto. Tocar un renglón abre el reparto. */
export function TablaRepartos({ proyectos, onAbrir }: { proyectos: ProyectoManagement[]; onAbrir: (p: ProyectoManagement) => void }) {
  return (
    <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
      <div className="max-h-[620px] overflow-auto">
        <table className="w-full min-w-[860px] border-collapse text-[13px]">
          <thead>
            <tr>
              {['Proyecto', 'Inicio', 'Presupuesto', 'Reparto', 'Personas'].map((t, i) => (
                <th key={t} scope="col" style={ENCABEZADO_TABLA} className={`${CLASE_TH} ${i === 2 ? 'text-right' : 'text-left'}`}>{t}</th>
              ))}
              <th scope="col" style={ENCABEZADO_TABLA} className="sticky top-0 z-10 w-8 border-b" />
            </tr>
          </thead>
          <tbody>
            {proyectos.map((p) => {
              const base = presupuestoDe(p);
              const montos = montosDe(base, p.personas);
              const editado = esEditado(p); // cambiado respecto a lo que dice el deal, donde el deal dice algo
              const delDeal = p.rubros.reduce((suma, r) => suma + costoDealDe(p.rubrosDeal, r.rubro), 0);
              const soloManagement = p.rubros.length === 1 && p.rubros[0].rubro === 'Management';
              const color = COLOR_ESTADO_REPARTO[estadoReparto(p.personas)];
              return (
                <tr
                  key={p.repartoId ?? p.projectId ?? p.codigo}
                  onClick={p.eliminado ? undefined : () => onAbrir(p)}
                  className={`border-b last:border-b-0 ${p.eliminado ? 'opacity-70' : 'cursor-pointer transition-colors hover:bg-[#0F3D4D]/[0.04]'}`}
                >
                  <td className="px-4 py-3" style={{ boxShadow: `inset 4px 0 0 ${p.eliminado ? GRIS : color}` }}>
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      {p.eliminado ? (
                        <span className="text-sm font-bold">{p.codigo}</span>
                      ) : (
                        <button type="button" onClick={(e) => { e.stopPropagation(); onAbrir(p); }} className="text-left text-sm font-bold hover:underline" title={p.nombre}>{p.codigo}</button>
                      )}
                      {p.cliente && <span className="text-xs text-muted-foreground">{p.cliente}</span>}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {p.eliminado && <Pildora color={GRIS}>Proyecto eliminado</Pildora>}
                      {!p.eliminado && (p.dealNombre
                        ? <Pildora color={INFO} title={`Deal: ${p.dealNombre}`}><Link2 className="h-3 w-3" /><span className="max-w-[16rem] truncate">{p.dealNombre}</span></Pildora>
                        : <Pildora color={GRIS}>Sin deal</Pildora>)}
                    </div>
                  </td>
                  <td className="px-4 py-3 tabular-nums text-muted-foreground">{p.inicio ? fmtFecha(p.inicio) : '—'}</td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    <div className="flex items-center justify-end gap-1.5">
                      {editado && <Pildora color={ALERTA}>Editado</Pildora>}
                      {!p.eliminado && <PildoraLineas proyecto={p} />}
                      {base > 0 ? (
                        <span className="text-[15px] font-bold" title={editado ? `El deal dice ${fmtMonto(delDeal, p.monedaDeal)}` : undefined}>{fmtMonto(base, p.moneda)}</span>
                      ) : (
                        <span className="text-muted-foreground">Sin monto</span>
                      )}
                    </div>
                    {!soloManagement && <p className="mt-0.5 text-[11px] font-normal text-muted-foreground">{etiquetaRubros(p.rubros)}</p>}
                  </td>
                  <td className="px-4 py-3"><EstadoYBarra proyecto={p} /></td>
                  <td className="px-4 py-3">
                    {p.personas.length === 0 ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {p.personas.slice(0, PERSONAS_VISIBLES).map((persona, i) => (
                          <span
                            key={persona.id ?? persona.nombre}
                            className="inline-flex items-center gap-1.5 rounded-full border bg-background py-0.5 pl-0.5 pr-2.5 text-xs shadow-sm"
                            title={`${persona.nombre}: ${fmtPct(persona.porcentaje)}, ${fmtMonto(montos[i], p.moneda)}${persona.externo ? ' (externa)' : ''}`}
                          >
                            <Avatar nombre={persona.nombre} externo={persona.externo} tam="sm" />
                            <span className="font-semibold">{persona.nombre.split(' ')[0]}</span>
                            <span className="tabular-nums text-muted-foreground">{fmtPct(persona.porcentaje)}</span>
                          </span>
                        ))}
                        {p.personas.length > PERSONAS_VISIBLES && (
                          <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground" title={p.personas.slice(PERSONAS_VISIBLES).map((x) => x.nombre).join(', ')}>+{p.personas.length - PERSONAS_VISIBLES}</span>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="px-2 py-3 text-muted-foreground">{!p.eliminado && <ChevronRight className="h-4 w-4" />}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
