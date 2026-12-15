import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { createPreworkMision, generatePreworkPlan, leerArchivoPreworkBrief } from 'zite-endpoints-sdk';
import { ArrowLeft, Repeat, Sparkles, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { agruparPropuestaPorDia, resumenDePropuesta, resumenDeTarjeta, type MisionParaGuardar } from '@/lib/prework/panel';
import { ZonaArchivo, useSubirArchivo } from '../../guias/ZonaArchivo';
import { Progreso } from '../../propuestas/PasoUi';
import { useLlamadaLarga } from '../../propuestas/useLlamadaLarga';
import { ICONO_PASO } from './iconos';

// «Armar con IA» del Plan (docs/prework.md): el brief pegado o leído de un Word (leerArchivoPreworkBrief), los días y una nota;
// generatePreworkPlan propone las misiones por día con pasos del catálogo; aquí se eligen y se crean como borrador con
// createPreworkMision, una por una, igual que «Armar plan de 3 días». Nada llega al participante hasta publicarlas.
interface Propuesta { misiones: MisionParaGuardar[]; supuestos: string[]; descartadas: number }
const DIAS = [1, 2, 3, 4, 5, 6, 7];
/** Mismo mínimo que el endpoint: menos que esto no es un brief. */
const MIN_BRIEF = 40;

export function ArmarConIA({ estudioId, open, onClose, onCreadas }: { estudioId: string; open: boolean; onClose: () => void; onCreadas: () => void }) {
  const [brief, setBrief] = useState('');
  const [dias, setDias] = useState(3);
  const [nota, setNota] = useState('');
  const [propuesta, setPropuesta] = useState<Propuesta | null>(null);
  const [elegidas, setElegidas] = useState<boolean[]>([]);
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const llamada = useLlamadaLarga();
  const actual = useRef<{ cancelar: () => void } | null>(null);
  const ocupado = llamada.corriendo || creando;
  const subida = useSubirArchivo(
    (texto, nombre) => { setBrief(texto); setError(null); toast.success(`Se leyó «${nombre}». Revisa el texto y pide las misiones.`); },
    ocupado,
    leerArchivoPreworkBrief,
  );

  const proponer = async () => {
    if (brief.trim().length < MIN_BRIEF) { setError('Pega el brief completo (al menos un párrafo) o sube el Word.'); return; }
    setError(null);
    try {
      const l = generatePreworkPlan({ estudioId, brief: brief.trim(), dias, ...(nota.trim() ? { nota: nota.trim() } : {}) });
      actual.current = l;
      const res = (await llamada.correr(l)) as Propuesta;
      if (!res?.misiones?.length) throw new Error('La IA no devolvió misiones. Vuelve a intentarlo.');
      setPropuesta(res);
      setElegidas(res.misiones.map(() => true));
    } catch (e) {
      if ((e as { code?: string }).code !== 'DETENIDO') setError((e as Error).message || 'No se pudo armar el plan.');
    } finally {
      actual.current = null;
    }
  };

  const crear = async () => {
    if (!propuesta) return;
    const lista = propuesta.misiones.filter((_, i) => elegidas[i]);
    if (lista.length === 0) { toast.error('Elige al menos una misión.'); return; }
    setCreando(true);
    let creadas = 0;
    try {
      for (const mision of lista) {
        await createPreworkMision({ estudioId, mision });
        creadas++;
      }
      toast.success(`${creadas === 1 ? 'Se creó 1 misión' : `Se crearon ${creadas} misiones`} como borrador. Revísalas, corrígelas y publícalas cuando estén listas.`);
      setPropuesta(null);
      onCreadas();
      onClose();
    } catch (e) {
      toast.error(`${creadas ? `Se crearon ${creadas}; ` : ''}${(e as Error).message || 'No se pudieron crear las misiones'}`);
      if (creadas) onCreadas();
    } finally {
      setCreando(false);
    }
  };

  const cerrar = () => { if (!ocupado) onClose(); };
  const elegidasN = elegidas.filter(Boolean).length;
  const misionesElegidas = propuesta ? propuesta.misiones.filter((_, i) => elegidas[i]) : [];

  return (
    <Sheet open={open} onOpenChange={(v) => { if (!v) cerrar(); }}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl" {...subida.arrastre}>
        <SheetHeader className="border-b px-5 py-4 text-left">
          <SheetTitle className="flex items-center gap-2"><Sparkles className="h-5 w-5 text-[#F4C025]" />Armar con IA</SheetTitle>
          <SheetDescription>
            Pega el brief o sube el Word. La IA propone las misiones por día con pasos del catálogo; tú eliges cuáles crear como borrador y las corriges en el editor.
          </SheetDescription>
        </SheetHeader>

        {!propuesta ? (
          <>
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              <div className="space-y-2">
                <Label htmlFor="prework-brief">Brief</Label>
                <ZonaArchivo subida={subida} />
                <Textarea
                  id="prework-brief"
                  value={brief}
                  rows={10}
                  disabled={ocupado}
                  placeholder="Pega aquí el brief: objetivos del estudio, la categoría, quiénes son los participantes y qué quieres ver de su vida antes de la sesión."
                  onChange={(ev) => setBrief(ev.target.value)}
                />
                <p className="text-xs text-muted-foreground">{brief.trim().length.toLocaleString('es-MX')} caracteres</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
                <div className="space-y-2">
                  <Label>Días del prework</Label>
                  <Select value={String(dias)} onValueChange={(v) => setDias(Number(v))} disabled={ocupado}>
                    <SelectTrigger aria-label="Días del prework"><SelectValue /></SelectTrigger>
                    <SelectContent>{DIAS.map((d) => <SelectItem key={d} value={String(d)}>{d} día{d === 1 ? '' : 's'}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="prework-nota">Nota para la IA (opcional)</Label>
                  <Textarea
                    id="prework-nota"
                    value={nota}
                    rows={2}
                    disabled={ocupado}
                    placeholder="«Queremos ver el refri y el desayuno», «sin nombrar la marca», «el último día una reacción al concepto»…"
                    onChange={(ev) => setNota(ev.target.value)}
                  />
                </div>
              </div>
              {llamada.corriendo && <Progreso pasos={llamada.pasos} segundos={llamada.segundos} />}
              {error && <p className="rounded-md border border-[#C0392B]/30 bg-[#C0392B]/5 px-3 py-2 text-sm text-[#C0392B]">{error}</p>}
            </div>
            <div className="flex items-center justify-end gap-2 border-t px-5 py-3">
              {llamada.corriendo ? (
                <Button type="button" variant="outline" size="sm" onClick={() => actual.current?.cancelar()}><Square className="mr-1.5 h-3.5 w-3.5" />Detener</Button>
              ) : (
                <>
                  <Button type="button" variant="ghost" size="sm" onClick={cerrar}>Cancelar</Button>
                  <Button type="button" size="sm" className="bg-[#0F3D4D] hover:bg-[#0A303D]" disabled={ocupado || !!subida.subiendo} onClick={proponer}>
                    <Sparkles className="mr-1.5 h-4 w-4 text-[#F4C025]" />Proponer misiones
                  </Button>
                </>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              <div className="rounded-lg border bg-muted/30 px-3 py-2 text-sm">
                <p className="font-medium">{resumenDePropuesta(misionesElegidas)}</p>
                <p className="text-xs text-muted-foreground">
                  Se crean como borrador: nada llega a los participantes hasta que las publiques.
                  {propuesta.descartadas > 0 && ` La IA propuso ${propuesta.descartadas} más que no cumplían el catálogo y se descartaron.`}
                </p>
              </div>
              {propuesta.supuestos.length > 0 && (
                <div className="space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Lo que la IA asumió</p>
                  <ul className="list-disc space-y-0.5 pl-5 text-sm text-muted-foreground">{propuesta.supuestos.map((s, i) => <li key={i}>{s}</li>)}</ul>
                </div>
              )}
              {agruparPropuestaPorDia(propuesta.misiones).map((g) => (
                <section key={g.dia} className="space-y-2">
                  <h4 className="text-sm font-bold text-[#0F3D4D]">Día {g.dia}</h4>
                  {g.misiones.map(({ indice, mision }) => (
                    <label key={indice} className={`flex cursor-pointer gap-3 rounded-lg border bg-white p-3 shadow-sm ${elegidas[indice] ? '' : 'opacity-60'}`}>
                      <Checkbox
                        checked={!!elegidas[indice]}
                        disabled={creando}
                        className="mt-0.5"
                        aria-label={`Crear «${mision.titulo}»`}
                        onCheckedChange={(v) => setElegidas((prev) => prev.map((x, k) => (k === indice ? v === true : x)))}
                      />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-semibold">{mision.titulo}</p>
                          {mision.permiteVarias && <span className="inline-flex items-center gap-1 rounded-full bg-[#F4C025]/20 px-2 py-0.5 text-[10px] font-semibold text-[#0A303D]"><Repeat className="h-3 w-3" />Diario</span>}
                        </div>
                        <p className="text-xs text-muted-foreground">{resumenDeTarjeta(mision)}</p>
                        {mision.instruccion && <p className="whitespace-pre-line text-xs text-muted-foreground">{mision.instruccion}</p>}
                        {mision.estimulo?.tipo === 'texto' && <p className="whitespace-pre-line rounded-md bg-muted/40 px-2 py-1 text-xs italic text-muted-foreground">Estímulo: {mision.estimulo.texto}</p>}
                        <ol className="space-y-1">
                          {mision.pasos.map((p, k) => {
                            const I = ICONO_PASO[p.tipo];
                            return (
                              <li key={p.id} className="flex items-start gap-2 text-xs">
                                <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#0F3D4D] text-[9px] font-bold text-white">{k + 1}</span>
                                <I className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F3D4D]" />
                                <span>
                                  {p.titulo}
                                  {(p.tipo === 'opciones' || p.tipo === 'ordenar') && <span className="text-muted-foreground"> · {p.config.opciones.join(', ')}</span>}
                                </span>
                              </li>
                            );
                          })}
                        </ol>
                      </div>
                    </label>
                  ))}
                </section>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2 border-t px-5 py-3">
              <Button type="button" variant="ghost" size="sm" disabled={creando} onClick={() => setPropuesta(null)}><ArrowLeft className="mr-1.5 h-4 w-4" />Volver al brief</Button>
              <Button type="button" size="sm" className="bg-[#0F3D4D] hover:bg-[#0A303D]" disabled={creando || elegidasN === 0} onClick={crear}>
                {creando ? 'Creando…' : `Crear ${elegidasN} como borrador`}
              </Button>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
