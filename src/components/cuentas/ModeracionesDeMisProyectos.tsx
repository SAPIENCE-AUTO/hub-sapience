// «Revisar y mandar» (dic 2026): lo de los proyectos que lidera quien entra, de los últimos 90 días, por día. Las moderaciones (las del
// calendario y las mandadas a mano) y los pagos que mandó a aprobación, cada uno con cómo va: esperando, aprobado (con su monto) o no se pagó.
// Tocar lo que todavía espera lo abre para corregirlo o quitarlo. Arriba, lo aprobado en el mes. Ver docs/mis-pagos.md.
import { useMemo } from 'react';
import { Clock, Mic } from 'lucide-react';
import { cuantasDe } from '@/lib/cuentas/reglas';
import { ALERTA, EXITO, IconoPago, ORO, TEAL, dinero } from './EstadoDeCuenta';
import type { DeMisProyectos, Pedido } from './tipos';

const diaLargo = (f: string) => new Date(`${f}T12:00:00`).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });

type Como = 'espera' | 'ok' | 'no';
interface Fila {
  id: string; fecha: string; persona: string; titulo: string; detalle: string; como: Como; monto: number | null; puedo: boolean;
  pago?: string; abrir: { moderacion: DeMisProyectos } | { pedido: Pedido };
}
const GRIS = '#6B7C82';

export function ModeracionesDeMisProyectos({ lista, pedidos, hoy, onAbrir, soloMirar, compacta, cuantosProyectos, esAdmin }: {
  lista: DeMisProyectos[];
  pedidos: Pedido[];
  hoy: string;
  onAbrir: (e: { moderacion: DeMisProyectos } | { pedido: Pedido }) => void;
  soloMirar: boolean;
  compacta: boolean;
  cuantosProyectos: number;
  esAdmin: boolean;
}) {
  const filas = useMemo<Fila[]>(() => {
    const todas: Fila[] = [
      ...lista.map((m): Fila => ({
        id: m.id, fecha: m.fecha, persona: m.persona ?? 'Alguien', titulo: cuantasDe(m.tipo, m.cantidad),
        detalle: [m.codigo, m.eventId ? 'del calendario' : null].filter(Boolean).join(', '),
        como: m.estado === 'Validada' ? 'ok' : m.estado === 'Rechazada' ? 'no' : 'espera', monto: m.monto, puedo: m.puedo, abrir: { moderacion: m },
      })),
      ...pedidos.map((g): Fila => ({
        id: g.id, fecha: g.fecha, persona: g.persona ?? 'Alguien', titulo: g.tipo, detalle: [g.codigo, g.nota].filter(Boolean).join(', '),
        como: g.estado === 'Aprobado' ? 'ok' : g.estado === 'Rechazado' ? 'no' : 'espera', monto: g.monto, puedo: g.puedo, pago: g.tipo, abrir: { pedido: g },
      })),
    ];
    return todas.sort((a, b) => b.fecha.localeCompare(a.fecha));
  }, [lista, pedidos]);

  const mes = hoy.slice(0, 7);
  const delMes = filas.filter((f) => f.fecha.slice(0, 7) === mes);
  const aprobadoMes = delMes.filter((f) => f.como === 'ok').reduce((s, f) => s + (f.monto ?? 0), 0);
  const esperando = filas.filter((f) => f.como === 'espera').length;
  const personasMes = new Set(delMes.filter((f) => f.como === 'ok').map((f) => f.persona)).size;
  const porDia = useMemo(() => {
    const grupos: { fecha: string; filas: Fila[] }[] = [];
    for (const f of filas) {
      const g = grupos[grupos.length - 1];
      if (g && g.fecha === f.fecha) g.filas.push(f);
      else grupos.push({ fecha: f.fecha, filas: [f] });
    }
    return grupos;
  }, [filas]);

  return (
    <div className="space-y-5">
      <section className="rounded-2xl text-white px-4 py-4" style={{ background: TEAL }}>
        <p className="text-xs font-semibold uppercase tracking-wider text-white/70">Aprobado este mes</p>
        <div className="flex items-end justify-between gap-3 mt-1">
          <p className={`${compacta ? 'text-4xl' : 'text-[40px]'} font-bold leading-none tabular-nums`} style={{ color: ORO }}>{dinero(aprobadoMes)}</p>
          <p className="text-right text-[13px] text-white/80 leading-tight">
            <b className="text-white text-lg tabular-nums">{esperando}</b> esperando
            <br />{personasMes} {personasMes === 1 ? 'persona' : 'personas'} este mes
          </p>
        </div>
        <p className="text-[13px] text-white/80 mt-2.5 leading-snug">
          {esAdmin
            ? 'Las del calendario cuentan solas cuando pasa la sesión. Lo que registras aquí cuenta al momento; lo que mandan quienes lideran llega a «Por aprobar».'
            : `Las sesiones del calendario de ${cuantosProyectos === 1 ? 'tu proyecto' : `tus ${cuantosProyectos} proyectos`} cuentan solas cuando pasan. Lo demás lo mandas a aprobación y Ricardo, Luis o Sergio ponen el monto.`}
        </p>
      </section>

      {porDia.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border p-6 text-center">
          <span className="mx-auto mb-2 w-11 h-11 rounded-full flex items-center justify-center" style={{ background: `${ORO}33`, color: TEAL }}><Mic className="w-5 h-5" /></span>
          <p className="text-sm text-muted-foreground">Todavía no hay nada de los últimos 90 días.</p>
        </div>
      ) : porDia.map((g) => (
        <div key={g.fecha}>
          <p className="text-xs font-semibold text-muted-foreground mb-1.5 first-letter:uppercase">{diaLargo(g.fecha)}</p>
          <div className="rounded-2xl border border-border bg-card divide-y divide-border overflow-hidden">
            {g.filas.map((f) => {
              const abre = f.puedo && !soloMirar;
              const Cont = abre ? 'button' : 'div';
              const color = f.como === 'ok' ? (f.pago ? EXITO : TEAL) : f.como === 'espera' ? ALERTA : GRIS;
              return (
                <Cont key={f.id} {...(abre ? { onClick: () => onAbrir(f.abrir), type: 'button' as const } : {})}
                  className={`w-full flex items-center gap-3 px-3.5 py-3 text-left ${abre ? 'hover:bg-muted/40 active:bg-muted/60 focus-visible:outline-none focus-visible:bg-muted/50' : ''}`}>
                  <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: `${color}1a`, color }}>
                    {f.pago ? <IconoPago tipo={f.pago} /> : <Mic className="w-[18px] h-[18px]" />}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[15px] font-semibold leading-tight truncate">{f.persona}</span>
                    <span className="block text-xs text-muted-foreground mt-0.5 truncate">{[f.titulo, f.detalle].filter(Boolean).join(', ')}</span>
                  </span>
                  <span className="text-right shrink-0 leading-tight">
                    {f.como === 'ok' && <span className="block text-[15px] font-bold tabular-nums" style={{ color }}>{f.monto != null ? dinero(f.monto) : ''}</span>}
                    {f.como === 'espera' && (
                      <>
                        <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: `${ALERTA}1a`, color: ALERTA }}>
                          <Clock className="w-3 h-3" /> Esperando
                        </span>
                        <span className="block text-[11px] text-muted-foreground tabular-nums mt-0.5">{f.monto != null ? dinero(f.monto) : 'sin monto'}</span>
                      </>
                    )}
                    {f.como === 'no' && (
                      <span className="inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: `${GRIS}1a`, color: GRIS }}>No se pagó</span>
                    )}
                  </span>
                </Cont>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
