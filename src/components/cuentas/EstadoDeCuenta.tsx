// La cuenta de pagos adicionales de una persona (dic 2026): lo grande arriba (por pagar o adelantado), lo ganado en una barra partida por
// origen (moderaciones, management, pagos directos) contra lo pagado, y abajo cada movimiento por mes. Lo usan «Mis pagos» y, al abrir a
// alguien, «Pagos del equipo». Ver docs/mis-pagos.md.
import { useMemo, useState } from 'react';
import { Award, BriefcaseBusiness, CircleDashed, Clapperboard, HandCoins, Mic, Wallet, Zap } from 'lucide-react';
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
  const partes = [
    ...ORIGENES.map((o) => ({ ...o, monto: c.porOrigen[o.clave] })),
    { clave: 'antes', nombre: 'De antes', color: 'hsl(var(--muted-foreground))', monto: Math.max(c.saldoInicial, 0) },
  ].filter((x) => x.monto > 0);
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
        <div>
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-sm font-semibold">Ganado</span>
            <span className="text-base font-bold tabular-nums">{dinero(ganadoTotal)}</span>
          </div>
          <div className="h-2.5 rounded-full bg-muted mt-1 overflow-hidden flex gap-px" role="presentation">
            {partes.map((x) => (
              <div key={x.clave} className="h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${(x.monto / tope) * 100}%`, minWidth: 4, background: x.color }} />
            ))}
          </div>
          {partes.length > 0 ? (
            <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1.5">
              {partes.map((x) => (
                <span key={x.clave} className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ background: x.color }} />
                  {x.nombre} <b className="text-foreground tabular-nums">{dinero(x.monto)}</b>
                </span>
              ))}
            </div>
          ) : <p className="text-[11px] text-muted-foreground mt-0.5">Moderaciones, management y otros pagos</p>}
        </div>
        <Barra etiqueta="Pagado" ayuda={c.fijoDelMes > 0 ? `${propia ? 'Tu' : 'Su'} fijo a cuenta: ${dinero(c.fijoDelMes)} al mes` : `Lo que se ${propia ? 'te' : 'le'} ha pagado a cuenta`} monto={pagadoTotal} tope={tope} color={TEAL} />
        {c.saldoInicial !== 0 && (
          <p className="text-[11px] text-muted-foreground">
            Incluye {c.saldoInicial > 0 ? `${dinero(c.saldoInicial)} a ${propia ? 'tu' : 'su'} favor` : `${dinero(-c.saldoInicial)} adelantados`} de antes de enero de 2027.
          </p>
        )}
        {c.otrasMonedas.map((o) => (
          <p key={o.moneda} className="text-xs text-muted-foreground">Además, management en {o.moneda}: <span className="font-semibold text-foreground tabular-nums">{dinero(o.acumulado, o.moneda)}</span> por pagar.</p>
        ))}
      </div>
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

/** De dónde viene lo ganado, con su color (el mismo en la barra, los filtros y el ícono de cada movimiento). */
export const ORIGENES = [
  { clave: 'moderacion', nombre: 'Moderaciones', color: ORO },
  { clave: 'management', nombre: 'Management', color: INFO },
  { clave: 'pago', nombre: 'Otros pagos', color: EXITO },
] as const;

type Filtro = 'todo' | 'moderacion' | 'management' | 'pago' | 'pagado';
const FILTROS: { clave: Filtro; nombre: string }[] = [
  { clave: 'todo', nombre: 'Todo' }, ...ORIGENES.map((o) => ({ clave: o.clave as Filtro, nombre: o.nombre })), { clave: 'pagado', nombre: 'Pagado' },
];

/** Cada movimiento, del más nuevo al más viejo, por mes, con filtros por origen (solo los que tienen algo). Tocar uno que se pueda corregir lo abre. */
export function Movimientos({ datos, onAbrir, puedeAbrir }: { datos: CuentaDePersona; onAbrir?: (m: Movimiento) => void; puedeAbrir?: (m: Movimiento) => boolean }) {
  const [filtro, setFiltro] = useState<Filtro>('todo');
  const deFiltro = (m: Movimiento, f: Filtro) => (f === 'todo' ? true : f === 'pagado' ? m.lado === 'recibido' : m.tipo === f);
  const filtros = FILTROS.filter((f) => f.clave === 'todo' || datos.cuenta.movimientos.some((m) => deFiltro(m, f.clave)));
  const lista = useMemo(() => datos.cuenta.movimientos.filter((m) => deFiltro(m, filtro)), [datos, filtro]);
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
      {filtros.length > 2 && <div className="flex gap-1.5 overflow-x-auto -mx-1 px-1 pb-0.5" role="tablist" aria-label="Qué movimientos ver">
        {filtros.map((f) => (
          <button key={f.clave} role="tab" aria-selected={filtro === f.clave} onClick={() => setFiltro(f.clave)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-[13px] font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              filtro === f.clave ? 'bg-[#0F3D4D] text-white border-[#0F3D4D]' : 'bg-card text-foreground border-border hover:bg-muted/50'}`}>
            {f.nombre}
          </button>
        ))}
      </div>}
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
                    {(m.moderacion?.validadaPor || m.pago?.registradoPor) && (
                      <span className="block text-[11px] text-muted-foreground mt-0.5 truncate">Lo registró {m.moderacion?.validadaPor ?? m.pago?.registradoPor}</span>
                    )}
                  </span>
                  <span className="text-right shrink-0">
                    <span className="block text-[15px] font-bold tabular-nums" style={{ color: m.lado === 'ganado' ? EXITO : TEAL }}>
                      {`${m.lado === 'ganado' ? '+' : ''}${dinero(m.monto, m.moneda)}`}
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
  if (m.tipo === 'pago') return <span className={base} style={{ background: `${EXITO}1a`, color: EXITO }}><IconoPago tipo={m.pago?.tipo} /></span>;
  if (m.tipo === 'fijo') return <span className={base} style={{ background: `${TEAL}14`, color: TEAL }}><Wallet className="w-[18px] h-[18px]" /></span>;
  return <span className={base} style={{ background: 'hsl(var(--muted))', color: 'hsl(var(--muted-foreground))' }}><CircleDashed className="w-[18px] h-[18px]" /></span>;
}

export function IconoPago({ tipo, className = 'w-[18px] h-[18px]' }: { tipo?: string; className?: string }) {
  if (tipo === 'Producción') return <Clapperboard className={className} />;
  if (tipo === 'Bono') return <Award className={className} />;
  if (tipo === 'Extra') return <Zap className={className} />;
  return <HandCoins className={className} />;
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
