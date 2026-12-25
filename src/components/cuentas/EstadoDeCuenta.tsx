// El estado de cuenta de una persona (dic 2026): lo grande arriba (por pagar o adelantado, con lo acumulado contra lo pagado en dos barras) y
// abajo cada movimiento por mes. Lo usan «Mis pagos» y, al abrir a alguien, «Pagos del equipo». Ver docs/mis-pagos.md.
import { useMemo, useState } from 'react';
import { BriefcaseBusiness, CheckCircle2, CircleDashed, Clock3, Mic, Undo2, Wallet } from 'lucide-react';
import { cuantasDe, nombreDelMes, type Movimiento } from '@/lib/cuentas/reglas';
import type { CuentaDePersona, EnCamino } from './tipos';

export const TEAL = '#0F3D4D';
export const ORO = '#F4C025';
export const EXITO = '#257E55';
export const ALERTA = '#DC7A09';
export const PELIGRO = '#D32222';
export const INFO = '#1795D3';

export function dinero(n: number, moneda: string = 'MXN'): string {
  return new Intl.NumberFormat('es-MX', {
    style: 'currency', currency: moneda === 'USD' ? 'USD' : moneda === 'EUR' ? 'EUR' : 'MXN',
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2,
  }).format(n);
}
const fechaCorta = (f: string) => new Date(`${f}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
export const fechaLarga = (f: string) => new Date(`${f}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' });

/** El resumen grande. `quien` cambia el texto: «tu» en Mis pagos, el nombre en Pagos del equipo. */
export function ResumenGrande({ datos, compacta, propia }: { datos: CuentaDePersona; compacta: boolean; propia: boolean }) {
  const c = datos.cuenta;
  const aFavor = c.saldo >= 0;
  const tope = Math.max(c.acumulado + Math.max(c.saldoInicial, 0), c.pagado + Math.max(-c.saldoInicial, 0), 1);
  const ganadoTotal = c.acumulado + Math.max(c.saldoInicial, 0);
  const pagadoTotal = c.pagado + Math.max(-c.saldoInicial, 0);
  return (
    <section className="rounded-2xl overflow-hidden border border-border bg-card">
      <div className="px-4 py-4 text-white" style={{ background: TEAL }}>
        <p className="text-xs font-semibold uppercase tracking-wider text-white/70">{aFavor ? 'Por pagar' : 'Llevas adelantado'}</p>
        <p className={`${compacta ? 'text-4xl' : 'text-[42px]'} font-bold leading-none tabular-nums mt-1`} style={{ color: aFavor ? ORO : '#fff' }}>
          {dinero(Math.abs(c.saldo))}
        </p>
        <p className="text-[13px] text-white/80 mt-2 leading-snug">
          {aFavor
            ? (c.saldo > 0 ? `Se paga en el corte del trimestre, el ${fechaLarga(c.trimestre.fin)}.` : 'Vas al día: lo ganado y lo pagado van parejos.')
            : 'Se te ha pagado más de lo que llevas ganado. No regresas nada: lo que vayas ganando lo cubre.'}
        </p>
      </div>
      <div className="px-4 py-3.5 space-y-2.5">
        <Barra etiqueta="Acumulado" ayuda="Lo ganado: moderaciones validadas y management cerrado" monto={ganadoTotal} tope={tope} color={EXITO} />
        <Barra etiqueta="Pagado" ayuda={c.fijoDelMes > 0 ? `Tu fijo a cuenta: ${dinero(c.fijoDelMes)} al mes` : 'Lo que se te ha pagado a cuenta'} monto={pagadoTotal} tope={tope} color={TEAL} />
        {c.saldoInicial !== 0 && (
          <p className="text-[11px] text-muted-foreground">
            Incluye {c.saldoInicial > 0 ? `${dinero(c.saldoInicial)} a ${propia ? 'tu' : 'su'} favor` : `${dinero(-c.saldoInicial)} adelantados`} de antes de enero de 2027.
          </p>
        )}
        {c.otrasMonedas.map((o) => (
          <p key={o.moneda} className="text-xs text-muted-foreground">Además, management en {o.moneda}: <span className="font-semibold text-foreground tabular-nums">{dinero(o.acumulado, o.moneda)}</span> por pagar.</p>
        ))}
      </div>
      {(c.porValidar.cuantas > 0 || c.rechazadas > 0) && (
        <div className="px-4 pb-3.5 flex flex-wrap gap-2">
          {c.porValidar.cuantas > 0 && (
            <Pastilla color={ALERTA} icono={<Clock3 className="w-3.5 h-3.5" />}>
              {c.porValidar.cuantas} por validar{c.porValidar.monto > 0 ? `, ${dinero(c.porValidar.monto)}` : ''}
            </Pastilla>
          )}
          {c.rechazadas > 0 && <Pastilla color={PELIGRO} icono={<Undo2 className="w-3.5 h-3.5" />}>{c.rechazadas} {c.rechazadas === 1 ? 'regresada' : 'regresadas'} para corregir</Pastilla>}
        </div>
      )}
      <div className="px-4 py-2.5 border-t border-border bg-muted/30 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>Corte de {c.trimestre.etiqueta.charAt(0).toLowerCase() + c.trimestre.etiqueta.slice(1)}: ganado <b className="text-foreground tabular-nums">{dinero(c.trimestre.acumulado)}</b>, pagado <b className="text-foreground tabular-nums">{dinero(c.trimestre.pagado)}</b></span>
        <span>Nivel: <b className="text-foreground">{datos.persona.nivel ?? 'sin asignar'}</b></span>
      </div>
    </section>
  );
}

function Barra({ etiqueta, ayuda, monto, tope, color }: { etiqueta: string; ayuda: string; monto: number; tope: number; color: string }) {
  const ancho = Math.max(monto > 0 ? 3 : 0, Math.round((monto / tope) * 100));
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-semibold">{etiqueta}</span>
        <span className="text-base font-bold tabular-nums">{dinero(monto)}</span>
      </div>
      <div className="h-2.5 rounded-full bg-muted mt-1 overflow-hidden" role="presentation">
        <div className="h-full rounded-full" style={{ width: `${ancho}%`, background: color }} />
      </div>
      <p className="text-[11px] text-muted-foreground mt-0.5">{ayuda}</p>
    </div>
  );
}

export function Pastilla({ color, icono, children }: { color: string; icono?: React.ReactNode; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold" style={{ color, background: `${color}14`, border: `1px solid ${color}40` }}>
      {icono}{children}
    </span>
  );
}

export function EstadoPastilla({ estado }: { estado: string }) {
  if (estado === 'Validada') return <Pastilla color={EXITO} icono={<CheckCircle2 className="w-3.5 h-3.5" />}>Validada</Pastilla>;
  if (estado === 'Rechazada') return <Pastilla color={PELIGRO} icono={<Undo2 className="w-3.5 h-3.5" />}>Regresada</Pastilla>;
  return <Pastilla color={ALERTA} icono={<Clock3 className="w-3.5 h-3.5" />}>Por validar</Pastilla>;
}

type Filtro = 'todo' | 'moderacion' | 'management' | 'pagos';
const FILTROS: { clave: Filtro; nombre: string }[] = [
  { clave: 'todo', nombre: 'Todo' }, { clave: 'moderacion', nombre: 'Moderaciones' }, { clave: 'management', nombre: 'Management' }, { clave: 'pagos', nombre: 'Pagos' },
];

/** Cada movimiento, del más nuevo al más viejo, por mes. Tocar una moderación propia sin validar la abre para corregirla. */
export function Movimientos({ datos, onAbrir, puedeAbrir }: { datos: CuentaDePersona; onAbrir?: (m: Movimiento) => void; puedeAbrir?: (m: Movimiento) => boolean }) {
  const [filtro, setFiltro] = useState<Filtro>('todo');
  const lista = useMemo(() => datos.cuenta.movimientos.filter((m) =>
    filtro === 'todo' ? true : filtro === 'pagos' ? m.lado === 'recibido' : m.tipo === filtro), [datos, filtro]);
  const porMes = useMemo(() => {
    const grupos: { mes: string; movimientos: Movimiento[] }[] = [];
    for (const m of lista) {
      const mes = m.fecha.slice(0, 7);
      const g = grupos[grupos.length - 1];
      if (g && g.mes === mes) g.movimientos.push(m);
      else grupos.push({ mes, movimientos: [m] });
    }
    return grupos;
  }, [lista]);
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Movimientos</h2>
      </div>
      <div className="flex gap-1.5 overflow-x-auto -mx-1 px-1 pb-0.5" role="tablist" aria-label="Qué movimientos ver">
        {FILTROS.map((f) => (
          <button key={f.clave} role="tab" aria-selected={filtro === f.clave} onClick={() => setFiltro(f.clave)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-[13px] font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              filtro === f.clave ? 'bg-[#0F3D4D] text-white border-[#0F3D4D]' : 'bg-card text-foreground border-border hover:bg-muted/50'}`}>
            {f.nombre}
          </button>
        ))}
      </div>
      {porMes.length === 0 ? (
        <p className="text-sm text-muted-foreground py-6 text-center">Todavía no hay movimientos aquí.</p>
      ) : porMes.map((g) => (
        <div key={g.mes}>
          <p className="text-xs font-semibold text-muted-foreground mb-1.5 first-letter:uppercase">{nombreDelMes(g.mes)}</p>
          <div className="rounded-2xl border border-border bg-card divide-y divide-border overflow-hidden">
            {g.movimientos.map((m) => {
              const abre = !!onAbrir && (puedeAbrir ? puedeAbrir(m) : false);
              const Cont = abre ? 'button' : 'div';
              return (
                <Cont key={m.id} {...(abre ? { onClick: () => onAbrir!(m), type: 'button' as const } : {})}
                  className={`w-full flex items-start gap-3 px-3.5 py-3 text-left ${abre ? 'hover:bg-muted/40 active:bg-muted/60 focus-visible:outline-none focus-visible:bg-muted/50' : ''}`}>
                  <IconoMovimiento m={m} />
                  <span className="flex-1 min-w-0">
                    <span className="block text-[15px] font-semibold leading-tight">{m.titulo}</span>
                    <span className="block text-xs text-muted-foreground mt-0.5 truncate">{[fechaCorta(m.fecha), m.detalle].filter(Boolean).join(', ')}</span>
                    {m.estado && m.estado !== 'Validada' && (
                      <span className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        <EstadoPastilla estado={m.estado} />
                        {m.estado === 'Rechazada' && m.moderacion?.motivo && <span className="text-xs text-[#D32222]">«{m.moderacion.motivo}»</span>}
                        {m.estado === 'Por validar' && m.moderacion && (
                          <span className="text-[11px] text-muted-foreground">
                            {m.moderacion.liderId && m.moderacion.liderId !== m.moderacion.userId && m.moderacion.lider ? `La valida ${m.moderacion.lider}` : 'La validan Ricardo, Luis o Sergio'}
                          </span>
                        )}
                      </span>
                    )}
                  </span>
                  <span className="text-right shrink-0">
                    <span className={`block text-[15px] font-bold tabular-nums ${m.estado && m.estado !== 'Validada' ? 'text-muted-foreground' : ''}`}
                      style={m.estado && m.estado !== 'Validada' ? undefined : { color: m.lado === 'ganado' ? EXITO : TEAL }}>
                      {m.monto == null ? 'Sin precio' : `${m.lado === 'ganado' ? '+' : ''}${dinero(m.monto, m.moneda)}`}
                    </span>
                    {m.lado === 'recibido' && <span className="block text-[11px] text-muted-foreground mt-0.5">Pagado</span>}
                  </span>
                </Cont>
              );
            })}
          </div>
        </div>
      ))}
    </section>
  );
}

function IconoMovimiento({ m }: { m: Movimiento }) {
  const base = 'w-9 h-9 rounded-full flex items-center justify-center shrink-0';
  if (m.tipo === 'moderacion') return <span className={base} style={{ background: `${ORO}33`, color: TEAL }}><Mic className="w-[18px] h-[18px]" /></span>;
  if (m.tipo === 'management') return <span className={base} style={{ background: `${INFO}1f`, color: INFO }}><BriefcaseBusiness className="w-[18px] h-[18px]" /></span>;
  if (m.tipo === 'fijo') return <span className={base} style={{ background: `${TEAL}14`, color: TEAL }}><Wallet className="w-[18px] h-[18px]" /></span>;
  return <span className={base} style={{ background: 'hsl(var(--muted))', color: 'hsl(var(--muted-foreground))' }}><CircleDashed className="w-[18px] h-[18px]" /></span>;
}

/** El management todavía sin cerrar: se ve para que la persona sepa que viene, pero no cuenta hasta que se cierra. */
export function ManagementEnCamino({ enCamino }: { enCamino: EnCamino[] }) {
  if (enCamino.length === 0) return null;
  return (
    <section>
      <h2 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5">Management en camino</h2>
      <div className="rounded-2xl border border-dashed border-[#1795D3]/50 bg-[#1795D3]/[0.04] divide-y divide-border overflow-hidden">
        {enCamino.map((g) => (
          <div key={g.repartoId} className="flex items-center gap-3 px-3.5 py-2.5">
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-semibold">{g.codigo}{g.proyecto ? <span className="font-normal text-muted-foreground"> {g.proyecto}</span> : null}</span>
              <span className="block text-[11px] text-muted-foreground">{g.porcentaje} %{g.estado ? `, ${g.estado.toLowerCase()}` : ''}. Cuenta cuando se cierre.</span>
            </span>
            <span className="text-sm font-bold tabular-nums text-[#1795D3]">{dinero(g.monto, g.moneda)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

export { cuantasDe };
