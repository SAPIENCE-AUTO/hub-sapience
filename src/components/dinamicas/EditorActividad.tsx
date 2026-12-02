import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { saveDinamicaActividad } from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AYUDA_TIPO, NOMBRE_TIPO, TIPOS_ACTIVIDAD, type Config, type ConfigCalificar, type ConfigElegir, type ConfigOrdenar, type TipoActividad } from '@/lib/dinamicas/tipos';
import { normalizarConfig, normalizarTitulo } from '@/lib/dinamicas/validar';
import { TEAL } from '@/lib/toolColors';

export interface ActividadEditable { id: string; tipo: TipoActividad; titulo: string; config: Config; respuestas: number }

const lineas = (t: string) => t.split('\n').map((s) => s.trim()).filter(Boolean);
const clave = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
/** Cada línea con el id que ya tenía esa opción (si hay una con el mismo texto): al editar, las respuestas guardadas siguen apuntando a la misma. */
const conIds = <T extends { id: string; label: string }>(textos: string[], existentes: T[] = []) =>
  textos.map((label) => { const previa = existentes.find((e) => clave(e.label) === clave(label)); return previa ? { id: previa.id, label } : { label }; });

/** Armar o editar una actividad: se escribe en texto sencillo (una opción por línea) y la pantalla lo convierte a la configuración. */
export function EditorActividad({ abierto, sesionId, actividad, onCerrar, onGuardado }: {
  abierto: boolean; sesionId: string; actividad?: ActividadEditable; onCerrar: () => void; onGuardado: () => void;
}) {
  const [tipo, setTipo] = useState<TipoActividad>('calificar');
  const [titulo, setTitulo] = useState('');
  const [opciones, setOpciones] = useState('');
  const [multiple, setMultiple] = useState(false);
  const [maximo, setMaximo] = useState('');
  const [top, setTop] = useState('');
  const [muestras, setMuestras] = useState('');
  const [atributos, setAtributos] = useState('');
  const [formato, setFormato] = useState<'deslizador' | 'estrellas'>('deslizador');
  const [escalaMin, setEscalaMin] = useState('0');
  const [escalaMax, setEscalaMax] = useState('10');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!abierto) return;
    setGuardando(false);
    if (!actividad) {
      setTipo('calificar'); setTitulo(''); setOpciones(''); setMultiple(false); setMaximo(''); setTop(''); setMuestras(''); setAtributos(''); setFormato('deslizador'); setEscalaMin('0'); setEscalaMax('10');
      return;
    }
    setTipo(actividad.tipo);
    setTitulo(actividad.titulo);
    if (actividad.tipo === 'elegir') {
      const c = actividad.config as ConfigElegir;
      setOpciones(c.opciones.map((o) => o.label).join('\n')); setMultiple(c.multiple); setMaximo(c.max ? String(c.max) : '');
    } else if (actividad.tipo === 'ordenar') {
      const c = actividad.config as ConfigOrdenar;
      setOpciones(c.opciones.map((o) => o.label).join('\n')); setTop(c.top ? String(c.top) : '');
    } else {
      const c = actividad.config as ConfigCalificar;
      setMuestras(c.muestras.map((m) => m.label).join('\n'));
      setAtributos(c.atributos.map((a) => (a.izq || a.der ? `${a.label} | ${a.izq ?? ''} | ${a.der ?? ''}` : a.label)).join('\n'));
      setFormato(c.formato); setEscalaMin(String(c.min)); setEscalaMax(String(c.max));
    }
  }, [abierto, actividad]);

  const entrada = useMemo((): unknown => {
    const previa = actividad?.config as Partial<ConfigElegir & ConfigCalificar> | undefined;
    if (tipo === 'elegir') return { opciones: conIds(lineas(opciones), actividad?.tipo === 'elegir' ? previa?.opciones : []), multiple, max: multiple && maximo.trim() ? Number(maximo) : undefined };
    if (tipo === 'ordenar') return { opciones: conIds(lineas(opciones), actividad?.tipo === 'ordenar' ? previa?.opciones : []), top: top.trim() ? Number(top) : undefined };
    const atrs = lineas(atributos).map((l) => { const [label = '', izq = '', der = ''] = l.split('|').map((p) => p.trim()); return { label, izq, der }; });
    const previos = actividad?.tipo === 'calificar' ? previa?.atributos ?? [] : [];
    return {
      muestras: conIds(lineas(muestras), actividad?.tipo === 'calificar' ? previa?.muestras : []),
      atributos: atrs.map((a) => { const p = previos.find((x) => clave(x.label) === clave(a.label)); return p ? { ...a, id: p.id } : a; }),
      formato, min: Number(escalaMin), max: Number(escalaMax),
    };
  }, [tipo, opciones, multiple, maximo, top, muestras, atributos, formato, escalaMin, escalaMax, actividad]);

  const revisionTitulo = normalizarTitulo(titulo);
  const revisionConfig = normalizarConfig(tipo, entrada);
  const problema = revisionTitulo.ok === false ? revisionTitulo.motivo : revisionConfig.ok === false ? revisionConfig.motivo : '';
  const conRespuestas = (actividad?.respuestas ?? 0) > 0;

  const guardar = async () => {
    if (problema) return;
    setGuardando(true);
    try {
      await saveDinamicaActividad({ sesionId, id: actividad?.id, tipo, titulo, config: entrada });
      toast.success(actividad ? 'Actividad guardada' : 'Actividad creada');
      onGuardado();
    } catch (e) {
      toast.error((e as Error)?.message || 'No se pudo guardar la actividad');
      setGuardando(false);
    }
  };

  return (
    <Dialog open={abierto} onOpenChange={(o) => { if (!o && !guardando) onCerrar(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{actividad ? 'Editar actividad' : 'Nueva actividad'}</DialogTitle>
          <DialogDescription>{actividad ? 'Solo se pueden cambiar las opciones mientras nadie haya contestado.' : 'Elige qué tipo es y escribe lo que va a ver la gente en su celular.'}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2" role="group" aria-label="Tipo de actividad">
            {TIPOS_ACTIVIDAD.map((t) => (
              <button
                key={t} type="button" disabled={!!actividad} onClick={() => setTipo(t)} aria-pressed={tipo === t}
                className={`rounded-lg border-2 p-2.5 text-left transition-colors disabled:cursor-not-allowed ${tipo === t ? 'border-[#0F3D4D] bg-[#0F3D4D]/[0.06]' : 'border-border hover:bg-muted/50 disabled:opacity-50'}`}
              >
                <span className="block text-sm font-bold">{NOMBRE_TIPO[t]}</span>
                <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">{AYUDA_TIPO[t]}</span>
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="titulo-actividad">Qué se les pregunta</Label>
            <Input id="titulo-actividad" value={titulo} maxLength={200} onChange={(e) => setTitulo(e.target.value)} placeholder={tipo === 'calificar' ? 'Califica cada muestra' : tipo === 'ordenar' ? 'Ordena de la que más a la que menos te gusta' : '¿Cuál comprarías?'} />
          </div>

          {tipo !== 'calificar' && (
            <div className="space-y-1.5">
              <Label htmlFor="opciones-actividad">Opciones (una por línea)</Label>
              <Textarea id="opciones-actividad" rows={5} value={opciones} onChange={(e) => setOpciones(e.target.value)} disabled={conRespuestas} placeholder={'Marca Uno\nMarca Dos\nMarca Tres'} />
            </div>
          )}
          {tipo === 'elegir' && (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={multiple} disabled={conRespuestas} onChange={(e) => setMultiple(e.target.checked)} /> Pueden marcar varias</label>
              {multiple && (
                <label className="flex items-center gap-2 text-sm">Hasta cuántas
                  <Input className="h-8 w-20" inputMode="numeric" value={maximo} disabled={conRespuestas} onChange={(e) => setMaximo(e.target.value.replace(/\D/g, ''))} placeholder="todas" />
                </label>
              )}
            </div>
          )}
          {tipo === 'ordenar' && (
            <label className="flex items-center gap-2 text-sm">Solo ordenan sus primeras
              <Input className="h-8 w-20" inputMode="numeric" value={top} disabled={conRespuestas} onChange={(e) => setTop(e.target.value.replace(/\D/g, ''))} placeholder="todas" />
            </label>
          )}

          {tipo === 'calificar' && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="muestras-actividad">Muestras (una por línea)</Label>
                <Textarea id="muestras-actividad" rows={3} value={muestras} onChange={(e) => setMuestras(e.target.value)} disabled={conRespuestas} placeholder={'Muestra A\nMuestra B\nMuestra C'} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="atributos-actividad">Atributos (uno por línea; después de cada nombre, los extremos de la escala separados con «|»)</Label>
                <Textarea id="atributos-actividad" rows={5} value={atributos} onChange={(e) => setAtributos(e.target.value)} disabled={conRespuestas} placeholder={'Dulzor | Nada dulce | Muy dulce\nAmargor | Nada amargo | Muy amargo\nAroma'} />
              </div>
              <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
                <div className="space-y-1.5">
                  <Label className="block">Cómo califican</Label>
                  <div className="inline-flex rounded-lg border p-0.5" role="group" aria-label="Formato">
                    {(['deslizador', 'estrellas'] as const).map((f) => (
                      <button key={f} type="button" disabled={conRespuestas} onClick={() => setFormato(f)} aria-pressed={formato === f}
                        className={`rounded-md px-3 py-1.5 text-sm font-semibold transition-colors disabled:opacity-60 ${formato === f ? 'text-white' : 'text-muted-foreground hover:text-foreground'}`}
                        style={formato === f ? { backgroundColor: TEAL } : undefined}>
                        {f === 'deslizador' ? 'Deslizador' : 'Estrellas (1 a 5)'}
                      </button>
                    ))}
                  </div>
                </div>
                {formato === 'deslizador' && (
                  <div className="flex items-end gap-2">
                    <label className="space-y-1.5 text-sm"><span className="block font-medium">Desde</span><Input className="h-9 w-20" inputMode="numeric" value={escalaMin} disabled={conRespuestas} onChange={(e) => setEscalaMin(e.target.value.replace(/[^\d-]/g, ''))} /></label>
                    <label className="space-y-1.5 text-sm"><span className="block font-medium">Hasta</span><Input className="h-9 w-20" inputMode="numeric" value={escalaMax} disabled={conRespuestas} onChange={(e) => setEscalaMax(e.target.value.replace(/[^\d-]/g, ''))} /></label>
                  </div>
                )}
              </div>
            </>
          )}

          {problema && <p className="text-[13px] text-muted-foreground" role="status">Falta: {problema}</p>}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onCerrar} disabled={guardando}>Cancelar</Button>
          <Button onClick={guardar} disabled={!!problema || guardando} style={{ backgroundColor: TEAL }} className="text-white hover:opacity-90">{guardando ? 'Guardando…' : 'Guardar'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
