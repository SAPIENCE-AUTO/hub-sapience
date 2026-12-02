import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { saveDinamicaActividad } from 'zite-endpoints-sdk';
import { ListChecks, ListOrdered, Lock, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AYUDA_TIPO, LIMITES, NOMBRE_TIPO, TIPOS_ACTIVIDAD, type Config, type TipoActividad } from '@/lib/dinamicas/tipos';
import {
  ESCALAS, SUGERIDOS, conTexto, entradaDe, esEscalaComun, estadoDe, estadoInicial, maximoValido, pendientes, topValido, topesPosibles, unirFrases, vistaDe, type EstadoEditor,
} from '@/lib/dinamicas/editor';
import { TEAL } from '@/lib/toolColors';
import { ListaDeFilas } from './ListaDeFilas';
import { VistaCelular } from './VistaCelular';

export interface ActividadEditable { id: string; tipo: TipoActividad; titulo: string; config: Config; respuestas: number }

const ICONO_TIPO = { calificar: SlidersHorizontal, ordenar: ListOrdered, elegir: ListChecks } as const;
const CAMPO_LISTA = 'h-9 rounded-md border border-input bg-background px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50';

/** Botones de una sola elección (el elegido va relleno de teal). */
function Segmentos<T extends string>({ valor, opciones, onCambio, deshabilitado, etiqueta }: {
  valor: T; opciones: Array<{ valor: T; texto: string }>; onCambio: (v: T) => void; deshabilitado?: boolean; etiqueta: string;
}) {
  return (
    <div className="inline-flex flex-wrap gap-1 rounded-lg border p-0.5" role="group" aria-label={etiqueta}>
      {opciones.map((o) => (
        <button
          key={o.valor} type="button" disabled={deshabilitado} onClick={() => onCambio(o.valor)} aria-pressed={valor === o.valor}
          className={`rounded-md px-3 py-1.5 text-sm font-semibold transition-colors disabled:opacity-60 ${valor === o.valor ? 'text-white' : 'text-muted-foreground hover:text-foreground'}`}
          style={valor === o.valor ? { backgroundColor: TEAL } : undefined}
        >
          {o.texto}
        </button>
      ))}
    </div>
  );
}

/**
 * Armar o editar una actividad. Cada opción, muestra o atributo es su propio renglón (nada de «una por línea» ni de símbolos para separar), los extremos de la escala
 * son dos casillas aparte, y a un lado se ve cómo va a quedar en el celular. La lógica (qué falta, cómo se manda al servidor) está en `lib/dinamicas/editor.ts`.
 */
export function EditorActividad({ abierto, sesionId, actividad, onCerrar, onGuardado }: {
  abierto: boolean; sesionId: string; actividad?: ActividadEditable; onCerrar: () => void; onGuardado: () => void;
}) {
  const [tipo, setTipo] = useState<TipoActividad>('calificar');
  const [e, setE] = useState<EstadoEditor>(() => estadoInicial());
  const [otraEscala, setOtraEscala] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const tituloRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const inicial = estadoDe(actividad);
    setGuardando(false);
    setTipo(actividad?.tipo ?? 'calificar');
    setE(inicial);
    setOtraEscala(!esEscalaComun(inicial.escalaMin, inicial.escalaMax));
  }, [abierto, actividad]);

  const poner = (cambio: Partial<EstadoEditor>) => setE((previo) => ({ ...previo, ...cambio }));
  const conRespuestas = (actividad?.respuestas ?? 0) > 0;
  const faltan = useMemo(() => pendientes(tipo, e), [tipo, e]);
  const vista = useMemo(() => vistaDe(tipo, e), [tipo, e]);
  const nOpciones = conTexto(e.opciones).length;
  const tope = maximoValido(e.maximo, nOpciones);
  const primeras = topValido(e.top, nOpciones);
  const escalaActual = otraEscala || !esEscalaComun(e.escalaMin, e.escalaMax) ? 'otra' : `${e.escalaMin.trim()}-${e.escalaMax.trim()}`;

  const guardar = async () => {
    if (faltan.length) return;
    setGuardando(true);
    try {
      await saveDinamicaActividad({ sesionId, id: actividad?.id, tipo, titulo: e.titulo, config: entradaDe(tipo, e) });
      toast.success(actividad ? 'Actividad guardada' : 'Actividad creada');
      onGuardado();
    } catch (err) {
      toast.error((err as Error)?.message || 'No se pudo guardar la actividad');
      setGuardando(false);
    }
  };

  return (
    <Dialog open={abierto} onOpenChange={(o) => { if (!o && !guardando) onCerrar(); }}>
      <DialogContent
        className="max-h-[92vh] overflow-y-auto sm:max-w-4xl"
        onOpenAutoFocus={(ev) => { ev.preventDefault(); tituloRef.current?.focus(); }}
      >
        <DialogHeader>
          <DialogTitle>{actividad ? 'Editar actividad' : 'Nueva actividad'}</DialogTitle>
          <DialogDescription>Escribe la pregunta y arma la lista; ahí mismo ves cómo se va a ver en el celular.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_280px] lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-5">
            {conRespuestas && (
              <p role="note" className="flex items-start gap-2 rounded-lg border bg-muted/50 p-3 text-[13px] leading-snug">
                <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <span>Ya hay {actividad?.respuestas} {actividad?.respuestas === 1 ? 'respuesta' : 'respuestas'}, así que solo se puede cambiar el título. Para cambiar la lista, crea otra actividad.</span>
              </p>
            )}

            <div className="grid gap-2 sm:grid-cols-3" role="group" aria-label="Tipo de actividad">
              {TIPOS_ACTIVIDAD.map((t) => {
                const Icono = ICONO_TIPO[t];
                return (
                  <button
                    key={t} type="button" disabled={!!actividad} onClick={() => setTipo(t)} aria-pressed={tipo === t}
                    className={`rounded-lg border-2 p-2.5 text-left transition-colors disabled:cursor-not-allowed ${tipo === t ? 'border-[#0F3D4D] bg-[#0F3D4D]/[0.06]' : 'border-border hover:bg-muted/50 disabled:opacity-50'}`}
                  >
                    <span className="flex items-center gap-1.5 text-sm font-bold"><Icono className="h-4 w-4" aria-hidden /> {NOMBRE_TIPO[t]}</span>
                    <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">{AYUDA_TIPO[t]}</span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="titulo-actividad" className="text-sm font-semibold">Qué se les pregunta</Label>
              <Input
                id="titulo-actividad" ref={tituloRef} value={e.titulo} maxLength={LIMITES.titulo} onChange={(ev) => poner({ titulo: ev.target.value })}
                placeholder={tipo === 'calificar' ? 'Califica cada muestra' : tipo === 'ordenar' ? 'Ordena de la que más a la que menos te gusta' : '¿Cuál comprarías?'}
              />
            </div>

            {tipo === 'calificar' ? (
              <>
                <ListaDeFilas
                  titulo="Muestras" ayuda="Lo que se va a probar. Cada una lleva su letra (A, B, C…) en los resultados." filas={e.muestras} onCambio={(f) => poner({ muestras: f })}
                  bloqueada={conRespuestas} maximo={LIMITES.muestras} singular="muestra" plural="muestras" conLetra ejemplo={(i) => `Ej. Muestra ${String.fromCharCode(65 + i)}`}
                />
                <ListaDeFilas
                  titulo="Atributos" ayuda="Lo que se califica de cada muestra. Los extremos son el texto en cada punta de la escala; si no pones nada, se ven los números."
                  filas={e.atributos} onCambio={(f) => poner({ atributos: f })} bloqueada={conRespuestas} maximo={LIMITES.atributos} singular="atributo" plural="atributos"
                  conExtremos sugeridos={SUGERIDOS} ejemplo={() => 'Ej. Dulzor'}
                />
                <section className="space-y-2.5" aria-labelledby="como-califican">
                  <h3 id="como-califican" className="text-sm font-semibold">Cómo califican</h3>
                  <Segmentos
                    etiqueta="Cómo califican" valor={e.formato} deshabilitado={conRespuestas} onCambio={(formato) => poner({ formato })}
                    opciones={[{ valor: 'deslizador', texto: 'Deslizador' }, { valor: 'estrellas', texto: 'Estrellas (1 a 5)' }]}
                  />
                  {e.formato === 'deslizador' && (
                    <div className="space-y-2">
                      <p className="text-[12px] text-muted-foreground">Números de la escala del deslizador</p>
                      <Segmentos
                        etiqueta="Escala del deslizador" valor={escalaActual} deshabilitado={conRespuestas}
                        opciones={[...ESCALAS.map((s) => ({ valor: `${s.min}-${s.max}`, texto: s.texto })), { valor: 'otra', texto: 'Otra' }]}
                        onCambio={(v) => {
                          if (v === 'otra') return setOtraEscala(true);
                          const [min, max] = v.split('-');
                          setOtraEscala(false);
                          poner({ escalaMin: min, escalaMax: max });
                        }}
                      />
                      {escalaActual === 'otra' && (
                        <div className="flex flex-wrap items-end gap-3">
                          <label className="block space-y-1 text-[13px] font-medium">Desde
                            <Input className="h-9 w-24" inputMode="numeric" value={e.escalaMin} disabled={conRespuestas} onChange={(ev) => poner({ escalaMin: ev.target.value.replace(/[^\d-]/g, '') })} />
                          </label>
                          <label className="block space-y-1 text-[13px] font-medium">Hasta
                            <Input className="h-9 w-24" inputMode="numeric" value={e.escalaMax} disabled={conRespuestas} onChange={(ev) => poner({ escalaMax: ev.target.value.replace(/[^\d-]/g, '') })} />
                          </label>
                          <p className="pb-2 text-[12px] text-muted-foreground">Números enteros; el de «Hasta» más grande.</p>
                        </div>
                      )}
                    </div>
                  )}
                </section>
              </>
            ) : (
              <>
                <ListaDeFilas
                  titulo={tipo === 'elegir' ? 'Opciones' : 'Opciones a ordenar'}
                  ayuda={tipo === 'elegir' ? 'Cada opción es un botón en el celular.' : 'La gente las ordena tocándolas, de la que más a la que menos.'}
                  filas={e.opciones} onCambio={(f) => poner({ opciones: f })} bloqueada={conRespuestas} maximo={tipo === 'elegir' ? LIMITES.elegir : LIMITES.ordenar}
                  singular="opción" plural="opciones" ejemplo={(i) => `Ej. Opción ${i + 1}`}
                />
                {tipo === 'elegir' ? (
                  <section className="space-y-2.5" aria-labelledby="cuantas-marcan">
                    <h3 id="cuantas-marcan" className="text-sm font-semibold">Cuántas pueden marcar</h3>
                    <Segmentos
                      etiqueta="Cuántas pueden marcar" valor={e.multiple ? 'varias' : 'una'} deshabilitado={conRespuestas} onCambio={(v) => poner({ multiple: v === 'varias' })}
                      opciones={[{ valor: 'una', texto: 'Una sola' }, { valor: 'varias', texto: 'Varias' }]}
                    />
                    {e.multiple && (
                      <label className="flex flex-wrap items-center gap-2 text-sm">Pueden marcar
                        <select className={CAMPO_LISTA} value={String(tope ?? '')} disabled={conRespuestas} onChange={(ev) => poner({ maximo: ev.target.value })}>
                          <option value="">las que quieran</option>
                          {topesPosibles(nOpciones, tope).map((k) => <option key={k} value={k}>hasta {k}</option>)}
                        </select>
                      </label>
                    )}
                  </section>
                ) : (
                  <section className="space-y-2.5" aria-labelledby="cuantas-ordenan">
                    <h3 id="cuantas-ordenan" className="text-sm font-semibold">Cuántas ordena cada persona</h3>
                    <select aria-labelledby="cuantas-ordenan" className={CAMPO_LISTA} value={String(primeras ?? '')} disabled={conRespuestas} onChange={(ev) => poner({ top: ev.target.value })}>
                      <option value="">Todas las opciones</option>
                      {topesPosibles(nOpciones, primeras).map((k) => <option key={k} value={k}>{k === 1 ? 'Solo su primera' : `Solo sus ${k} primeras`}</option>)}
                    </select>
                  </section>
                )}
              </>
            )}
          </div>

          <aside className="min-w-0 md:sticky md:top-0 md:self-start" aria-label="Vista previa en el celular">
            <VistaCelular tipo={tipo} titulo={e.titulo} config={vista} />
          </aside>
        </div>

        <DialogFooter className="items-center gap-3 sm:justify-between sm:space-x-0">
          {faltan.length > 0 ? <p className="text-[13px] text-muted-foreground sm:max-w-[60%]">Para guardar: {unirFrases(faltan)}.</p> : <span className="hidden sm:block" />}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
            <Button onClick={guardar} disabled={faltan.length > 0 || guardando} style={{ backgroundColor: TEAL }} className="text-white hover:opacity-90">{guardando ? 'Guardando…' : 'Guardar'}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
