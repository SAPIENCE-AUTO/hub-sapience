import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { adjustPreworkPlan, createPreworkMision, generatePreworkPlan, getPreworkInsumos, savePreworkInsumos } from 'zite-endpoints-sdk';
import { ArrowDown, ArrowLeft, ArrowUp, FileText, Image as ImageIcon, Loader2, MessageSquarePlus, Mic, Repeat, Sparkles, Square, Upload, Wand2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import type { Insumos, ReunionInsumo } from '@/lib/formularios/generador';
import { NOMBRE_IDIOMA, type Idioma } from '@/lib/prework/idioma';
import {
  agruparPropuestaPorDia, cambiarDiaDeMision, moverMisionEnDia, quitarPasoDeMision, renumerarOrden, resumenDePropuesta, resumenDeTarjeta,
  type MisionParaGuardar,
} from '@/lib/prework/panel';
import { traeArchivos } from '@/lib/swipe/imagenes';
import { Progreso } from '../../propuestas/PasoUi';
import { useLlamadaLarga } from '../../propuestas/useLlamadaLarga';
import { BajarGuia } from './BajarGuia';
import { ICONO_PASO } from './iconos';

// «Armar con IA» del Plan (docs/prework.md). Primero los insumos del estudio, como en Filtros: las notas (el brief pegado),
// archivos (PDF, PowerPoint, Word, Excel o imagen) y reuniones de Notetaker; se guardan por estudio (savePreworkInsumos) y
// quedan para la próxima vez. Luego generatePreworkPlan propone las misiones por día con pasos del catálogo. La propuesta se
// revisa aquí mismo antes de crear nada (como el roadmap de Guías): se corrige a mano (título, instrucción, día, la pregunta
// de cada paso, quitar pasos o misiones, moverlas), se le pide a la IA un ajuste en una frase (adjustPreworkPlan, que recibe el
// plan tal como está y devuelve el plan con ese cambio) y se baja como guía en Word o PDF. Al final se crean como borrador con
// createPreworkMision, una por una, igual que «Armar plan de 3 días». Nada llega al participante hasta publicarlas.
interface Propuesta { misiones: MisionParaGuardar[]; supuestos: string[]; descartadas: number }
/** Una misión de la propuesta en pantalla: con una clave estable (para React al moverla) y si está elegida para crearse. */
type Fila = MisionParaGuardar & { clave: string; elegida: boolean };
type Reunion = ReunionInsumo & { tipo?: string };
const DIAS = [1, 2, 3, 4, 5, 6, 7];
const ACEPTA = ['pdf', 'pptx', 'docx', 'xlsx', 'jpg', 'jpeg', 'png', 'webp'];
const TIPO_ARCHIVO = { pdf: 'PDF', docx: 'Word', pptx: 'PowerPoint', xlsx: 'Excel', imagen: 'Imagen' } as const;
const extension = (nombre: string) => nombre.split('.').pop()?.toLowerCase() ?? '';
const fecha = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const VACIOS: Insumos = { archivos: [], reuniones: [] };
let contador = 0;
const filasDe = (misiones: MisionParaGuardar[]): Fila[] => renumerarOrden(misiones.map((m) => ({ ...m, clave: `f${++contador}`, elegida: true })));
/** Lo que se manda al servidor: la misión sin lo que solo sirve en pantalla. */
const sinExtras = ({ clave: _c, elegida: _e, ...mision }: Fila): MisionParaGuardar => mision;

/** Archivo → base64 (sin el prefijo data:). */
function archivoABase64(archivo: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    r.readAsDataURL(archivo);
  });
}

export function ArmarConIA({ estudioId, idioma = 'es', open, onClose, onCreadas }: { estudioId: string; idioma?: Idioma; open: boolean; onClose: () => void; onCreadas: () => void }) {
  const [insumos, setInsumos] = useState<Insumos | null>(null);
  const [reuniones, setReuniones] = useState<Reunion[] | null>(null);
  const [cargaError, setCargaError] = useState<string | null>(null);
  const [notas, setNotas] = useState('');
  const [subiendo, setSubiendo] = useState<string[]>([]);
  const [pendientes, setPendientes] = useState(0);
  const [encima, setEncima] = useState(false);
  const [dias, setDias] = useState(3);
  const [nota, setNota] = useState('');
  const [propuesta, setPropuesta] = useState<Omit<Propuesta, 'misiones'> | null>(null);
  const [filas, setFilas] = useState<Fila[]>([]);
  const [pedido, setPedido] = useState('');
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const llamada = useLlamadaLarga();
  const actual = useRef<{ cancelar: () => void } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const cajaPedido = useRef<HTMLInputElement>(null);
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
      setPropuesta({ supuestos: res.supuestos ?? [], descartadas: res.descartadas ?? 0 });
      setFilas(filasDe(res.misiones));
      setPedido('');
    } catch (e) {
      if ((e as { code?: string }).code !== 'DETENIDO') setError((e as Error).message || 'No se pudo armar el plan.');
    } finally {
      actual.current = null;
    }
  };

  // «Pedir un ajuste»: va el plan tal como está (solo las elegidas, con lo ya corregido a mano) y vuelve completo con el cambio.
  const ajustar = async () => {
    if (!propuesta || !pedido.trim()) return;
    const elegidas = filas.filter((f) => f.elegida);
    if (elegidas.length === 0) { setError('Elige al menos una misión para ajustar.'); return; }
    setError(null);
    try {
      const l = adjustPreworkPlan({ estudioId, dias, pedido: pedido.trim(), plan: { misiones: elegidas.map(sinExtras), supuestos: propuesta.supuestos } });
      actual.current = l;
      const res = (await llamada.correr(l)) as Propuesta;
      if (!res?.misiones?.length) throw new Error('La IA no devolvió misiones con ese ajuste. El plan se queda como estaba.');
      setPropuesta({ supuestos: res.supuestos ?? [], descartadas: res.descartadas ?? 0 });
      setFilas(filasDe(res.misiones));
      setPedido('');
      toast.success('Listo: el plan quedó con el ajuste. Revísalo antes de crearlo.');
    } catch (e) {
      if ((e as { code?: string }).code !== 'DETENIDO') setError((e as Error).message || 'No se pudo ajustar el plan.');
    } finally {
      actual.current = null;
    }
  };

  const editar = (indice: number, cambio: Partial<Pick<Fila, 'titulo' | 'instruccion' | 'elegida' | 'pasos'>>) =>
    setFilas((prev) => prev.map((f, i) => (i === indice ? ({ ...f, ...cambio } as Fila) : f)));
  const editarPaso = (indice: number, pasoId: string, titulo: string) =>
    setFilas((prev) => prev.map((f, i) => (i === indice ? { ...f, pasos: f.pasos.map((p) => (p.id === pasoId ? { ...p, titulo } : p)) } : f)));
  const comentar = (titulo: string) => {
    setPedido(`Sobre «${titulo}»: `);
    window.setTimeout(() => { cajaPedido.current?.focus(); cajaPedido.current?.scrollIntoView({ block: 'nearest' }); }, 0);
  };

  const crear = async () => {
    if (!propuesta) return;
    const lista = filas.filter((f) => f.elegida);
    if (lista.length === 0) { toast.error('Elige al menos una misión.'); return; }
    const incompleta = lista.find((f) => !f.titulo.trim() || f.pasos.some((p) => !p.titulo.trim()));
    if (incompleta) { toast.error(`«${incompleta.titulo.trim() || 'Sin título'}»: cada misión necesita su título y cada paso su pregunta.`); return; }
    setCreando(true);
    let creadas = 0;
    try {
      for (const fila of lista) {
        await createPreworkMision({ estudioId, mision: sinExtras(fila) });
        creadas++;
      }
      toast.success(`${creadas === 1 ? 'Se creó 1 misión' : `Se crearon ${creadas} misiones`} como borrador. Revísalas, corrígelas y publícalas cuando estén listas.`);
      setPropuesta(null);
      setFilas([]);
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
  const elegidasN = filas.filter((f) => f.elegida).length;
  const misionesElegidas = filas.filter((f) => f.elegida).map(sinExtras);
  const elegidasIds = new Set(insumos?.reuniones.map((r) => r.id) ?? []);
  const diasDisponibles = Array.from({ length: Math.max(dias, ...filas.map((f) => (f.modoProgramacion === 'relativo_inicio' ? f.diaRelativo : 1))) }, (_, i) => i + 1);
  const avisoIdioma = idioma !== 'es' ? `Las misiones se escriben en ${NOMBRE_IDIOMA[idioma].toLowerCase()}, el idioma del estudio.` : '';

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
            {propuesta
              ? 'Revisa la propuesta antes de crear nada: corrige lo que quieras a mano, pídele a la IA un ajuste o bájala como guía. Se crean como borrador.'
              : 'Dale a la IA de dónde sacar las misiones: el brief, la propuesta, el kick-off de Notetaker. Propone las misiones por día con pasos del catálogo; tú las revisas, las corriges y eliges cuáles crear como borrador.'}
            {avisoIdioma && <> {avisoIdioma}</>}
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
                  className={`flex w-full flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed px-4 py-4 text-center transition-colors disabled:pointer-events-none disabled:opacity-50 ${encima ? 'border-[#0F3D4D] bg-[#0F3D4D]/[0.05]' : 'border-[#0F3D4D]/25 hover:border-[#0F3D4D]/50 hover:bg-[#0F3D4D]/[0.02]'}`}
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
                  Corrige lo que quieras aquí mismo: el título, la instrucción, el día y la pregunta de cada paso. Se crean como borrador: nada llega a los participantes hasta que las publiques.
                  {propuesta.descartadas > 0 && ` La IA propuso ${propuesta.descartadas} más que no cumplían el catálogo y se descartaron.`}
                </p>
              </div>
              {propuesta.supuestos.length > 0 && (
                <div className="rounded-lg border border-[#F4C025]/60 bg-[#F4C025]/10 px-3 py-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#0A303D]">Lo que la IA asumió</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-[#0A303D]/90">{propuesta.supuestos.map((s, i) => <li key={i}>{s}</li>)}</ul>
                  <button type="button" className="mt-1.5 text-xs font-medium text-[#0F3D4D] hover:underline" onClick={() => setPropuesta((p) => (p ? { ...p, supuestos: [] } : p))}>Ya lo revisé</button>
                </div>
              )}
              {agruparPropuestaPorDia(filas).map((g) => (
                <section key={g.dia} className="space-y-2" data-dia={g.dia}>
                  <h4 className="text-sm font-bold text-[#0F3D4D]">Día {g.dia}</h4>
                  {g.misiones.map(({ indice, mision }, posicion) => (
                    <div key={mision.clave} data-mision={mision.clave} className={`flex gap-3 rounded-lg border bg-white p-3 shadow-sm ${mision.elegida ? '' : 'opacity-60'}`}>
                      <Checkbox
                        checked={mision.elegida}
                        disabled={ocupado}
                        className="mt-2"
                        aria-label={`Crear «${mision.titulo}»`}
                        onCheckedChange={(v) => editar(indice, { elegida: v === true })}
                      />
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Input
                            value={mision.titulo}
                            disabled={ocupado}
                            aria-label="Título de la misión"
                            placeholder="Título de la misión"
                            className="h-8 min-w-[12rem] flex-1 text-sm font-semibold"
                            onChange={(ev) => editar(indice, { titulo: ev.target.value })}
                          />
                          <Select value={String(mision.modoProgramacion === 'relativo_inicio' ? mision.diaRelativo : 1)} disabled={ocupado} onValueChange={(v) => setFilas((prev) => cambiarDiaDeMision(prev, indice, Number(v)))}>
                            <SelectTrigger aria-label="Día de la misión" className="h-8 w-[6.5rem] text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>{diasDisponibles.map((d) => <SelectItem key={d} value={String(d)}>Día {d}</SelectItem>)}</SelectContent>
                          </Select>
                          {mision.permiteVarias && <span className="inline-flex items-center gap-1 rounded-full bg-[#F4C025]/20 px-2 py-0.5 text-[10px] font-semibold text-[#0A303D]"><Repeat className="h-3 w-3" />Diario</span>}
                        </div>
                        <p className="text-xs text-muted-foreground">{resumenDeTarjeta(mision)}</p>
                        <Textarea
                          value={mision.instruccion}
                          disabled={ocupado}
                          rows={2}
                          aria-label="Instrucción para el participante"
                          placeholder="Lo que lee el participante arriba de los pasos (puede ir vacío)"
                          className="min-h-0 text-xs"
                          onChange={(ev) => editar(indice, { instruccion: ev.target.value })}
                        />
                        {mision.estimulo?.tipo === 'texto' && <p className="whitespace-pre-line rounded-md bg-muted/40 px-2 py-1 text-xs italic text-muted-foreground">Estímulo: {mision.estimulo.texto}</p>}
                        <ol className="space-y-1">
                          {mision.pasos.map((p, k) => {
                            const I = ICONO_PASO[p.tipo];
                            return (
                              <li key={p.id} className="flex items-center gap-2 text-xs">
                                <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#0F3D4D] text-[9px] font-bold text-white">{k + 1}</span>
                                <I className="h-3.5 w-3.5 shrink-0 text-[#0F3D4D]" />
                                <Input
                                  value={p.titulo}
                                  disabled={ocupado}
                                  aria-label={`Paso ${k + 1}`}
                                  placeholder="La pregunta o instrucción del paso"
                                  className="h-7 min-w-0 flex-1 text-xs"
                                  onChange={(ev) => editarPaso(indice, p.id, ev.target.value)}
                                />
                                {(p.tipo === 'opciones' || p.tipo === 'ordenar') && <span className="hidden max-w-[11rem] truncate text-muted-foreground sm:inline" title={p.config.opciones.join(', ')}>{p.config.opciones.join(', ')}</span>}
                                {mision.pasos.length > 1 && (
                                  <button type="button" aria-label={`Quitar el paso ${k + 1}`} disabled={ocupado} onClick={() => editar(indice, quitarPasoDeMision(mision, p.id))} className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-[#C0392B] disabled:opacity-50">
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </li>
                            );
                          })}
                        </ol>
                        <div className="flex flex-wrap items-center gap-1 pt-0.5">
                          <button type="button" disabled={ocupado || posicion === 0} aria-label="Subir la misión" onClick={() => setFilas((prev) => moverMisionEnDia(prev, indice, -1))} className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"><ArrowUp className="h-3.5 w-3.5" /></button>
                          <button type="button" disabled={ocupado || posicion === g.misiones.length - 1} aria-label="Bajar la misión" onClick={() => setFilas((prev) => moverMisionEnDia(prev, indice, 1))} className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"><ArrowDown className="h-3.5 w-3.5" /></button>
                          <button type="button" disabled={ocupado} onClick={() => comentar(mision.titulo)} className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium text-[#0F3D4D] hover:bg-[#0F3D4D]/[0.06] disabled:opacity-50">
                            <MessageSquarePlus className="h-3.5 w-3.5" />Pedirle un cambio a la IA
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </section>
              ))}

              <div className="space-y-1.5 rounded-lg border bg-white p-3 shadow-sm">
                <label htmlFor="prework-pedido" className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">Pedir un ajuste a la IA</label>
                <div className="flex gap-2">
                  <Input
                    ref={cajaPedido}
                    id="prework-pedido"
                    value={pedido}
                    disabled={ocupado}
                    placeholder="«Que el día 2 sea sobre la compra», «menos pasos en la del refri», «quita la escala y pide una nota de voz»…"
                    onChange={(ev) => setPedido(ev.target.value)}
                    onKeyDown={(ev) => { if (ev.key === 'Enter') { ev.preventDefault(); void ajustar(); } }}
                  />
                  {llamada.corriendo ? (
                    <Button type="button" variant="outline" size="sm" className="h-9" onClick={() => actual.current?.cancelar()}><Square className="mr-1.5 h-3.5 w-3.5" />Detener</Button>
                  ) : (
                    <Button type="button" variant="outline" size="sm" className="h-9" disabled={!pedido.trim() || ocupado || elegidasN === 0} onClick={ajustar}><Wand2 className="mr-1.5 h-3.5 w-3.5" />Ajustar</Button>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground">La IA cambia solo lo que pidas y conserva lo demás, incluido lo que ya corregiste a mano. Las misiones sin palomita no van.</p>
                {llamada.corriendo && <Progreso pasos={llamada.pasos} segundos={llamada.segundos} />}
                {error && <p className="rounded-md border border-[#C0392B]/30 bg-[#C0392B]/5 px-3 py-2 text-sm text-[#C0392B]">{error}</p>}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3">
              <Button type="button" variant="ghost" size="sm" disabled={ocupado} onClick={() => { setPropuesta(null); setFilas([]); setError(null); }}><ArrowLeft className="mr-1.5 h-4 w-4" />Volver a los insumos</Button>
              <div className="flex items-center gap-2">
                <BajarGuia estudioId={estudioId} misiones={misionesElegidas} disabled={ocupado || elegidasN === 0} size="sm" />
                <Button type="button" size="sm" className="bg-[#0F3D4D] hover:bg-[#0A303D]" disabled={ocupado || elegidasN === 0} onClick={crear}>
                  {creando ? 'Creando…' : `Crear ${elegidasN} como borrador`}
                </Button>
              </div>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
