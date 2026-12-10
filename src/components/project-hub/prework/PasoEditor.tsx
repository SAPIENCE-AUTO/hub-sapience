import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PASOS, type Paso } from '@/lib/prework/tipos';
import { ICONO_PASO } from './iconos';

/** Un paso dentro del editor de la misión: la pregunta, la ayuda, si es obligatorio y lo que configura su tipo. */
export function PasoEditor({
  paso, indice, total, onCambiar, onMover, onQuitar,
}: {
  paso: Paso;
  indice: number;
  total: number;
  onCambiar: (p: Paso) => void;
  onMover: (direccion: -1 | 1) => void;
  onQuitar: () => void;
}) {
  const Icono = ICONO_PASO[paso.tipo];
  const numero = (v: string, min: number, max: number, porDefecto: number) => {
    const n = Number(v);
    if (!Number.isFinite(n) || v === '') return porDefecto;
    return Math.min(max, Math.max(min, Math.round(n)));
  };

  return (
    <div className="rounded-lg border bg-white">
      <div className="flex items-center gap-2 border-b bg-muted/40 px-3 py-2">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0F3D4D] text-[11px] font-bold text-white">{indice + 1}</span>
        <Icono className="h-4 w-4 text-[#0F3D4D]" />
        <span className="text-sm font-semibold">{PASOS[paso.tipo].nombre}</span>
        <span className="hidden text-xs text-muted-foreground sm:inline">· {PASOS[paso.tipo].pide}</span>
        <div className="ml-auto flex items-center gap-1">
          <Button type="button" variant="ghost" size="icon" className="h-7 w-7" disabled={indice === 0} onClick={() => onMover(-1)} title="Subir">
            <ArrowUp className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" variant="ghost" size="icon" className="h-7 w-7" disabled={indice === total - 1} onClick={() => onMover(1)} title="Bajar">
            <ArrowDown className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-[#D32222]" onClick={onQuitar} title="Quitar paso">
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <div className="space-y-3 p-3">
        <div className="space-y-1">
          <Label className="text-xs">Pregunta o instrucción</Label>
          <Input
            value={paso.titulo}
            placeholder={paso.tipo === 'foto' ? 'Ej. Fotos de tu refri abierto' : paso.tipo === 'voz' ? 'Ej. ¿Cómo eliges cuál llevarte?' : 'Lo que lee el participante'}
            onChange={(ev) => onCambiar({ ...paso, titulo: ev.target.value })}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <div className="space-y-1">
            <Label className="text-xs">Ayuda (opcional)</Label>
            <Input value={paso.ayuda ?? ''} placeholder="Una línea debajo de la pregunta" onChange={(ev) => onCambiar({ ...paso, ayuda: ev.target.value })} />
          </div>
          <label className="flex items-center gap-2 self-end pb-2 text-xs">
            <Switch checked={paso.obligatorio} onCheckedChange={(v) => onCambiar({ ...paso, obligatorio: v })} />
            Obligatorio
          </label>
        </div>

        {paso.tipo === 'foto' && (
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label className="text-xs">Cuántas fotos (1 a 10)</Label>
              <Input type="number" min={1} max={10} value={paso.config.max} onChange={(ev) => onCambiar({ ...paso, config: { ...paso.config, max: numero(ev.target.value, 1, 10, 1) } })} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Línea de texto</Label>
              <Select value={paso.config.texto} onValueChange={(v) => onCambiar({ ...paso, config: { ...paso.config, texto: v as 'no' | 'opcional' | 'obligatorio' } })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="no">No se pide</SelectItem>
                  <SelectItem value="opcional">Opcional</SelectItem>
                  <SelectItem value="obligatorio">Obligatoria</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {paso.config.texto !== 'no' && (
              <div className="space-y-1">
                <Label className="text-xs">Pista del texto</Label>
                <Input value={paso.config.pistaTexto ?? ''} placeholder="Ej. ¿Qué nunca falta?" onChange={(ev) => onCambiar({ ...paso, config: { ...paso.config, pistaTexto: ev.target.value } })} />
              </div>
            )}
          </div>
        )}

        {paso.tipo === 'voz' && (
          <div className="space-y-1 sm:w-56">
            <Label className="text-xs">Duración máxima (15 a 300 segundos)</Label>
            <Input type="number" min={15} max={300} value={paso.config.maxSegundos} onChange={(ev) => onCambiar({ ...paso, config: { maxSegundos: numero(ev.target.value, 15, 300, 90) } })} />
          </div>
        )}

        {paso.tipo === 'video' && (
          <div className="space-y-1 sm:w-56">
            <Label className="text-xs">Duración máxima (10 a 180 segundos)</Label>
            <Input type="number" min={10} max={180} value={paso.config.maxSegundos} onChange={(ev) => onCambiar({ ...paso, config: { maxSegundos: numero(ev.target.value, 10, 180, 60) } })} />
          </div>
        )}

        {paso.tipo === 'texto' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs">Largo</Label>
              <Select value={paso.config.largo} onValueChange={(v) => onCambiar({ ...paso, config: { ...paso.config, largo: v as 'corto' | 'largo' } })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="corto">Corto (una línea)</SelectItem>
                  <SelectItem value="largo">Largo (un párrafo)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Mínimo de palabras (0 = sin mínimo)</Label>
              <Input type="number" min={0} max={200} value={paso.config.minPalabras} onChange={(ev) => onCambiar({ ...paso, config: { ...paso.config, minPalabras: numero(ev.target.value, 0, 200, 0) } })} />
            </div>
          </div>
        )}

        {paso.tipo === 'escala' && (
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="space-y-1">
              <Label className="text-xs">Del 1 al</Label>
              <Select value={String(paso.config.max)} onValueChange={(v) => onCambiar({ ...paso, config: { ...paso.config, max: Number(v) as 5 | 7 | 10 } })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="5">5</SelectItem>
                  <SelectItem value="7">7</SelectItem>
                  <SelectItem value="10">10</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Etiqueta del 1</Label>
              <Input value={paso.config.etiquetaMin ?? ''} placeholder="Nada" onChange={(ev) => onCambiar({ ...paso, config: { ...paso.config, etiquetaMin: ev.target.value } })} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Etiqueta del {paso.config.max}</Label>
              <Input value={paso.config.etiquetaMax ?? ''} placeholder="Muchísimo" onChange={(ev) => onCambiar({ ...paso, config: { ...paso.config, etiquetaMax: ev.target.value } })} />
            </div>
            <label className="flex items-center gap-2 self-end pb-2 text-xs">
              <Switch checked={paso.config.porQue} onCheckedChange={(v) => onCambiar({ ...paso, config: { ...paso.config, porQue: v } })} />
              Pedir «¿por qué?»
            </label>
          </div>
        )}

        {(paso.tipo === 'opciones' || paso.tipo === 'ordenar') && (
          <div className="space-y-2">
            <Label className="text-xs">{paso.tipo === 'opciones' ? 'Opciones (al menos 2)' : 'Lo que va a ordenar (al menos 2)'}</Label>
            <div className="space-y-1.5">
              {paso.config.opciones.map((o, i) => (
                <div key={i} className="flex items-center gap-1.5">
                  <span className="w-5 text-right text-xs tabular-nums text-muted-foreground">{i + 1}.</span>
                  <Input
                    value={o}
                    className="h-8"
                    onChange={(ev) => {
                      const opciones = paso.config.opciones.map((x, k) => (k === i ? ev.target.value : x));
                      onCambiar(paso.tipo === 'opciones' ? { ...paso, config: { ...paso.config, opciones } } : { ...paso, config: { ...paso.config, opciones } });
                    }}
                  />
                  <Button
                    type="button" variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground"
                    disabled={paso.config.opciones.length <= 2}
                    onClick={() => {
                      const opciones = paso.config.opciones.filter((_, k) => k !== i);
                      onCambiar(paso.tipo === 'opciones' ? { ...paso, config: { ...paso.config, opciones } } : { ...paso, config: { ...paso.config, opciones } });
                    }}
                    title="Quitar opción"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </div>
            <Button
              type="button" variant="outline" size="sm" className="h-7 text-xs"
              disabled={paso.config.opciones.length >= (paso.tipo === 'opciones' ? 20 : 12)}
              onClick={() => {
                const opciones = [...paso.config.opciones, ''];
                onCambiar(paso.tipo === 'opciones' ? { ...paso, config: { ...paso.config, opciones } } : { ...paso, config: { ...paso.config, opciones } });
              }}
            >
              <Plus className="mr-1 h-3.5 w-3.5" />Agregar opción
            </Button>
            {paso.tipo === 'opciones' && (
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="flex items-center gap-2 text-xs">
                  <Switch checked={paso.config.varias} onCheckedChange={(v) => onCambiar({ ...paso, config: { ...paso.config, varias: v, max: v ? paso.config.max : undefined } })} />
                  Puede marcar varias
                </label>
                {paso.config.varias && (
                  <div className="space-y-1">
                    <Label className="text-xs">Hasta cuántas (vacío = sin tope)</Label>
                    <Input
                      type="number" min={1} max={20} className="h-8" value={paso.config.max ?? ''}
                      onChange={(ev) => onCambiar({ ...paso, config: { ...paso.config, max: ev.target.value === '' ? undefined : numero(ev.target.value, 1, 20, 1) } })}
                    />
                  </div>
                )}
                <label className="flex items-center gap-2 text-xs">
                  <Switch checked={paso.config.otro} onCheckedChange={(v) => onCambiar({ ...paso, config: { ...paso.config, otro: v } })} />
                  Con «Otro» para escribir
                </label>
              </div>
            )}
            {paso.tipo === 'ordenar' && (
              <div className="space-y-1 sm:w-64">
                <Label className="text-xs">Solo ordena sus primeras N (vacío = todas)</Label>
                <Input
                  type="number" min={1} max={12} className="h-8" value={paso.config.cuantas ?? ''}
                  onChange={(ev) => onCambiar({ ...paso, config: { ...paso.config, cuantas: ev.target.value === '' ? undefined : numero(ev.target.value, 1, 12, 1) } })}
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
