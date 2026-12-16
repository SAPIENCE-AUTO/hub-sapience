import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { createPreworkMision, generatePreworkPlan, getPreworkInsumos, savePreworkInsumos } from 'zite-endpoints-sdk';
import { ArrowLeft, FileText, Image as ImageIcon, Loader2, Mic, Repeat, Sparkles, Square, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import type { Insumos, ReunionInsumo } from '@/lib/formularios/generador';
import { agruparPropuestaPorDia, resumenDePropuesta, resumenDeTarjeta, type MisionParaGuardar } from '@/lib/prework/panel';
import { traeArchivos } from '@/lib/swipe/imagenes';
import { Progreso } from '../../propuestas/PasoUi';
import { useLlamadaLarga } from '../../propuestas/useLlamadaLarga';
import { ICONO_PASO } from './iconos';

// «Armar con IA» del Plan (docs/prework.md). Primero los insumos del estudio, como en Filtros: las notas (el brief pegado),
// archivos (PDF, PowerPoint, Word, Excel o imagen) y reuniones de Notetaker; se guardan por estudio (savePreworkInsumos) y
// quedan para la próxima vez. Luego generatePreworkPlan propone las misiones por día con pasos del catálogo; aquí se eligen y
// se crean como borrador con createPreworkMision, una por una, igual que «Armar plan de 3 días». Nada llega al participante
// hasta publicarlas.
interface Propuesta { misiones: MisionParaGuardar[]; supuestos: string[]; descartadas: number }
type Reunion = ReunionInsumo & { tipo?: string };
const DIAS = [1, 2, 3, 4, 5, 6, 7];
const ACEPTA = ['pdf', 'pptx', 'docx', 'xlsx', 'jpg', 'jpeg', 'png', 'webp'];
const TIPO_ARCHIVO = { pdf: 'PDF', docx: 'Word', pptx: 'PowerPoint', xlsx: 'Excel', imagen: 'Imagen' } as const;
const extension = (nombre: string) => nombre.split('.').pop()?.toLowerCase() ?? '';
const fecha = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const VACIOS: Insumos = { archivos: [], reuniones: [] };

/** Archivo → base64 (sin el prefijo data:). */
function archivoABase64(archivo: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    r.readAsDataURL(archivo);
  });
}

export function ArmarConIA({ estudioId, open, onClose, onCreadas }: { estudioId: string; open: boolean; onClose: () => void; onCreadas: () => void }) {
  const [insumos, setInsumos] = useState<Insumos | null>(null);
  const [reuniones, setReuniones] = useState<Reunion[] | null>(null);
  const [cargaError, setCargaError] = useState<string | null>(null);
  const [notas, setNotas] = useState('');
  const [subiendo, setSubiendo] = useState<string[]>([]);
  const [pendientes, setPendientes] = useState(0);
  const [encima, setEncima] = useState(false);
  const [dias, setDias] = useState(3);
  const [nota, setNota] = useState('');
  const [propuesta, setPropuesta] = useState<Propuesta | null>(null);
  const [elegidas, setElegidas] = useState<boolean[]>([]);
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const llamada = useLlamadaLarga();
  const actual = useRef<{ cancelar: () => void } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  // Los guardados van en fila (uno tras otro) para que lo que contesta el servidor llegue en orden; mientras, los controles
  // siguen vivos: marcar una reunión justo después de escribir las notas no se pierde.
  const cola = useRef<Promise<unknown>>(Promise.resolve());
  const ocupado = llamada.corriendo || creando || subiendo.length > 0;

  useEffect(() => {
    if (!open) return;
    let vivo = true;
    setCargaError(null);
    getPreworkInsumos({ estudioId })
      .then((r) => {
        if (!vivo) return;
        const i: Insumos = { archivos: [], reuniones: [], ...(r.insumos ?? {}) };
        setInsumos(i);
        setNotas(i.notas ?? '');
        setReuniones(r.reuniones ?? []);
      })
      .catch((e) => { if (vivo) { setCargaError((e as Error).message || 'No se pudieron cargar los insumos.'); setInsumos(VACIOS); setReuniones([]); } });
    return () => { vivo = false; };
  }, [open, estudioId]);

  const cambiar = async (cambio: Record<string, unknown>) => {
    setPendientes((n) => n + 1);
    const p = cola.current.then(() => savePreworkInsumos({ estudioId, ...cambio }));
    cola.current = p.catch(() => undefined);
    try {
      const r = await p;
      const i: Insumos = { archivos: [], reuniones: [], ...(r.insumos ?? {}) };
      setInsumos(i);
      setError(null);
      return i;
    } finally {
      setPendientes((n) => n - 1);
    }
  };

  const guardarNotas = async () => {
    if (!insumos || notas === (insumos.notas ?? '')) return;
    try { await cambiar({ notas }); } catch (e) { toast.error((e as Error).message); }
  };

  const subir = async (archivos: FileList | File[] | null) => {
    const lista = Array.from(archivos ?? []);
    const fuera = lista.filter((a) => !ACEPTA.includes(extension(a.name)));
    if (fuera.length) toast.error(`${fuera.map((a) => `«${a.name}»`).join(', ')}: sube un PDF, un PowerPoint, un Word, un Excel o una imagen.`);
    for (const archivo of lista.filter((a) => ACEPTA.includes(extension(a.name)))) {
      setSubiendo((s) => [...s, archivo.name]);
      try {
        await cambiar({ archivo: { nombre: archivo.name, mime: archivo.type, base64: await archivoABase64(archivo) } });
      } catch (e) {
        toast.error((e as Error).message || `No se pudo subir «${archivo.name}».`);
      } finally {
        setSubiendo((s) => s.filter((n) => n !== archivo.name));
      }
    }
    if (input.current) input.current.value = '';
  };

  const quitar = async (id: string) => {
    try { await cambiar({ quitarArchivo: id }); } catch (e) { toast.error((e as Error).message); }
  };

  const alternarReunion = async (r: Reunion) => {
    if (!insumos) return;
    const ya = insumos.reuniones.some((x) => x.id === r.id);
    const lista = ya ? insumos.reuniones.filter((x) => x.id !== r.id) : [...insumos.reuniones, { id: r.id, titulo: r.titulo, ...(r.fecha ? { fecha: r.fecha } : {}) }];
    try { await cambiar({ reuniones: lista }); } catch (e) { toast.error((e as Error).message); }
  };

  const hayAlgo = !!(notas.trim() || insumos?.archivos.length || insumos?.reuniones.length);

  const proponer = async () => {
    await guardarNotas();
    await cola.current;
    if (!hayAlgo) { setError('Agrega algo que leer: pega el brief en las notas, sube un archivo o elige una reunión.'); return; }
    setError(null);
    try {
      const l = generatePreworkPlan({ estudioId, dias, ...(nota.trim() ? { nota: nota.trim() } : {}) });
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
  const elegidasIds = new Set(insumos?.reuniones.map((r) => r.id) ?? []);

  // Se puede soltar el archivo en cualquier parte del panel, no solo en el recuadro.
  const arrastre = propuesta ? {} : {
    onDragOver: (e: React.DragEvent) => { if (!traeArchivos(e.dataTransfer)) return; e.preventDefault(); if (!ocupado) setEncima(true); },
    onDragLeave: (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setEncima(false); },
    onDrop: (e: React.DragEvent) => {
      if (!traeArchivos(e.dataTransfer)) return;
      e.preventDefault();
      setEncima(false);
      if (!ocupado) void subir(e.dataTransfer.files);
    },
  };

  return (
    <Sheet open={open} onOpenChange={(v) => { if (!v) cerrar(); }}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl" {...arrastre}>
        <SheetHeader className="border-b px-5 py-4 text-left">
          <SheetTitle className="flex items-center gap-2"><Sparkles className="h-5 w-5 text-[#F4C025]" />Armar con IA</SheetTitle>
          <SheetDescription>
            Dale a la IA de dónde sacar las misiones: el brief, la propuesta, el kick-off de Notetaker. Propone las misiones por día con pasos del catálogo; tú eliges cuáles crear como borrador y las corriges en el editor.
          </SheetDescription>
        </SheetHeader>

        {!propuesta ? (
          <>
            <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
              {cargaError && <p className="rounded-md border border-[#C0392B]/30 bg-[#C0392B]/5 px-3 py-2 text-sm text-[#C0392B]">{cargaError}</p>}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="prework-notas">Notas o brief</Label>
                  {pendientes > 0 && <span className="text-[11px] text-muted-foreground">Guardando…</span>}
                </div>
                <Textarea
                  id="prework-notas"
                  value={notas}
                  rows={6}
                  disabled={ocupado || insumos === null}
                  placeholder="Pega aquí el brief o escribe lo que no dicen los archivos: objetivos del estudio, la categoría, quiénes son los participantes y qué quieres ver de su vida antes de la sesión."
                  onChange={(ev) => setNotas(ev.target.value)}
                  onBlur={guardarNotas}
                />
              </div>

              <div className="space-y-1.5">
                <Label>Archivos: propuesta, brief o kick-off en PDF, PowerPoint, Word, Excel o imagen</Label>
                <input ref={input} type="file" multiple accept={ACEPTA.map((x) => `.${x}`).join(',')} className="hidden" onChange={(e) => subir(e.target.files)} />
                {!!insumos?.archivos.length && (
                  <ul className="space-y-1">
                    {insumos.archivos.map((a) => (
                      <li key={a.id} className="flex items-center gap-2 rounded-md border bg-white px-2.5 py-1.5 text-sm">
                        {a.tipo === 'imagen' ? <ImageIcon className="h-4 w-4 flex-shrink-0 text-muted-foreground" /> : <FileText className="h-4 w-4 flex-shrink-0 text-muted-foreground" />}
                        <span className="min-w-0 flex-1 truncate">{a.nombre}</span>
                        <span className="text-[11px] text-muted-foreground">
                          {TIPO_ARCHIVO[a.tipo]}{a.caracteres ? ` · ${a.caracteres >= 1000 ? `${Math.round(a.caracteres / 1000)} mil` : a.caracteres} caracteres` : ''}
                        </span>
                        <button type="button" aria-label={`Quitar ${a.nombre}`} disabled={ocupado} onClick={() => quitar(a.id)} className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50">
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {subiendo.map((n) => <p key={n} className="flex items-center gap-2 px-2.5 py-1 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{n}</p>)}
                <button
                  type="button"
                  disabled={ocupado || insumos === null}
                  onClick={() => input.current?.click()}
                  className={`flex w-full flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed px-4 py-4 text-center transition-colors disabled:pointer-events-none disabled:opacity-50 ${encima ? 'border-[#0F3D4D] bg-[#0F3D4D]/[0.05]' : 'border-muted-foreground/30 hover:border-[#0F3D4D]/50 hover:bg-[#0F3D4D]/[0.02]'}`}
                >
                  <Upload className="h-5 w-5 text-[#0F3D4D]" />
                  <span className="text-sm font-medium text-[#0F3D4D]">{encima ? 'Suelta el archivo aquí' : 'Arrastra el archivo aquí o haz clic para elegirlo'}</span>
                  <span className="text-[11px] text-muted-foreground">PDF, PowerPoint, Word, Excel o imagen · hasta 25 MB</span>
                </button>
              </div>

              <div className="space-y-1.5">
                <Label>Reuniones de Notetaker</Label>
                {reuniones === null && !cargaError && <p className="text-xs text-muted-foreground">Buscando reuniones…</p>}
                {reuniones?.length === 0 && <p className="text-xs text-muted-foreground">Este proyecto no tiene reuniones con transcripción. Si el kick-off no se grabó en Notetaker, pega lo importante en las notas.</p>}
                {!!reuniones?.length && (
                  <ul className="space-y-1">
                    {reuniones.map((r) => (
                      <li key={r.id}>
                        <label className="flex cursor-pointer items-center gap-2 rounded-md border bg-white px-2.5 py-1.5 text-sm hover:bg-[#0F3D4D]/[0.02]">
                          <input type="checkbox" checked={elegidasIds.has(r.id)} disabled={ocupado} onChange={() => alternarReunion(r)} className="h-4 w-4 accent-[#0F3D4D]" />
                          <Mic className="h-4 w-4 flex-shrink-0 text-[#1795D3]" />
                          <span className="min-w-0 flex-1 truncate">{r.titulo}</span>
                          <span className="whitespace-nowrap text-[11px] text-muted-foreground">{[r.tipo, fecha(r.fecha)].filter(Boolean).join(' · ')}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
                <div className="space-y-1.5">
                  <Label>Días del prework</Label>
                  <Select value={String(dias)} onValueChange={(v) => setDias(Number(v))} disabled={ocupado}>
                    <SelectTrigger aria-label="Días del prework"><SelectValue /></SelectTrigger>
                    <SelectContent>{DIAS.map((d) => <SelectItem key={d} value={String(d)}>{d} día{d === 1 ? '' : 's'}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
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
                  <Button type="button" size="sm" className="bg-[#0F3D4D] hover:bg-[#0A303D]" disabled={ocupado || insumos === null} onClick={proponer}>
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
              <Button type="button" variant="ghost" size="sm" disabled={creando} onClick={() => setPropuesta(null)}><ArrowLeft className="mr-1.5 h-4 w-4" />Volver a los insumos</Button>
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
