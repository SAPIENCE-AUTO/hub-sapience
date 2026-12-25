// El PDF de una ODC dentro de su ventana (dic 2026). Sergio: «no me muestra el pdf en el movil... y también medio se trabó».
//
// - En la computadora: la vista previa dentro de la ventana.
// - En el celular: una tarjeta «Ver PDF» que lo abre en el visor del propio teléfono (con todas sus páginas). Un PDF dentro
//   de la página no se ve bien en el celular (el iPhone muestra solo la primera hoja y Android ninguna), y la liga de antes
//   («Bajar PDF», con el PDF entero metido en la liga) el iPhone no la abre y podía trabar la pantalla.
// - Casi todas las ODC tienen su PDF en una liga (2,409 en dic 2026): se usa esa. Las viejas que solo lo guardan en la base
//   (949) lo bajan al momento de verlo, no al abrir la ventana (antes se bajaba cada vez que se abría una ODC).
import { useEffect, useState } from 'react';
import { ExternalLink, FileText, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { getPoPdfBase64 } from 'zite-endpoints-sdk';
import { Skeleton } from '@/components/ui/skeleton';

/** La liga del PDF; tras rehacerlo se le pone la versión para que no salga el de antes guardado en el teléfono. */
export function ligaDelPdf(pdfUrl: string | undefined, version: number): string | undefined {
  if (!pdfUrl?.trim()) return undefined;
  if (!version) return pdfUrl;
  return `${pdfUrl}${pdfUrl.includes('?') ? '&' : '?'}v=${version}`;
}

async function pdfGuardado(poId: string): Promise<string | null> {
  const r = await getPoPdfBase64({ poId });
  if (!r.pdfBase64) return null;
  const bytes = Uint8Array.from(atob(r.pdfBase64), (c) => c.charCodeAt(0));
  return URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
}

export function OdcPdf({ poId, poNumber, liga, soloGuardado, compacta, haciendo }: {
  poId: string;
  poNumber: string;
  /** La liga del PDF (ya con su versión), si tiene. */
  liga?: string;
  /** No tiene liga pero el PDF está guardado en la base (ODC viejas). */
  soloGuardado: boolean;
  compacta: boolean;
  /** Se está haciendo o rehaciendo el PDF. */
  haciendo: boolean;
}) {
  // ODC vieja en la computadora: se baja para la vista previa (una sola vez por ODC).
  const [ligaGuardada, setLigaGuardada] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [abriendo, setAbriendo] = useState(false);
  useEffect(() => {
    if (compacta || liga || !soloGuardado) return;
    let vigente = true;
    let creada: string | null = null;
    setCargando(true);
    pdfGuardado(poId)
      .then((u) => { creada = u; if (vigente) setLigaGuardada(u); else if (u) URL.revokeObjectURL(u); })
      .catch(() => { if (vigente) setLigaGuardada(null); })
      .finally(() => { if (vigente) setCargando(false); });
    return () => { vigente = false; if (creada) URL.revokeObjectURL(creada); setLigaGuardada(null); };
  }, [poId, liga, soloGuardado, compacta]);

  if (!liga && !soloGuardado && !haciendo) return null;
  const nombre = `OC-${poNumber}.pdf`;

  // ODC vieja en el celular: la ventana se abre al tocar (si no, el teléfono la bloquea) y el PDF llega después.
  const verGuardado = async () => {
    const ventana = window.open('', '_blank');
    setAbriendo(true);
    try {
      const u = await pdfGuardado(poId);
      if (!u) { ventana?.close(); toast.error('Esta ODC ya no tiene su PDF. Usa «Rehacer PDF».'); return; }
      if (ventana) ventana.location.href = u;
      else {
        // El teléfono bloqueó la ventana: se descarga, sin sacar a la persona del Hub.
        const liga = document.createElement('a');
        liga.href = u;
        liga.download = nombre;
        liga.click();
      }
      setTimeout(() => URL.revokeObjectURL(u), 60_000);
    } catch {
      ventana?.close();
      toast.error('No se pudo abrir el PDF. Intenta otra vez.');
    } finally {
      setAbriendo(false);
    }
  };

  const titulo = (
    <p className="text-[11px] text-muted-foreground uppercase tracking-wide font-medium flex items-center gap-1.5">
      <FileText className="w-3.5 h-3.5" /> PDF de la orden
    </p>
  );

  if (compacta) {
    const contenido = (
      <>
        <span className="w-10 h-10 rounded-lg bg-[#0F3D4D] text-white flex items-center justify-center shrink-0">
          {haciendo || abriendo ? <Loader2 className="w-5 h-5 animate-spin" /> : <FileText className="w-5 h-5" />}
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-semibold truncate">{nombre}</span>
          <span className="block text-xs text-muted-foreground">{haciendo ? 'Haciendo el PDF...' : 'Se abre en el visor del celular'}</span>
        </span>
        {!haciendo && <span className="text-sm font-semibold text-[#0F3D4D] dark:text-sky-300 shrink-0">Ver PDF</span>}
      </>
    );
    const clase = 'flex items-center gap-3 w-full rounded-xl border bg-card px-3 py-2.5 text-left active:bg-muted/60';
    return (
      <div className="space-y-2">
        {titulo}
        {haciendo ? (
          <div className={clase}>{contenido}</div>
        ) : liga ? (
          <a href={liga} target="_blank" rel="noopener noreferrer" className={clase}>{contenido}</a>
        ) : (
          <button type="button" className={clase} onClick={verGuardado} disabled={abriendo}>{contenido}</button>
        )}
      </div>
    );
  }

  const fuente = liga ?? ligaGuardada;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        {titulo}
        {fuente && !haciendo && (
          <a href={fuente} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-[#0F3D4D] dark:text-sky-300 inline-flex items-center gap-1 hover:underline">
            <ExternalLink className="w-3.5 h-3.5" /> Abrir en otra pestaña
          </a>
        )}
      </div>
      {haciendo || cargando ? (
        <div className="relative h-[450px] w-full rounded-lg border border-border overflow-hidden">
          <Skeleton className="h-full w-full rounded-lg" />
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin" />
              {haciendo ? 'Haciendo el PDF...' : 'Cargando el PDF...'}
            </div>
          </div>
        </div>
      ) : fuente ? (
        <iframe src={fuente} className="h-[450px] w-full rounded-lg border border-border bg-white" title={nombre} />
      ) : (
        <p className="text-sm text-muted-foreground">No se pudo cargar el PDF. Usa «Rehacer PDF».</p>
      )}
    </div>
  );
}
