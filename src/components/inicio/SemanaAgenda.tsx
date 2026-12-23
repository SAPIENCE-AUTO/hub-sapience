import type { CSSProperties, ReactNode } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  acomodarDia, diaEnMexico, hora, horaDelDia, horarioDeLaSemana, momentoDe, type CitaDeAgenda,
} from '../../lib/agenda';

// La vista de semana de «Mi agenda» (docs/inicio.md), como la de Outlook: los 7 días lado a lado, cada cita del alto de su duración y las que se
// enciman en columnas. Sergio, 23 dic 2026: «quisiera también la vista de calendario, de la semana». Al tocar una cita se abre la misma tarjeta
// de la lista, con todo lo del Notetaker (unirse, mandar el Notetaker, ver la minuta, vincular).

const HORA_PX = 52;
const DIAS_CORTOS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

function colorDe(c: CitaDeAgenda): string {
  // Sesión de un proyecto tuyo a la que no te asignaron («Ver las de mis proyectos»): clara y con borde punteado, para distinguirla de las tuyas.
  if (c.hub?.delEquipo) return 'border border-dashed border-amber-400 bg-amber-50 text-amber-950 dark:bg-amber-500/10 dark:text-amber-100';
  if (c.hub) return 'bg-amber-300 text-amber-950 dark:bg-amber-400';
  if (c.tipo === 'grabacion') return 'bg-muted-foreground/25 text-foreground';
  return 'bg-primary text-primary-foreground';
}

export default function SemanaAgenda({ dias, porDia, ahora, tarjeta }: {
  dias: string[];
  porDia: Map<string, CitaDeAgenda[]>;
  ahora: number;
  tarjeta: (c: CitaDeAgenda) => ReactNode;
}) {
  const hoy = diaEnMexico(ahora);
  const ubicadasPorDia = new Map(dias.map((d) => [d, acomodarDia(porDia.get(d) ?? [])]));
  const horario = horarioDeLaSemana([...ubicadasPorDia.values()].flat());
  const horas = Array.from({ length: horario.hasta - horario.desde }, (_, i) => horario.desde + i);
  const alto = horas.length * HORA_PX;
  const deTodoElDia = dias.map((d) => (porDia.get(d) ?? []).filter((c) => c.todoElDia));
  const hayTodoElDia = deTodoElDia.some((l) => l.length > 0);
  const ahoraH = horaDelDia(new Date(ahora).toISOString());
  // Qué significa cada color, solo de lo que trae la semana (y solo si hay más de una clase).
  const todas = [...porDia.values()].flat();
  const claves = [
    { si: todas.some((c) => c.tipo === 'outlook' && !c.hub), texto: 'Outlook', ejemplo: { tipo: 'outlook' } },
    { si: todas.some((c) => c.hub && !c.hub.delEquipo), texto: 'Tus sesiones del Hub', ejemplo: { tipo: 'hub', hub: { eventoId: '' } } },
    { si: todas.some((c) => c.hub?.delEquipo), texto: 'De tus proyectos, sin asignarte', ejemplo: { tipo: 'hub', hub: { eventoId: '', delEquipo: true } } },
    { si: todas.some((c) => c.tipo === 'grabacion'), texto: 'Grabación', ejemplo: { tipo: 'grabacion' } },
  ].filter((k) => k.si);

  const barra = (c: CitaDeAgenda, contenido: ReactNode, clase: string, estilo?: CSSProperties) => (
    <Popover key={c.key}>
      <PopoverTrigger asChild>
        <button type="button" style={estilo} className={clase} title={c.subject}>{contenido}</button>
      </PopoverTrigger>
      <PopoverContent className="w-[22rem] max-w-[calc(100vw-1.5rem)] p-0" align="start">
        {tarjeta(c)}
      </PopoverContent>
    </Popover>
  );

  return (
    <div className="space-y-2">
      {claves.length > 1 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
          {claves.map((k) => (
            <span key={k.texto} className="flex items-center gap-1.5">
              <span className={`h-2.5 w-4 rounded-sm ${colorDe(k.ejemplo as CitaDeAgenda)}`} />
              {k.texto}
            </span>
          ))}
        </div>
      )}
      <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-sm">
        <div className="min-w-[760px]">
          {/* Días */}
          <div className="flex border-b border-border">
            <div className="w-12 shrink-0" />
            {dias.map((d, i) => {
              const esHoy = d === hoy;
              return (
                <div key={d} className={`flex-1 border-l border-border py-1.5 text-center ${esHoy ? 'bg-primary text-primary-foreground' : ''}`}>
                  <div className={`text-[10px] font-semibold uppercase tracking-wide ${esHoy ? 'text-primary-foreground/80' : 'text-muted-foreground'}`}>{DIAS_CORTOS[i]}</div>
                  <div className="text-sm font-black tabular-nums">{Number(d.slice(8, 10))}</div>
                </div>
              );
            })}
          </div>

          {/* Todo el día */}
          {hayTodoElDia && (
            <div className="flex border-b border-border">
              <div className="flex w-12 shrink-0 items-center justify-end pr-1.5 text-[9px] font-semibold leading-tight text-muted-foreground">Todo<br />el día</div>
              {deTodoElDia.map((lista, i) => (
                <div key={dias[i]} className="flex-1 space-y-0.5 border-l border-border p-0.5">
                  {lista.map((c) => barra(c, <span className="truncate">{c.subject}</span>, `flex w-full items-center rounded px-1.5 py-0.5 text-left text-[11px] font-semibold ${colorDe(c)} hover:brightness-95`))}
                </div>
              ))}
            </div>
          )}

          {/* Horas */}
          <div className="flex">
            <div className="w-12 shrink-0">
              {horas.map((h) => (
                <div key={h} style={{ height: HORA_PX }} className="pr-1.5 text-right">
                  <span className="relative -top-1.5 text-[10px] tabular-nums text-muted-foreground">
                    {h === 0 ? '12 am' : h < 12 ? `${h} am` : h === 12 ? '12 pm' : `${h - 12} pm`}
                  </span>
                </div>
              ))}
            </div>
            {dias.map((d) => {
              const esHoy = d === hoy;
              return (
                <div key={d} className={`relative flex-1 border-l border-border ${esHoy ? 'bg-primary/[0.04]' : ''}`} style={{ height: alto }}>
                  {horas.map((h, i) => <div key={h} className="absolute inset-x-0 border-t border-border/50" style={{ top: i * HORA_PX }} />)}
                  {esHoy && ahoraH >= horario.desde && ahoraH <= horario.hasta && (
                    <div className="absolute inset-x-0 z-20 flex items-center" style={{ top: (ahoraH - horario.desde) * HORA_PX }}>
                      <span className="-ml-1 h-2 w-2 rounded-full bg-destructive" />
                      <span className="h-px flex-1 bg-destructive" />
                    </div>
                  )}
                  {(ubicadasPorDia.get(d) ?? []).map(({ cita, desde, hasta, columna, columnas }) => {
                    const altoPx = (hasta - desde) * HORA_PX;
                    const pasada = momentoDe(cita, ahora) === 'despues';
                    const enCurso = momentoDe(cita, ahora) === 'en-curso';
                    // Renglones que caben (~13 px cada uno). En las sesiones del Hub, además de la hora y el evento, el proyecto y el perfil
                    // (Sergio: «debe decir nombre del proyecto, nombre del evento y perfil... incluso en vista de semana»), hasta donde alcance.
                    const renglones = Math.floor((altoPx - 6) / 13);
                    const renglonesEvento = renglones >= 5 ? 2 : 1;
                    const renglonesPerfil = Math.min(4, renglones - 1 - renglonesEvento);
                    const proyecto = cita.hub?.projectCode ?? cita.hub?.proyecto;
                    return barra(
                      cita,
                      altoPx < 34 ? (
                        // Corta (media hora o menos): todo en un solo renglón, para que no se corte a la mitad; en las del Hub, el proyecto primero.
                        <span className="block truncate text-[10px] leading-tight">
                          {proyecto ? <><b className="uppercase">{proyecto}</b> {hora(cita.start)}</> : <b>{hora(cita.start)}</b>} {cita.subject}
                        </span>
                      ) : cita.hub ? (
                        <>
                          {/* El proyecto arriba y en grueso, para verlo a golpe de vista; luego hora y evento, y el perfil hasta donde alcance. */}
                          {proyecto && <span className="block truncate text-[11px] font-black uppercase leading-tight tracking-wide">{proyecto}</span>}
                          <span className={`block text-[10px] font-semibold leading-tight ${renglonesEvento === 2 ? 'line-clamp-2' : 'truncate'}`}>
                            <span className="font-normal">{hora(cita.start)}</span> {cita.subject}
                          </span>
                          {renglonesPerfil >= 1 && cita.hub.perfil && (
                            <span
                              className="mt-px block overflow-hidden text-[10px] italic leading-tight opacity-90"
                              style={{ display: '-webkit-box', WebkitLineClamp: renglonesPerfil, WebkitBoxOrient: 'vertical' }}
                            >
                              {cita.hub.perfil}
                            </span>
                          )}
                        </>
                      ) : (
                        <>
                          <span className="block truncate text-[10px] font-bold leading-tight">{hora(cita.start)}</span>
                          <span className={`block text-[11px] font-semibold leading-tight ${altoPx >= 52 ? 'line-clamp-2' : 'truncate'}`}>{cita.subject}</span>
                        </>
                      ),
                      `absolute z-10 flex flex-col justify-start overflow-hidden rounded-md px-1.5 py-0.5 text-left shadow-sm ring-1 ring-card hover:brightness-95 ${colorDe(cita)} ${pasada && !cita.recording ? 'opacity-55' : ''} ${enCurso ? 'ring-2 ring-emerald-400' : ''}`,
                      {
                        top: (desde - horario.desde) * HORA_PX,
                        height: Math.max(altoPx - 2, 16),
                        left: `calc(${(columna / columnas) * 100}% + 2px)`,
                        width: `calc(${100 / columnas}% - 4px)`,
                      },
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
