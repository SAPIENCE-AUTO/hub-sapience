import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { uploadFile } from 'zite-file-upload-sdk';
import { Archive, ImagePlus, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { minutosDePasos, type TipoPaso } from '@/lib/prework/tipos';
import {
  agregarPaso, armarMision, moverPaso, quitarPaso, reemplazarPaso, TIPOS_DEL_MENU,
  type EditorEstado, type EstadoMision, type EstimuloEditor, type MisionParaGuardar,
} from '@/lib/prework/panel';
import { PasoEditor } from './PasoEditor';
import { ICONO_PASO } from './iconos';

/**
 * El editor de una misión (nueva o existente): título, instrucción, estímulo, los pasos del catálogo y cuándo se abre.
 * Valida con las mismas reglas del servidor (armarMision) y manda la misión completa; el padre decide crear o actualizar.
 */
export function EditorMision({
  inicial, open, onClose, onGuardar, onArchivar,
}: {
  inicial: EditorEstado | null;
  open: boolean;
  onClose: () => void;
  onGuardar: (mision: MisionParaGuardar, id?: string) => Promise<void>;
  onArchivar?: (id: string) => Promise<void>;
}) {
  const [e, setE] = useState<EditorEstado | null>(inicial);
  const [guardando, setGuardando] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const [vistaPrevia, setVistaPrevia] = useState<string | null>(null);
  const archivoRef = useRef<HTMLInputElement>(null);

  // Al abrir una misión guardada, la imagen del estímulo se ve con la liga firmada que manda el servidor; al subir otra, con el archivo local.
  useEffect(() => { setE(inicial); setVistaPrevia(inicial?.estimuloUrl ?? null); }, [inicial]);

  if (!e) return null;
  const cambiar = (c: Partial<EditorEstado>) => setE((prev) => (prev ? { ...prev, ...c } : prev));
  const cambiarEstimulo = (estimulo: EstimuloEditor) => cambiar({ estimulo });

  const guardar = async (estado: EstadoMision) => {
    const r = armarMision(e, estado);
    if (!r.ok) { toast.error(r.error); return; }
    setGuardando(true);
    try {
      await onGuardar(r.mision, e.id);
    } finally {
      setGuardando(false);
    }
  };

  const subirImagen = async (archivo: File | undefined) => {
    if (!archivo) return;
    if (!archivo.type.startsWith('image/')) { toast.error('El estímulo tiene que ser una imagen'); return; }
    setSubiendo(true);
    try {
      const r = await uploadFile({ data: archivo, filename: archivo.name, folder: 'prework-estimulos' });
      const pie = e.estimulo.tipo === 'imagen' ? e.estimulo.pie : '';
      cambiarEstimulo({ tipo: 'imagen', ruta: r.fileUrl, pie });
      setVistaPrevia(URL.createObjectURL(archivo));
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo subir la imagen');
    } finally {
      setSubiendo(false);
    }
  };

  const cambiarTipoEstimulo = (tipo: EstimuloEditor['tipo']) => {
    if (tipo === 'ninguno') cambiarEstimulo({ tipo: 'ninguno' });
    else if (tipo === 'texto') cambiarEstimulo({ tipo: 'texto', texto: e.estimulo.tipo === 'texto' ? e.estimulo.texto : '' });
    else if (tipo === 'imagen') cambiarEstimulo({ tipo: 'imagen', ruta: e.estimulo.tipo === 'imagen' ? e.estimulo.ruta : '', pie: 'pie' in e.estimulo ? e.estimulo.pie : '' });
    else cambiarEstimulo({ tipo: 'enlace', url: e.estimulo.tipo === 'enlace' ? e.estimulo.url : '', pie: 'pie' in e.estimulo ? e.estimulo.pie : '' });
  };

  const esNueva = !e.id;
  const minutos = e.pasos.length ? minutosDePasos(e.pasos) : 0;

  return (
    <Sheet open={open} onOpenChange={(v) => { if (!v && !guardando) onClose(); }}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <SheetHeader className="border-b px-5 py-4 text-left">
          <SheetTitle>{esNueva ? 'Nueva misión' : 'Editar misión'}</SheetTitle>
          <SheetDescription>
            Lo que el participante hace de una sentada: de 1 a 8 pasos. {minutos > 0 && `Le tomará unos ${minutos} min.`}
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          <div className="space-y-1">
            <Label>Título</Label>
            <Input value={e.titulo} placeholder="Ej. Tu refri por dentro" onChange={(ev) => cambiar({ titulo: ev.target.value })} />
          </div>
          <div className="space-y-1">
            <Label>Instrucción</Label>
            <Textarea
              value={e.instruccion} rows={3}
              placeholder="Lo que lee arriba de los pasos. Ej. Abre tu refri tal como está ahorita, sin acomodar nada…"
              onChange={(ev) => cambiar({ instruccion: ev.target.value })}
            />
          </div>

          <div className="space-y-2 rounded-lg border bg-muted/20 p-3">
            <div className="flex flex-wrap items-center gap-3">
              <Label className="text-xs font-semibold">Estímulo (lo ve antes de contestar)</Label>
              <Select value={e.estimulo.tipo} onValueChange={(v) => cambiarTipoEstimulo(v as EstimuloEditor['tipo'])}>
                <SelectTrigger className="h-8 w-44"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ninguno">Ninguno</SelectItem>
                  <SelectItem value="texto">Un texto</SelectItem>
                  <SelectItem value="imagen">Una imagen</SelectItem>
                  <SelectItem value="enlace">Una liga</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {e.estimulo.tipo === 'texto' && (
              <Textarea value={e.estimulo.texto} rows={3} placeholder="El concepto, el empaque o el anuncio, en palabras" onChange={(ev) => cambiarEstimulo({ tipo: 'texto', texto: ev.target.value })} />
            )}
            {e.estimulo.tipo === 'imagen' && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-3">
                  <input ref={archivoRef} type="file" accept="image/*" className="hidden" onChange={(ev) => subirImagen(ev.target.files?.[0])} />
                  <Button type="button" variant="outline" size="sm" disabled={subiendo} onClick={() => archivoRef.current?.click()}>
                    <ImagePlus className="mr-1.5 h-4 w-4" />{subiendo ? 'Subiendo…' : e.estimulo.ruta ? 'Cambiar imagen' : 'Subir imagen'}
                  </Button>
                  {e.estimulo.ruta && !vistaPrevia && <span className="text-xs text-muted-foreground">Imagen guardada</span>}
                </div>
                {vistaPrevia && <img src={vistaPrevia} alt="" className="max-h-40 rounded-md border object-contain" />}
                <Input value={e.estimulo.pie} placeholder="Pie de la imagen (opcional)" onChange={(ev) => cambiarEstimulo({ tipo: 'imagen', ruta: e.estimulo.tipo === 'imagen' ? e.estimulo.ruta : '', pie: ev.target.value })} />
              </div>
            )}
            {e.estimulo.tipo === 'enlace' && (
              <div className="space-y-2">
                <Input value={e.estimulo.url} placeholder="https://…" onChange={(ev) => cambiarEstimulo({ tipo: 'enlace', url: ev.target.value, pie: e.estimulo.tipo === 'enlace' ? e.estimulo.pie : '' })} />
                <Input value={e.estimulo.pie} placeholder="Qué va a ver ahí (opcional)" onChange={(ev) => cambiarEstimulo({ tipo: 'enlace', url: e.estimulo.tipo === 'enlace' ? e.estimulo.url : '', pie: ev.target.value })} />
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-sm font-semibold">Pasos ({e.pasos.length} de 8)</Label>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" size="sm" variant="outline" disabled={e.pasos.length >= 8}>
                    <Plus className="mr-1.5 h-4 w-4" />Agregar paso
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-72">
                  {TIPOS_DEL_MENU.map((t) => {
                    const Icono = ICONO_PASO[t.tipo as TipoPaso];
                    return (
                      <DropdownMenuItem key={t.tipo} onClick={() => cambiar({ pasos: agregarPaso(e.pasos, t.tipo) })} className="items-start gap-2 py-2">
                        <Icono className="mt-0.5 h-4 w-4 text-[#0F3D4D]" />
                        <div>
                          <p className="text-sm font-medium">{t.nombre}</p>
                          <p className="text-xs text-muted-foreground">{t.pide}</p>
                        </div>
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            {e.entregas > 0 && (
              <p className="rounded-md bg-[#DC7A09]/10 px-3 py-2 text-xs text-[#DC7A09]">
                Esta misión ya tiene {e.entregas} entrega{e.entregas === 1 ? '' : 's'}. Si cambias o quitas pasos, lo que ya contestaron se leerá con los pasos nuevos.
              </p>
            )}
            {e.pasos.length === 0 && <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">Agrega el primer paso.</p>}
            <div className="space-y-3">
              {e.pasos.map((p, i) => (
                <PasoEditor
                  key={p.id}
                  paso={p}
                  indice={i}
                  total={e.pasos.length}
                  onCambiar={(nuevo) => cambiar({ pasos: reemplazarPaso(e.pasos, i, nuevo) })}
                  onMover={(d) => cambiar({ pasos: moverPaso(e.pasos, i, d) })}
                  onQuitar={() => cambiar({ pasos: quitarPaso(e.pasos, i) })}
                />
              ))}
            </div>
          </div>

          <div className="space-y-3 rounded-lg border p-3">
            <Label className="text-sm font-semibold">Cuándo se abre</Label>
            <div className="grid gap-3 sm:grid-cols-2">
              <Select value={e.modoProgramacion} onValueChange={(v) => cambiar({ modoProgramacion: v as EditorEstado['modoProgramacion'] })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="relativo_inicio">Día N desde que la persona entra</SelectItem>
                  <SelectItem value="fecha_fija">Fecha fija, la misma para todos</SelectItem>
                </SelectContent>
              </Select>
              {e.modoProgramacion === 'relativo_inicio' ? (
                <div className="flex items-center gap-2">
                  <span className="text-sm">Día</span>
                  <Input type="number" min={1} max={60} className="w-24" value={e.diaRelativo} onChange={(ev) => cambiar({ diaRelativo: Math.max(1, Math.min(60, Math.round(Number(ev.target.value) || 1))) })} />
                </div>
              ) : (
                <Input type="date" value={e.fechaLanzamiento} onChange={(ev) => cambiar({ fechaLanzamiento: ev.target.value })} />
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {e.modoProgramacion === 'relativo_inicio'
                ? 'El Día 1 de cada persona es el día en que entra por primera vez; nadie lo fija a mano.'
                : 'Se abre ese día (hora de México) para todos los que ya entraron.'}
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={e.permiteVarias} onCheckedChange={(v) => cambiar({ permiteVarias: v })} />
                Diario: puede entregar varias veces
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={e.visibilidad === 'social'} onCheckedChange={(v) => cambiar({ visibilidad: v ? 'social' : 'privada' })} />
                Los demás participantes ven las entregas
              </label>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t px-5 py-3">
          {!esNueva && e.estado !== 'archivada' && onArchivar && (
            <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" disabled={guardando} onClick={() => onArchivar(e.id!)}>
              <Archive className="mr-1.5 h-4 w-4" />Archivar
            </Button>
          )}
          <div className="ml-auto flex items-center gap-2">
            {e.estado === 'publicada' ? (
              <Button type="button" disabled={guardando} onClick={() => guardar('publicada')}>{guardando ? 'Guardando…' : 'Guardar cambios'}</Button>
            ) : (
              <>
                <Button type="button" variant="outline" disabled={guardando} onClick={() => guardar('borrador')}>{guardando ? 'Guardando…' : 'Guardar como borrador'}</Button>
                <Button type="button" disabled={guardando} className="bg-[#0F3D4D] hover:bg-[#0A303D]" onClick={() => guardar('publicada')}>{guardando ? 'Guardando…' : 'Guardar y publicar'}</Button>
              </>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
