import { Check, ChevronRight } from 'lucide-react';
import { NEUTRAL } from '@/lib/toolColors';
import { COLOR_SITUACION } from '@/components/project-hub/prework/colores';
import {
  LEYENDA_PUNTOS, TEXTO_PASTILLA, TEXTO_PUNTO, ayudaDePastilla, clavePastilla, clavePunto, cuentaDePastilla, tituloDePunto,
  type ClavePastilla, type ClavePunto, type PreworkDeFila,
} from '@/lib/prework/reclutamiento';

/**
 * Los colores de la columna «Prework» de Reclutamiento: los de Seguimiento (verde al día, rojo atrasada) y, para que la letra
 * blanca se lea, gris oscuro en «No ha entrado». «Dejó de contestar» va en un rojo más oscuro que «Atrasada» y «Fuera» va solo
 * con contorno, porque no cuenta. Cada color lleva siempre su texto o su forma: en el equipo hay una persona daltónica.
 */
export const COLOR_PASTILLA: Record<ClavePastilla, string> = {
  al_dia: COLOR_SITUACION.al_dia,
  atrasada: COLOR_SITUACION.atrasada,
  dejo: '#7A1F1F',
  sin_entrar: NEUTRAL,
  fuera: NEUTRAL,
};

const VERDE = '#257E55';
const ORO = '#E0A800';
const ROJO = '#C0392B';

/**
 * El punto de un día. Cambia de forma además de color: palomita (entregó todo), medio lleno (una parte: oro a tiempo, rojo si
 * ya pasó el día), signo de admiración (atrasado), anillo (abierto y a tiempo), punto chico (todavía no se abre) y anillo
 * punteado (se abre cuando entre).
 */
export function PuntoPrework({ clave, grande = false, titulo }: { clave: ClavePunto; grande?: boolean; titulo?: string }) {
  const caja = grande ? 'h-5 w-5' : 'h-[17px] w-[17px]';
  const comun = `inline-flex flex-shrink-0 items-center justify-center rounded-full ${caja}`;
  switch (clave) {
    case 'entrego':
      return <span className={comun} style={{ backgroundColor: VERDE }} title={titulo}><Check className={grande ? 'h-3 w-3' : 'h-[11px] w-[11px]'} color="#fff" strokeWidth={3.5} /></span>;
    case 'parcial':
    case 'parcial_atrasado': {
      const c = clave === 'parcial' ? ORO : ROJO;
      return <span className={comun} style={{ background: `linear-gradient(90deg, ${c} 50%, #fff 50%)`, border: `2px solid ${c}` }} title={titulo} />;
    }
    case 'atrasado':
      return <span className={`${comun} font-black leading-none text-white ${grande ? 'text-[12px]' : 'text-[11px]'}`} style={{ backgroundColor: ROJO }} title={titulo}>!</span>;
    case 'abierto':
      return <span className={comun} style={{ border: `2px solid ${NEUTRAL}`, background: '#fff' }} title={titulo} />;
    case 'futuro':
      return <span className={comun} title={titulo}><span className={`rounded-full bg-muted-foreground/35 ${grande ? 'h-2 w-2' : 'h-[7px] w-[7px]'}`} /></span>;
    default:
      return <span className={comun} style={{ border: '2px dashed #9AA3B0' }} title={titulo} />;
  }
}

/** La leyenda de los puntos (encabezado de la columna, en la tabla del equipo y en la vista compartida). */
export function LeyendaPrework() {
  return (
    <div className="space-y-2 text-xs">
      <p className="font-semibold text-foreground">Un punto por cada día del prework</p>
      <ul className="space-y-1.5">
        {LEYENDA_PUNTOS.map((c) => (
          <li key={c} className="flex items-center gap-2 text-foreground/85">
            <PuntoPrework clave={c} />
            <span>{TEXTO_PUNTO[c]}</span>
          </li>
        ))}
      </ul>
      <p className="border-t border-border/60 pt-2 text-muted-foreground">
        Junto a los puntos dice cómo va la persona: al día, atrasada, no ha entrado, dejó de contestar (ya le llegaron 2 recordatorios
        sin respuesta) o fuera (en pausa o ya no participa). Toca a cada persona para ver su detalle.
      </p>
    </div>
  );
}

/** La pastilla sola (en la ventana del detalle), sin flecha porque ahí ya no se toca. */
export function PastillaPrework({ fila, grande = false }: { fila: PreworkDeFila; grande?: boolean }) {
  const clave = clavePastilla(fila);
  const color = COLOR_PASTILLA[clave];
  const cuenta = cuentaDePastilla(fila);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md font-bold uppercase tracking-wide whitespace-nowrap ${grande ? 'px-2 py-1 text-[11px]' : 'px-1.5 py-0.5 text-[10px]'}`}
      style={clave === 'fuera' ? { color, border: `1px solid ${color}`, background: 'transparent' } : { backgroundColor: color, color: '#fff' }}
    >
      {TEXTO_PASTILLA[clave]}
      {cuenta && <span className="tabular-nums font-semibold opacity-90">{cuenta}</span>}
    </span>
  );
}

/**
 * Lo que va en la celda: un punto por día y, al lado, cómo va la persona en una o dos palabras de su color. Es un botón y se
 * nota (Sergio: «que quede claro que hay que dar click para ver el detalle»): borde, sombra, flecha que se mueve al pasar el
 * cursor, anillo al pasar o al llegar con el teclado y, al detenerse encima, «… Toca para ver el detalle». Encima de cada punto
 * se lee qué pasó ese día.
 */
export function BotonPrework({ fila, hoy, onAbrir }: { fila: PreworkDeFila; hoy: string; onAbrir: () => void }) {
  const clave = clavePastilla(fila);
  const color = COLOR_PASTILLA[clave];
  const fuera = clave === 'fuera';
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onAbrir(); }}
      title={ayudaDePastilla(fila)}
      aria-label={`Prework: ${TEXTO_PASTILLA[clave]}${cuentaDePastilla(fila) ? `, ${cuentaDePastilla(fila)!.replace('/', ' de ')}` : ''}. Ver el detalle`}
      className="group/pw inline-flex max-w-full items-center gap-1.5 rounded-full border bg-card py-[3px] pl-[5px] pr-1 shadow-sm cursor-pointer transition-shadow hover:ring-2 hover:ring-offset-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1"
      style={{ borderColor: `${color}55`, ['--tw-ring-color' as string]: `${color}66` }}
    >
      {fila.dias.length > 0 && (
        <span className={`flex flex-shrink-0 items-center gap-[3px] ${fuera ? 'opacity-35' : ''}`}>
          {fila.dias.map((d) => <PuntoPrework key={d.dia} clave={clavePunto(d, hoy, fila.situacion)} titulo={tituloDePunto(d, hoy, fila.situacion)} />)}
        </span>
      )}
      <span className="truncate text-[11px] font-semibold leading-none" style={{ color }}>{TEXTO_PASTILLA[clave]}</span>
      <ChevronRight className="h-3 w-3 flex-shrink-0 text-muted-foreground transition-transform group-hover/pw:translate-x-0.5" strokeWidth={3} aria-hidden />
    </button>
  );
}
