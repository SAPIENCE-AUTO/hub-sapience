// Un recibo de nómina abierto: lo depositado en grande, lo ganado y lo descontado concepto por concepto, y los botones para bajar el PDF y el
// XML. Se usa en «Mis pagos» y en «Pagos del equipo». Ver docs/mis-pagos.md, «Nómina».
import { useState } from 'react';
import { toast } from 'sonner';
import { FileCode2, FileText, Loader2 } from 'lucide-react';
import { getNominaReciboArchivo } from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { EXITO, PELIGRO, TEAL, dinero, fechaLarga } from '@/components/cuentas/EstadoDeCuenta';
import { textoPeriodo, type ConceptoNomina } from '@/lib/nomina/cfdi';
import type { ReciboNomina } from './tipos';

/** Abre el archivo en el visor del teléfono o de la computadora. La ventana se abre al tocar (si no, el navegador la bloquea) y la liga llega después. */
export async function bajarArchivo(id: string, tipo: 'pdf' | 'xml', fechaPago: string) {
  const ventana = window.open('', '_blank');
  try {
    const { url } = await getNominaReciboArchivo({ id, tipo });
    if (ventana) ventana.location.href = url;
    else {
      const a = document.createElement('a');
      a.href = url;
      a.download = `Recibo de nomina ${fechaPago}.${tipo}`;
      a.click();
    }
  } catch (e) {
    ventana?.close();
    toast.error((e as Error).message || 'No se pudo bajar el archivo.');
  }
}

export function ReciboDetalle({ recibo, compacta, onCerrar, titulo, pie }: {
  recibo: ReciboNomina | null; compacta: boolean; onCerrar: () => void; titulo?: string; pie?: React.ReactNode;
}) {
  const [bajando, setBajando] = useState<'pdf' | 'xml' | null>(null);
  const bajar = async (tipo: 'pdf' | 'xml') => {
    if (!recibo) return;
    setBajando(tipo);
    await bajarArchivo(recibo.id, tipo, recibo.fechaPago);
    setBajando(null);
  };
  const r = recibo;
  return (
    <Sheet open={!!r} onOpenChange={(o) => { if (!o) onCerrar(); }}>
      <SheetContent side={compacta ? 'bottom' : 'right'} className={`flex flex-col gap-0 p-0 ${compacta ? 'max-h-[92vh] rounded-t-2xl' : 'w-[460px] sm:max-w-[460px]'}`}>
        <SheetHeader className="px-4 pt-4 pb-3 border-b border-border text-left">
          <SheetTitle className="text-lg">{titulo ?? 'Recibo de nómina'}</SheetTitle>
          {r && <p className="text-sm text-muted-foreground">{textoPeriodo(r.periodoInicio, r.periodoFin)}{r.tipoNomina === 'Extraordinaria' ? ', nómina extraordinaria' : ''}</p>}
        </SheetHeader>
        {r && (
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
            <div className="rounded-2xl px-4 py-4 text-white" style={{ background: TEAL }}>
              <p className="text-xs font-semibold uppercase tracking-wider text-white/70">Te depositaron</p>
              <p className="text-4xl font-bold leading-none tabular-nums mt-1 text-[#F4C025]">{dinero(r.neto, r.moneda)}</p>
              <p className="text-[13px] text-white/80 mt-2 leading-snug">
                El {fechaLarga(r.fechaPago)}{r.diasPagados ? `, por ${r.diasPagados} ${r.diasPagados === 1 ? 'día' : 'días'}` : ''}.
                {r.empresa && <span className="block text-white/60 text-xs mt-0.5">{r.empresa}</span>}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button onClick={() => void bajar('pdf')} disabled={!r.tienePdf || !!bajando} className="h-11 gap-2 bg-[#0F3D4D] hover:bg-[#0F3D4D]/90 text-white">
                {bajando === 'pdf' ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />} {r.tienePdf ? 'Ver PDF' : 'PDF en camino'}
              </Button>
              <Button variant="outline" onClick={() => void bajar('xml')} disabled={!r.tieneXml || !!bajando} className="h-11 gap-2">
                {bajando === 'xml' ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileCode2 className="w-4 h-4" />} Bajar XML
              </Button>
            </div>
            <Bloque titulo="Lo que ganaste" total={r.totalPercepciones} conceptos={r.percepciones} color={EXITO} moneda={r.moneda} />
            {(r.otrosPagos.length > 0 || r.totalOtrosPagos > 0) && (
              <Bloque titulo="Otros pagos" total={r.totalOtrosPagos} conceptos={r.otrosPagos} color={EXITO} moneda={r.moneda} />
            )}
            <Bloque titulo="Lo que te descontaron" total={r.totalDeducciones} conceptos={r.deducciones} color={PELIGRO} moneda={r.moneda} />
            <div className="flex items-baseline justify-between rounded-xl bg-muted/50 px-3 py-2.5">
              <span className="text-sm font-semibold">Neto</span>
              <span className="text-lg font-bold tabular-nums">{dinero(r.neto, r.moneda)}</span>
            </div>
            {pie}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Bloque({ titulo, total, conceptos, color, moneda }: { titulo: string; total: number; conceptos: ConceptoNomina[]; color: string; moneda: string }) {
  return (
    <section className="rounded-xl border border-border overflow-hidden">
      <div className="flex items-baseline justify-between px-3 py-2.5 bg-card">
        <span className="flex items-center gap-2 text-sm font-semibold"><span className="w-1.5 h-4 rounded-full" style={{ background: color }} />{titulo}</span>
        <span className="text-sm font-bold tabular-nums">{dinero(total, moneda)}</span>
      </div>
      {conceptos.length > 0 && (
        <ul className="divide-y divide-border border-t border-border">
          {conceptos.map((c, i) => (
            <li key={`${c.clave}-${i}`} className="flex items-baseline justify-between gap-3 px-3 py-2 text-sm">
              <span className="min-w-0 text-muted-foreground">{c.concepto || c.clave}</span>
              <span className="shrink-0 tabular-nums">{dinero(c.importe, moneda)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
