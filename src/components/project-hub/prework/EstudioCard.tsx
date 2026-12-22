import { ChevronRight, Inbox, Languages, LogIn, Smartphone, Sparkles, Users, type LucideIcon } from 'lucide-react';
import { NOMBRE_IDIOMA } from '@/lib/prework/idioma';
import {
  barraDeSeguimiento, chipsDeSeguimiento, fechaCortaDeMomento, textoDelPlan, textoDeUltimaEntrega, type ResumenDeEstudio,
} from '@/lib/prework/panel';
import { EXITO, GRIS, NEUTRAL, TEAL } from '@/lib/toolColors';
import { COLOR_SITUACION, FONDO_ACTIVO, FONDO_INACTIVO, TINTA_ACTIVO, TINTA_INACTIVO } from './colores';

/** «ACTIVO» en verde o «INACTIVO» en gris, como las pastillas de Dinámicas y Swipe. */
export function PildoraDeEstudio({ activo }: { activo: boolean }) {
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white"
      style={{ backgroundColor: activo ? EXITO : GRIS }}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-white/80" />
      {activo ? 'Activo' : 'Inactivo'}
    </span>
  );
}

/** El cuadrito teal con el ícono del prework: teal si está activo, gris si no. También va en el encabezado de un prework abierto. */
export function IconoDeEstudio({ activo, chico }: { activo: boolean; chico?: boolean }) {
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-lg text-white ${chico ? 'h-8 w-8' : 'h-9 w-9'}`}
      style={{ backgroundColor: activo ? TEAL : GRIS }}
      aria-hidden
    >
      <Smartphone className={chico ? 'h-4 w-4' : 'h-[18px] w-[18px]'} />
    </span>
  );
}

function Dato({ valor, etiqueta, icono: Icono }: { valor: number; etiqueta: string; icono: LucideIcon }) {
  return (
    <div className="min-w-0">
      <p className="flex items-center gap-1.5 text-xl font-bold leading-none tabular-nums" style={{ color: TEAL }}>
        <Icono className="h-4 w-4 shrink-0 opacity-60" aria-hidden />
        {valor}
      </p>
      <p className="mt-1 truncate text-[11px] text-muted-foreground">{etiqueta}</p>
    </div>
  );
}

/** Un cuadrito teal por día del plan (hasta 7), para ver de un vistazo qué tan largo es: el mismo cuadrito de cada día en el Plan. */
function DiasDelPlan({ dias }: { dias: number }) {
  if (!dias) return null;
  const visibles = Math.min(dias, 7);
  return (
    <span className="flex shrink-0 items-center gap-1" aria-hidden>
      {Array.from({ length: visibles }, (_, i) => (
        <span key={i} className="flex h-5 w-5 items-center justify-center rounded text-[10px] font-bold text-white" style={{ backgroundColor: TEAL }}>
          {i + 1}
        </span>
      ))}
      {dias > visibles && <span className="text-[11px] font-semibold" style={{ color: TEAL }}>+{dias - visibles}</span>}
    </span>
  );
}

/**
 * La tarjeta de un estudio en la entrada de Prework. Arriba, su encabezado de color (teal si está activo, gris si no) con el
 * nombre, el idioma y la fecha; luego el plan con un cuadrito por día, la gente, cómo va (la barra con el mismo color de
 * Seguimiento y su número y nombre al lado) y la última entrega. Toda la tarjeta es el botón para abrirlo.
 */
export function EstudioCard({ estudio, onAbrir, ahora }: { estudio: ResumenDeEstudio; onAbrir: () => void; ahora?: Date }) {
  const chips = chipsDeSeguimiento(estudio.seguimiento);
  const barra = barraDeSeguimiento(estudio.seguimiento);
  const creado = fechaCortaDeMomento(estudio.createdAt);
  const analisis = fechaCortaDeMomento(estudio.analisisAt);
  const sinPlan = !estudio.misionesPublicadas;
  return (
    <button
      type="button"
      onClick={onAbrir}
      data-estudio={estudio.id}
      className="group flex h-full w-full flex-col overflow-hidden rounded-xl border bg-card text-left shadow-sm transition hover:border-[#0F3D4D]/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F3D4D] focus-visible:ring-offset-2"
    >
      <div className="flex w-full items-start gap-3 border-b px-4 py-3" style={{ backgroundColor: estudio.activo ? FONDO_ACTIVO : FONDO_INACTIVO }}>
        <IconoDeEstudio activo={estudio.activo} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p className="truncate text-[15px] font-bold leading-snug" style={{ color: estudio.activo ? TEAL : NEUTRAL }}>{estudio.nombre}</p>
            <PildoraDeEstudio activo={estudio.activo} />
          </div>
          <p className="mt-0.5 flex items-center gap-1 text-[12px]" style={{ color: estudio.activo ? TINTA_ACTIVO : TINTA_INACTIVO }}>
            <Languages className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="truncate">{NOMBRE_IDIOMA[estudio.idioma]}{creado ? ` · creado el ${creado}` : ''}</span>
          </p>
        </div>
      </div>

      <div className="flex w-full flex-1 flex-col gap-3 px-4 pb-3 pt-3">
        <div className="flex min-h-5 items-center gap-2">
          <DiasDelPlan dias={estudio.dias} />
          <p className={`text-[13px] font-medium ${sinPlan ? 'text-muted-foreground' : ''}`} style={sinPlan ? undefined : { color: TEAL }}>
            {textoDelPlan(estudio)}
          </p>
        </div>

        <div className="grid w-full grid-cols-3 gap-2 rounded-lg border bg-white px-3 py-2.5">
          <Dato valor={estudio.totalParticipantes} etiqueta={estudio.totalParticipantes === 1 ? 'persona' : 'personas'} icono={Users} />
          <Dato valor={estudio.seguimiento.entraron} etiqueta={estudio.seguimiento.entraron === 1 ? 'entró' : 'entraron'} icono={LogIn} />
          <Dato valor={estudio.entregas} etiqueta={estudio.entregas === 1 ? 'entrega' : 'entregas'} icono={Inbox} />
        </div>

        {chips.length > 0 ? (
          <div className="space-y-1.5">
            {barra.length > 0 && (
              // Un hilo blanco entre tramos para que no se peguen; el nombre y el número van abajo, así que no depende del color.
              <div className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full" role="img" aria-label={`Cómo va la gente: ${chips.map((c) => c.texto).join(', ')}`}>
                {barra.map((t) => (
                  <span key={t.clave} className="h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${t.pct}%`, backgroundColor: COLOR_SITUACION[t.clave] }} />
                ))}
              </div>
            )}
            <ul className="flex flex-wrap gap-x-3 gap-y-1 text-[12px]" aria-label="Cómo va la gente">
              {chips.map((c) => (
                <li key={c.clave} className="flex items-center gap-1.5">
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: COLOR_SITUACION[c.clave] }} aria-hidden />
                  {c.texto}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-[12px] text-muted-foreground">Todavía no hay nadie invitado</p>
        )}

        <div className="mt-auto flex w-full items-end justify-between gap-3 border-t pt-2.5 text-[12px] leading-4 text-muted-foreground">
          {/* Siempre del alto de dos renglones: así la raya de arriba queda a la misma altura en todas las tarjetas de una fila. */}
          <div className="flex min-h-[34px] min-w-0 flex-col justify-end space-y-0.5">
            <p className="truncate">{textoDeUltimaEntrega(estudio, ahora)}</p>
            {analisis && (
              <p className="flex items-center gap-1 truncate">
                <Sparkles className="h-3 w-3 shrink-0" aria-hidden /> Análisis del {analisis}
              </p>
            )}
          </div>
          <span className="flex shrink-0 items-center gap-0.5 font-semibold transition-colors group-hover:text-[#0F3D4D]">
            Abrir <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </span>
        </div>
      </div>
    </button>
  );
}
