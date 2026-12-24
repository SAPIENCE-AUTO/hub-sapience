import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { getCobranzaDeals, getCollectionProcesses } from 'zite-endpoints-sdk';
import { useAuth } from 'zite-auth-sdk';
import { fmtCurrency } from '@/lib/format';
import { hoyLocal, normalizarMoneda, soloFecha, vencimientoParaLista } from '@/lib/cobranza/resumen';
import { montoSinIva, resumenDeDeal, type DealFacturable, type FacturaSuma } from '@/lib/cobranza/porDeal';
import Pastilla from '@/components/clientes/Pastilla';
import BarraAvance, { LeyendaBarra } from './BarraAvance';
import FacturaDetalle from './FacturaDetalle';
import RegistrarFacturaDialog from './RegistrarFacturaDialog';
import { TRAMO_UI, fechaCorta } from './tramos';
import { puedeVerCobranza } from '@/lib/cobranza/acceso';

interface FacturaFila extends FacturaSuma {
  id: string;
  invoiceNumber?: string;
  invoiceCreatedAt?: string;
  client?: string;
  legalName?: string;
  clientPo?: string;
  billingEntityName?: string;
}

interface Props {
  /** El deal cuya facturación se muestra; o, desde la pestaña de un proyecto, el código del proyecto (se toma el deal al que pertenece). */
  dealId?: string;
  projectCode?: string;
  /** Se llama después de registrar o cambiar una factura, para que la pantalla de afuera se refresque. */
  onChanged?: () => void;
}

function Cifra({ etiqueta, valor, nota, rojo }: { etiqueta: string; valor: React.ReactNode; nota?: React.ReactNode; rojo?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] text-muted-foreground uppercase tracking-wide font-medium">{etiqueta}</p>
      <p className={`text-[17px] font-semibold tabular-nums leading-tight mt-0.5 ${rojo ? 'text-destructive' : ''}`}>{valor}</p>
      {nota && <p className="text-[11px] text-muted-foreground mt-0.5">{nota}</p>}
    </div>
  );
}

// La facturación de un deal: su precio (sin IVA) contra lo facturado, cobrado, por cobrar y por facturar, y sus facturas — cada una con su propio seguimiento de cobro.
// Se usa en la pestaña «Facturación» del deal, en la pestaña Cobranza de un proyecto y desde la pantalla general.
export default function FacturasDelDeal({ dealId, projectCode, onChanged }: Props) {
  const { user } = useAuth();
  const canEdit = puedeVerCobranza(user as any);
  const hoy = useMemo(() => hoyLocal(), []);

  const [deal, setDeal] = useState<DealFacturable | null | undefined>(undefined);
  const [empresas, setEmpresas] = useState<{ id: string; name: string }[]>([]);
  const [facturas, setFacturas] = useState<FacturaFila[]>([]);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [registrando, setRegistrando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    try {
      const d = await getCobranzaDeals(dealId ? { dealId } : { projectCode });
      const encontrado: DealFacturable | null = d.deals[0] ?? null;
      setDeal(encontrado);
      setEmpresas(d.billingEntities);
      if (encontrado) {
        const l = await getCollectionProcesses({ dealId: encontrado.id, includeCancelled: true });
        setFacturas(l.processes);
      } else {
        setFacturas([]);
      }
      setError(null);
    } catch (e: unknown) {
      setDeal(null);
      setError((e as Error).message ?? 'No se pudo cargar la facturación');
    }
  }, [dealId, projectCode]);

  useEffect(() => { setDeal(undefined); setAbierta(null); cargar(); }, [cargar]);

  const cambio = () => { cargar(); onChanged?.(); };

  const resumen = useMemo(() => (deal ? resumenDeDeal(deal, facturas, hoy) : null), [deal, facturas, hoy]);
  // De la más vieja a la más reciente; las que aún no traen fecha, al final.
  const ordenadas = useMemo(() => [...facturas].sort((a, b) => {
    const fa = soloFecha(a.invoiceCreatedAt) ?? '9999', fb = soloFecha(b.invoiceCreatedAt) ?? '9999';
    return fa.localeCompare(fb) || (a.invoiceNumber ?? '').localeCompare(b.invoiceNumber ?? '', 'es', { numeric: true });
  }), [facturas]);

  if (deal === undefined) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-6 w-64" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (!deal || !resumen) {
    return (
      <div className="py-10 text-center space-y-1.5 max-w-md mx-auto">
        <p className="text-sm font-medium">{error ? 'No se pudo cargar la facturación' : projectCode ? 'Este proyecto no está ligado a un deal' : 'No se encontró el deal'}</p>
        <p className="text-xs text-muted-foreground">
          {error ?? (projectCode ? 'Las facturas cuelgan de un deal: liga el proyecto a su deal y aquí aparecerá su facturación.' : 'Puede que ya no exista.')}
        </p>
      </div>
    );
  }

  if (abierta) {
    return (
      <div className="space-y-4">
        <button type="button" onClick={() => setAbierta(null)} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="w-4 h-4" />Facturas de {deal.name ?? 'este deal'}
        </button>
        <FacturaDetalle processId={abierta} onChanged={cambio} onMoved={() => setAbierta(null)} />
      </div>
    );
  }

  const moneda = resumen.moneda === 'OTRA' ? 'MXN' : resumen.moneda;
  const pct = resumen.sinPrecio ? null : Math.round(Math.min(resumen.facturado / (deal.price ?? 1), 1) * 100);

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{deal.client ?? 'Sin cliente'}{deal.phase && deal.phase !== 'Ganado' ? ` · ${deal.phase}` : ''}</p>
          <h3 className="text-base font-semibold leading-tight">{deal.name ?? 'Deal sin nombre'}</h3>
        </div>
        {canEdit && (
          <Button className="gap-1.5 flex-shrink-0" onClick={() => setRegistrando(true)}>
            <Plus className="w-4 h-4" />Registrar factura
          </Button>
        )}
      </div>

      <div className="rounded-xl border border-border bg-card px-5 py-4 space-y-3.5">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-x-5 gap-y-3">
          <Cifra etiqueta="Precio sin IVA" valor={resumen.sinPrecio ? 'Sin precio' : fmtCurrency(deal.price, moneda)} nota={moneda} />
          <Cifra etiqueta="Facturado" valor={fmtCurrency(resumen.facturado, moneda)} nota={pct != null ? `${pct} % del precio · ${resumen.facturas} ${resumen.facturas === 1 ? 'factura' : 'facturas'}` : `${resumen.facturas} ${resumen.facturas === 1 ? 'factura' : 'facturas'}`} />
          <Cifra etiqueta="Cobrado" valor={fmtCurrency(resumen.cobrado, moneda)} />
          <Cifra etiqueta="Por cobrar" valor={fmtCurrency(resumen.porCobrar, moneda)} nota={resumen.atrasado > 0 ? <span className="text-destructive font-medium">{fmtCurrency(resumen.atrasado, moneda)} atrasado</span> : undefined} />
          <Cifra
            etiqueta="Falta facturar"
            valor={resumen.sinPrecio || deal.pagadoConBolsa ? '—' : fmtCurrency(resumen.porFacturar, moneda)}
            nota={resumen.terminado && resumen.porFacturar > 0 ? <Pastilla tono="alerta">Terminado</Pastilla> : undefined}
          />
        </div>
        <BarraAvance barra={resumen.barra} moneda={moneda} />
        <LeyendaBarra />
        {deal.pagadoConBolsa && (
          <p className="text-xs text-muted-foreground">
            Se paga con la bolsa <span className="font-medium text-foreground">«{deal.pagadoConBolsa}»</span>: no lleva factura propia, porque ya se cobró con las facturas de las compras que la llenan.
          </p>
        )}
        {resumen.sobrefacturado && <p className="text-xs text-amber-700 dark:text-amber-400">Lo facturado ya pasa el precio del deal.</p>}
        {resumen.mezclaMonedas && <p className="text-xs text-amber-700 dark:text-amber-400">Hay facturas en otra moneda que el deal que no se suman aquí: anota en cada una su valor en la moneda del deal.</p>}
      </div>

      {ordenadas.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-5 py-10 text-center text-sm text-muted-foreground">Todavía no hay facturas de este deal.</div>
      ) : (
        <div className="border border-border rounded-xl overflow-hidden bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted/40">
              <tr>
                <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground">Factura</th>
                <th className="text-right px-4 py-2.5 text-xs font-semibold text-muted-foreground">Monto</th>
                <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground">Cobro</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {ordenadas.map(f => {
                const cancelada = !!f.cancelledAt;
                // Lo mismo que dice la lista general: los días van dentro de la pastilla y la fecha debajo.
                const v = vencimientoParaLista(f, hoy);
                const ui = TRAMO_UI[v.tramo];
                const tardo = v.tardo != null ? `, tardó ${v.tardo} ${v.tardo === 1 ? 'día' : 'días'}` : '';
                const detalle = cancelada || !v.fecha || !v.verbo ? '' : `${v.verbo} ${fechaCorta(v.fecha)}${tardo}`;
                const etiquetaProyecto = f.projectCode?.trim();
                return (
                  <tr key={f.id} className={`hover:bg-muted/20 cursor-pointer transition-colors ${cancelada ? 'opacity-60' : ''}`} onClick={() => setAbierta(f.id)}>
                    <td className="px-4 py-2.5">
                      <p className={`font-medium leading-tight ${cancelada ? 'line-through' : ''}`}>
                        {f.invoiceNumber || 'Sin folio'}
                        {etiquetaProyecto && <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[10px] font-mono font-normal text-muted-foreground no-underline">{etiquetaProyecto}</span>}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {[f.legalName ?? f.client, f.clientPo && `OC ${f.clientPo}`, f.billingEntityName, f.invoiceCreatedAt && fechaCorta(f.invoiceCreatedAt)].filter(Boolean).join(' · ') || '—'}
                      </p>
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <p className="tabular-nums font-medium">{fmtCurrency(montoSinIva(f), f.currency)}</p>
                      {f.dealSubtotal != null && normalizarMoneda(f.currency) !== resumen.moneda && <p className="text-xs text-muted-foreground tabular-nums">{fmtCurrency(f.dealSubtotal, moneda)} en el deal</p>}
                      <p className="text-xs text-muted-foreground tabular-nums">{f.subtotal != null ? `${fmtCurrency(f.collectionAmount, f.currency)} con IVA` : 'sin desglose de IVA'}</p>
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {cancelada ? <Pastilla tono="gris">Cancelada</Pastilla> : <Pastilla tono={ui.tono}>{v.texto}</Pastilla>}
                      {detalle && <p className="text-xs text-muted-foreground mt-1">{detalle}</p>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <RegistrarFacturaDialog
        deal={{ id: deal.id, name: deal.name, client: deal.client, clientId: deal.clientId, currency: deal.currency ?? 'MXN' }}
        proyectos={deal.projects}
        proyectoInicial={projectCode?.trim()}
        empresas={empresas}
        sugerido={resumen.porFacturar}
        open={registrando}
        onClose={() => setRegistrando(false)}
        onCreated={cambio}
      />
    </div>
  );
}
