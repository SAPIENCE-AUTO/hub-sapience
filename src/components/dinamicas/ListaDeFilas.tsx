import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { LIMITES } from '@/lib/dinamicas/tipos';
import { agregarSugerido, claveDe, conTexto, filaNueva, limpio, moverFila, ponerFila, quitarFila, repetidasDe, type Fila, type Sugerido } from '@/lib/dinamicas/editor';
import { letraDe } from './Campos';

/**
 * Una lista que se arma renglón por renglón (opciones, muestras o atributos): cada elemento tiene su propia casilla, un botón para quitarlo y flechas para subirlo o
 * bajarlo; «Agregar» pone otro renglón. Nada de escribir «uno por línea» ni separar con símbolos. Con `conExtremos` (los atributos), cada renglón trae además dos
 * casillas aparte con el texto de cada punta de la escala. Con `sugeridos`, unos botones agregan atributos comunes ya con sus extremos puestos.
 *
 * Teclado: Enter pasa a la casilla siguiente (y al terminar el renglón, abre otro); Retroceso en un renglón vacío lo quita.
 */
export function ListaDeFilas({ titulo, ayuda, filas, onCambio, bloqueada = false, maximo, singular, plural, ejemplo, conLetra = false, conExtremos = false, sugeridos }: {
  titulo: string; ayuda?: string; filas: Fila[]; onCambio: (filas: Fila[]) => void; bloqueada?: boolean; maximo: number;
  /** «muestra» y «muestras»: para los botones y los lectores de pantalla. */
  singular: string; plural: string;
  /** Lo que se ve de ejemplo (gris) en el renglón i mientras está vacío. */
  ejemplo: (i: number) => string;
  /** Cada renglón lleva su letra (A, B, C…): así se llama la muestra en los resultados. */
  conLetra?: boolean; conExtremos?: boolean; sugeridos?: readonly Sugerido[];
}) {
  const refs = useRef<Record<string, HTMLElement | null>>({});
  const [foco, setFoco] = useState<string | null>(null);
  // El foco se pasa después de que el renglón nuevo ya está en pantalla.
  useEffect(() => {
    if (!foco) return;
    refs.current[foco]?.focus();
    setFoco(null);
  }, [foco, filas]);

  const repetidas = repetidasDe(filas);
  const llenos = conTexto(filas).length;
  const hueco = filas.find((f) => !limpio(f.label) && !limpio(f.izq) && !limpio(f.der));
  const lleno = filas.length >= maximo;
  const idTitulo = useId();
  const quitar = (i: number) => {
    onCambio(quitarFila(filas, i));
    const vecino = filas[i - 1] ?? filas[i + 1];
    if (vecino) setFoco(`${vecino.clave}:n`);
  };
  const mover = (i: number, paso: -1 | 1) => {
    const j = i + paso;
    onCambio(moverFila(filas, i, paso));
    // El botón que se apretó cambió de lugar: el foco lo sigue (y si ya no puede seguir en esa dirección, pasa al otro botón).
    const clave = filas[i].clave;
    setFoco(`${clave}:${paso === -1 ? (j === 0 ? 'b' : 's') : (j === filas.length - 1 ? 's' : 'b')}`);
  };
  const agregarUno = () => {
    if (hueco) return setFoco(`${hueco.clave}:n`);
    if (lleno) return;
    const nueva = filaNueva();
    onCambio([...filas, nueva]);
    setFoco(`${nueva.clave}:n`);
  };
  const teclado = (ev: React.KeyboardEvent<HTMLInputElement>, i: number, campo: 'n' | 'i' | 'd') => {
    const f = filas[i];
    if (ev.key === 'Enter') {
      ev.preventDefault();
      if (ev.nativeEvent.isComposing) return;
      if (conExtremos && campo === 'n') return setFoco(`${f.clave}:i`);
      if (conExtremos && campo === 'i') return setFoco(`${f.clave}:d`);
      if (!limpio(f.label)) return;
      if (i + 1 < filas.length) return setFoco(`${filas[i + 1].clave}:n`);
      if (lleno) return;
      const nueva = filaNueva();
      onCambio([...filas, nueva]);
      setFoco(`${nueva.clave}:n`);
    } else if (ev.key === 'Backspace' && campo === 'n' && filas.length > 1 && !f.label && !limpio(f.izq) && !limpio(f.der)) {
      ev.preventDefault();
      quitar(i);
    }
  };
  const guardarRef = (clave: string) => (el: HTMLElement | null) => { refs.current[clave] = el; };

  const visibles = sugeridos && !bloqueada ? sugeridos.filter((s) => !filas.some((f) => claveDe(f.label) === claveDe(s.label))) : [];
  const alSugerido = (s: Sugerido) => {
    const r = agregarSugerido(filas, s, maximo);
    if (r.filas !== filas) onCambio(r.filas);
  };

  return (
    <section className="space-y-2.5" aria-labelledby={idTitulo}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 id={idTitulo} className="text-sm font-semibold">{titulo}</h3>
        <span className="shrink-0 text-[12px] tabular-nums text-muted-foreground">{llenos} de {maximo}</span>
      </div>
      {ayuda && <p className="-mt-1.5 text-[12px] leading-snug text-muted-foreground">{ayuda}</p>}

      {filas.length === 0 && <p className="rounded-lg border border-dashed p-3 text-center text-[13px] text-muted-foreground">Todavía no hay {plural}.</p>}

      <ul className="space-y-2">
        {filas.map((f, i) => {
          const repetida = !!limpio(f.label) && repetidas.has(claveDe(f.label));
          return (
            <li key={f.clave} className={conExtremos ? 'space-y-2 rounded-lg border bg-muted/30 p-2.5' : 'space-y-1'}>
              <div className="flex items-center gap-1.5">
                {conLetra && <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0F3D4D] text-[13px] font-bold text-white">{letraDe(i)}</span>}
                <Input
                  ref={guardarRef(`${f.clave}:n`)} value={f.label} maxLength={LIMITES.texto} disabled={bloqueada}
                  onChange={(ev) => onCambio(ponerFila(filas, i, { label: ev.target.value }))}
                  onKeyDown={(ev) => teclado(ev, i, 'n')}
                  placeholder={ejemplo(i)} aria-label={`${singular[0].toUpperCase()}${singular.slice(1)} ${i + 1}`} aria-invalid={repetida || undefined}
                  className="min-w-0 flex-1"
                />
                {!bloqueada && (
                  <div className="flex shrink-0 items-center">
                    {filas.length > 1 && (
                      <>
                        <Button ref={guardarRef(`${f.clave}:s`)} type="button" variant="ghost" size="icon" className="h-8 w-8" disabled={i === 0} onClick={() => mover(i, -1)} aria-label={`Subir ${singular} ${i + 1}`} title="Subir"><ChevronUp className="h-4 w-4" /></Button>
                        <Button ref={guardarRef(`${f.clave}:b`)} type="button" variant="ghost" size="icon" className="h-8 w-8" disabled={i === filas.length - 1} onClick={() => mover(i, 1)} aria-label={`Bajar ${singular} ${i + 1}`} title="Bajar"><ChevronDown className="h-4 w-4" /></Button>
                      </>
                    )}
                    <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={() => quitar(i)} aria-label={`Quitar ${singular} ${i + 1}`} title="Quitar"><X className="h-4 w-4" /></Button>
                  </div>
                )}
              </div>
              {repetida && <p className={`text-[12px] font-medium text-destructive ${conLetra ? 'pl-[34px]' : ''}`}>Ya está en la lista: quita una.</p>}
              {conExtremos && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="block text-[12px] font-medium text-muted-foreground">
                    Extremo izquierdo
                    <Input
                      ref={guardarRef(`${f.clave}:i`)} value={f.izq} maxLength={LIMITES.extremo} disabled={bloqueada} className="mt-1 h-8 text-[13px] font-normal text-foreground"
                      onChange={(ev) => onCambio(ponerFila(filas, i, { izq: ev.target.value }))} onKeyDown={(ev) => teclado(ev, i, 'i')} placeholder="Lo más bajo. Ej. Nada dulce"
                    />
                  </label>
                  <label className="block text-[12px] font-medium text-muted-foreground">
                    Extremo derecho
                    <Input
                      ref={guardarRef(`${f.clave}:d`)} value={f.der} maxLength={LIMITES.extremo} disabled={bloqueada} className="mt-1 h-8 text-[13px] font-normal text-foreground"
                      onChange={(ev) => onCambio(ponerFila(filas, i, { der: ev.target.value }))} onKeyDown={(ev) => teclado(ev, i, 'd')} placeholder="Lo más alto. Ej. Muy dulce"
                    />
                  </label>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {!bloqueada && (
        <Button type="button" variant="outline" size="sm" className="gap-1.5 border-dashed" onClick={agregarUno} disabled={lleno && !hueco}>
          <Plus className="h-4 w-4" /> Agregar {singular}
        </Button>
      )}
      {!bloqueada && lleno && !hueco && <p className="text-[12px] text-muted-foreground">Llegaste al máximo: {maximo} {plural}.</p>}

      {visibles.length > 0 && (!lleno || !!hueco) && (
        <div className="space-y-1.5">
          <p className="text-[12px] text-muted-foreground">O toca uno de uso común; se agrega con sus extremos ya puestos:</p>
          <div className="flex flex-wrap gap-1.5">
            {visibles.map((s) => (
              <button key={s.label} type="button" onClick={() => alSugerido(s)} className="inline-flex items-center gap-1 rounded-full border bg-background px-2.5 py-1 text-[12px] font-medium transition-colors hover:bg-muted">
                <Plus className="h-3 w-3" aria-hidden /> {s.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
