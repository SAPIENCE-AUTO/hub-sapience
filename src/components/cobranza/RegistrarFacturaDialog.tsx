import { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Landmark, Upload, Loader2, FileCheck, ExternalLink } from 'lucide-react';
import { getClientCollectionTerms, startCollectionProcess } from 'zite-endpoints-sdk';
import { uploadFile } from 'zite-file-upload-sdk';
import { toast } from 'sonner';
import { fasesQueAplican } from '@/lib/clientes/fases';
import { fmtCurrency } from '@/lib/format';
import Pastilla from '@/components/clientes/Pastilla';
import type { Entidad } from '@/components/clientes/tipos';

const IVA = 0.16;
const UUID_CFDI = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const redondear = (n: number) => Math.round(n * 100) / 100;

function addDays(iso: string, days: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().split('T')[0];
}

function fmtDate(iso: string) {
  return new Date(iso + 'T12:00:00').toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' });
}

interface Terminos { found: boolean; clientId?: string; clientName?: string; entities: Entidad[] }

export interface DealParaFacturar {
  id: string;
  name?: string;
  client?: string;
  clientId?: string;
  currency: string;
}

interface Props {
  deal: DealParaFacturar;
  /** Los proyectos del deal, para etiquetar la factura con uno (opcional). */
  proyectos: { projectCode: string }[];
  /** Proyecto con el que arranca etiquetada (cuando se registra desde la pestaña de un proyecto). */
  proyectoInicial?: string;
  empresas: { id: string; name: string }[];
  /** Lo que todavía falta por facturar del deal, sin IVA: se ofrece como monto. */
  sugerido?: number;
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}

const ETIQUETA = 'text-[11px] text-muted-foreground uppercase tracking-wide font-medium';

export default function RegistrarFacturaDialog({ deal, proyectos, proyectoInicial, empresas, sugerido, open, onClose, onCreated }: Props) {
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [creditDays, setCreditDays] = useState('30');
  const [subtotal, setSubtotal] = useState('');
  const [total, setTotal] = useState('');
  const [totalEditado, setTotalEditado] = useState(false);
  const [clientPo, setClientPo] = useState('');
  const [cfdiUuid, setCfdiUuid] = useState('');
  const [empresaId, setEmpresaId] = useState('');
  const [proyecto, setProyecto] = useState('');
  const [fileUrl, setFileUrl] = useState('');
  const [fileName, setFileName] = useState('');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [terminos, setTerminos] = useState<Terminos | null>(null);
  const [errorTerminos, setErrorTerminos] = useState(false);
  const [entidadId, setEntidadId] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const entidades = terminos?.entities ?? [];
  const entidad = entidades.find(e => e.id === entidadId);

  // Al elegir una razón social, sus días de crédito pasan al campo (siguen siendo editables para esta factura).
  const elegir = (e: Entidad) => {
    setEntidadId(e.id);
    if (e.creditDays != null) setCreditDays(String(e.creditDays));
  };

  // Se precarga cada vez que se abre: el cliente sale del deal y de él las razones sociales del catálogo de Clientes,
  // de donde vienen los días de crédito, los pasos que aplican y las instrucciones de cobro.
  useEffect(() => {
    if (!open) return;
    setInvoiceNumber('');
    setInvoiceDate(new Date().toISOString().split('T')[0]);
    setCreditDays('30');
    setSubtotal('');
    setTotal('');
    setTotalEditado(false);
    setClientPo('');
    setCfdiUuid('');
    setEmpresaId('');
    setProyecto(proyectoInicial ?? '');
    setFileUrl('');
    setFileName('');
    setTerminos(null);
    setErrorTerminos(false);
    setEntidadId('');
    let vigente = true;
    getClientCollectionTerms({ clientId: deal.clientId, client: deal.client }).then((t: Terminos) => {
      if (!vigente) return;
      setTerminos(t);
      if (t.entities.length === 1) elegir(t.entities[0]);
    }).catch(() => { if (vigente) { setTerminos({ found: false, entities: [] }); setErrorTerminos(true); } });
    return () => { vigente = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, deal.id]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      toast.error('El archivo no puede superar 25 MB');
      return;
    }
    setUploading(true);
    try {
      const { fileUrl: url } = await uploadFile({ data: file, filename: file.name, folder: 'collection-processes' });
      setFileUrl(url);
      setFileName(file.name);
    } catch (err: unknown) {
      toast.error((err as Error).message ?? 'Error al subir el archivo');
    }
    setUploading(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // El monto con IVA se calcula solo (+16 %) mientras nadie lo toque; si la factura lleva otro IVA, se escribe a mano.
  const cambiarSubtotal = (v: string) => {
    setSubtotal(v);
    if (!totalEditado) setTotal(v === '' || !Number.isFinite(Number(v)) ? '' : String(redondear(Number(v) * (1 + IVA))));
  };

  const daysNum = Number(creditDays);
  const subNum = Number(subtotal);
  const totNum = Number(total);
  const uuidOk = cfdiUuid.trim() === '' || UUID_CFDI.test(cfdiUuid.trim());
  const faltaRazonSocial = entidades.length > 0 && !entidadId;
  const canSave = invoiceNumber.trim() !== '' && invoiceDate !== '' && Number.isFinite(daysNum) && daysNum >= 0
    && subtotal !== '' && subNum > 0 && total !== '' && Number.isFinite(totNum) && totNum >= 0 && uuidOk && !faltaRazonSocial;
  const scheduledPaymentDate = canSave ? addDays(invoiceDate, daysNum) : null;
  const pasos = entidad ? fasesQueAplican(entidad).filter(f => f !== 'Por iniciar') : [];
  const enlaceCatalogo = `/comercial/clientes${terminos?.clientId ?? deal.clientId ? `?cliente=${terminos?.clientId ?? deal.clientId}` : ''}`;
  const moneda = deal.currency;

  const handleSave = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      await startCollectionProcess({
        dealId: deal.id,
        projectCode: proyecto || undefined,
        invoiceNumber: invoiceNumber.trim(),
        invoiceDate,
        creditDays: daysNum,
        subtotal: subNum,
        total: totNum,
        clientPo: clientPo.trim() || undefined,
        cfdiUuid: cfdiUuid.trim() || undefined,
        billingEntityId: empresaId || undefined,
        fileUrl: fileUrl || undefined,
        fileName: fileName || undefined,
        clientEntityId: entidadId || undefined,
      });
      toast.success('Factura registrada');
      onCreated();
      onClose();
    } catch (err: unknown) {
      toast.error((err as Error).message ?? 'No se pudo registrar la factura');
    }
    setSaving(false);
  };

  return (
    <Dialog open={open} onOpenChange={v => { if (!v) onClose(); }}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Landmark className="w-4 h-4 text-primary" />
            Registrar factura
          </DialogTitle>
          <p className="text-xs text-muted-foreground">{[deal.name, deal.client].filter(Boolean).join(' · ')}</p>
        </DialogHeader>

        <div className="space-y-4 py-1">
          {entidades.length > 0 ? (
            <div className="space-y-1.5">
              <label className={ETIQUETA}>Razón social a la que se factura</label>
              <Select value={entidadId} onValueChange={id => { const e = entidades.find(x => x.id === id); if (e) elegir(e); }}>
                <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Elige la razón social" /></SelectTrigger>
                <SelectContent>
                  {entidades.map(e => <SelectItem key={e.id} value={e.id}>{e.legalName || 'Sin nombre'}{e.rfc ? ` · ${e.rfc}` : ''}</SelectItem>)}
                </SelectContent>
              </Select>
              {entidad && (
                <div className="rounded-lg bg-muted/40 px-3 py-2.5 space-y-1.5 text-xs">
                  {pasos.length > 0 && <p className="text-muted-foreground"><span className="font-medium text-foreground">Pasos:</span> {pasos.join(' → ')}</p>}
                  {entidad.requiresPo && <p className="text-muted-foreground">Pide orden de compra suya.</p>}
                  {entidad.requiresPortal && entidad.portalUrl && (
                    <a href={entidad.portalUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline"><ExternalLink className="w-3 h-3" />Portal del cliente</a>
                  )}
                  {entidad.processNotes && <p className="whitespace-pre-wrap">{entidad.processNotes}</p>}
                </div>
              )}
            </div>
          ) : terminos && (
            <div className="rounded-lg border border-border bg-muted/30 px-3.5 py-3 space-y-1.5">
              <Pastilla tono="alerta">{errorTerminos ? 'Catálogo no disponible' : terminos.found ? 'Sin razón social' : 'Cliente fuera del catálogo'}</Pastilla>
              <p className="text-xs text-muted-foreground">
                {errorTerminos
                  ? 'No se pudo consultar el catálogo de clientes; captura los días de crédito a mano.'
                  : 'Con la razón social registrada, los días de crédito y los pasos vienen solos al registrar una factura.'}
                {!errorTerminos && <> <a href={enlaceCatalogo} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">Registrarla en Clientes<ExternalLink className="w-3 h-3" /></a></>}
              </p>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className={ETIQUETA}>Folio de la factura</label>
              <Input value={invoiceNumber} onChange={e => setInvoiceNumber(e.target.value)} placeholder="Ej. A-1032" className="h-9" />
            </div>
            <div className="space-y-1.5">
              <label className={ETIQUETA}>Empresa operadora</label>
              <Select value={empresaId || '__none__'} onValueChange={v => setEmpresaId(v === '__none__' ? '' : v)}>
                <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Sin elegir" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Sin elegir</SelectItem>
                  {empresas.map(e => <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className={ETIQUETA}>Monto sin IVA ({moneda})</label>
              <Input type="number" min={0} step="0.01" value={subtotal} onChange={e => cambiarSubtotal(e.target.value)} placeholder="0.00" className="h-9 tabular-nums" />
              {sugerido != null && sugerido > 0 && (
                <button type="button" className="text-[11px] text-primary hover:underline" onClick={() => cambiarSubtotal(String(redondear(sugerido)))}>
                  Usar lo que falta por facturar ({fmtCurrency(sugerido, moneda)})
                </button>
              )}
            </div>
            <div className="space-y-1.5">
              <label className={ETIQUETA}>Monto con IVA ({moneda})</label>
              <Input type="number" min={0} step="0.01" value={total} onChange={e => { setTotal(e.target.value); setTotalEditado(true); }} placeholder="0.00" className="h-9 tabular-nums" />
              {!totalEditado && subtotal !== '' && <p className="text-[11px] text-muted-foreground">Calculado con IVA de 16 %; cámbialo si no es el de la factura.</p>}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className={ETIQUETA}>Fecha de la factura</label>
              <Input type="date" value={invoiceDate} onChange={e => setInvoiceDate(e.target.value)} className="h-9" />
            </div>
            <div className="space-y-1.5">
              <label className={ETIQUETA}>Días de crédito</label>
              <Input type="number" min={0} value={creditDays} onChange={e => setCreditDays(e.target.value)} className="h-9" />
              {entidad && entidad.creditDays == null && <p className="text-[11px] text-muted-foreground">La razón social no tiene días de crédito registrados.</p>}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className={ETIQUETA}>OC del cliente</label>
              <Input value={clientPo} onChange={e => setClientPo(e.target.value)} placeholder="Opcional" className="h-9" />
            </div>
            {proyectos.length > 0 && (
              <div className="space-y-1.5">
                <label className={ETIQUETA}>Proyecto</label>
                <Select value={proyecto || '__none__'} onValueChange={v => setProyecto(v === '__none__' ? '' : v)}>
                  <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Sin proyecto" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Sin proyecto</SelectItem>
                    {proyectos.map(p => <SelectItem key={p.projectCode} value={p.projectCode}>{p.projectCode}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <label className={ETIQUETA}>Folio fiscal (UUID)</label>
            <Input value={cfdiUuid} onChange={e => setCfdiUuid(e.target.value)} placeholder="Opcional" className="h-9 font-mono text-xs" />
            {!uuidOk && <p className="text-[11px] text-destructive">No tiene el formato de un UUID (8-4-4-4-12 letras y números).</p>}
          </div>

          <div className="space-y-1.5">
            <label className={ETIQUETA}>Subir factura</label>
            {fileName ? (
              <div className="flex items-center gap-2 h-9 px-3 rounded-md border border-border bg-muted/20 text-sm">
                <FileCheck className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                <span className="truncate">{fileName}</span>
              </div>
            ) : (
              <Button type="button" variant="outline" className="h-9 w-full gap-1.5 text-sm" disabled={uploading} onClick={() => fileInputRef.current?.click()}>
                {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                {uploading ? 'Subiendo...' : 'Elegir archivo'}
              </Button>
            )}
            <input ref={fileInputRef} type="file" className="hidden" onChange={handleFileChange} />
          </div>

          <div className="rounded-lg bg-primary/5 border border-primary/20 px-3.5 py-3 flex items-center justify-between">
            <span className="text-xs text-muted-foreground">Fecha tentativa de pago</span>
            <span className="text-sm font-semibold text-primary">{scheduledPaymentDate ? fmtDate(scheduledPaymentDate) : '—'}</span>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button onClick={handleSave} disabled={!canSave || saving || uploading} className="gap-1.5">
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {saving ? 'Registrando...' : 'Registrar factura'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
