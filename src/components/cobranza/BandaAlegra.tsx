import { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { getCobranzaDeals } from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { TEAL, TEAL_2 } from '@/lib/toolColors';
import { fechaCorta, monto, textoDePistas, type AccionRevision } from '@/lib/cobranza/alegra';
import { agruparPorDeal, type DealFacturable, type FacturaSuma, type ResumenDeal } from '@/lib/cobranza/porDeal';
import { normalizarMoneda } from '@/lib/cobranza/resumen';
import ElegirDealDialog from './ElegirDealDialog';
import type { PendienteConAcciones } from './useAlegraCobranza';

interface Props {
  pendientes: PendienteConAcciones[];
  /** El id de Alegra que se está guardando. */
  resolviendo: string | null;
  onResolver: (alegraId: string, accion: AccionRevision, dealId?: string) => void;
  /** Las facturas de Cobranza: con ellas se calcula cuánto le falta facturar a cada deal en «Elegir el deal». */
  procesos: FacturaSuma[];
  hoy: string;
}

const VISIBLES = 4;
const BORDE = '#F2DC94';
const TEXTO_DORADO = '#6B5A1C';

// Banda dorada «De Alegra, para revisar»: las facturas de Alegra que la lectura no pudo acomodar sola (docs/cobranza.md, «Alegra»). Cada una dice por qué
// está aquí y deja resolverla: ponerla en el deal que más se parece, elegir otro, marcar que no va en Cobranza, o (si Alegra la anuló) cancelarla aquí.
export default function BandaAlegra({ pendientes, resolviendo, onResolver, procesos, hoy }: Props) {
  const [todas, setTodas] = useState(false);
  // La factura de la ventana «¿De qué deal es…?» se queda guardada al cerrarla, para que no cambie el texto mientras se desvanece.
  const [eligiendo, setEligiendo] = useState<PendienteConAcciones | null>(null);
  const [abierto, setAbierto] = useState(false);
  const [deals, setDeals] = useState<DealFacturable[] | null>(null);

  // La lista completa de deals se pide la primera vez que se abre «Elegir el deal».
  useEffect(() => {
    if (!abierto || deals) return;
    let vigente = true;
    getCobranzaDeals({ todos: true })
      .then(r => { if (vigente) setDeals(r.deals as DealFacturable[]); })
      .catch((e: unknown) => { if (vigente) { toast.error((e as Error).message || 'No se pudo cargar la lista de deals'); setAbierto(false); } });
    return () => { vigente = false; };
  }, [abierto, deals]);

  // Los deals de la misma moneda que la factura, menos los perdidos: primero los que la lectura sugirió, luego los que todavía tienen algo por
  // facturar (el de más saldo arriba), luego los que no tienen precio y siguen abiertos, y al final los que ya están facturados completos.
  const opciones = useMemo<ResumenDeal[]>(() => {
    if (!eligiendo || !deals) return [];
    const mismos = deals.filter(d => d.phase !== 'Perdido' && normalizarMoneda(d.currency) === eligiendo.moneda);
    const sugeridos = new Map(eligiendo.candidatos.map((c, i) => [c.dealId, i]));
    const grupo = (r: ResumenDeal) => (sugeridos.has(r.deal.id) ? 0 : r.porFacturar > 0 ? 1 : r.sinPrecio && !r.terminado ? 2 : 3);
    return agruparPorDeal(mismos, procesos, hoy).sort((a, b) =>
      grupo(a) - grupo(b)
      || (sugeridos.get(a.deal.id) ?? 0) - (sugeridos.get(b.deal.id) ?? 0)
      || b.porFacturar - a.porFacturar
      || (a.deal.name ?? '').localeCompare(b.deal.name ?? '', 'es'));
  }, [eligiendo, deals, procesos, hoy]);

  if (pendientes.length === 0) return null;
  const lista = todas ? pendientes : pendientes.slice(0, VISIBLES);

  return (
    <div className="rounded-xl border px-4 py-3 space-y-3" style={{ backgroundColor: '#FDF4D8', borderColor: BORDE }}>
      <div>
        <p className="text-sm font-semibold" style={{ color: TEAL_2 }}>
          De Alegra, para revisar <span className="tabular-nums">· {pendientes.length}</span>
        </p>
        <p className="text-[13px]" style={{ color: TEXTO_DORADO }}>
          {pendientes.length === 1 ? 'Una factura de Alegra no se pudo acomodar sola.' : 'Facturas de Alegra que no se pudieron acomodar solas.'} Lo que decidas aquí solo cambia Cobranza, no Alegra.
        </p>
      </div>

      <ul className="space-y-2">
        {lista.map(p => (
          <FilaPendiente
            key={p.alegraId}
            p={p}
            ocupado={resolviendo === p.alegraId}
            bloqueado={!!resolviendo && resolviendo !== p.alegraId}
            onResolver={(accion, dealId) => onResolver(p.alegraId, accion, dealId)}
            onElegir={() => { setEligiendo(p); setAbierto(true); }}
          />
        ))}
      </ul>

      {pendientes.length > VISIBLES && (
        <button type="button" onClick={() => setTodas(v => !v)} className="text-[13px] font-medium underline underline-offset-2 hover:no-underline" style={{ color: TEAL }}>
          {todas ? 'Ver menos' : `Ver las ${pendientes.length}`}
        </button>
      )}

      <ElegirDealDialog
        deals={opciones}
        open={abierto}
        cargando={abierto && !deals}
        onClose={() => setAbierto(false)}
        onElegir={r => { setAbierto(false); if (eligiendo) onResolver(eligiendo.alegraId, 'asignar', r.deal.id); }}
        titulo={eligiendo ? `¿De qué deal es ${eligiendo.folio}?` : undefined}
        subtitulo={eligiendo ? `${eligiendo.clienteNombre} · ${monto(eligiendo.subtotal, eligiendo.moneda)} sin IVA · ${fechaCorta(eligiendo.fecha)}` : undefined}
        nota={eligiendo ? `Salen todos los deals en ${eligiendo.moneda === 'USD' ? 'dólares' : 'pesos'}, menos los perdidos: primero los que más se parecen a la factura y luego los que todavía tienen algo por facturar.` : undefined}
      />
    </div>
  );
}

function FilaPendiente({ p, ocupado, bloqueado, onResolver, onElegir }: {
  p: PendienteConAcciones;
  ocupado: boolean;
  bloqueado: boolean;
  onResolver: (accion: AccionRevision, dealId?: string) => void;
  onElegir: () => void;
}) {
  const puedeAsignar = p.acciones.includes('asignar');
  const sugerido = puedeAsignar ? p.candidatos[0] : undefined;
  // El botón oscuro solo cuando la factura cabe en el deal sugerido: si el deal ya no tiene saldo o no tiene precio, decidir es de la persona.
  const sugeridoCabe = !!sugerido?.pistas.includes('cabe');
  const apagado = ocupado || bloqueado;
  const contorno = { borderColor: TEAL, color: TEAL };
  return (
    <li className="rounded-lg border bg-background px-3.5 py-3 space-y-2" style={{ borderColor: BORDE }}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <p className="text-sm min-w-0">
          <span className="font-semibold">{p.folio}</span>
          <span className="text-muted-foreground"> · {p.clienteNombre || 'Sin nombre de cliente'} · {fechaCorta(p.fecha)}</span>
        </p>
        <p className="text-sm tabular-nums font-medium">
          {monto(p.subtotal, p.moneda)} <span className="text-xs font-normal text-muted-foreground">sin IVA</span>
        </p>
      </div>
      {p.descripcion && <p className="text-xs text-muted-foreground line-clamp-2" title={p.descripcion}>{p.descripcion}</p>}
      <p className="text-[13px]">
        {p.detalle}
        {p.fechaCobro && p.motivo !== 'anulada_cobrada' ? ` En Alegra ya está pagada desde el ${fechaCorta(p.fechaCobro)}.` : ''}
      </p>

      {p.acciones.length > 0 && <div className="flex flex-wrap items-center gap-2">
        {sugerido && (
          sugeridoCabe ? (
            <Button size="sm" className="text-white hover:opacity-90" style={{ backgroundColor: TEAL }} disabled={apagado} onClick={() => onResolver('asignar', sugerido.dealId)}>
              Va en {sugerido.nombre}
            </Button>
          ) : (
            <Button size="sm" variant="outline" className="bg-background" style={contorno} disabled={apagado} onClick={() => onResolver('asignar', sugerido.dealId)}>
              Va en {sugerido.nombre}
            </Button>
          )
        )}
        {puedeAsignar && (
          <Button size="sm" variant="outline" className="bg-background" style={contorno} disabled={apagado} onClick={onElegir}>
            {sugerido ? 'Otro deal…' : 'Elegir el deal…'}
          </Button>
        )}
        {p.acciones.includes('cancelar') && (
          <Button size="sm" variant="outline" className="bg-background" style={contorno} disabled={apagado} onClick={() => onResolver('cancelar')}>
            Cancelarla en Cobranza
          </Button>
        )}
        {p.acciones.includes('dejar') && (
          <Button size="sm" variant="ghost" disabled={apagado} onClick={() => onResolver('dejar')}>
            {p.motivo === 'anulada_cobrada' ? 'Dejarla como está' : 'Ya lo revisé'}
          </Button>
        )}
        {p.acciones.includes('ignorar') && (
          <Button size="sm" variant="ghost" disabled={apagado} onClick={() => onResolver('ignorar')}>
            No va en Cobranza
          </Button>
        )}
        {ocupado && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" aria-label="Guardando" />}
      </div>}
      {sugerido && (
        <p className="text-[11px] text-muted-foreground">
          {sugerido.nombre}: {textoDePistas(sugerido, p.moneda)}{p.candidatos.length > 1 ? ` · ${p.candidatos.length - 1} ${p.candidatos.length === 2 ? 'deal más se parece' : 'deals más se parecen'} (en «Otro deal…»)` : ''}
        </p>
      )}
    </li>
  );
}
