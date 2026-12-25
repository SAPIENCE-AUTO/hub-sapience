import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { Progress } from '@/components/ui/progress';
import { Edit2, CheckCircle2, FileText, Mail, ExternalLink, Trash2, CreditCard, Send, XCircle, History, Loader2, UserRound, Link2, Undo2, Ban, Check } from 'lucide-react';
import PoAttachmentsSection from './PoAttachmentsSection';
import { getPoLineItems, generatePoPdf, sendPoEmail, getPayments, submitPurchaseOrder, rejectPurchaseOrder, cancelPurchaseOrder, withdrawPurchaseOrder, getPoAuditLog, preparePoEmail, getPoPdfBase64, GetPoLineItemsOutputType, GetPurchaseOrdersOutputType, GetPaymentsOutputType, GetPoAuditLogOutputType, PreparePoEmailOutputType } from 'zite-endpoints-sdk';
import { toast } from 'sonner';
import { fmtCurrency } from '../../lib/format';
import { puedeActuarSobreOdc, motivoNoSePuedeCancelar, avisoPagosProgramados, motivoNoSePuedeBorrar, motivoNoSePuedeRetirar } from '../../lib/compras/odcReglas';
import { HITOS_ODC, hoyLocal, lineaDeOdc, pasoDeOdc, queLeFalta, type OdcConFechas } from '../../lib/compras/pasos';

type PO = GetPurchaseOrdersOutputType['pos'][0];
type LineItem = GetPoLineItemsOutputType['lineItems'][0];
type Payment = GetPaymentsOutputType['payments'][0];
type AuditEntry = GetPoAuditLogOutputType['entries'][0];

const PAYMENT_STATUS_STYLES: Record<string, string> = {
  'Programado': 'bg-yellow-100 text-yellow-700',
  'Realizado': 'bg-green-100 text-green-700',
  'Cancelado': 'bg-red-100 text-red-700',
};

const STATUS_STYLES: Record<string, string> = {
  'Borrador': 'bg-muted text-muted-foreground',
  'Enviada a aprobación': 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300',
  'Aprobada': 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  'Factura recibida': 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300',
  'Factura validada': 'bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300',
  'Pago programado': 'bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300',
  'Pagada': 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  'Cancelada': 'bg-destructive/10 text-destructive',
};

const ACTION_STYLES: Record<string, string> = {
  'Creada': 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  'Editada': 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300',
  'Enviada a aprobación': 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300',
  'Aprobada': 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  'Rechazada': 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300',
  'Cancelada': 'bg-muted text-muted-foreground',
  'Eliminada': 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300',
};

// ── Cómo va: los mismos 5 momentos y colores que la línea de puntos de la lista (D8, 24-dic-2026) ──
// Antes eran 7 pasos con abreviaturas («Env. apr.», «Prog. pago») que en el celular se encimaban.
const TEAL = '#0F3D4D';
const DORADO = '#F4C025';
const PELIGRO = '#D32222';
const EXITO = '#257E55';
const HITO_CORTO = ['Creada', 'Aprobada', 'Mandada', 'Con factura', 'Pagada'];

function ComoVa({ po }: { po: PO }) {
  const hoy = hoyLocal();
  const o = po as unknown as OdcConFechas;
  const paso = pasoDeOdc(o);
  const l = lineaDeOdc(o, hoy, paso);
  if (!l) return null;
  const falta = queLeFalta(o, hoy, paso);
  const ultimo = HITOS_ODC.length - 1;
  const acento = l.estado === 'atrasada' ? PELIGRO : DORADO;
  return (
    <div className="space-y-2">
      <div className="flex items-start w-full" role="img" aria-label={l.texto}>
        {HITOS_ODC.map((h, i) => {
          const pagada = l.estado === 'pagada';
          const hecho = pagada || i < l.actual;
          const actual = !pagada && i === l.actual;
          return (
            <div key={h} className="flex items-start flex-1 min-w-0 last:flex-none">
              <div className="flex flex-col items-center shrink-0 w-12">
                {pagada && i === ultimo ? (
                  <span className="w-6 h-6 rounded-full flex items-center justify-center text-white" style={{ backgroundColor: EXITO }}><Check className="w-3.5 h-3.5" strokeWidth={3} /></span>
                ) : actual ? (
                  <span className="w-6 h-6 rounded-full border-[4px] border-background" style={{ backgroundColor: acento, boxShadow: `0 0 0 2px ${acento}` }} />
                ) : hecho ? (
                  <span className="w-6 h-6 rounded-full flex items-center justify-center text-white" style={{ backgroundColor: TEAL }}><Check className="w-3 h-3" strokeWidth={3} /></span>
                ) : (
                  <span className="w-6 h-6 rounded-full border-2 border-muted-foreground/25 bg-background" />
                )}
                <span className={`text-[10px] mt-1 text-center leading-tight ${actual ? 'font-bold text-foreground' : hecho ? 'text-foreground/70' : 'text-muted-foreground/60'}`}>{HITO_CORTO[i]}</span>
              </div>
              {i < ultimo && (
                <div className="flex-1 h-0.5 mt-3 -mx-2 rounded-full" style={{ backgroundColor: pagada || i < l.actual ? TEAL : 'hsl(var(--muted-foreground) / 0.18)' }} />
              )}
            </div>
          );
        })}
      </div>
      {falta.texto && (
        <p className={`text-xs leading-snug ${falta.tono === 'alerta' ? 'text-destructive font-semibold' : falta.tono === 'bien' ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted-foreground'}`}>{falta.texto}</p>
      )}
    </div>
  );
}


function fmtDate(d?: string) {
  if (!d) return '—';
  return new Date(d.split('T')[0] + 'T12:00:00').toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' });
}
function fmtDateTime(d?: string) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function InfoRow({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="space-y-0.5">
      <p className="text-[11px] text-muted-foreground uppercase tracking-wide font-medium">{label}</p>
      <p className="text-sm font-medium">{value || '—'}</p>
    </div>
  );
}

function LinesTable({ lines, currency, loading }: { lines: LineItem[]; currency?: string; loading: boolean }) {
  if (loading) return <div className="space-y-2">{[1, 2, 3].map(i => <Skeleton key={i} className="h-8 w-full" />)}</div>;
  if (lines.length === 0) return <p className="text-sm text-muted-foreground py-3 text-center">Sin líneas de detalle</p>;
  const total = lines.reduce((s, l) => s + (l.total || 0), 0);
  return (
    <div className="border border-border rounded-lg overflow-hidden text-sm">
      <table className="w-full">
        <thead className="bg-muted/40">
          <tr>
            <th className="text-left px-3 py-2 text-xs font-semibold text-muted-foreground">Descripción</th>
            <th className="text-right px-3 py-2 text-xs font-semibold text-muted-foreground w-14">Cant.</th>
            <th className="text-right px-3 py-2 text-xs font-semibold text-muted-foreground w-28">P. Unit.</th>
            <th className="text-right px-3 py-2 text-xs font-semibold text-muted-foreground w-28">Total</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {lines.map((l, i) => (
            <tr key={l.id ?? i} className="hover:bg-muted/20">
              <td className="px-3 py-2">{l.description || '—'}</td>
              <td className="px-3 py-2 text-right tabular-nums">{l.quantity}</td>
              <td className="px-3 py-2 text-right tabular-nums">{fmtCurrency(l.unitPrice, currency)}</td>
              <td className={`px-3 py-2 text-right tabular-nums font-medium ${(l.total ?? 0) < 0 ? 'text-destructive' : ''}`}>{fmtCurrency(l.total, currency)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="bg-muted/30 border-t border-border">
          <tr>
            <td colSpan={3} className="px-3 py-2 text-right text-xs font-semibold text-muted-foreground">Total {currency ?? 'MXN'}</td>
            <td className="px-3 py-2 text-right font-bold tabular-nums">{fmtCurrency(total, currency)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function AuditLog({ entries, loading }: { entries: AuditEntry[]; loading: boolean }) {
  if (loading) return <div className="space-y-2">{[1, 2, 3].map(i => <Skeleton key={i} className="h-10 w-full" />)}</div>;
  if (entries.length === 0) return <p className="text-sm text-muted-foreground italic">Sin historial disponible</p>;
  return (
    <div className="relative pl-1">
      <div className="absolute left-3 top-2 bottom-2 w-px bg-border" />
      <div className="space-y-4">
        {entries.map((entry, i) => (
          <div key={entry.id ?? i} className="flex gap-3">
            <div className={`w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 z-10 text-[10px] font-bold mt-0.5 ${ACTION_STYLES[entry.action ?? ''] ?? 'bg-muted text-muted-foreground'}`}>
              {(entry.action ?? '?')[0]}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`text-[11px] font-semibold px-1.5 py-0.5 rounded ${ACTION_STYLES[entry.action ?? ''] ?? 'bg-muted text-muted-foreground'}`}>
                  {entry.action}
                </span>
                <span className="text-xs text-muted-foreground font-medium">{entry.userName || entry.userEmail?.split('@')[0]}</span>
                <span className="text-xs text-muted-foreground">{fmtDateTime(entry.timestamp)}</span>
              </div>
              {entry.comments && (
                <p className="text-xs text-muted-foreground mt-1 bg-muted/30 rounded px-2 py-1.5 leading-relaxed">{entry.comments}</p>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

type EmailDraft = PreparePoEmailOutputType;

function SendEmailDialog({ po, open, onClose, onSent }: { po: PO; open: boolean; onClose: () => void; onSent: (email: string) => void }) {
  const [draft, setDraft] = useState<EmailDraft | null>(null);
  const [loadingDraft, setLoadingDraft] = useState(false);
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoadingDraft(true);
    setDraft(null);
    preparePoEmail({ poId: po.id })
      .then(d => {
        setDraft(d);
        setEmail(d.supplierEmail || po.emailSentTo || '');
        setSubject(d.subject);
        setBody(d.body);
      })
      .catch((e: unknown) => {
        // Fallback if prepare fails (el motivo, por ejemplo un permiso, se dice en vez de callarlo)
        toast.error((e as Error).message ?? 'No se pudo preparar el correo');
        setEmail(po.emailSentTo ?? '');
        setSubject(`Orden de Compra #${po.poNumber} – ${po.supplierName ?? ''}`);
        setBody('');
      })
      .finally(() => setLoadingDraft(false));
  }, [open, po.id]);

  const handleSend = async () => {
    if (!email.trim()) { toast.error('Ingresa un email destinatario'); return; }
    setSending(true);
    try {
      const res = await sendPoEmail({ poId: po.id, recipientEmail: email.trim(), subject, body });
      toast.success(res.message);
      onSent(email.trim());
      onClose();
    } catch (e: unknown) { toast.error((e as Error).message ?? 'Error al enviar'); }
    setSending(false);
  };

  const hasPdf = draft ? draft.hasPdf : !!(po.pdfUrl || po.hasPdf);

  return (
    <Dialog open={open} onOpenChange={v => { if (!v) onClose(); }}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] flex flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="px-6 pt-5 pb-4 border-b flex-shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <Mail className="w-4 h-4" /> Enviar OC por Outlook
          </DialogTitle>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {/* Status chips */}
          <div className="flex flex-wrap gap-2">
            {hasPdf ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                📎 PDF adjunto: OC-{po.poNumber}.pdf
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300 border border-orange-200 dark:border-orange-800">
                ⚠️ Sin PDF — genera el PDF primero para adjuntarlo
              </span>
            )}
            {draft?.portalUrl && (
              <a
                href={draft.portalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300 border border-sky-200 dark:border-sky-800 hover:opacity-80 transition-opacity"
              >
                🔗 Portal del proveedor
              </a>
            )}
          </div>

          {loadingDraft ? (
            <div className="space-y-3">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-64 w-full" />
            </div>
          ) : (
            <>
              {/* To */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Para *</Label>
                <Input
                  placeholder="email@proveedor.com"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  type="email"
                />
                {draft?.supplierMatch === 'exacto' && (
                  <p className="text-[11px] text-muted-foreground">Proveedor del catálogo: {draft.supplierCatalogName}</p>
                )}
                {draft?.supplierMatch === 'parecido' && (
                  <p className="text-[11px] leading-snug rounded-md px-2.5 py-1.5 bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
                    En el catálogo no hay un proveedor con el nombre exacto de la ODC. El correo y la liga del portal son de «{draft.supplierCatalogName}»: revisa que sea el mismo antes de mandar.
                  </p>
                )}
                {draft?.supplierMatch === 'ninguno' && (
                  <p className="text-[11px] leading-snug rounded-md px-2.5 py-1.5 bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
                    «{po.supplierName}» no está en el catálogo de proveedores con ese nombre. Escribe el correo a mano; el correo sale sin liga del portal.
                  </p>
                )}
              </div>

              {/* Subject */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Asunto</Label>
                <Input value={subject} onChange={e => setSubject(e.target.value)} />
              </div>

              {/* Body */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Cuerpo del mensaje</Label>
                <iframe
                  srcDoc={body}
                  sandbox=""
                  title="Vista previa del correo"
                  className="w-full h-[420px] rounded-md border border-border bg-white"
                />
                <p className="text-[10px] text-muted-foreground">
                  El PDF se adjuntará automáticamente si está disponible.
                </p>
              </div>
            </>
          )}
        </div>

        <DialogFooter className="px-6 py-4 border-t flex-shrink-0">
          <Button variant="ghost" onClick={onClose} disabled={sending}>Cancelar</Button>
          <Button onClick={handleSend} disabled={sending || loadingDraft} className="gap-1.5">
            <Mail className="w-3.5 h-3.5" />
            {sending ? 'Enviando...' : 'Enviar por Outlook'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface Props {
  po: PO | null;
  open: boolean;
  onClose: () => void;
  canApprove: boolean;
  userLevel: string;
  userEmail: string;
  userCostCenters?: string[];
  onEdit: (po: PO) => void;
  onApprove: (po: PO) => void;
  onDelete: (po: PO) => void;
  onUpdate?: (id: string, changes: Partial<PO>) => void;
}

export default function PODetailSheet({ po, open, onClose, canApprove, userLevel, userEmail, userCostCenters = [], onEdit, onApprove, onDelete, onUpdate }: Props) {
  const [lines, setLines] = useState<LineItem[]>([]);
  const [linesLoading, setLinesLoading] = useState(false);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [auditLog, setAuditLog] = useState<AuditEntry[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [pdfBase64Preview, setPdfBase64Preview] = useState<string | null>(null);
  const [pdfPreviewLoading, setPdfPreviewLoading] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectComments, setRejectComments] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelComments, setCancelComments] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [localPdfUrl, setLocalPdfUrl] = useState<string | undefined>();
  const [localEmailSentAt, setLocalEmailSentAt] = useState<string | undefined>();
  const [localEmailSentTo, setLocalEmailSentTo] = useState<string | undefined>();

  useEffect(() => {
    if (!open || !po) return;
    // Mark this PO as seen in localStorage
    try {
      const seen: string[] = JSON.parse(localStorage.getItem('po-seen-ids') ?? '[]');
      if (!seen.includes(po.id)) {
        seen.push(po.id);
        localStorage.setItem('po-seen-ids', JSON.stringify(seen));
      }
      window.dispatchEvent(new Event('po-seen-updated'));
    } catch { /* silent */ }
    setLocalPdfUrl(po.pdfUrl);
    setLocalEmailSentAt(po.emailSentAt);
    setLocalEmailSentTo(po.emailSentTo);
    setPdfBase64Preview(null);
    setLinesLoading(true);
    setAuditLoading(true);

    // Auto-load PDF preview if PO already has a PDF (via URL or stored base64)
    if (po.pdfUrl || po.hasPdf) {
      setPdfPreviewLoading(true);
      getPoPdfBase64({ poId: po.id })
        .then(r => setPdfBase64Preview(r.pdfBase64))
        .catch(() => setPdfBase64Preview(null))
        .finally(() => setPdfPreviewLoading(false));
    }
    getPoLineItems({ poId: po.id })
      .then(d => setLines(d.lineItems))
      .catch(() => setLines([]))
      .finally(() => setLinesLoading(false));
    getPayments({}).then(d => {
      setPayments(d.payments.filter(p => p.poId === po.id));
    }).catch(() => setPayments([]));
    getPoAuditLog({ poId: po.id })
      .then(d => setAuditLog(d.entries))
      .catch(() => setAuditLog([]))
      .finally(() => setAuditLoading(false));
  }, [open, po?.id]);

  const handleGeneratePdf = async () => {
    if (!po) return;
    setGeneratingPdf(true);
    setPdfBase64Preview(null);
    try {
      const res = await generatePoPdf({ id: po.id });
      toast.success(res.message);
      setLocalPdfUrl(res.pdfUrl ?? undefined);
      onUpdate?.(po.id, { pdfUrl: res.pdfUrl ?? undefined });
      if (res.pdfBase64) setPdfBase64Preview(res.pdfBase64);
    } catch (e: unknown) { toast.error((e as Error).message ?? 'Error al generar PDF'); }
    setGeneratingPdf(false);
  };

  const handleSubmit = async () => {
    if (!po) return;
    setSubmitting(true);
    try {
      const r = await submitPurchaseOrder({ id: po.id });
      const aprueban: string[] = r?.aprueban ?? [];
      toast.success(aprueban.length ? `Enviada a aprobación. Le llegó aviso a: ${aprueban.join(', ')}` : 'OC enviada a aprobación correctamente');
      onUpdate?.(po.id, { status: 'Enviada a aprobación' });
      setAuditLoading(true);
      getPoAuditLog({ poId: po.id }).then(d => setAuditLog(d.entries)).finally(() => setAuditLoading(false));
    } catch (e: unknown) { toast.error((e as Error).message ?? 'Error al enviar'); }
    setSubmitting(false);
  };

  // D7: quien la creó la retira de aprobación para corregirla, sin pedir que se la rechacen.
  const handleWithdraw = async () => {
    if (!po) return;
    setWithdrawing(true);
    try {
      await withdrawPurchaseOrder({ id: po.id });
      toast.success('Regresó a borrador: ya la puedes corregir');
      onUpdate?.(po.id, { status: 'Borrador', enrichedStatus: 'Borrador', rejectionReason: '' });
      setAuditLoading(true);
      getPoAuditLog({ poId: po.id }).then(d => setAuditLog(d.entries)).finally(() => setAuditLoading(false));
    } catch (e: unknown) { toast.error((e as Error).message ?? 'No se pudo retirar'); }
    setWithdrawing(false);
  };

  const handleReject = async () => {
    if (!po || !rejectComments.trim()) return;
    setRejecting(true);
    try {
      await rejectPurchaseOrder({ id: po.id, comments: rejectComments.trim() });
      toast.success('Se regresó para corregir. Quien la creó ve tu comentario al abrirla.');
      onUpdate?.(po.id, { status: 'Borrador', rejectionReason: rejectComments.trim() });
      setRejectOpen(false);
      setRejectComments('');
      setAuditLoading(true);
      getPoAuditLog({ poId: po.id }).then(d => setAuditLog(d.entries)).finally(() => setAuditLoading(false));
    } catch (e: unknown) { toast.error((e as Error).message ?? 'Error al rechazar'); }
    setRejecting(false);
  };

  const handleCancel = async () => {
    if (!po || !cancelComments.trim()) return;
    setCancelling(true);
    try {
      const res = await cancelPurchaseOrder({ id: po.id, comments: cancelComments.trim() });
      toast.success(res.emailSent ? 'ODC cancelada. Se le avisó al proveedor por correo.' : 'ODC cancelada.');
      setPayments(prev => prev.map(p => (p.status === 'Programado' ? { ...p, status: 'Cancelado' } : p)));
      onUpdate?.(po.id, { status: 'Cancelada' });
      setCancelOpen(false);
      setCancelComments('');
      setAuditLoading(true);
      getPoAuditLog({ poId: po.id }).then(d => setAuditLog(d.entries)).finally(() => setAuditLoading(false));
    } catch (e: unknown) { toast.error((e as Error).message ?? 'Error al cancelar'); }
    setCancelling(false);
  };

  const handleEmailSent = (sentTo: string) => {
    const sentAt = new Date().toISOString();
    setLocalEmailSentAt(sentAt);
    setLocalEmailSentTo(sentTo);
    onUpdate?.(po!.id, { emailSentAt: sentAt, emailSentTo: sentTo });
  };

  if (!po) return null;

  const isReadOnly = po.readOnly ?? false;
  const isCreator = po.createdBy === userEmail;
  const status = po.status ?? 'Borrador';

  const canEdit = !isReadOnly && (status === 'Borrador' || userLevel === 'Socios');
  // E8: borrar la manda a la papelera; nada con factura, con pago o ya mandado al proveedor (eso se cancela).
  const motivoNoBorrar = motivoNoSePuedeBorrar({ emailSentAt: localEmailSentAt ?? po.emailSentAt, tieneFacturas: !!po.invoiceStatus, tienePagos: payments.length > 0 || !!po.paymentStatus });
  const canDelete = !motivoNoBorrar && ((isCreator && status === 'Borrador') || (userLevel === 'Finanzas' && status === 'Borrador') || userLevel === 'Socios');
  const canSubmit = status === 'Borrador' && !isReadOnly && (isCreator || userLevel === 'Finanzas' || userLevel === 'Socios');
  // El servidor dice si tú puedes aprobar esta ODC (tope por área y nivel, y nunca quien recibe el dinero).
  const canApproveThis = canApprove && status === 'Enviada a aprobación' && po.aprobacion?.puedo !== false;
  const canReject = canApproveThis;
  const isSameArea = po.category ? userCostCenters.includes(po.category) : false;
  const isHighLevel = userLevel === 'Finanzas' || userLevel === 'Socios';
  // E3: cancelar y mandar al proveedor, solo quien puede actuar sobre la ODC (nunca quien solo consulta).
  const canAct = puedeActuarSobreOdc({ nivel: userLevel, soloLectura: isReadOnly, esCreador: isCreator, categoria: po.category, areasDelUsuario: userCostCenters });
  // E2: una ODC con un pago hecho no se cancela.
  const canCancel = canAct && status !== 'Pagada' && !motivoNoSePuedeCancelar(status, payments);
  // D8: un borrador que se puede mandar a la papelera no enseña también «Cancelar ODC» (eran dos botones rojos para lo mismo).
  const mostrarCancelar = canCancel && !(status === 'Borrador' && canDelete);
  // D7: retirar de aprobación, quien la creó (o Socios) mientras nadie la haya aprobado.
  const canWithdraw = !isReadOnly && !motivoNoSePuedeRetirar({ status, createdBy: po.createdBy, email: userEmail, nivel: userLevel });
  const postAprobacion = status !== 'Cancelada' && ['Aprobada', 'Factura recibida', 'Factura validada', 'Pago programado', 'Pagada'].includes(po.enrichedStatus ?? status);
  const avisoPagos = avisoPagosProgramados(payments);
  const correoAviso = (localEmailSentAt ?? po.emailSentAt) ? (localEmailSentTo ?? po.emailSentTo ?? '') : '';
  const pdfUrl = localPdfUrl;
  const emailSentAt = localEmailSentAt;
  const emailSentTo = localEmailSentTo;

  return (
    <>
      <Dialog open={open} onOpenChange={v => { if (!v) onClose(); }}>
        <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col gap-0 p-0 overflow-hidden">
          {/* Header */}
          <DialogHeader className="px-6 py-4 border-b flex-shrink-0 text-left sm:text-left">
            {/* D8: número y proveedor a todo lo ancho; el estado y «Copiar liga» abajo (en el celular el nombre se cortaba). */}
            <div className="min-w-0 pr-8">
              <p className="text-xs text-muted-foreground font-mono mb-0.5">{po.poNumber}</p>
              <DialogTitle className="text-base leading-tight line-clamp-2">{po.supplierName ?? 'Sin proveedor'}</DialogTitle>
              {po.projectCode && <p className="text-xs text-muted-foreground mt-0.5">{po.projectCode}</p>}
            </div>
            <div className="flex items-center gap-2 flex-wrap mt-2">
              <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold ${STATUS_STYLES[po.enrichedStatus ?? po.status ?? ''] ?? 'bg-muted text-muted-foreground'}`}>
                {po.enrichedStatus ?? po.status ?? 'Borrador'}
              </span>
              {isReadOnly && (
                <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-muted text-muted-foreground border border-border">Solo lectura</span>
              )}
              {/* L8: la liga directa a esta ODC, para mandarla por chat. */}
              <button
                type="button"
                onClick={() => {
                  const liga = `${window.location.origin}/admin/ordenes?abrir=${encodeURIComponent(po.id)}`;
                  navigator.clipboard?.writeText(liga).then(() => toast.success('Liga copiada'), () => toast.error('No se pudo copiar la liga'));
                }}
                className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <Link2 className="w-3.5 h-3.5" /> Copiar liga
              </button>
            </div>
            <div className="mt-4"><ComoVa po={po} /></div>
          </DialogHeader>

          {/* Cancelled banner */}
          {status === 'Cancelada' && (
            <div className="px-6 py-3 bg-destructive/10 border-b border-destructive/20 flex items-center gap-2.5">
              <XCircle className="w-4 h-4 text-destructive shrink-0" />
              <p className="text-sm font-semibold text-destructive">Esta orden de compra ha sido cancelada y no puede procesarse.</p>
            </div>
          )}

          {/* Scrollable body */}
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
            <div className="grid grid-cols-3 gap-x-6 gap-y-4">
              <InfoRow label="Proveedor" value={po.supplierName} />
              <InfoRow label="Proyecto" value={po.projectCode} />
              <InfoRow label="Rubro / C. Costo" value={po.category} />
              <InfoRow label="Fecha de emisión" value={fmtDate(po.issueDate)} />
              <InfoRow label="Monto total" value={fmtCurrency(po.totalAmount, po.currency)} />
              <InfoRow label="Moneda" value={po.currency} />
              <InfoRow label="Condiciones de pago" value={po.paymentTerms} />
              <InfoRow label="Creado por" value={(po as PO & { createdByName?: string }).createdByName ?? po.createdBy?.split('@')[0]} />
              <InfoRow label="Aprobado por" value={po.approvedBy?.split('@')[0]} />
              {po.billingEntity && <InfoRow label="Facturar a" value={po.billingEntity} />}
            </div>

            {po.orderType === 'Anticipo' && (
              <div className="flex items-start gap-2.5 px-4 py-3 rounded-lg bg-orange-50 border border-orange-200 dark:bg-orange-950/40 dark:border-orange-800 text-orange-800 dark:text-orange-300">
                <span className="text-base leading-none mt-0.5">⚠️</span>
                <p className="text-sm font-medium leading-snug">Este anticipo deberá descontarse en la OC de cierre del proyecto.</p>
              </div>
            )}

            {/* P4: para alguien del equipo. Quién la aprueba ya sale arriba, bajo «Cómo va»; aquí solo lo que no se ve ahí:
                que nadie alcanza a aprobarla, o por qué tú no puedes. */}
            {(() => {
              const esParaMi = !!po.aprobacion?.motivo?.includes('es para ti');
              const ap = status === 'Enviada a aprobación' ? po.aprobacion : undefined;
              const nadie = !!ap && ap.aprueban.length === 0;
              const porQueNo = !!ap && canApprove && !ap.puedo && !!ap.motivo && !esParaMi ? ap.motivo : '';
              if (!po.paraEquipo && !nadie && !porQueNo) return null;
              return (
                <div className="flex items-start gap-2.5 px-4 py-3 rounded-lg bg-violet-50 border border-violet-200 dark:bg-violet-950/40 dark:border-violet-800">
                  <UserRound className="w-4 h-4 text-violet-600 dark:text-violet-300 flex-shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    {po.paraEquipo && (
                      <p className="text-sm font-semibold text-violet-900 dark:text-violet-100">
                        {esParaMi
                          ? 'Esta ODC es para ti: la tiene que aprobar otra persona con tope suficiente.'
                          : `Es para alguien del equipo: ${po.paraEquipo}. ${po.paraEquipo} no la puede aprobar.`}
                      </p>
                    )}
                    {(nadie || porQueNo) && (
                      <p className="text-xs text-violet-900/80 dark:text-violet-100/80 leading-relaxed">
                        {nadie ? 'Nadie tiene tope suficiente para aprobarla: revisa los topes en Configuración.' : porQueNo}
                      </p>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* El motivo de una ODC devuelta ya sale arriba, bajo «Cómo va» (antes salía dos veces). */}
            {po.serviceDescription && (
              <div className="space-y-1">
                <p className="text-[11px] text-muted-foreground uppercase tracking-wide font-medium">Servicio / Descripción</p>
                <p className="text-sm bg-muted/30 rounded-lg px-3 py-2 leading-relaxed">{po.serviceDescription}</p>
              </div>
            )}

            {po.notes && (
              <div className="space-y-1">
                <p className="text-[11px] text-muted-foreground uppercase tracking-wide font-medium">Notas internas</p>
                <p className="text-sm bg-muted/30 rounded-lg px-3 py-2 leading-relaxed">{po.notes}</p>
              </div>
            )}

            {/* Line items: arriba, junto al servicio (D8) */}
            <div className="space-y-2">
              <p className="text-[11px] text-muted-foreground uppercase tracking-wide font-medium">Líneas de detalle</p>
              <LinesTable lines={lines} currency={po.currency ?? undefined} loading={linesLoading} />
            </div>

            {/* Payments */}
            {(() => {
              const realized = payments.filter(p => p.status === 'Realizado').reduce((s, p) => s + (p.amount ?? 0), 0);
              const total = po.totalAmount ?? 0;
              const pct = total > 0 ? Math.min(100, (realized / total) * 100) : 0;
              return (
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <CreditCard className="w-3.5 h-3.5 text-muted-foreground" />
                    <p className="text-[11px] text-muted-foreground uppercase tracking-wide font-medium">Pagos</p>
                  </div>
                  {payments.length === 0 ? (
                    <p className="text-sm text-muted-foreground italic">Sin pagos registrados</p>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="text-muted-foreground">Pagado: <span className="font-bold text-foreground">{fmtCurrency(realized, po.currency ?? undefined)}</span></span>
                        <span className="text-muted-foreground">Total: {fmtCurrency(total, po.currency ?? undefined)}</span>
                      </div>
                      <Progress value={pct} className="h-1.5 mb-3" />
                      <div className="border rounded-lg divide-y divide-border overflow-hidden">
                        {payments.map(p => (
                          <div key={p.id} className="flex items-center justify-between px-3 py-2 text-xs hover:bg-muted/20">
                            <div className="flex items-center gap-2">
                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${PAYMENT_STATUS_STYLES[p.status ?? ''] ?? 'bg-muted text-muted-foreground'}`}>{p.status}</span>
                              <span className="text-muted-foreground">{fmtDate(p.paymentDate)}</span>
                              {p.method && <span className="text-muted-foreground">{p.method}</span>}
                            </div>
                            <span className="font-bold">{fmtCurrency(p.amount, p.currency ?? undefined)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {emailSentAt && (
              <div className="flex flex-wrap gap-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300 text-xs font-medium border border-blue-200 dark:border-blue-800">
                  <Mail className="w-3.5 h-3.5" /> Se le mandó a {emailSentTo} el {fmtDateTime(emailSentAt)}
                </span>
              </div>
            )}

            {/* PDF Preview — abajo, después de las líneas y los pagos (D8) */}
            {(generatingPdf || pdfPreviewLoading || pdfBase64Preview) && (
              <div className="space-y-2">
                <p className="text-[11px] text-muted-foreground uppercase tracking-wide font-medium flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5" /> Vista previa del PDF
                </p>
                {generatingPdf || pdfPreviewLoading ? (
                  <div className="relative h-[450px] w-full rounded-lg border border-border overflow-hidden">
                    <Skeleton className="h-full w-full rounded-lg" />
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        {generatingPdf ? 'Generando PDF...' : 'Cargando preview...'}
                      </div>
                    </div>
                  </div>
                ) : pdfBase64Preview ? (
                  <iframe
                    src={`data:application/pdf;base64,${pdfBase64Preview}#toolbar=0&navpanes=0`}
                    className="h-[450px] w-full rounded-lg border border-border"
                    title={`OC-${po.poNumber}.pdf`}
                  />
                ) : null}
              </div>
            )}

            {/* Evidencias y adjuntos */}
            <PoAttachmentsSection
              poId={po.id}
              status={status}
              userEmail={userEmail}
              canUpload={isCreator || isSameArea || isHighLevel}
              isHighLevel={isHighLevel}
              open={open}
            />

            {/* Audit Log */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <History className="w-3.5 h-3.5 text-muted-foreground" />
                <p className="text-[11px] text-muted-foreground uppercase tracking-wide font-medium">Historial de cambios</p>
              </div>
              <AuditLog entries={auditLog} loading={auditLoading} />
            </div>
          </div>

          {/* Footer (D8): lo que detiene la ODC, a la izquierda y discreto; lo que la mueve, a la derecha, y el paso que sigue relleno. */}
          {/* En el celular: los botones que mueven la ODC arriba y a todo lo ancho; cancelar y papelera abajo. */}
          <div className="px-4 sm:px-6 py-3 sm:py-4 border-t flex-shrink-0 flex flex-col-reverse sm:flex-row sm:items-center gap-2">
            <div className="flex items-center gap-1 sm:gap-2 justify-center sm:justify-start">
            {mostrarCancelar && (
              <Button variant="ghost" size="sm" className="gap-1.5 text-destructive hover:text-destructive hover:bg-destructive/10" onClick={() => setCancelOpen(true)}>
                <Ban className="w-3.5 h-3.5" /> Cancelar ODC
              </Button>
            )}
            {canDelete && (
              <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10" onClick={() => onDelete(po)}>
                <Trash2 className="w-3.5 h-3.5" /> A la papelera
              </Button>
            )}
            </div>
            <div className="hidden sm:block flex-1" />
            <div className="flex flex-wrap items-center gap-2 [&>*]:flex-1 sm:[&>*]:flex-none [&_button]:w-full sm:[&_button]:w-auto">
            {canEdit && (
              <Button variant="outline" size="sm" className="gap-1.5" onClick={() => { onClose(); onEdit(po); }}>
                <Edit2 className="w-3.5 h-3.5" /> Editar
              </Button>
            )}
            {canWithdraw && (
              <Button variant="outline" size="sm" className="gap-1.5" onClick={handleWithdraw} disabled={withdrawing}>
                {withdrawing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Undo2 className="w-3.5 h-3.5" />}
                {withdrawing ? 'Retirando...' : 'Retirar de aprobación'}
              </Button>
            )}
            {canReject && (
              <Button variant="outline" size="sm" className="gap-1.5 text-amber-700 border-amber-300 hover:bg-amber-50 dark:text-amber-300 dark:border-amber-800 dark:hover:bg-amber-950" onClick={() => setRejectOpen(true)}>
                <Undo2 className="w-3.5 h-3.5" /> Regresar para corregir
              </Button>
            )}
            {postAprobacion && pdfBase64Preview && (
              <a href={`data:application/pdf;base64,${pdfBase64Preview}`} download={`OC-${po.poNumber}.pdf`}>
                <Button variant="outline" size="sm" className="gap-1.5">
                  <ExternalLink className="w-3.5 h-3.5" /> Bajar PDF
                </Button>
              </a>
            )}
            {postAprobacion && canAct && (
              <Button variant="outline" size="sm" className="gap-1.5" onClick={handleGeneratePdf} disabled={generatingPdf}>
                <FileText className="w-3.5 h-3.5" />{generatingPdf ? 'Haciendo el PDF...' : pdfUrl ? 'Rehacer PDF' : 'Hacer PDF'}
              </Button>
            )}
            {canSubmit && (
              <Button size="sm" className="gap-1.5 bg-[#0F3D4D] hover:bg-[#0F3D4D]/90 text-white" onClick={handleSubmit} disabled={submitting}>
                {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                {submitting ? 'Mandando...' : 'Mandar a aprobación'}
              </Button>
            )}
            {canApproveThis && (
              <Button size="sm" className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white" onClick={() => onApprove(po)}>
                <CheckCircle2 className="w-3.5 h-3.5" /> Aprobar
              </Button>
            )}
            {postAprobacion && canAct && (
              <Button size="sm" className="gap-1.5 bg-[#0F3D4D] hover:bg-[#0F3D4D]/90 text-white" onClick={() => setEmailOpen(true)}>
                <Mail className="w-3.5 h-3.5" />{emailSentAt ? 'Volver a mandar al proveedor' : 'Mandar al proveedor'}
              </Button>
            )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Reject dialog */}
      <Dialog open={rejectOpen} onOpenChange={v => { if (!v) { setRejectOpen(false); setRejectComments(''); } }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Undo2 className="w-4 h-4" /> Regresar para corregir
            </DialogTitle>
          </DialogHeader>
          <div className="py-2 space-y-3">
            <p className="text-sm text-muted-foreground">
              La ODC <strong>{po.poNumber}</strong> vuelve a <strong>borrador</strong>. Quien la creó ve tu comentario al abrirla, la corrige y la vuelve a mandar a aprobación.
            </p>
            <div className="space-y-1.5">
              <Label className="text-xs">Qué hay que corregir <span className="text-destructive">*</span></Label>
              <Textarea rows={4} className="resize-none text-sm" placeholder="Por ejemplo: falta el desglose de incentivos por sesión" value={rejectComments} onChange={e => setRejectComments(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => { setRejectOpen(false); setRejectComments(''); }} disabled={rejecting}>No</Button>
            <Button onClick={handleReject} disabled={rejecting || !rejectComments.trim()} className="gap-1.5 bg-amber-600 text-white hover:bg-amber-700">
              {rejecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Undo2 className="w-3.5 h-3.5" />}
              {rejecting ? 'Regresando...' : 'Regresar para corregir'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {po && (
        <SendEmailDialog po={po} open={emailOpen} onClose={() => setEmailOpen(false)} onSent={handleEmailSent} />
      )}

      {/* Cancel dialog */}
      <Dialog open={cancelOpen} onOpenChange={v => { if (!v) { setCancelOpen(false); setCancelComments(''); } }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <Ban className="w-4 h-4" /> Cancelar la ODC {po?.poNumber}
            </DialogTitle>
          </DialogHeader>
          <div className="py-2 space-y-3">
            <p className="text-sm text-muted-foreground">
              Queda <strong>cancelada</strong>: ya no se aprueba, no se le manda al proveedor ni se le programa pago. No se borra: se queda en «Canceladas» con su historial y el motivo que escribas aquí.
            </p>
            {avisoPagos && (
              <p className="text-xs leading-snug rounded-md px-3 py-2 bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">{avisoPagos}</p>
            )}
            {correoAviso ? (
              <p className="text-xs leading-snug rounded-md px-3 py-2 bg-sky-50 text-sky-800 border border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800">
                Esta ODC ya se le mandó al proveedor, así que le va a llegar un correo a <strong>{correoAviso}</strong> avisándole que se canceló, con el motivo que escribas aquí.
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">No se le escribe al proveedor: esta ODC nunca se le mandó.</p>
            )}
            <div className="space-y-1.5">
              <Label className="text-xs">Motivo de cancelación <span className="text-destructive">*</span></Label>
              <Textarea rows={4} className="resize-none text-sm" placeholder="Explica el motivo de la cancelación..." value={cancelComments} onChange={e => setCancelComments(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => { setCancelOpen(false); setCancelComments(''); }} disabled={cancelling}>No, dejarla</Button>
            <Button onClick={handleCancel} disabled={cancelling || !cancelComments.trim()} className="gap-1.5 bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {cancelling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Ban className="w-3.5 h-3.5" />}
              {cancelling ? 'Cancelando...' : 'Sí, cancelar la ODC'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
