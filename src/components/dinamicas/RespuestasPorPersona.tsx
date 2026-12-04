import { useMemo, useState } from 'react';
import { ChevronRight, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import type { Config, ConfigCalificar, TipoActividad, Valor } from '@/lib/dinamicas/tipos';
import { promedioDe, verRespuesta, type VistaCalificar, type VistaRespuesta } from '@/lib/dinamicas/respuestas';

// Lo que contestó cada persona, en palabras. La tabla de una actividad (una persona por renglón) y el cuadro de todo lo de una persona usan las mismas piezas. El color nunca va
// solo: el lugar de cada opción es un número, y lo que falta dice «–» o «Sin respuesta».

export interface PersonaFila { id: string; alias: string; entro: string; contesto: boolean; valor?: Valor; contestoEn?: string }

const sinAcentos = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const hora = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }) : '');

/** El cuadro de una persona en calificar: una fila por muestra y una columna por atributo. */
function CuadroCalificar({ vista }: { vista: VistaCalificar }) {
  const atributos = vista.muestras[0]?.valores ?? [];
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[13px] tabular-nums">
        <thead>
          <tr className="text-left text-muted-foreground">
            <th scope="col" className="py-1 pr-3 font-semibold"><span className="sr-only">Muestra</span></th>
            {atributos.map((a) => <th key={a.id} scope="col" className="px-2 py-1 text-center font-semibold">{a.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {vista.muestras.map((m) => (
            <tr key={m.id} className="border-t">
              <th scope="row" className="py-1.5 pr-3 text-left font-semibold">{m.label}</th>
              {m.valores.map((v) => <td key={v.id} className="px-2 py-1.5 text-center">{v.valor === null ? <span className="text-muted-foreground">–</span> : <b>{v.valor}</b>}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Lo que contestó una persona, con el texto de cada opción. Sin respuesta, lo dice. */
export function RespuestaEnPalabras({ vista }: { vista: VistaRespuesta | null }) {
  if (!vista) return <span className="text-[13px] text-muted-foreground">Sin respuesta</span>;
  if (vista.tipo === 'elegir') {
    return <ul className="flex flex-wrap gap-1.5">{vista.elegidas.map((t, i) => <li key={i} className="rounded-md bg-muted px-2 py-0.5 text-[13px] font-medium">{t}</li>)}</ul>;
  }
  if (vista.tipo === 'ordenar') {
    return (
      <ol className="flex flex-wrap gap-1.5">
        {vista.orden.map((t, i) => (
          <li key={i} className="flex items-center gap-1.5 rounded-md bg-muted py-0.5 pl-0.5 pr-2 text-[13px] font-medium">
            <span aria-hidden className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0F3D4D] text-[11px] font-bold text-white">{i + 1}</span>
            <span className="sr-only">Lugar {i + 1}: </span>{t}
          </li>
        ))}
      </ol>
    );
  }
  return <CuadroCalificar vista={vista} />;
}

/** La tabla de calificar: una fila por persona y una columna por muestra y atributo (así quedan también los datos de una prueba sensorial), con el promedio al final. */
function TablaCalificar({ config, filas, onVer }: { config: ConfigCalificar; filas: Array<PersonaFila & { vista: VistaRespuesta | null }>; onVer: (id: string) => void }) {
  const columnas = config.muestras.flatMap((m) => config.atributos.map((a) => ({ m: m.id, a: a.id })));
  const valorDe = (vista: VistaRespuesta | null, m: string, a: string): number | null => {
    if (!vista || vista.tipo !== 'calificar') return null;
    return vista.muestras.find((x) => x.id === m)?.valores.find((x) => x.id === a)?.valor ?? null;
  };
  return (
    <table className="w-full border-collapse text-[13px] tabular-nums">
      <thead>
        <tr className="bg-muted/50">
          <th scope="col" rowSpan={2} className="sticky left-0 z-10 min-w-[140px] bg-muted px-3 py-2 text-left text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">Persona</th>
          {config.muestras.map((m) => <th key={m.id} scope="colgroup" colSpan={config.atributos.length} className="border-l px-2 py-1.5 text-center font-bold">{m.label}</th>)}
        </tr>
        <tr className="bg-muted/50 text-muted-foreground">
          {config.muestras.flatMap((m) => config.atributos.map((a, i) => (
            <th key={`${m.id}-${a.id}`} scope="col" className={`px-2 py-1 text-center text-[12px] font-semibold ${i === 0 ? 'border-l' : ''}`}>{a.label}</th>
          )))}
        </tr>
      </thead>
      <tbody>
        {filas.map((p) => (
          <tr key={p.id} className="border-t">
            <th scope="row" className="sticky left-0 z-10 bg-card px-3 py-2 text-left font-semibold"><BotonPersona p={p} onVer={onVer} /></th>
            {p.vista
              ? columnas.map((c, i) => {
                const v = valorDe(p.vista, c.m, c.a);
                return <td key={`${c.m}-${c.a}`} className={`px-2 py-2 text-center ${i % config.atributos.length === 0 ? 'border-l' : ''}`}>{v === null ? <span className="text-muted-foreground">–</span> : v}</td>;
              })
              : <td colSpan={columnas.length} className="border-l px-3 py-2 text-muted-foreground">Todavía no contesta</td>}
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="border-t-2 bg-muted/40 font-bold">
          <th scope="row" className="sticky left-0 z-10 bg-muted px-3 py-2 text-left">Promedio</th>
          {columnas.map((c, i) => {
            const prom = promedioDe(filas.map((p) => valorDe(p.vista, c.m, c.a)));
            return <td key={`${c.m}-${c.a}`} className={`px-2 py-2 text-center ${i % config.atributos.length === 0 ? 'border-l' : ''}`}>{prom ?? <span className="font-normal text-muted-foreground">–</span>}</td>;
          })}
        </tr>
      </tfoot>
    </table>
  );
}

function BotonPersona({ p, onVer }: { p: PersonaFila; onVer: (id: string) => void }) {
  return (
    <button
      type="button" onClick={() => onVer(p.id)} aria-label={`Ver todas las respuestas de ${p.alias}`} title="Ver todo lo que contestó"
      className="group inline-flex max-w-[220px] items-center gap-1 rounded text-left font-semibold hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F3D4D]"
    >
      <span className="truncate">{p.alias}</span>
      <ChevronRight aria-hidden className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
    </button>
  );
}

/** Lo que contestó cada persona en una actividad, una por renglón. Tocar el nombre abre todo lo que ha contestado esa persona. */
export function RespuestasPorPersona({ tipo, config, personas, onVer }: { tipo: TipoActividad; config: Config; personas: PersonaFila[]; onVer: (id: string) => void }) {
  const [busqueda, setBusqueda] = useState('');
  const filas = useMemo(() => personas.map((p) => ({ ...p, vista: p.contesto ? verRespuesta(tipo, config, p.valor) : null })), [personas, tipo, config]);
  const q = sinAcentos(busqueda.trim());
  const visibles = q ? filas.filter((p) => sinAcentos(p.alias).includes(q)) : filas;
  const contestaron = filas.filter((p) => p.contesto).length;

  if (personas.length === 0) {
    return <p className="text-sm text-muted-foreground">Todavía no entra nadie: cuando la gente abra el link, aparece aquí.</p>;
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-muted-foreground"><b className="tabular-nums text-foreground">{contestaron}</b> de <span className="tabular-nums">{personas.length}</span> {personas.length === 1 ? 'persona contestó' : 'personas contestaron'}</p>
        {personas.length > 8 && (
          <div className="relative w-full sm:w-56">
            <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar persona" aria-label="Buscar persona" className="h-9 pl-8" />
          </div>
        )}
      </div>

      {visibles.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nadie se llama así. Prueba con otra parte del nombre.</p>
      ) : (
        <div className="max-h-[560px] overflow-auto rounded-lg border">
          {tipo === 'calificar' ? (
            <TablaCalificar config={config as ConfigCalificar} filas={visibles} onVer={onVer} />
          ) : (
            <table className="w-full border-collapse text-[13px]">
              <thead>
                <tr className="bg-muted/50 text-left text-[12px] uppercase tracking-wide text-muted-foreground">
                  <th scope="col" className="sticky top-0 min-w-[140px] bg-muted px-3 py-2 font-semibold">Persona</th>
                  <th scope="col" className="sticky top-0 bg-muted px-3 py-2 font-semibold">{tipo === 'ordenar' ? 'Su orden' : 'Lo que eligió'}</th>
                  <th scope="col" className="sticky top-0 whitespace-nowrap bg-muted px-3 py-2 text-right font-semibold">A las</th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((p) => (
                  <tr key={p.id} className="border-t align-top">
                    <th scope="row" className="px-3 py-2 text-left"><BotonPersona p={p} onVer={onVer} /></th>
                    <td className="px-3 py-2">{p.contesto ? <RespuestaEnPalabras vista={p.vista} /> : <span className="text-muted-foreground">Todavía no contesta</span>}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-muted-foreground">{hora(p.contestoEn)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
