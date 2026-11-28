import { Fragment, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { AcumuladoPersona } from '../../lib/pagosManagement/reparto';
import { TEAL } from '../../lib/toolColors';
import { fmtMonto, fmtMontos, fmtPct } from './formato';
import { Avatar, CLASE_TH, ENCABEZADO_TABLA, Pildora, colorDePersona, tinte } from './estilo';

/** Lo que lleva acumulado cada persona; al tocar un renglón se ve de qué proyectos sale. */
export function TablaPersonas({ personas }: { personas: AcumuladoPersona[] }) {
  const [abierta, setAbierta] = useState<string | null>(null);
  return (
    <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
      <div className="max-h-[620px] overflow-auto">
        <table className="w-full min-w-[560px] border-collapse text-[13px]">
          <thead>
            <tr>
              <th scope="col" style={ENCABEZADO_TABLA} className="sticky top-0 z-10 w-8 border-b" />
              <th scope="col" style={ENCABEZADO_TABLA} className={`${CLASE_TH} text-left`}>Persona</th>
              <th scope="col" style={ENCABEZADO_TABLA} className={`${CLASE_TH} text-right`}>Proyectos</th>
              <th scope="col" style={ENCABEZADO_TABLA} className={`${CLASE_TH} text-right`}>Acumulado</th>
            </tr>
          </thead>
          <tbody>
            {personas.map((p) => {
              const esta = abierta === p.clave;
              return (
                <Fragment key={p.clave}>
                  <tr className="cursor-pointer border-b transition-colors hover:bg-[#0F3D4D]/[0.04]" onClick={() => setAbierta(esta ? null : p.clave)}>
                    <td className="px-2 py-3 text-muted-foreground" style={{ boxShadow: `inset 4px 0 0 ${colorDePersona(p.nombre)}` }}>{esta ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar nombre={p.nombre} externo={p.externo} tam="lg" />
                        <div className="min-w-0">
                          <button type="button" aria-expanded={esta} onClick={(e) => { e.stopPropagation(); setAbierta(esta ? null : p.clave); }} className="text-left text-sm font-bold">{p.nombre}</button>
                          {p.externo && <div className="mt-0.5"><Pildora color="#6D5BD0">Externa</Pildora></div>}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right"><span className="inline-flex min-w-[1.75rem] justify-center rounded-full bg-muted px-2 py-0.5 text-xs font-bold tabular-nums">{p.proyectos}</span></td>
                    <td className="px-4 py-3 text-right"><span className="inline-block rounded-lg px-2.5 py-1 text-[15px] font-bold tabular-nums" style={{ backgroundColor: tinte(TEAL, 0.08), color: TEAL }}>{fmtMontos(p.porMoneda)}</span></td>
                  </tr>
                  {esta && p.detalle.map((d) => (
                    <tr key={`${p.clave}-${d.codigo}`} className="border-b text-xs" style={{ backgroundColor: tinte(TEAL, 0.04) }}>
                      <td />
                      <td className="py-2 pl-[3.75rem] pr-4">
                        <span className="font-semibold">{d.codigo}</span>
                        {d.cliente && <span className="ml-2 text-muted-foreground">{d.cliente}</span>}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums text-muted-foreground">{fmtPct(d.porcentaje)}</td>
                      <td className="px-4 py-2 text-right font-semibold tabular-nums">{fmtMonto(d.monto, d.moneda)}</td>
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
