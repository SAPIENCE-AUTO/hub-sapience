// Moderaciones desde el calendario (dic 2026): lo que se ve en «Mis pagos» y «Pagos del equipo». Para quien lidera, las sesiones de sus
// proyectos que necesitan algo (moderador, dinámica, precio o visto bueno) y el plazo por etapas; para cada persona, sus moderaciones en espera
// y sus próximas sesiones; para Ricardo, Luis y Sergio, las puestas tarde por aprobar. Ver docs/mis-pagos.md.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarDays, Check, ChevronRight, Clock, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PLAZOS, TEXTO_PENDIENTE, TEXTO_PLAZO_CORTO, reglaDelDia, type MotivoPendiente } from '@/lib/cuentas/calendario';
import { cuantasDe } from '@/lib/cuentas/reglas';
import { ALERTA, EXITO, PELIGRO, TEAL, dinero } from './EstadoDeCuenta';
import { Inicial } from './RegistrarModeracion';
import type { ModeracionCuenta, PorAprobar, ProximaSesion, SesionPendiente } from './tipos';

const MX = 'America/Mexico_City';
const diaCorto = (iso: string) => new Date(iso).toLocaleDateString('es-MX', { timeZone: MX, weekday: 'short' }).replace('.', '');
const numDia = (iso: string) => new Date(iso).toLocaleDateString('es-MX', { timeZone: MX, day: 'numeric' });
const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-MX', { timeZone: MX, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const fechaCorta = (iso: string) => new Date(iso).toLocaleDateString('es-MX', { timeZone: MX, day: 'numeric', month: 'short' }).replace('.', '');
const mesDe = (dia: string) => new Date(`${dia}T12:00:00`).toLocaleDateString('es-MX', { month: 'long' });
const irAlCalendario = (codigo: string) => `/operacion/proyectos/${encodeURIComponent(codigo)}?tab=calendar`;

const COLOR: Record<MotivoPendiente, string> = { 'sin-moderador': ALERTA, 'sin-tipo': ALERTA, 'sin-precio': '#6B7C82', tarde: PELIGRO };
const ORDEN: MotivoPendiente[] = ['tarde', 'sin-moderador', 'sin-tipo', 'sin-precio'];
const CUANTAS: Record<MotivoPendiente, (n: number) => string> = {
  tarde: (n) => `${n} ${n === 1 ? 'espera' : 'esperan'} visto bueno`,
  'sin-moderador': (n) => `${n} sin moderador`,
  'sin-tipo': (n) => `${n} sin dinámica`,
  'sin-precio': (n) => `${n} sin precio`,
};

function CajaDia({ iso }: { iso: string }) {
  return (
    <span className="w-11 shrink-0 text-center leading-tight">
      <span className="block text-[10px] uppercase text-muted-foreground">{diaCorto(iso)}</span>
      <span className="block text-lg font-bold tabular-nums">{numDia(iso)}</span>
      <span className="block text-[10px] text-muted-foreground tabular-nums">{hora(iso)}</span>
    </span>
  );
}

/** El plazo para poner al moderador, como línea de etapas: la de hoy resaltada. */
export function LineaDePlazos({ hoy, inicio }: { hoy: string; inicio: string }) {
  const actual = reglaDelDia(hoy < inicio ? inicio : hoy);
  return (
    <ol className="grid grid-cols-3 gap-1.5" aria-label="Plazo para poner al moderador">
      {PLAZOS.map((p, i) => {
        const esHoy = p.regla === actual;
        const ultimo = i === PLAZOS.length - 1;
        return (
          <li key={p.desde} className={`rounded-xl px-2.5 py-2 ${esHoy ? 'text-white' : 'bg-muted/60 text-muted-foreground'}`} style={esHoy ? { background: TEAL } : undefined}>
            <span className={`block text-[10px] font-semibold uppercase tracking-wide ${esHoy ? 'text-[#F4C025]' : ''}`}>
              {ultimo ? `Desde ${mesDe(p.desde)}` : mesDe(p.desde)}
            </span>
            <span className={`block text-[12px] leading-snug mt-0.5 ${esHoy ? 'font-semibold' : ''}`}>{TEXTO_PLAZO_CORTO[p.regla]}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** Para quien lidera: las sesiones de sus proyectos que necesitan algo. Tocar una abre el calendario de ese proyecto. */
export function PendientesDelCalendario({ pendientes, plazoHoy, hoy, inicio, compacta }: {
  pendientes: SesionPendiente[]; plazoHoy: string; hoy: string; inicio: string; compacta: boolean;
}) {
  const navigate = useNavigate();
  const ahora = Date.now();
  const cuantos = ORDEN.map((m) => [m, pendientes.filter((p) => p.motivo === m).length] as const).filter(([, n]) => n > 0);
  const ordenadas = [...pendientes].sort((a, b) => ORDEN.indexOf(a.motivo) - ORDEN.indexOf(b.motivo) || a.inicio.localeCompare(b.inicio));
  return (
    <section className="rounded-2xl border border-border bg-card overflow-hidden">
      <div className="px-4 pt-4 pb-3 space-y-3">
        <div className="flex items-start gap-3">
          <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: `${TEAL}14`, color: TEAL }}><CalendarDays className="w-[18px] h-[18px]" /></span>
          <div className="min-w-0">
            <h2 className="text-[15px] font-bold leading-tight">Del calendario</h2>
            <p className="text-xs text-muted-foreground leading-snug mt-0.5">
              Cada sesión cuenta sola cuando pasa, para quien la moderó. El moderador se pone en el calendario {plazoHoy}; si se pone después, el pago espera visto bueno.
            </p>
          </div>
        </div>
        <LineaDePlazos hoy={hoy} inicio={inicio} />
        {cuantos.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {cuantos.map(([m, n]) => (
              <span key={m} className="rounded-full px-2.5 py-1 text-[11px] font-bold" style={{ background: `${COLOR[m]}1A`, color: COLOR[m] }}>
                {CUANTAS[m](n)}
              </span>
            ))}
          </div>
        )}
      </div>
      {ordenadas.length === 0 ? (
        <div className="flex items-center gap-2.5 px-4 py-3 border-t border-border">
          <span className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-white" style={{ background: EXITO }}><Check className="w-4 h-4" /></span>
          <p className="text-sm">Todas las sesiones de {compacta ? 'tus proyectos' : 'los proyectos que lideras'} tienen moderador y dinámica.</p>
        </div>
      ) : (
        <div className="divide-y divide-border border-t border-border">
          {ordenadas.map((p) => {
            const vencido = new Date(p.limite).getTime() < ahora;
            const abajo = p.motivo === 'tarde' ? 'espera visto bueno'
              : p.motivo === 'sin-moderador' ? (vencido ? 'fuera de plazo' : `hasta el ${fechaCorta(p.limite)}`)
                : p.motivo === 'sin-tipo' ? (p.dinamica ? 'no se reconoce' : 'escríbela') : 'falta nivel o tarifa';
            const detalle = [p.codigo, p.dinamica, p.moderador].filter(Boolean).join(', ');
            return (
              <button key={p.eventId} type="button" onClick={() => navigate(irAlCalendario(p.codigo))}
                className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/40 active:bg-muted/60 focus-visible:outline-none focus-visible:bg-muted/50">
                <CajaDia iso={p.inicio} />
                <span className="flex-1 min-w-0">
                  <span className="block text-[14px] font-semibold leading-tight line-clamp-2">{p.nombre ?? 'Sesión'}</span>
                  <span className="block text-xs text-muted-foreground mt-0.5 truncate">{detalle}</span>
                  <span className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                    <span className="rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: `${COLOR[p.motivo]}1A`, color: COLOR[p.motivo] }}>{TEXTO_PENDIENTE[p.motivo]}</span>
                    <span className="text-[11px] text-muted-foreground">{abajo}</span>
                  </span>
                </span>
                <ChevronRight className="w-4 h-4 text-muted-foreground/60 shrink-0" />
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

/** En la cuenta de cada persona: sus moderaciones en espera de visto bueno y sus próximas sesiones del calendario. */
export function EnEsperaYProximas({ enEspera, proximas, propia }: { enEspera: ModeracionCuenta[]; proximas: ProximaSesion[]; propia: boolean }) {
  if (enEspera.length === 0 && proximas.length === 0) return null;
  return (
    <div className="space-y-4">
      {enEspera.length > 0 && (
        <section>
          <h2 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5">En espera de visto bueno</h2>
          <div className="rounded-2xl border border-[#D32222]/30 bg-[#D32222]/[0.03] divide-y divide-border overflow-hidden">
            {enEspera.map((m) => (
              <div key={m.id} className="flex items-center gap-3 px-3.5 py-2.5">
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: PELIGRO }} />
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold truncate">{cuantasDe(m.tipo, m.cantidad)}, {m.codigo}</span>
                  <span className="block text-[11px] text-muted-foreground">
                    {new Date(`${m.fecha}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })}. El moderador se puso tarde: cuenta si Ricardo, Luis o Sergio la aprueban.
                  </span>
                </span>
                <span className="text-sm font-bold tabular-nums text-muted-foreground">{m.precio != null ? dinero(m.precio * m.cantidad) : ''}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      {proximas.length > 0 && (
        <section>
          <h2 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5">{propia ? 'Próximas sesiones que moderas' : 'Próximas sesiones que modera'}</h2>
          <div className="rounded-2xl border border-dashed border-border divide-y divide-border overflow-hidden">
            {proximas.map((s) => (
              <div key={s.eventId} className="flex items-center gap-3 px-3 py-2">
                <CajaDia iso={s.inicio} />
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold truncate">{s.nombre ?? 'Sesión'}</span>
                  <span className="block text-[11px] text-muted-foreground truncate">{[s.codigo, s.tipo ?? 'falta la dinámica'].join(', ')}</span>
                </span>
                <span className="text-right shrink-0 leading-tight">
                  <span className="block text-sm font-bold tabular-nums text-muted-foreground">{s.monto != null ? dinero(s.monto) : ''}</span>
                  <span className="block text-[10px] text-muted-foreground flex items-center gap-1 justify-end"><Clock className="w-3 h-3" /> en camino</span>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

/** Para Ricardo, Luis y Sergio: las moderaciones del calendario con el moderador puesto tarde. Aprobar = cuenta; No pagar = no cuenta. */
export function PorAprobarLista({ lista, yoId, onResolver }: { lista: PorAprobar[]; yoId?: string; onResolver: (id: string, aprobar: boolean) => Promise<void> }) {
  const [ocupada, setOcupada] = useState<string | null>(null);
  const resolver = async (id: string, aprobar: boolean) => {
    setOcupada(id);
    try { await onResolver(id, aprobar); } finally { setOcupada(null); }
  };
  if (lista.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border p-6 text-center space-y-2">
        <span className="mx-auto w-10 h-10 rounded-full flex items-center justify-center text-white" style={{ background: EXITO }}><Check className="w-5 h-5" /></span>
        <p className="text-sm text-muted-foreground">No hay moderaciones esperando. Las que tengan el moderador puesto después del plazo aparecen aquí.</p>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground px-1">
        En estas sesiones el moderador se puso en el calendario después del plazo. Si las apruebas, cuentan en la cuenta de quien moderó; si no, no se pagan. En los dos casos le llega un aviso.
      </p>
      <div className="rounded-2xl border border-border bg-card divide-y divide-border overflow-hidden">
        {lista.map((m) => (
          <div key={m.id} className="px-3.5 py-3 space-y-2.5">
            <div className="flex items-center gap-3">
              <Inicial nombre={m.persona} />
              <span className="flex-1 min-w-0">
                <span className="block text-[15px] font-semibold leading-tight truncate">{m.persona}</span>
                <span className="block text-xs text-muted-foreground mt-0.5 truncate">{m.nombre ?? cuantasDe(m.tipo, 1)}, {m.codigo}, {fechaCorta(m.inicio)}</span>
              </span>
              <span className="text-[15px] font-bold tabular-nums shrink-0" style={{ color: TEAL }}>{dinero(m.monto)}</span>
            </div>
            <p className="flex items-center gap-1.5 text-xs">
              <span className="rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: `${PELIGRO}1A`, color: PELIGRO }}>
                {m.puestoAt ? `Moderador puesto el ${fechaCorta(m.puestoAt)}` : 'Moderador puesto tarde'}
              </span>
              <span className="text-muted-foreground">el plazo era el {fechaCorta(m.limite)}</span>
            </p>
            {m.userId === yoId ? (
              <p className="text-xs text-muted-foreground">Es tuya: la aprueba alguien más de Ricardo, Luis o Sergio.</p>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" disabled={!!ocupada} onClick={() => void resolver(m.id, false)}>No pagar</Button>
                <Button disabled={!!ocupada} onClick={() => void resolver(m.id, true)} className="bg-[#0F3D4D] hover:bg-[#0F3D4D]/90 text-white gap-1.5">
                  {ocupada === m.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Aprobar
                </Button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
