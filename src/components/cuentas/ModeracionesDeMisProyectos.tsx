// Las moderaciones de los proyectos que lidera quien entra (dic 2026), de los últimos 90 días, por día: quién moderó, qué, de qué proyecto y
// cuánto cuenta. Tocar una la abre para corregirla o borrarla. Arriba, lo registrado en el mes. Ver docs/mis-pagos.md.
import { useMemo } from 'react';
import { Mic } from 'lucide-react';
import { cuantasDe } from '@/lib/cuentas/reglas';
import { dinero, ORO, TEAL } from './EstadoDeCuenta';
import { Inicial } from './RegistrarModeracion';
import type { DeMisProyectos } from './tipos';

const diaLargo = (f: string) => new Date(`${f}T12:00:00`).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });

export function ModeracionesDeMisProyectos({ lista, hoy, onAbrir, soloMirar, compacta, cuantosProyectos, esAdmin }: {
  lista: DeMisProyectos[];
  hoy: string;
  onAbrir: (m: DeMisProyectos) => void;
  soloMirar: boolean;
  compacta: boolean;
  cuantosProyectos: number;
  esAdmin: boolean;
}) {
  const mes = hoy.slice(0, 7);
  const delMes = useMemo(() => lista.filter((m) => m.fecha.slice(0, 7) === mes), [lista, mes]);
  const totalMes = delMes.reduce((s, m) => s + (m.monto ?? 0), 0);
  const personasMes = new Set(delMes.map((m) => m.userId)).size;
  const porDia = useMemo(() => {
    const grupos: { fecha: string; filas: DeMisProyectos[] }[] = [];
    for (const m of lista) {
      const g = grupos[grupos.length - 1];
      if (g && g.fecha === m.fecha) g.filas.push(m);
      else grupos.push({ fecha: m.fecha, filas: [m] });
    }
    return grupos;
  }, [lista]);

  return (
    <div className="space-y-5">
      <section className="rounded-2xl text-white px-4 py-4" style={{ background: TEAL }}>
        <p className="text-xs font-semibold uppercase tracking-wider text-white/70">Moderaciones de este mes</p>
        <div className="flex items-end justify-between gap-3 mt-1">
          <p className={`${compacta ? 'text-4xl' : 'text-[40px]'} font-bold leading-none tabular-nums`} style={{ color: ORO }}>{dinero(totalMes)}</p>
          <p className="text-right text-[13px] text-white/80 leading-tight">
            <b className="text-white text-lg tabular-nums">{delMes.length}</b> {delMes.length === 1 ? 'registro' : 'registros'}
            <br />{personasMes} {personasMes === 1 ? 'persona' : 'personas'}
          </p>
        </div>
        <p className="text-[13px] text-white/80 mt-2.5 leading-snug">
          {esAdmin
            ? 'Las del calendario cuentan solas cuando pasa la sesión. A mano registras lo demás, también lo de proyectos sin líder.'
            : `Las sesiones del calendario de ${cuantosProyectos === 1 ? 'tu proyecto' : `tus ${cuantosProyectos} proyectos`} cuentan solas cuando pasan. A mano registras lo que no vive en el calendario.`}
        </p>
      </section>

      {porDia.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border p-6 text-center">
          <span className="mx-auto mb-2 w-11 h-11 rounded-full flex items-center justify-center" style={{ background: `${ORO}33`, color: TEAL }}><Mic className="w-5 h-5" /></span>
          <p className="text-sm text-muted-foreground">Todavía no hay moderaciones de los últimos 90 días.</p>
        </div>
      ) : porDia.map((g) => (
        <div key={g.fecha}>
          <p className="text-xs font-semibold text-muted-foreground mb-1.5 first-letter:uppercase">{diaLargo(g.fecha)}</p>
          <div className="rounded-2xl border border-border bg-card divide-y divide-border overflow-hidden">
            {g.filas.map((m) => {
              const abre = m.puedo && !soloMirar;
              const Cont = abre ? 'button' : 'div';
              return (
                <Cont key={m.id} {...(abre ? { onClick: () => onAbrir(m), type: 'button' as const } : {})}
                  className={`w-full flex items-center gap-3 px-3.5 py-3 text-left ${abre ? 'hover:bg-muted/40 active:bg-muted/60 focus-visible:outline-none focus-visible:bg-muted/50' : ''}`}>
                  <Inicial nombre={m.persona ?? '?'} />
                  <span className="flex-1 min-w-0">
                    <span className="block text-[15px] font-semibold leading-tight truncate">{m.persona ?? 'Alguien'}</span>
                    <span className="block text-xs text-muted-foreground mt-0.5 truncate">{cuantasDe(m.tipo, m.cantidad)}, {m.codigo}{m.eventId ? ', del calendario' : ''}</span>
                  </span>
                  <span className="text-[15px] font-bold tabular-nums shrink-0" style={{ color: TEAL }}>{m.monto != null ? dinero(m.monto) : 'Sin precio'}</span>
                </Cont>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
