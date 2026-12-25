// «Factura y pagos» dentro de la ventana de cada ODC (D1, 24-dic-2026): cuánto se debe, cuánto se pagó y cuánto falta, con
// una barra, la factura del proveedor (también la rechazada, con su motivo) y cada pago. Datos de getOdcFacturaYPagos;
// la regla del saldo está en src/lib/compras/saldoOdc.ts.
import type { ReactNode } from 'react';
import { CheckCircle2, FileText, Link2, Receipt } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { fmtCurrency } from '../../lib/format';
import { diaLocal, fechaCorta, hoyLocal } from '../../lib/compras/pasos';
import { servicioCompleto } from '../../lib/compras/anticipo';

const TEAL = '#0F3D4D';
const DORADO = '#F4C025';

type Factura = { id: string; numero?: string; estado?: string; monto?: number; moneda?: string; subtotal?: number; iva?: number; retencionIsr?: number; retencionIva?: number; neto: number; llego?: string; notaRevision?: string; comentarioProveedor?: string };
type Pago = { id: string; status?: string; amount?: number; currency?: string; paymentDate?: string; dueDate?: string; method?: string };
type Saldo = { seDebe: number; base: 'factura' | 'odc'; pagado: number; programado: number; falta: number; estado: 'sin_pagos' | 'parcial' | 'pagada'; retencionSinAnotar?: { monto: number; tipo: string } };
type Ligada = { id: string; poNumber: string; tipo?: string; status?: string; total: number; moneda: string; saldo: Saldo; concepto?: string; fecha?: string };

const ESTADO_FACTURA: Record<string, { texto: string; clase: string }> = {
  Validada: { texto: 'Revisada', clase: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' },
  Pendiente: { texto: 'Por revisar', clase: 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300' },
  'En revisión': { texto: 'Por revisar', clase: 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300' },
  Rechazada: { texto: 'Rechazada', clase: 'bg-destructive/10 text-destructive' },
};
const ESTADO_PAGO: Record<string, { texto: string; clase: string }> = {
  Realizado: { texto: 'Pagado', clase: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' },
  Programado: { texto: 'Programado', clase: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' },
  Cancelado: { texto: 'Cancelado', clase: 'bg-muted text-muted-foreground line-through' },
};

function Cifra({ titulo, valor, nota, clase = '' }: { titulo: string; valor: ReactNode; nota?: string; clase?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] text-muted-foreground uppercase tracking-wide font-medium">{titulo}</p>
      <p className={`text-base sm:text-lg font-bold tabular-nums leading-tight ${clase}`}>{valor}</p>
      {nota && <p className="text-[11px] text-muted-foreground leading-snug mt-0.5">{nota}</p>}
    </div>
  );
}

export function FacturaYPagos({ facturas, pagos, saldo, moneda, anticipos, descuentaEn, onAbrirOtra }: {
  facturas: Factura[] | null; pagos: Pago[]; saldo: Saldo | null; moneda: string;
  /** D6: los anticipos que descuenta esta orden. */
  anticipos?: Ligada[];
  /** D6: si esta ODC es un anticipo, la orden donde se descuenta. */
  descuentaEn?: Ligada;
  onAbrirOtra?: (id: string) => void;
}) {
  const hoy = hoyLocal();
  const dinero = (x?: number, m?: string) => fmtCurrency(x ?? 0, m || moneda);
  const dia = (f?: string) => { const d = diaLocal(f); return d ? fechaCorta(d, hoy) : ''; };
  const programados = pagos.filter((p) => p.status === 'Programado');
  const proximo = programados.map((p) => p.dueDate || p.paymentDate).filter(Boolean).sort()[0];

  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2">
        <Receipt className="w-3.5 h-3.5 text-muted-foreground" />
        <p className="text-[11px] text-muted-foreground uppercase tracking-wide font-medium">Factura y pagos</p>
      </div>

      {/* D6: los anticipos que descuenta esta orden (y todo junto), o la orden donde se descuenta este anticipo. */}
      {saldo && (anticipos?.length || descuentaEn) ? (() => {
        const lista = anticipos?.length ? anticipos : [descuentaEn!];
        const titulo = anticipos?.length
          ? (anticipos.length === 1 ? 'Descuenta este anticipo' : `Descuenta ${anticipos.length} anticipos`)
          : 'Este anticipo se descuenta en';
        const juntos = anticipos?.length && anticipos.every((a) => a.moneda === moneda)
          ? servicioCompleto([...anticipos.map((a) => a.saldo), saldo])
          : null;
        return (
          <div className="rounded-xl border border-violet-200 bg-violet-50/60 dark:border-violet-900 dark:bg-violet-950/20 px-4 py-3 space-y-2">
            <div className="flex items-center gap-2">
              <Link2 className="w-3.5 h-3.5 text-violet-700 dark:text-violet-300 shrink-0" />
              <span className="text-[11px] font-semibold uppercase tracking-wide text-violet-800 dark:text-violet-300">{titulo}</span>
            </div>
            {lista.map((o) => {
              const p = o.saldo;
              const chip = o.status === 'Cancelada' ? { texto: 'Cancelada', clase: 'bg-muted text-muted-foreground' }
                : p.estado === 'pagada' ? { texto: 'Pagada', clase: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' }
                : p.estado === 'parcial' ? { texto: `Pagado ${dinero(p.pagado, o.moneda)}`, clase: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' }
                : { texto: 'Sin pagar', clase: 'bg-muted text-muted-foreground' };
              return (
                <div key={o.id} className="space-y-0.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-sm font-semibold">{o.poNumber}</span>
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold leading-none whitespace-nowrap ${chip.clase}`}>{chip.texto}</span>
                    <span className="ml-auto text-sm font-bold tabular-nums">{dinero(p.seDebe, o.moneda)}</span>
                    {onAbrirOtra && (
                      <button type="button" className="text-xs font-medium text-violet-800 dark:text-violet-300 underline underline-offset-2 hover:opacity-70" onClick={() => onAbrirOtra(o.id)}>Abrir</button>
                    )}
                  </div>
                  {(o.concepto || o.fecha) && (
                    <p className="text-xs text-muted-foreground leading-snug line-clamp-2">
                      {[o.fecha ? fechaCorta(o.fecha, hoyLocal()) : '', o.concepto ?? ''].filter(Boolean).join(', ')}
                    </p>
                  )}
                </div>
              );
            })}
            {juntos && (
              <p className="text-xs text-muted-foreground leading-snug">
                Todo junto: se debe {dinero(juntos.seDebe)}, pagado {dinero(juntos.pagado)}, {juntos.falta > 0 ? `falta ${dinero(juntos.falta)}` : 'no falta nada'}.
              </p>
            )}
          </div>
        );
      })() : null}

      {saldo === null || facturas === null ? (
        <Skeleton className="h-28 w-full rounded-xl" />
      ) : (
        <div className="rounded-xl border border-border bg-card px-4 py-3.5 space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <Cifra titulo="Se debe" valor={dinero(saldo.seDebe)} nota={saldo.base === 'factura' ? 'según la factura' : 'según la ODC; falta la factura'} />
            <Cifra titulo="Pagado" valor={dinero(saldo.pagado)} clase={saldo.pagado > 0 ? 'text-[#0F3D4D] dark:text-sky-200' : 'text-muted-foreground'} />
            {saldo.estado === 'pagada'
              ? <Cifra titulo="Falta" valor={<span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="w-4 h-4" /> Nada</span>} />
              : <Cifra titulo="Falta" valor={dinero(saldo.falta)} clase={saldo.estado === 'parcial' ? 'text-amber-700 dark:text-amber-400' : ''} />}
          </div>
          {saldo.seDebe > 0 && (saldo.pagado > 0 || saldo.programado > 0 || saldo.estado === 'pagada') && (
            <div className="h-2.5 w-full rounded-full bg-muted overflow-hidden flex" aria-hidden>
              <span className="h-full" style={{ width: `${saldo.estado === 'pagada' ? 100 : Math.min(100, (100 * saldo.pagado) / saldo.seDebe)}%`, backgroundColor: saldo.estado === 'pagada' ? '#257E55' : TEAL }} />
              {saldo.estado !== 'pagada' && saldo.programado > 0 && (
                <span className="h-full" style={{ width: `${Math.min(100 - (100 * saldo.pagado) / saldo.seDebe, (100 * saldo.programado) / saldo.seDebe)}%`, backgroundColor: DORADO }} />
              )}
            </div>
          )}
          {saldo.estado !== 'pagada' && saldo.programado > 0 && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground leading-snug">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: DORADO }} aria-hidden />
              {dinero(saldo.programado)} programado{proximo ? ` para el ${dia(proximo)}` : ''}
            </p>
          )}
          {saldo.retencionSinAnotar && (
            <p className="text-xs text-muted-foreground leading-snug">
              Se pagó {dinero(saldo.retencionSinAnotar.monto)} menos que la factura: es la retención de {saldo.retencionSinAnotar.tipo}, que no se anotó en la factura.
            </p>
          )}
        </div>
      )}

      {facturas !== null && facturas.length === 0 && pagos.length === 0 && (
        <p className="text-sm text-muted-foreground">Todavía no llega la factura del proveedor ni hay pagos.</p>
      )}

      {facturas !== null && (
        facturas.length === 0 ? (
          pagos.length > 0 && <p className="text-sm text-muted-foreground">Todavía no llega la factura del proveedor.</p>
        ) : (
          <div className="rounded-xl border border-border divide-y divide-border overflow-hidden">
            {facturas.map((f) => {
              const e = ESTADO_FACTURA[f.estado ?? ''] ?? { texto: f.estado ?? 'Sin estado', clase: 'bg-muted text-muted-foreground' };
              const ret = (f.retencionIsr ?? 0) + (f.retencionIva ?? 0);
              const desglose = f.subtotal != null && f.iva != null
                ? `Subtotal ${dinero(f.subtotal, f.moneda)} más IVA ${dinero(f.iva, f.moneda)}${ret > 0 ? `, menos retenciones ${dinero(ret, f.moneda)}` : ''}`
                : '';
              return (
                <div key={f.id} className={`px-3.5 py-2.5 space-y-1 ${f.estado === 'Rechazada' ? 'bg-destructive/[0.03]' : ''}`}>
                  <div className="flex items-center gap-2">
                    <FileText className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                    <span className="text-sm font-medium truncate">Factura {f.numero || 'sin número'}</span>
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold leading-none ${e.clase}`}>{e.texto}</span>
                    <span className={`ml-auto text-sm font-bold tabular-nums ${f.estado === 'Rechazada' ? 'text-muted-foreground line-through' : ''}`}>{dinero(f.neto, f.moneda)}</span>
                  </div>
                  <p className="text-xs text-muted-foreground leading-snug pl-5">
                    {[f.llego ? `Llegó el ${dia(f.llego)}` : '', desglose].filter(Boolean).join('. ')}
                  </p>
                  {f.estado === 'Rechazada' && (
                    <p className="text-xs text-destructive leading-snug pl-5">
                      <span className="font-semibold">Se rechazó{f.notaRevision ? ':' : '.'}</span> {f.notaRevision ?? ''} Falta que el proveedor suba la correcta.
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )
      )}

      {facturas !== null && (
        pagos.length === 0 ? (
          facturas.length > 0 && <p className="text-sm text-muted-foreground">Sin pagos todavía.</p>
        ) : (
          <div className="rounded-xl border border-border divide-y divide-border overflow-hidden">
            {pagos.map((p) => {
              const e = ESTADO_PAGO[p.status ?? ''] ?? { texto: p.status ?? 'Sin estado', clase: 'bg-muted text-muted-foreground' };
              const cuando = p.status === 'Programado'
                ? (p.dueDate || p.paymentDate ? `para el ${dia(p.dueDate || p.paymentDate)}` : 'sin fecha')
                : p.paymentDate ? `el ${dia(p.paymentDate)}` : '';
              return (
                <div key={p.id} className="flex items-center gap-2 px-3.5 py-2.5 text-sm">
                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold leading-none ${e.clase}`}>{e.texto}</span>
                  <span className="text-muted-foreground text-xs truncate">{[cuando, p.method].filter(Boolean).join(', ')}</span>
                  <span className={`ml-auto font-bold tabular-nums ${p.status === 'Cancelado' ? 'text-muted-foreground line-through' : ''}`}>{dinero(p.amount, p.currency)}</span>
                </div>
              );
            })}
          </div>
        )
      )}
    </section>
  );
}
