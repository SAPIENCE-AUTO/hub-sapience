// «Mis pagos», apartado Nómina (dic 2026): lo cobrado en el año en grande, cada recibo de la quincena con su neto, y al abrirlo el desglose y
// los archivos para bajar. Sergio: cada quien ve «recibos para bajar, neto de cada pago, desglose, total del año». Ver docs/mis-pagos.md.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronRight, ReceiptText } from 'lucide-react';
import { getMiNomina } from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useAtrasCierra } from '@/hooks/useAtrasCierra';
import { ORO, TEAL, dinero } from '@/components/cuentas/EstadoDeCuenta';
import { textoPeriodo, totalesDelAnio } from '@/lib/nomina/cfdi';
import { ReciboDetalle } from './ReciboDetalle';
import type { ReciboNomina } from './tipos';

const MES = (f: string) => {
  const t = new Date(`${f}T12:00:00`).toLocaleDateString('es-MX', { month: 'long', year: 'numeric' });
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const diaMes = (f: string) => new Date(`${f}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });

export function MiNomina({ userId, compacta, propia }: { userId?: string | null; compacta: boolean; propia: boolean }) {
  const [recibos, setRecibos] = useState<ReciboNomina[] | null>(null);
  const [sinTablas, setSinTablas] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [anio, setAnio] = useState<number | null>(null);
  const [abierto, setAbierto] = useState<ReciboNomina | null>(null);

  const cargar = useCallback(async () => {
    try {
      const r = await getMiNomina(userId ? { userId } : {});
      setRecibos(r.recibos);
      setSinTablas(r.sinTablas);
      setError(null);
    } catch (e) {
      setError((e as Error).message || 'No se pudo cargar.');
    }
  }, [userId]);
  useEffect(() => { setRecibos(null); setAnio(null); void cargar(); }, [cargar]);
  useAtrasCierra(!!abierto, () => setAbierto(null));

  const anios = useMemo(() => [...new Set((recibos ?? []).map((r) => Number(r.fechaPago.slice(0, 4))))].sort((a, b) => b - a), [recibos]);
  const elegido = anio ?? anios[0] ?? null;
  const delAnio = useMemo(() => (recibos ?? []).filter((r) => elegido != null && r.fechaPago.startsWith(String(elegido))), [recibos, elegido]);
  const totales = useMemo(() => (elegido == null ? null : totalesDelAnio(recibos ?? [], elegido)), [recibos, elegido]);
  const porMes = useMemo(() => {
    const m = new Map<string, ReciboNomina[]>();
    for (const r of delAnio) {
      const k = r.fechaPago.slice(0, 7);
      m.set(k, [...(m.get(k) ?? []), r]);
    }
    return [...m.entries()];
  }, [delAnio]);

  if (error) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 text-center space-y-3">
        <p className="text-sm">{error}</p>
        <Button variant="outline" onClick={() => void cargar()}>Intentar otra vez</Button>
      </div>
    );
  }
  if (!recibos) return <div className="space-y-3"><Skeleton className="h-40 rounded-2xl" /><Skeleton className="h-48 rounded-2xl" /></div>;
  if (sinTablas || recibos.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border p-6 text-center space-y-2">
        <ReceiptText className="w-8 h-8 mx-auto text-muted-foreground" />
        <p className="font-semibold">{propia ? 'Aquí van a aparecer tus recibos de nómina' : 'Todavía no tiene recibos de nómina'}</p>
        <p className="text-sm text-muted-foreground">Cada quincena, con cuánto {propia ? 'te depositaron' : 'se le depositó'}, el desglose y el PDF y el XML para bajar.</p>
      </div>
    );
  }

  const ganado = totales ? totales.percepciones : 0;
  const partNeto = ganado > 0 ? Math.min(100, Math.round(((totales?.neto ?? 0) / ganado) * 100)) : 0;
  return (
    <div className="space-y-4">
      {anios.length > 1 && (
        <div className="flex gap-1.5" role="tablist" aria-label="Año">
          {anios.map((a) => (
            <button key={a} role="tab" aria-selected={a === elegido} onClick={() => setAnio(a)}
              className={`rounded-full px-3.5 py-1.5 text-sm font-medium border tabular-nums ${a === elegido ? 'bg-[#0F3D4D] text-white border-[#0F3D4D]' : 'bg-card border-border hover:bg-muted/50'}`}>
              {a}
            </button>
          ))}
        </div>
      )}

      {totales && (
        <section className="rounded-2xl overflow-hidden border border-border bg-card">
          <div className="px-4 py-4 text-white" style={{ background: TEAL }}>
            <p className="text-xs font-semibold uppercase tracking-wider text-white/70">Cobrado en {elegido}</p>
            <p className={`${compacta ? 'text-4xl' : 'text-[42px]'} font-bold leading-none tabular-nums mt-1`} style={{ color: ORO }}>{dinero(totales.neto)}</p>
            <p className="text-[13px] text-white/80 mt-2">{totales.recibos} {totales.recibos === 1 ? 'recibo' : 'recibos'}, ya con los descuentos de ley.</p>
          </div>
          <div className="px-4 py-3.5 space-y-2">
            <div className="h-2.5 rounded-full overflow-hidden flex bg-[#D32222]/25" role="img" aria-label={`De lo ganado, ${partNeto} % llegó a la cuenta`}>
              <span className="h-full rounded-full" style={{ width: `${partNeto}%`, background: '#257E55' }} />
            </div>
            <div className="flex justify-between gap-3 text-xs">
              <span className="text-muted-foreground">Ganado <b className="text-foreground tabular-nums">{dinero(totales.percepciones)}</b></span>
              <span className="text-muted-foreground">Descuentos <b className="text-foreground tabular-nums">{dinero(totales.deducciones)}</b></span>
            </div>
          </div>
        </section>
      )}

      {porMes.map(([mes, lista]) => (
        <section key={mes} className="space-y-1.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-1">{MES(`${mes}-01`)}</h3>
          <div className="rounded-2xl border border-border bg-card divide-y divide-border overflow-hidden">
            {lista.map((r) => (
              <button key={r.id} onClick={() => setAbierto(r)}
                className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-muted/40 active:bg-muted/60 focus-visible:outline-none focus-visible:bg-muted/50">
                <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: `${TEAL}14`, color: TEAL }}>
                  <ReceiptText className="w-[18px] h-[18px]" />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[15px] font-semibold leading-tight">{textoPeriodo(r.periodoInicio, r.periodoFin).replace(/ \d{4}$/, '')}</span>
                  <span className="block text-xs text-muted-foreground mt-0.5">
                    Pagado el {diaMes(r.fechaPago)}
                    {r.tipoNomina === 'Extraordinaria' && <span className="ml-1.5 rounded-full px-1.5 py-px text-[10px] font-semibold bg-[#F4C025]/25 text-[#7a5d00] dark:text-[#F4C025]">Extraordinaria</span>}
                  </span>
                </span>
                <span className="text-base font-bold tabular-nums shrink-0">{dinero(r.neto, r.moneda)}</span>
                <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
              </button>
            ))}
          </div>
        </section>
      ))}

      <ReciboDetalle recibo={abierto} compacta={compacta} onCerrar={() => setAbierto(null)} />
    </div>
  );
}
