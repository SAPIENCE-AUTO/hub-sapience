import { useEffect, useRef, useState } from 'react';
import { Info } from 'lucide-react';
import { getDinamicaRespuestas, getDinamicaResultadosPorSesion } from 'zite-endpoints-sdk';
import type { Agrupar, OpcionAgrupar } from '@/lib/dinamicas/agrupar';
import { compararGrupos, compararMuestras } from '@/lib/dinamicas/comparar';
import type { Resumen } from '@/lib/dinamicas/resumen';
import { ResultadosActividad } from './Resultados';
import { RespuestasPorPersona } from './RespuestasPorPersona';
import { TablaDeComparacion, type MarcaColumna } from './TablaDeComparacion';

/** «Agrupar por»: Todos juntos, Persona, Sesión o Muestra. Una opción que no se puede usar con esta actividad se queda a la vista y, al tocarla, explica por qué. */
export function SelectorAgrupar({ opciones, valor, onCambio }: { opciones: OpcionAgrupar[]; valor: Agrupar; onCambio: (v: Agrupar) => void }) {
  const [aviso, setAviso] = useState('');
  const elegida = opciones.find((o) => o.valor === valor);
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span id="din-agrupar" className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">Agrupar por</span>
        <div role="group" aria-labelledby="din-agrupar" className="inline-flex max-w-full flex-wrap gap-0.5 rounded-lg border bg-muted/40 p-0.5">
          {opciones.map((o) => {
            const activa = o.valor === valor;
            const sinUso = !!o.motivoSinUso;
            return (
              <button
                key={o.valor} type="button" aria-pressed={activa} aria-disabled={sinUso || undefined} title={o.motivoSinUso ?? o.ayuda}
                onClick={() => { if (o.motivoSinUso) { setAviso(o.motivoSinUso); return; } setAviso(''); onCambio(o.valor); }}
                className={`rounded-md px-3 py-1.5 text-[13px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0F3D4D] ${activa ? 'bg-[#0F3D4D] text-white shadow-sm' : sinUso ? 'cursor-not-allowed text-foreground/40' : 'text-foreground/75 hover:bg-background'}`}
              >
                {o.etiqueta}
              </button>
            );
          })}
        </div>
      </div>
      {aviso
        ? <p role="status" className="flex items-start gap-1.5 text-[12px] text-muted-foreground"><Info aria-hidden className="mt-px h-3.5 w-3.5 shrink-0" />{aviso}</p>
        : elegida && <p className="text-[12px] text-muted-foreground">{elegida.ayuda}</p>}
    </div>
  );
}

/** Pide algo al servidor, lo vuelve a pedir cada `cada` ms mientras la pestaña se ve, y lo descarta al cambiar `clave` (otra actividad). */
function useSondeo<T>(cargar: () => Promise<T>, cada: number, clave: string): { datos: T | null; error: string } {
  const ultima = useRef(cargar);
  ultima.current = cargar;
  const [estado, setEstado] = useState<{ clave: string; datos: T | null; error: string }>({ clave, datos: null, error: '' });
  useEffect(() => {
    let vigente = true;
    const una = async () => {
      try { const datos = await ultima.current(); if (vigente) setEstado({ clave, datos, error: '' }); }
      catch (e) { if (vigente) setEstado((s) => ({ clave, datos: s.clave === clave ? s.datos : null, error: (e as Error)?.message || 'No se pudo cargar.' })); }
    };
    void una();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void una(); }, cada);
    return () => { vigente = false; clearInterval(t); };
  }, [clave, cada]);
  return estado.clave === clave ? estado : { datos: null, error: '' };
}

const Cargando = () => <p className="text-sm text-muted-foreground">Cargando…</p>;
const Aviso = ({ texto }: { texto: string }) => <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{texto}</p>;
const Pie = ({ children }: { children: string }) => <p className="text-[12px] text-muted-foreground">{children}</p>;

function PorPersona({ actividadId, onVerPersona }: { actividadId: string; onVerPersona: (id: string) => void }) {
  const { datos, error } = useSondeo(() => getDinamicaRespuestas({ actividadId }), 4000, actividadId);
  if (!datos) return error ? <Aviso texto={error} /> : <Cargando />;
  if (!datos.found || !datos.actividad) return <p className="text-sm text-muted-foreground">Esta actividad ya no existe.</p>;
  return <RespuestasPorPersona key={actividadId} tipo={datos.actividad.tipo} config={datos.actividad.config} personas={datos.personas ?? []} onVer={onVerPersona} />;
}

function PorSesion({ actividadId }: { actividadId: string }) {
  const { datos, error } = useSondeo(() => getDinamicaResultadosPorSesion({ actividadId }), 5000, actividadId);
  if (!datos) return error ? <Aviso texto={error} /> : <Cargando />;
  if (!datos.found) return <p className="text-sm text-muted-foreground">Esta actividad ya no existe.</p>;
  const grupos: Array<{ nombre: string; actual: boolean; resumen: Resumen }> = datos.grupos ?? [];
  const tabla = compararGrupos([...grupos.map((g) => ({ label: g.nombre, resumen: g.resumen })), { label: 'Total', resumen: datos.total as Resumen }]);
  if (!tabla) return <p className="text-sm text-muted-foreground">No hay con qué comparar.</p>;
  const marcas: MarcaColumna[] = [...grupos.map((g): MarcaColumna => (g.actual ? 'actual' : undefined)), 'total'];
  const total = datos.total as Resumen;
  return (
    <div className="space-y-2.5">
      <p className="text-[13px] text-muted-foreground">
        {grupos.length > 1
          ? <>Comparando <b className="text-foreground">{grupos.length}</b> dinámicas de este proyecto con la misma actividad, de la más vieja a la más nueva.</>
          : 'Ahora mismo esta es la única dinámica del proyecto con esta actividad.'}
      </p>
      <TablaDeComparacion tabla={tabla} marcas={marcas} etiquetaDestacada={total.tipo === 'elegir' ? 'la más elegida' : total.tipo === 'ordenar' ? 'el mejor lugar' : undefined} />
      <Pie>
        {total.tipo === 'elegir' ? 'Porcentaje de quienes contestaron y, entre paréntesis, cuántas personas. En negritas, la más elegida de cada columna.'
          : total.tipo === 'ordenar' ? 'Lugar promedio (1 es el primero). En negritas, el mejor lugar de cada columna.'
            : `Promedio de cada atributo, de ${total.min} a ${total.max}.`}
      </Pie>
    </div>
  );
}

function PorMuestra({ resumen }: { resumen?: Resumen | null }) {
  if (!resumen) return <Cargando />;
  if (resumen.tipo !== 'calificar') return <p className="text-sm text-muted-foreground">Solo las actividades de calificar tienen muestras.</p>;
  if (resumen.total === 0) return <p className="text-sm text-muted-foreground">Todavía nadie contesta.</p>;
  const tabla = compararMuestras(resumen);
  if (!tabla) return <p className="text-sm text-muted-foreground">Esta actividad tiene una sola muestra: no hay con qué compararla.</p>;
  return (
    <div className="space-y-2.5">
      <TablaDeComparacion tabla={tabla} etiquetaTotales="Calificaron" />
      <Pie>{`Promedio de cada atributo, de ${resumen.min} a ${resumen.max}, una columna por muestra.`}</Pie>
    </div>
  );
}

/** Los resultados de una actividad según cómo se quieran ver. «Todos juntos» y «Muestra» salen de lo que el panel ya tiene; «Persona» y «Sesión» lo piden aparte (solo mientras se miran). */
export function ResultadosAgrupados({ actividadId, agrupar, resumen, onVerPersona }: { actividadId: string; agrupar: Agrupar; resumen?: Resumen | null; onVerPersona: (id: string) => void }) {
  if (agrupar === 'persona') return <PorPersona actividadId={actividadId} onVerPersona={onVerPersona} />;
  if (agrupar === 'sesion') return <PorSesion actividadId={actividadId} />;
  if (agrupar === 'muestra') return <PorMuestra resumen={resumen} />;
  return resumen ? <ResultadosActividad resumen={resumen} /> : <Cargando />;
}
