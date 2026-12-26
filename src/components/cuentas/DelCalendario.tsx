// Moderaciones desde el calendario (dic 2026): lo que se ve en «Mis pagos» y «Pagos del equipo». Para quien lidera, las sesiones de sus
// proyectos que necesitan algo (moderador, dinámica, precio o visto bueno) y el plazo por etapas; para cada persona, sus moderaciones en espera
// y sus próximas sesiones; para Ricardo, Luis y Sergio, las puestas tarde por aprobar. Ver docs/mis-pagos.md.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarDays, Check, ChevronRight, Clock, Loader2, Mic } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PLAZOS, TEXTO_PENDIENTE, TEXTO_PLAZO_CORTO, reglaDelDia, type MotivoPendiente } from '@/lib/cuentas/calendario';
import { redondear as redondearDos } from '@/lib/cuentas/reglas';
import { ALERTA, EXITO, IconoPago, PELIGRO, TEAL, dinero } from './EstadoDeCuenta';
import { Inicial } from './RegistrarModeracion';
import type { EnEspera, PorAprobar, ProximaSesion, SesionPendiente } from './tipos';

const MX = 'America/Mexico_City';
const diaCorto = (iso: string) => new Date(iso).toLocaleDateString('es-MX', { timeZone: MX, weekday: 'short' }).replace('.', '');
const numDia = (iso: string) => new Date(iso).toLocaleDateString('es-MX', { timeZone: MX, day: 'numeric' });
const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-MX', { timeZone: MX, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const fechaCorta = (iso: string) => new Date(iso).toLocaleDateString('es-MX', { timeZone: MX, day: 'numeric', month: 'short' }).replace('.', '');
const fechaDia = (dia: string) => new Date(`${dia}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }).replace('.', '');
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
export function EnEsperaYProximas({ enEspera, proximas, propia }: { enEspera: EnEspera[]; proximas: ProximaSesion[]; propia: boolean }) {
  if (enEspera.length === 0 && proximas.length === 0) return null;
  const explica = (m: EnEspera) => {
    if (m.motivo === 'tarde') return 'El moderador se puso tarde en el calendario.';
    if (m.origen === 'pago') return m.nota ?? 'Lo mandó quien lidera el proyecto.';
    return 'La mandó quien lidera el proyecto.';
  };
  return (
    <div className="space-y-4">
      {enEspera.length > 0 && (
        <section>
          <h2 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5">Esperando visto bueno</h2>
          <div className="rounded-2xl border border-[#DC7A09]/35 bg-[#DC7A09]/[0.04] divide-y divide-border overflow-hidden">
            {enEspera.map((m) => (
              <div key={m.id} className="flex items-center gap-3 px-3.5 py-2.5">
                <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                  style={{ background: `${m.motivo === 'tarde' ? PELIGRO : ALERTA}1a`, color: m.motivo === 'tarde' ? PELIGRO : ALERTA }}>
                  {m.origen === 'pago' ? <IconoPago tipo={m.titulo} /> : <Mic className="w-[18px] h-[18px]" />}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold truncate">{[m.titulo, m.codigo].filter(Boolean).join(', ')}</span>
                  <span className="block text-[11px] text-muted-foreground line-clamp-2">{fechaDia(m.fecha)}. {explica(m)}</span>
                </span>
                <span className="text-right shrink-0 leading-tight">
                  <span className="block text-sm font-bold tabular-nums text-muted-foreground">{m.monto != null ? dinero(m.monto) : 'Por definir'}</span>
                  <span className="block text-[10px] text-muted-foreground flex items-center gap-1 justify-end"><Clock className="w-3 h-3" /> esperando</span>
                </span>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground mt-1.5 px-1">
            Cuenta cuando Ricardo, Luis o Sergio {propia ? 'lo aprueban; te' : 'lo aprueban; le'} llega un aviso. Si no se aprueba, no se paga.
          </p>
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

/** Lo que se pone al aprobar: el precio de cada una (moderación mandada a mano) o el monto (pago). */
export interface Resolver { aprobar: boolean; precio?: number | null; monto?: number | null }
const numero = (t: string) => {
  const n = Number(t.replace(/[$,\s]/g, ''));
  return t.trim() && Number.isFinite(n) && n > 0 ? n : null;
};
const QUE_ES: Record<string, (n: number) => string> = {
  pago: (n) => `${n} ${n === 1 ? 'pago sin monto' : 'pagos sin monto'}`,
  aprobacion: (n) => `${n} ${n === 1 ? 'moderación mandada' : 'moderaciones mandadas'}`,
  tarde: (n) => `${n} ${n === 1 ? 'puesta tarde' : 'puestas tarde'}`,
};
const claseDe = (m: PorAprobar) => (m.origen === 'pago' ? 'pago' : m.motivo);

/**
 * Para Ricardo, Luis y Sergio: todo lo que espera visto bueno. Pagos que mandó quien lidera (sin monto: se pone aquí), moderaciones mandadas a
 * mano (con el precio de su nivel, que se puede cambiar) y sesiones del calendario con el moderador puesto tarde (precio fijo). Aprobar = cuenta;
 * No pagar = no cuenta. Nadie aprueba lo suyo.
 */
export function PorAprobarLista({ lista, yoId, onResolver }: { lista: PorAprobar[]; yoId?: string; onResolver: (m: PorAprobar, r: Resolver) => Promise<void> }) {
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [importes, setImportes] = useState<Record<string, string>>({});
  const resolver = async (m: PorAprobar, r: Resolver) => {
    setOcupada(m.id);
    try { await onResolver(m, r); } finally { setOcupada(null); }
  };
  if (lista.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border p-6 text-center space-y-2">
        <span className="mx-auto w-10 h-10 rounded-full flex items-center justify-center text-white" style={{ background: EXITO }}><Check className="w-5 h-5" /></span>
        <p className="text-sm text-muted-foreground">No hay nada esperando. Aquí llega lo que mandan quienes lideran proyectos y las sesiones con el moderador puesto tarde.</p>
      </div>
    );
  }
  const cuenta = new Map<string, number>();
  for (const m of lista) cuenta.set(claseDe(m), (cuenta.get(claseDe(m)) ?? 0) + 1);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {(['pago', 'aprobacion', 'tarde'] as const).filter((k) => cuenta.get(k)).map((k) => (
          <span key={k} className="rounded-full px-2.5 py-1 text-xs font-bold"
            style={{ background: `${k === 'tarde' ? PELIGRO : k === 'pago' ? ALERTA : TEAL}14`, color: k === 'tarde' ? PELIGRO : k === 'pago' ? ALERTA : TEAL }}>
            {QUE_ES[k](cuenta.get(k)!)}
          </span>
        ))}
      </div>
      <p className="text-xs text-muted-foreground px-1">
        Si lo apruebas, cuenta en la cuenta de esa persona con el monto que quede aquí; si no, no se paga. En los dos casos le llega un aviso.
      </p>
      <div className="rounded-2xl border border-border bg-card divide-y divide-border overflow-hidden">
        {lista.map((m) => {
          const esPago = m.origen === 'pago';
          const editable = !m.fijo;
          const texto = importes[m.id] ?? (esPago || m.precio == null ? '' : String(m.precio));
          const valor = numero(texto);
          const total = esPago ? valor : valor != null ? redondearDos(valor * m.cantidad) : null;
          const listo = !editable ? m.monto != null : valor != null;
          const color = m.motivo === 'tarde' ? PELIGRO : esPago ? ALERTA : TEAL;
          const mia = m.userId === yoId;
          return (
            <div key={m.id} className="px-3.5 py-3 space-y-2.5">
              <div className="flex items-center gap-3">
                <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: `${color}1a`, color }}>
                  {esPago ? <IconoPago tipo={m.tipo} /> : <Mic className="w-[18px] h-[18px]" />}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[15px] font-semibold leading-tight truncate">{m.persona}</span>
                  <span className="block text-xs text-muted-foreground mt-0.5 truncate">
                    {[m.motivo === 'tarde' ? (m.nombre ?? m.titulo) : m.titulo, m.codigo, m.inicio ? fechaCorta(m.inicio) : fechaDia(m.fecha)].filter(Boolean).join(', ')}
                  </span>
                </span>
                {!editable && <span className="text-[15px] font-bold tabular-nums shrink-0" style={{ color: TEAL }}>{m.monto != null ? dinero(m.monto) : ''}</span>}
              </div>
              {m.motivo === 'tarde' ? (
                <p className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: `${PELIGRO}1A`, color: PELIGRO }}>
                    {m.puestoAt ? `Moderador puesto el ${fechaCorta(m.puestoAt)}` : 'Moderador puesto tarde'}
                  </span>
                  {m.limite && <span className="text-muted-foreground">el plazo era el {fechaCorta(m.limite)}</span>}
                </p>
              ) : (
                <div className="rounded-xl bg-muted/50 px-3 py-2 text-[13px] leading-snug">
                  {m.nota && <p className="line-clamp-3">{m.nota}</p>}
                  <p className="text-[11px] text-muted-foreground mt-0.5">Lo mandó {m.mandadoPor ?? 'quien lidera el proyecto'}</p>
                </div>
              )}
              {mia ? (
                <p className="text-xs text-muted-foreground">Es tuyo: lo aprueba alguien más de Ricardo, Luis o Sergio.</p>
              ) : (
                <>
                  {editable && (
                    <div className="flex items-center gap-2">
                      <label htmlFor={`imp-${m.id}`} className="text-xs font-semibold shrink-0 w-[4.5rem] leading-tight">{esPago ? 'Monto' : 'Cada una'}</label>
                      <Input id={`imp-${m.id}`} inputMode="decimal" value={texto} placeholder={esPago ? '¿Cuánto?' : '$0'}
                        onChange={(e) => setImportes((x) => ({ ...x, [m.id]: e.target.value }))}
                        className={`h-10 rounded-xl text-right tabular-nums font-semibold ${esPago ? 'flex-1' : 'w-24'}`} />
                      {!esPago && (
                        <span className="flex-1 text-right text-sm tabular-nums text-muted-foreground whitespace-nowrap">
                          × {m.cantidad} = <b style={{ color: TEAL }}>{total != null ? dinero(total) : '$0'}</b>
                        </span>
                      )}
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <Button variant="outline" disabled={!!ocupada} onClick={() => void resolver(m, { aprobar: false })}>No pagar</Button>
                    <Button disabled={!!ocupada || !listo} onClick={() => void resolver(m, { aprobar: true, ...(esPago ? { monto: valor } : editable ? { precio: valor } : {}) })}
                      className="bg-[#0F3D4D] hover:bg-[#0F3D4D]/90 text-white gap-1.5">
                      {ocupada === m.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Aprobar
                    </Button>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
