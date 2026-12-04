import { Children, type CSSProperties, type ElementType, type ReactNode } from 'react';
import { AlertTriangle, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { GOLD, GRIS, TEAL, TEAL_2 } from '@/lib/toolColors';
import { normalizarNombre, type EstadoDeal, type EstadoReparto, type Rubro } from '@/lib/pagosManagement/reparto';
import { COLOR_ESTADO_DEAL, COLOR_ESTADO_REPARTO, ETIQUETA_ESTADO, ETIQUETA_ESTADO_DEAL } from './formato';

// El look de Pagos de management (Sergio, 2026-11-28: «todo está muy flat y no puedo ver bien qué es qué porque todo está igual»). Piezas para dar color y jerarquía:
// un banner teal en el encabezado, secciones con título de color, avatares con iniciales, píldoras de estado y barras. Los colores salen del moodboard del Hub
// (lib/toolColors) y el color sigue siendo lenguaje: gris nada repartido, azul falta, verde completo, naranja se pasó. Los demás colores (rubros, avatares) solo
// ayudan a distinguir una cosa de otra y nunca van solos: siempre llevan su texto.

/** El fondo de los banners: el teal del Hub en degradado. */
export const FONDO_BANNER = `linear-gradient(135deg, ${TEAL} 0%, ${TEAL_2} 100%)`;

/** El mismo color a poca opacidad (`alfa` de 0 a 1), para fondos suaves. */
export const tinte = (hex: string, alfa = 0.08): string => `${hex}${Math.round(alfa * 255).toString(16).padStart(2, '0')}`;

/** El mismo color más oscuro, para texto sobre su propio tinte: se lee bien aunque el color sea claro. */
export const oscuro = (hex: string): string => `color-mix(in srgb, ${hex} 68%, #000)`;

/** El mismo color más claro, para puntos y detalles sobre el teal oscuro del banner: se ve aunque el color original sea oscuro. */
export const claro = (hex: string): string => `color-mix(in srgb, ${hex} 55%, #fff)`;

/** El encabezado de las tablas: teal muy suave sobre el blanco de la tarjeta (opaco, para que no se transparente al pegarse arriba al bajar). */
export const ENCABEZADO_TABLA: CSSProperties = { backgroundImage: `linear-gradient(${tinte(TEAL, 0.08)}, ${tinte(TEAL, 0.08)})`, backgroundColor: 'hsl(var(--card))' };
export const CLASE_TH = 'sticky top-0 z-10 border-b px-4 py-2.5 text-[11px] font-bold uppercase tracking-wide text-foreground/70';

/** Un color por rubro para distinguirlos de un vistazo; el nombre siempre va al lado. */
export const COLOR_RUBRO: Record<Rubro, string> = {
  Management: TEAL,
  'Reclutamiento e incentivos': '#6D5BD0',
  Moderación: '#C2477A',
  'Logística y operación': '#0E8E9B',
  'Back office': '#7A6A58',
};

const PALETA_PERSONAS = ['#0F3D4D', '#6D5BD0', '#C2477A', '#0E7C86', '#8A5A2B', '#3E5C9A'];

/** Iniciales de una persona («Rosa Elena Vargas» → «RE»); «?» si todavía no hay nombre. */
export const inicialesDe = (nombre: string): string => {
  const partes = nombre.trim().split(/\s+/).filter(Boolean);
  return partes.length ? partes.slice(0, 2).map((p) => p[0].toUpperCase()).join('') : '?';
};

/** El color del avatar de una persona: siempre el mismo para el mismo nombre (sin importar acentos ni mayúsculas). */
export const colorDePersona = (nombre: string): string => {
  const limpio = normalizarNombre(nombre);
  if (!limpio) return GRIS;
  let h = 0;
  for (const c of limpio) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETA_PERSONAS[h % PALETA_PERSONAS.length];
};

/** Círculo con las iniciales de una persona. Una persona externa lleva el borde punteado y el fondo claro. */
export function Avatar({ nombre, externo = false, tam = 'md', className }: { nombre: string; externo?: boolean; tam?: 'sm' | 'md' | 'lg'; className?: string }) {
  const color = colorDePersona(nombre);
  const medidas = { sm: 'h-6 w-6 text-[10px]', md: 'h-8 w-8 text-xs', lg: 'h-10 w-10 text-sm' }[tam];
  return (
    <span
      aria-hidden
      title={externo ? 'Persona externa' : undefined}
      className={cn('inline-flex shrink-0 items-center justify-center rounded-full font-bold', medidas, className)}
      style={externo ? { backgroundColor: tinte(color, 0.12), color: oscuro(color), border: `1.5px dashed ${color}` } : { backgroundColor: color, color: '#fff' }}
    >
      {inicialesDe(nombre)}
    </span>
  );
}

export const PuntoColor = ({ color, className }: { color: string; className?: string }) => (
  <span aria-hidden className={cn('h-1.5 w-1.5 shrink-0 rounded-full', className)} style={{ backgroundColor: color }} />
);

/** Una etiqueta redonda con el color suave de lo que dice. */
export function Pildora({ color, children, className, title }: { color: string; children: ReactNode; className?: string; title?: string }) {
  return (
    <span title={title} className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold leading-4', className)} style={{ backgroundColor: tinte(color, 0.14), color: oscuro(color) }}>
      {children}
    </span>
  );
}

export function PildoraEstadoReparto({ estado }: { estado: EstadoReparto }) {
  const color = COLOR_ESTADO_REPARTO[estado];
  return <Pildora color={color}><PuntoColor color={color} />{ETIQUETA_ESTADO[estado]}</Pildora>;
}

export function PildoraEstadoDeal({ estado }: { estado: EstadoDeal }) {
  const color = COLOR_ESTADO_DEAL[estado];
  return <Pildora color={color}><PuntoColor color={color} />{ETIQUETA_ESTADO_DEAL[estado]}</Pildora>;
}

/** El punto de color de un rubro. */
export const PuntoRubro = ({ rubro, className }: { rubro: Rubro; className?: string }) => (
  <span aria-hidden className={cn('h-2.5 w-2.5 shrink-0 rounded-full', className)} style={{ backgroundColor: COLOR_RUBRO[rubro] }} />
);

/** Barra de avance: el color a poca opacidad de fondo y lleno hasta `pct` (de 0 a 100; lo que pase de 100 no se dibuja). */
export function BarraProgreso({ pct, color, alto = 'h-2', className }: { pct: number; color: string; alto?: string; className?: string }) {
  return (
    <div className={cn('w-full overflow-hidden rounded-full', alto, className)} style={{ backgroundColor: tinte(color, 0.18) }}>
      <div className="h-full rounded-full motion-safe:transition-[width] motion-safe:duration-300" style={{ width: `${Math.max(0, Math.min(Number.isFinite(pct) ? pct : 0, 100))}%`, backgroundColor: color }} />
    </div>
  );
}

/**
 * Un bloque del diálogo con su título: una tira de color con el ícono, el nombre y una línea que explica qué va ahí, y debajo el contenido. Así se ve de un
 * vistazo qué es cada cosa. Si no hay contenido, solo se ve la tira (con lo que lleve a la derecha).
 */
export function Seccion({ icono: Icono, color, colorIcono = '#fff', titulo, descripcion, derecha, children, className }: {
  icono: ElementType<{ className?: string }>;
  color: string;
  colorIcono?: string;
  titulo: string;
  descripcion?: string;
  derecha?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const hayCuerpo = Children.toArray(children).length > 0;
  return (
    <section className={cn('overflow-hidden rounded-xl border bg-card shadow-sm', className)}>
      <header className={cn('flex flex-wrap items-center gap-3 px-4 py-2.5', hayCuerpo && 'border-b')} style={{ backgroundColor: tinte(color, 0.1) }}>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg shadow-sm" style={{ backgroundColor: color, color: colorIcono }}><Icono className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-bold leading-tight">{titulo}</h3>
          {descripcion && <p className="text-xs leading-snug text-muted-foreground">{descripcion}</p>}
        </div>
        {derecha}
      </header>
      {hayCuerpo && <div className="space-y-3 p-4">{children}</div>}
    </section>
  );
}

/** Una cifra del banner (sobre el teal): etiqueta chica, valor grande y, si hace falta, una línea de apoyo. `color` pone un punto de estado junto a la etiqueta. */
export function TileBanner({ etiqueta, valor, sub, color, className, claseValor }: { etiqueta: string; valor: string; sub?: string; color?: string; className?: string; claseValor?: string }) {
  return (
    <div className={cn('rounded-xl bg-white/10 px-3 py-2 ring-1 ring-white/15', className)}>
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-white/70">
        {color && <PuntoColor color={claro(color)} className="h-2 w-2 ring-2 ring-white/25" />}
        {etiqueta}
      </p>
      <p className={cn('mt-0.5 text-lg font-bold leading-tight tabular-nums', claseValor)}>{valor}</p>
      {sub && <p className="text-[11px] tabular-nums text-white/70">{sub}</p>}
    </div>
  );
}

export interface OpcionBanner<V extends string> {
  valor: V;
  etiqueta: string;
  icono?: ElementType<{ className?: string }>;
  /** Cuántos elementos hay en esa opción (se ve en una pastilla al lado del nombre). */
  cuenta?: number;
}

/**
 * Selector chico sobre el banner (cristal oscuro; la opción activa va en blanco). Funciona igual que `Segmentado`: un grupo de botones, el activo con `aria-pressed`.
 * `valor` null = ninguno está activo (porque manda otro control, el de `extra`). `extra` es un control más que va al final dentro del mismo cristal (ver `SelectBanner`).
 */
export function SegmentadoBanner<V extends string>({ opciones, valor, onCambio, etiqueta, extra }: { opciones: ReadonlyArray<OpcionBanner<V>>; valor: V | null; onCambio: (v: V) => void; etiqueta: string; extra?: ReactNode }) {
  return (
    <div role="group" aria-label={etiqueta} className="inline-flex max-w-full flex-wrap items-center gap-0.5 rounded-[10px] bg-black/20 p-[3px] ring-1 ring-white/10">
      {opciones.map((o) => (
        <button
          key={o.valor}
          type="button"
          aria-pressed={valor === o.valor}
          onClick={() => onCambio(o.valor)}
          className={cn(
            'whitespace-nowrap rounded-[7px] px-2.5 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 sm:px-3',
            valor === o.valor ? 'bg-white text-[#0F3D4D] shadow-sm' : 'text-white/75 hover:bg-white/10 hover:text-white',
          )}
        >
          {o.etiqueta}
        </button>
      ))}
      {extra}
    </div>
  );
}

/**
 * Una lista desplegable con el aspecto de un botón de `SegmentadoBanner` (va en su ranura `extra`): en blanco cuando hay algo elegido, y la primera opción (`placeholder`,
 * valor vacío) la quita. Es un `<select>` de los del navegador, así que se maneja igual con teclado y en el celular.
 */
export function SelectBanner({ etiqueta, valor, onCambio, placeholder, opciones }: {
  etiqueta: string; valor: string; onCambio: (v: string) => void; placeholder: string; opciones: ReadonlyArray<{ valor: string; etiqueta: string }>;
}) {
  const puesto = valor !== '';
  return (
    <span className="relative inline-flex items-center">
      <select
        aria-label={etiqueta}
        value={valor}
        onChange={(e) => onCambio(e.target.value)}
        className={cn(
          'h-[30px] cursor-pointer appearance-none rounded-[7px] border-0 py-0 pl-2.5 pr-6 text-xs font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-white/70 sm:pl-3',
          puesto ? 'bg-white text-[#0F3D4D] shadow-sm' : 'bg-transparent text-white/75 hover:bg-white/10 hover:text-white',
        )}
      >
        <option value="" className="bg-white text-black">{placeholder}</option>
        {opciones.map((o) => <option key={o.valor} value={o.valor} className="bg-white text-black">{o.etiqueta}</option>)}
      </select>
      <ChevronDown aria-hidden className={cn('pointer-events-none absolute right-1.5 h-3.5 w-3.5', puesto ? 'text-[#0F3D4D]' : 'text-white/75')} />
    </span>
  );
}

/** Las pestañas del banner: texto blanco con un subrayado dorado en la activa, su ícono y cuántos hay. Mismo funcionamiento que `Segmentado` (grupo de botones con `aria-pressed`). */
export function PestanasBanner<V extends string>({ opciones, valor, onCambio, etiqueta }: { opciones: ReadonlyArray<OpcionBanner<V>>; valor: V; onCambio: (v: V) => void; etiqueta: string }) {
  return (
    <div role="group" aria-label={etiqueta} className="flex flex-wrap items-end gap-1">
      {opciones.map((o) => {
        const activa = valor === o.valor;
        const Icono = o.icono;
        return (
          <button
            key={o.valor}
            type="button"
            aria-pressed={activa}
            onClick={() => onCambio(o.valor)}
            className={cn(
              '-mb-px inline-flex items-center gap-1.5 whitespace-nowrap border-b-[3px] px-2 pb-2.5 pt-2.5 text-[13px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 sm:gap-2 sm:px-3.5 sm:text-sm',
              activa ? 'text-white' : 'border-transparent text-white/65 hover:text-white',
            )}
            style={activa ? { borderBottomColor: GOLD } : undefined}
          >
            {Icono && <Icono className="hidden h-4 w-4 sm:block" />}
            {o.etiqueta}
            {o.cuenta !== undefined && <span className={cn('rounded-full px-1.5 py-px text-[11px] font-bold tabular-nums sm:px-2', activa ? 'bg-white/20' : 'bg-white/10')}>{o.cuenta}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Un aviso naranja sobre el banner (por ejemplo «2 proyectos se pasan de 100 %»): lleva ícono y texto, nunca solo color. */
export function AvisoBanner({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="inline-flex items-center gap-2 rounded-xl bg-[#DC7A09]/25 px-3 py-1.5 text-xs font-bold leading-snug text-[#FFE0B5] ring-1 ring-[#FFB454]/40">
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />{children}
    </p>
  );
}
