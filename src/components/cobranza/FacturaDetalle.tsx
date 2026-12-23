import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { AlertTriangle, ArrowRightLeft, Ban, ChevronRight, ExternalLink, History, Loader2, Paperclip, RotateCcw, Save, StickyNote } from 'lucide-react';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { getCollectionProcessDetail, saveCollectionProcess } from 'zite-endpoints-sdk';
import { useAuth } from 'zite-auth-sdk';
import CollectionAttachmentsSection, { CollectionAttachment } from './CollectionAttachmentsSection';
import MoverFacturaDialog from './MoverFacturaDialog';
import PasosFactura from './PasosFactura';
import { toast } from 'sonner';
import { fmtCurrency } from '../../lib/format';
import type { FacturaPorMover } from '@/lib/cobranza/moverDeDeal';
import { hoyLocal, vencimientoParaLista, normalizarMoneda } from '@/lib/cobranza/resumen';
import {
  NOMBRE_DEL_CAMPO, armarGuardado, camposCambiados, camposDeFactura, fechaConAnio, fechaDePaso, mezclarCampos, pasoQueSigue, pasosVisibles,
  problemaAlGuardar, problemaFechaDeCobro, type CampoFactura, type CamposFactura,
} from '@/lib/cobranza/detalle';
import { REGIMENES_FISCALES } from '@/lib/clientes/catalogos';
import type { Contacto, Entidad } from '@/components/clientes/tipos';
import Pastilla from '@/components/clientes/Pastilla';
import { ALERTA } from '@/lib/toolColors';
import { TRAMO_UI } from './tramos';
import { puedeVerCobranza } from '@/lib/cobranza/acceso';

const PHASES = [
  'Por iniciar', 'Proforma creada', 'Proforma enviada', 'Factura creada', 'Factura enviada',
  'Subida al portal', 'GR / Migo', 'Cobranza programada', 'Pagada', 'Atrasada',
];
const ACTION_STYLES: Record<string, string> = {
  'Creado': 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  'Fase actualizada': 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300',
  'Estatus actualizado': 'bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300',
  'Fecha programada': 'bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300',
  'Marcado como pagado': 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  'Editado': 'bg-muted text-muted-foreground',
  'Cancelada': 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300',
  'Reactivada': 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  'Adjunto agregado': 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300',
  'Adjunto eliminado': 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300',
};

const ETIQUETA = 'block text-[11px] text-muted-foreground uppercase tracking-wide font-medium';
// Columnas según el ancho que haya (no el de la pantalla): tres en el diálogo de escritorio, dos en una ventana angosta, una en el celular.
const REJILLA = { gridTemplateColumns: 'repeat(auto-fill, minmax(13rem, 1fr))' };

function fmtDateTime(d?: string) {
  if (!d) return '';
  return new Date(d).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

type AuditEntry = { id: string; timestamp?: string; action: string; userEmail?: string; userName?: string; comments?: string };

function AuditLog({ entries }: { entries: AuditEntry[] }) {
  if (entries.length === 0) return <p className="text-sm text-muted-foreground italic">Sin historial todavía</p>;
  return (
    <div className="relative pl-1">
      <div className="absolute left-3 top-2 bottom-2 w-px bg-border" />
      <div className="space-y-4">
        {entries.map((entry, i) => (
          <div key={entry.id ?? i} className="flex gap-3">
            <div className={`w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 z-10 text-[10px] font-bold mt-0.5 ${ACTION_STYLES[entry.action] ?? 'bg-muted text-muted-foreground'}`}>
              {entry.action[0]}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-x-2 gap-y-0.5 flex-wrap">
                <span className={`text-[11px] font-semibold px-1.5 py-0.5 rounded ${ACTION_STYLES[entry.action] ?? 'bg-muted text-muted-foreground'}`}>
                  {entry.action}
                </span>
                <span className="text-xs text-muted-foreground font-medium">{entry.userName || entry.userEmail?.split('@')[0]}</span>
                <span className="text-xs text-muted-foreground">{fmtDateTime(entry.timestamp)}</span>
              </div>
              {entry.comments && (
                <p className="text-xs text-muted-foreground mt-1 bg-muted/30 rounded px-2 py-1.5 leading-relaxed break-words">{entry.comments}</p>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Un grupo de datos con su título; las columnas se acomodan solas al ancho. */
function Grupo({ titulo, children, pie }: { titulo: string; children: React.ReactNode; pie?: React.ReactNode }) {
  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold">{titulo}</h3>
      <div className="grid gap-x-4 gap-y-3" style={REJILLA}>{children}</div>
      {pie}
    </div>
  );
}

function Campo({ id, etiqueta, ayuda, completo, children }: { id: string; etiqueta: string; ayuda?: string; completo?: boolean; children: React.ReactNode }) {
  return (
    <div className={`min-w-0 space-y-1 ${completo ? 'col-span-full' : ''}`}>
      <label htmlFor={id} className={ETIQUETA}>{etiqueta}</label>
      {children}
      {ayuda && <p className="text-[11px] leading-snug text-muted-foreground">{ayuda}</p>}
    </div>
  );
}

/** Un dato de solo lectura; lo vacío no se muestra. */
type FilaLectura = { etiqueta: string; valor?: string | null; mono?: boolean; completo?: boolean };

function GrupoLectura({ titulo, filas, pie }: { titulo: string; filas: FilaLectura[]; pie?: React.ReactNode }) {
  const llenas = filas.filter(f => f.valor != null && f.valor !== '');
  if (llenas.length === 0 && !pie) return null;
  return (
    <Grupo titulo={titulo} pie={pie}>
      {llenas.map(f => (
        <div key={f.etiqueta} className={`min-w-0 space-y-0.5 ${f.completo ? 'col-span-full' : ''}`}>
          <p className={ETIQUETA}>{f.etiqueta}</p>
          <p className={f.mono ? 'break-all font-mono text-xs' : 'text-sm font-medium'}>{f.valor}</p>
        </div>
      ))}
    </Grupo>
  );
}

/** Notas, Documentos e Historial: cerrados al abrir la factura, con su conteo o un adelanto de lo que traen. */
function Plegable({ titulo, icono, cuenta, adelanto, children }: { titulo: string; icono: React.ReactNode; cuenta?: number; adelanto?: string; children: React.ReactNode }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <Collapsible open={abierto} onOpenChange={setAbierto} className="rounded-xl border border-border bg-card">
      <CollapsibleTrigger className="flex w-full min-w-0 items-center gap-2 rounded-xl px-4 py-3 text-left hover:bg-muted/30">
        <ChevronRight className={`h-4 w-4 flex-shrink-0 text-muted-foreground transition-transform ${abierto ? 'rotate-90' : ''}`} />
        {icono}
        <span className="text-sm font-medium">{titulo}</span>
        {cuenta != null && <span className="rounded-full bg-muted px-1.5 text-[11px] font-semibold tabular-nums">{cuenta}</span>}
        {!abierto && adelanto && <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{adelanto}</span>}
      </CollapsibleTrigger>
      <CollapsibleContent className="border-t border-border px-4 py-4">{children}</CollapsibleContent>
    </Collapsible>
  );
}

interface CatalogoDelCliente { clientId: string; clientName: string; entities: Entidad[]; contacts: Contacto[] }

const enlaceCliente = (id?: string) => `/comercial/clientes${id ? `?cliente=${id}` : ''}`;
function VerCliente({ id, texto = 'Abrir ficha del cliente' }: { id?: string; texto?: string }) {
  return <a href={enlaceCliente(id)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">{texto}<ExternalLink className="w-3 h-3" /></a>;
}

// Lo que el catálogo de Clientes sabe de la razón social de la factura (qué pide ese cliente) y a quién escribirle para cobrar.
function FichaDelCliente({ catalogo, entidad }: { catalogo: CatalogoDelCliente; entidad?: Entidad }) {
  const contactos = catalogo.contacts.filter(c => !c.entityId || c.entityId === entidad?.id);
  const regimen = entidad?.taxRegime ? REGIMENES_FISCALES.find(x => x.clave === entidad.taxRegime) : undefined;
  const fiscal = entidad ? [entidad.rfc ? `RFC ${entidad.rfc}` : null, entidad.taxRegime ? `régimen ${regimen ? `${regimen.clave} ${regimen.nombre}` : entidad.taxRegime}` : null].filter(Boolean).join(', ') : '';
  const condiciones = entidad ? [
    entidad.creditDays != null ? `${entidad.creditDays} días de crédito` : null,
    entidad.paymentMethod,
    entidad.requiresPo ? 'pide orden de compra' : null,
  ].filter(Boolean).join(', ') : '';
  const portal = entidad?.requiresPortal && entidad.portalUrl ? entidad.portalUrl : undefined;
  const hayCaja = !!entidad && !!(fiscal || condiciones || entidad.billingEmails || portal || entidad.processNotes);
  return (
    <div className="space-y-3">
      {(hayCaja || contactos.length > 0) && (
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(16rem, 1fr))' }}>
          {hayCaja && entidad && (
            <div className="space-y-1 rounded-lg bg-muted/40 px-3.5 py-3 text-sm">
              {fiscal && <p className="text-xs text-muted-foreground">{fiscal}</p>}
              {condiciones && <p>{condiciones.charAt(0).toUpperCase() + condiciones.slice(1)}</p>}
              {entidad.billingEmails && <p className="break-words text-muted-foreground">Facturas a: {entidad.billingEmails}</p>}
              {portal && <a href={portal} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline"><ExternalLink className="w-3.5 h-3.5" />Portal del cliente</a>}
              {entidad.processNotes && <p className="whitespace-pre-wrap text-muted-foreground">{entidad.processNotes}</p>}
            </div>
          )}
          {contactos.length > 0 && (
            <div className="space-y-1.5">
              <p className={ETIQUETA}>Contactos de cobranza</p>
              {contactos.map(c => (
                <div key={c.id} className="text-sm leading-snug">
                  <p><span className="font-medium">{c.name}</span>{c.role && <span className="text-muted-foreground">, {c.role}</span>}</p>
                  {(c.email || c.phone) && (
                    <p className="break-words text-xs text-muted-foreground">
                      {c.email && <a href={`mailto:${c.email}`} className="hover:underline">{c.email}</a>}
                      {c.email && c.phone && ', '}
                      {c.phone && <a href={`tel:${c.phone}`} className="hover:underline">{c.phone}</a>}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      <VerCliente id={catalogo.clientId} />
    </div>
  );
}

type Detail = Awaited<ReturnType<typeof getCollectionProcessDetail>>;

interface Props {
  processId: string;
  /** Se llama después de cualquier cambio guardado, para que la lista de afuera se refresque. */
  onChanged?: () => void;
  /** Se llama cuando la factura se pasó a otro deal (después de onChanged): la lista del deal de donde salió ya no la trae. */
  onMoved?: () => void;
}

/** Lo que la persona edita (`campos`) contra lo último que dijo el servidor (`base`). */
interface Formulario {
  base: CamposFactura;
  campos: CamposFactura;
  // true solo cuando la persona edita la fecha programada a mano en esta sesión — si se
  // manda siempre el valor actual (aunque no se haya tocado), saveCollectionProcess.ts
  // lo interpreta como un ajuste manual explícito y nunca vuelve a recalcularlo
  // solo con factura+días de crédito (confirmado en vivo: tras el primer guardado
  // con fecha ya poblada, cambiar los días de crédito dejaba de mover la fecha).
  fechaProgramadaTocada: boolean;
}

// El detalle de UNA factura (un proceso de cobranza). Arriba, lo esencial: cliente, folio, deal, monto, estado y el siguiente paso con su botón.
// Luego los datos (editables para quien puede), en tres grupos, y al final, plegados, Notas, Documentos e Historial.
// Lo usan la Facturación del deal, la pestaña Cobranza del proyecto y la pantalla general.
export default function FacturaDetalle({ processId, onChanged, onMoved }: Props) {
  const { user } = useAuth();
  const canEdit = puedeVerCobranza(user as any);

  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmarCancelar, setConfirmarCancelar] = useState(false);
  const [moviendo, setMoviendo] = useState(false);
  const [form, setForm] = useState<Formulario | null>(null);
  // La fecha del depósito que pide «Marcar como pagada»: hoy (fecha local, no la UTC) mientras nadie la cambie.
  const [fechaDeposito, setFechaDeposito] = useState(() => hoyLocal());

  // Factura en otra moneda que su deal (p. ej. facturada en dólares a un deal en pesos): se anota cuánto vale en la del deal.
  const otraMoneda = !!detail?.dealCurrency && normalizarMoneda(detail.currency) !== normalizarMoneda(detail.dealCurrency);
  const nombreMoneda = detail?.dealCurrency === 'USD' ? 'dólares' : 'pesos';

  // Único punto que sincroniza los campos editables con lo que manda el servidor — se usa en la carga inicial y después de cada guardado, para que
  // valores calculados del lado del servidor (p. ej. la fecha programada que recalcula saveCollectionProcess.ts) se vean sin recargar la página.
  // Con `conservar`, lo que la persona estaba editando y aún no guarda se queda (ver mezclarCampos); `forzar` toma esos datos del servidor de todos modos.
  const hydrateFields = (d: Detail, conservar = false, forzar: CampoFactura[] = []) => {
    setDetail(d);
    const nueva = camposDeFactura(d);
    setForm(prev => {
      if (!conservar || !prev) return { base: nueva, campos: nueva, fechaProgramadaTocada: false };
      return {
        base: nueva,
        campos: mezclarCampos(prev.campos, prev.base, nueva, forzar),
        fechaProgramadaTocada: prev.fechaProgramadaTocada && prev.campos.scheduledPaymentDate !== prev.base.scheduledPaymentDate,
      };
    });
  };

  useEffect(() => {
    let vigente = true;
    setLoading(true);
    setDetail(null);
    setForm(null);
    getCollectionProcessDetail({ id: processId })
      .then(d => {
        if (!vigente) return;
        if (d.found) hydrateFields(d); else setDetail(null);
      })
      .catch(() => { if (vigente) setDetail(null); })
      .finally(() => { if (vigente) setLoading(false); });
    return () => { vigente = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [processId]);

  const refreshDetail = async (conservar = false, forzar: CampoFactura[] = []) => {
    const d = await getCollectionProcessDetail({ id: processId });
    if (d.found) hydrateFields(d, conservar, forzar); else setDetail(null);
    onChanged?.();
  };

  const poner = (k: CampoFactura, v: string) => setForm(f => (f ? { ...f, campos: { ...f.campos, [k]: v } } : f));
  const ponerFechaProgramada = (v: string) => setForm(f => (f ? { ...f, campos: { ...f.campos, scheduledPaymentDate: v }, fechaProgramadaTocada: true } : f));
  // Al pasar el paso a «Pagada» a mano, la fecha de cobro arranca en hoy (se puede cambiar antes de guardar); en otro paso vuelve a la guardada.
  const ponerPaso = (v: string) => setForm(f => (f ? { ...f, campos: { ...f.campos, phase: v, paidAt: v === 'Pagada' ? (f.campos.paidAt || hoyLocal()) : f.base.paidAt } } : f));
  const descartar = () => setForm(f => (f ? { base: f.base, campos: f.base, fechaProgramadaTocada: false } : f));

  const handleSave = async () => {
    if (!detail || !form) return;
    const problema = problemaAlGuardar(form.campos, form.base, hoyLocal());
    if (problema) { toast.error(problema); return; }
    const cambios = armarGuardado(form.campos, form.base, { otraMoneda, fechaProgramadaTocada: form.fechaProgramadaTocada });
    if (Object.keys(cambios).length === 0) { descartar(); return; }
    setSaving(true);
    try {
      await saveCollectionProcess({ id: processId, ...cambios });
      toast.success('Factura actualizada');
      await refreshDetail();
    } catch (err: unknown) {
      toast.error((err as Error).message ?? 'Error al guardar');
    }
    setSaving(false);
  };

  // Avanzar al siguiente paso con un clic: sella la fecha del paso y lo deja en la bitácora (ver saveCollectionProcess.ts); en «Pagada» va la fecha
  // del depósito que se eligió junto al botón y el estatus pasa solo a «Pagado».
  const avanzar = async (paso: string) => {
    const pagar = paso === 'Pagada';
    if (pagar) {
      const problema = problemaFechaDeCobro(fechaDeposito, hoyLocal());
      if (problema) { toast.error(problema); return; }
    }
    setSaving(true);
    try {
      await saveCollectionProcess({ id: processId, phase: paso, ...(pagar ? { paidAt: fechaDeposito } : {}) });
      toast.success(pagar ? `Marcada como pagada el ${fechaConAnio(fechaDeposito)}` : `Paso completado: ${paso}`);
      await refreshDetail(true, ['phase', 'paidAt']);
    } catch (err: unknown) {
      toast.error((err as Error).message ?? 'No se pudo avanzar la factura');
    }
    setSaving(false);
  };

  // Elegir la razón social trae sus días de crédito y sus pasos a la factura (ver saveCollectionProcess.ts); por eso se guarda al momento y se vuelve a leer.
  const asignarRazonSocial = async (id: string) => {
    setSaving(true);
    try {
      await saveCollectionProcess({ id: processId, clientEntityId: id });
      toast.success('Razón social asignada');
      await refreshDetail(true);
    } catch (err: unknown) {
      toast.error((err as Error).message ?? 'No se pudo asignar la razón social');
    }
    setSaving(false);
  };

  // Cancelar aparta la factura de todos los totales sin borrarla: queda en la bitácora y se puede reactivar.
  const cancelar = async (cancelled: boolean) => {
    setSaving(true);
    try {
      await saveCollectionProcess({ id: processId, cancelled });
      toast.success(cancelled ? 'Factura cancelada' : 'Factura reactivada');
      await refreshDetail(true);
    } catch (err: unknown) {
      toast.error((err as Error).message ?? (cancelled ? 'No se pudo cancelar la factura' : 'No se pudo reactivar la factura'));
    }
    setSaving(false);
    setConfirmarCancelar(false);
  };

  // La factura ya quedó en otro deal (lo hizo el diálogo): se vuelve a leer para que muestre el deal nuevo y se avisa a la lista de afuera.
  const alMover = async (r: { dealId: string; dealName?: string }) => {
    setMoviendo(false);
    toast.success(`Factura pasada a «${r.dealName ?? 'otro deal'}»`);
    try { await refreshDetail(true); } catch { /* el movimiento ya se guardó; si no se puede releer, la lista de afuera se refresca al cerrar */ }
    onMoved?.();
  };

  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (!detail || !form) return <p className="text-sm text-muted-foreground py-10 text-center">No se pudo cargar la factura.</p>;

  const hoy = hoyLocal();
  const { campos } = form;
  const cancelada = !!detail.cancelledAt;
  const catalogo = detail.clientCatalog as CatalogoDelCliente | undefined;
  const razonSocialActual = catalogo?.entities.find(x => x.id === detail.clientEntityId);
  // Solo los pasos que aplican a su cliente, con la fecha en que se completó cada uno (ver src/lib/cobranza/detalle.ts).
  // Cancelada, no hay paso que siga: lo que faltaba queda pendiente.
  const pasos = pasosVisibles(detail, razonSocialActual).map(p => (cancelada && p.estado === 'sigue' ? { ...p, estado: 'pendiente' as const } : p));
  const siguiente = pasoQueSigue(pasos);
  const proyectosDelDeal: { projectCode: string }[] = detail.dealProjects.some((p: { projectCode: string }) => p.projectCode === campos.proyecto) || !campos.proyecto
    ? detail.dealProjects
    : [...detail.dealProjects, { projectCode: campos.proyecto }];
  const empresas = detail.billingEntities as { id: string; name: string }[];
  // Un solo estado, el mismo que dice la lista: sale de las fechas (días de atraso, cuándo vence, si ya se pagó), no de un campo que se edite a mano.
  const venc = vencimientoParaLista(detail, hoy);
  const tardo = venc.tardo != null ? `, tardó ${venc.tardo} ${venc.tardo === 1 ? 'día' : 'días'}` : '';
  const lineaDeFecha = !cancelada && venc.fecha && venc.verbo ? `${venc.verbo.charAt(0).toUpperCase()}${venc.verbo.slice(1)} ${fechaConAnio(venc.fecha)}${tardo}` : undefined;
  const cliente = catalogo?.clientName ?? detail.client;
  const proyectoActual = detail.projectCode?.trim();
  const tituloFactura = detail.invoiceNumber ? `Factura ${detail.invoiceNumber}` : 'Factura sin folio';
  // Lo que el diálogo de «Mover a otro deal» necesita saber de la factura para decir qué cambia.
  const facturaPorMover: FacturaPorMover = {
    invoiceNumber: detail.invoiceNumber,
    currency: detail.currency,
    dealSubtotal: detail.dealSubtotal,
    projectCode: proyectoActual,
    dealId: detail.dealId,
    dealName: detail.dealName,
    clientId: catalogo?.clientId,
    client: detail.client,
    razonSocial: razonSocialActual ? { id: razonSocialActual.id, name: razonSocialActual.legalName, clientId: razonSocialActual.clientId } : undefined,
  };
  const cambiados = camposCambiados(campos, form.base);
  const pagadaEnElFormulario = campos.phase === 'Pagada';
  const auditLog = detail.auditLog as AuditEntry[];
  const ultimo = auditLog[0];
  const adjuntos = detail.attachments as CollectionAttachment[];
  const notasAdelanto = campos.notes.trim().split('\n')[0];

  return (
    // min-w-0: el diálogo es una rejilla y, sin esto, un texto de una sola línea (el adelanto de las notas) lo ensanchaba más que la pantalla del celular.
    <div className="min-w-0 space-y-4">
      {/* Lo esencial: de quién es, qué factura, de qué deal, cuánto y cómo va el cobro. */}
      <header className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="min-w-0">
            <p className="break-words text-sm font-semibold text-muted-foreground">{cliente ?? 'Sin cliente'}</p>
            <h2 className="text-xl font-bold leading-tight">{tituloFactura}</h2>
            <p className="mt-1 break-words text-sm">
              <span className="text-muted-foreground">Deal </span><span className="font-medium">{detail.dealName ?? 'sin deal'}</span>
              {proyectoActual && <><span className="text-muted-foreground">, proyecto </span><span className="font-medium">{proyectoActual}</span></>}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 sm:flex-shrink-0 sm:flex-col sm:items-end">
            <Pastilla tono={cancelada ? 'gris' : TRAMO_UI[venc.tramo].tono}>{cancelada ? 'Cancelada' : venc.texto}</Pastilla>
            {lineaDeFecha && <p className="text-xs text-muted-foreground">{lineaDeFecha}</p>}
          </div>
        </div>

        <div>
          {detail.collectionAmount != null ? (
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-2xl font-bold tabular-nums">{fmtCurrency(detail.collectionAmount, detail.currency)}</span>
              <span className="text-sm text-muted-foreground">con IVA</span>
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">Sin monto todavía</p>
          )}
          {detail.subtotal != null && (
            <p className="text-sm text-muted-foreground tabular-nums">
              {detail.subtotal === detail.collectionAmount ? 'Sin IVA es el mismo monto' : `${fmtCurrency(detail.subtotal, detail.currency)} sin IVA`}
            </p>
          )}
          {otraMoneda && (detail.dealSubtotal != null ? (
            <p className="text-sm text-muted-foreground">En su deal, que es en {nombreMoneda}, cuenta como <span className="font-medium text-foreground tabular-nums">{fmtCurrency(detail.dealSubtotal, detail.dealCurrency)}</span> sin IVA</p>
          ) : (
            <p className="mt-0.5 flex items-start gap-1.5 text-sm font-medium" style={{ color: ALERTA }}>
              <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
              Falta anotar cuánto vale en {nombreMoneda}: sin eso no suma en su deal.
            </p>
          ))}
        </div>

        {canEdit && (
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            <button type="button" onClick={() => setMoviendo(true)} disabled={saving} className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline disabled:opacity-50">
              <ArrowRightLeft className="w-3.5 h-3.5" />Mover a otro deal
            </button>
            {!cancelada && (
              <button type="button" onClick={() => setConfirmarCancelar(true)} disabled={saving} className="inline-flex items-center gap-1.5 text-xs text-destructive hover:underline disabled:opacity-50">
                <Ban className="w-3.5 h-3.5" />Cancelar factura
              </button>
            )}
          </div>
        )}
      </header>

      {cancelada && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 px-4 py-3 sm:px-5">
          <p className="text-sm text-muted-foreground">Esta factura está cancelada: no suma en lo facturado, cobrado ni por cobrar.</p>
          {canEdit && (
            <Button size="sm" variant="outline" className="gap-1.5" onClick={() => cancelar(false)} disabled={saving}>
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}Reactivar
            </Button>
          )}
        </div>
      )}

      <PasosFactura
        pasos={pasos}
        hoy={hoy}
        siguiente={siguiente}
        puedeAvanzar={canEdit && !cancelada}
        porIniciar={detail.phase === 'Por iniciar'}
        saving={saving}
        fechaDeposito={fechaDeposito}
        onFechaDeposito={setFechaDeposito}
        onAvanzar={avanzar}
      />

      {/* Los datos de la factura, una sola vez: editables para quien puede, de solo lectura (sin lo vacío) para los demás. */}
      <section className="space-y-6 rounded-xl border border-border bg-card p-4 sm:p-5" aria-label="Datos de la factura">
        {canEdit ? (
          <>
            <Grupo titulo="La factura">
              <Campo id="fd-folio" etiqueta="Folio de factura">
                <Input id="fd-folio" className="h-9 text-sm" value={campos.invoiceNumber} onChange={e => poner('invoiceNumber', e.target.value)} />
              </Campo>
              <Campo id="fd-fecha-factura" etiqueta="Fecha de factura">
                <Input id="fd-fecha-factura" type="date" className="h-9 text-sm" value={campos.invoiceCreatedAt} onChange={e => poner('invoiceCreatedAt', e.target.value)} />
              </Campo>
              <Campo id="fd-oc" etiqueta="OC del cliente">
                <Input id="fd-oc" className="h-9 text-sm" value={campos.clientPo} onChange={e => poner('clientPo', e.target.value)} />
              </Campo>
              <Campo id="fd-subtotal" etiqueta="Monto sin IVA">
                <Input id="fd-subtotal" type="number" min={0} step="0.01" className="h-9 text-sm tabular-nums" value={campos.subtotal} onChange={e => poner('subtotal', e.target.value)} />
              </Campo>
              <Campo id="fd-total" etiqueta="Monto con IVA">
                <Input id="fd-total" type="number" min={0} step="0.01" className="h-9 text-sm tabular-nums" value={campos.total} onChange={e => poner('total', e.target.value)} />
              </Campo>
              {otraMoneda && (
                <Campo id="fd-valor-deal" etiqueta={`Valor sin IVA en ${nombreMoneda}`} ayuda={`La factura es en ${detail.currency} y el deal en ${nombreMoneda}: con este valor cuenta contra el precio del deal.`}>
                  <Input id="fd-valor-deal" type="number" min={0} step="0.01" className="h-9 text-sm tabular-nums" value={campos.valorEnDeal} onChange={e => poner('valorEnDeal', e.target.value)} />
                </Campo>
              )}
              <Campo id="fd-uuid" etiqueta="Folio fiscal (UUID)" completo>
                <Input id="fd-uuid" className="h-9 font-mono text-xs" value={campos.cfdiUuid} onChange={e => poner('cfdiUuid', e.target.value)} />
              </Campo>
            </Grupo>

            <Grupo titulo="El cobro">
              <Campo id="fd-paso" etiqueta="Paso actual">
                <Select value={campos.phase} onValueChange={ponerPaso}>
                  <SelectTrigger id="fd-paso" className="h-9 text-sm"><SelectValue /></SelectTrigger>
                  {/* «Atrasada» ya no se elige a mano: lo atrasado se calcula de la fecha de pago. Solo se muestra si la factura ya venía con ese valor. */}
                  <SelectContent>{PHASES.filter(p => p !== 'Atrasada' || campos.phase === 'Atrasada').map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}</SelectContent>
                </Select>
              </Campo>
              <Campo id="fd-dias" etiqueta="Días de crédito">
                <Input id="fd-dias" type="number" min={0} className="h-9 text-sm" value={campos.creditDays} onChange={e => poner('creditDays', e.target.value)} />
              </Campo>
              <Campo id="fd-fecha-pago" etiqueta="Fecha programada de pago" ayuda="Si la dejas vacía, se calcula con la fecha de factura y los días de crédito.">
                <Input id="fd-fecha-pago" type="date" className="h-9 text-sm" value={campos.scheduledPaymentDate} onChange={e => ponerFechaProgramada(e.target.value)} />
              </Campo>
              {pagadaEnElFormulario && (
                <Campo id="fd-fecha-cobro" etiqueta="Fecha de cobro" ayuda="El día en que llegó el depósito.">
                  <Input id="fd-fecha-cobro" type="date" max={hoy} className="h-9 text-sm" value={campos.paidAt} onChange={e => poner('paidAt', e.target.value)} />
                </Campo>
              )}
            </Grupo>

            <Grupo titulo="Razón social, empresa y proyecto" pie={catalogo ? <FichaDelCliente catalogo={catalogo} entidad={razonSocialActual} /> : undefined}>
              <Campo id="fd-razon" etiqueta="Razón social del cliente" ayuda={catalogo && catalogo.entities.length > 0 && !razonSocialActual ? 'Al elegirla se traen sus días de crédito y sus pasos.' : undefined}>
                {!catalogo ? (
                  <p className="text-sm text-muted-foreground">Este cliente todavía no está en el catálogo de Clientes. <VerCliente texto="Abrir Clientes" /></p>
                ) : catalogo.entities.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Sin razón social registrada. <VerCliente id={catalogo.clientId} texto="Registrarla" /></p>
                ) : (
                  <Select value={razonSocialActual?.id ?? ''} onValueChange={asignarRazonSocial} disabled={saving}>
                    <SelectTrigger id="fd-razon" className="h-9 text-sm"><SelectValue placeholder="Elige la razón social" /></SelectTrigger>
                    <SelectContent>
                      {catalogo.entities.map(x => <SelectItem key={x.id} value={x.id}>{x.legalName || 'Sin nombre'}{x.rfc ? ` (${x.rfc})` : ''}{x.active ? '' : ', desactivada'}</SelectItem>)}
                    </SelectContent>
                  </Select>
                )}
              </Campo>
              <Campo id="fd-empresa" etiqueta="Empresa operadora">
                <Select value={campos.empresaId || '__none__'} onValueChange={v => poner('empresaId', v === '__none__' ? '' : v)}>
                  <SelectTrigger id="fd-empresa" className="h-9 text-sm"><SelectValue placeholder="Sin elegir" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Sin elegir</SelectItem>
                    {empresas.map(e => <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Campo>
              {proyectosDelDeal.length > 0 && (
                <Campo id="fd-proyecto" etiqueta="Proyecto">
                  <Select value={campos.proyecto || '__none__'} onValueChange={v => poner('proyecto', v === '__none__' ? '' : v)}>
                    <SelectTrigger id="fd-proyecto" className="h-9 text-sm"><SelectValue placeholder="Sin proyecto" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Sin proyecto</SelectItem>
                      {proyectosDelDeal.map(p => <SelectItem key={p.projectCode} value={p.projectCode}>{p.projectCode}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </Campo>
              )}
            </Grupo>
          </>
        ) : (
          <>
            <GrupoLectura titulo="La factura" filas={[
              { etiqueta: 'Folio de factura', valor: detail.invoiceNumber },
              { etiqueta: 'Fecha de factura', valor: fechaConAnio(detail.invoiceCreatedAt) },
              { etiqueta: 'OC del cliente', valor: detail.clientPo },
              { etiqueta: 'Monto sin IVA', valor: detail.subtotal != null ? fmtCurrency(detail.subtotal, detail.currency) : undefined },
              { etiqueta: 'Monto con IVA', valor: detail.collectionAmount != null ? fmtCurrency(detail.collectionAmount, detail.currency) : undefined },
              { etiqueta: `Valor sin IVA en ${nombreMoneda}`, valor: otraMoneda && detail.dealSubtotal != null ? fmtCurrency(detail.dealSubtotal, detail.dealCurrency) : undefined },
              { etiqueta: 'Folio fiscal (UUID)', valor: detail.cfdiUuid, mono: true, completo: true },
            ]} />
            <GrupoLectura titulo="El cobro" filas={[
              { etiqueta: 'Días de crédito', valor: detail.creditDays != null ? `${detail.creditDays} ${detail.creditDays === 1 ? 'día' : 'días'}` : undefined },
              { etiqueta: 'Fecha programada de pago', valor: fechaConAnio(detail.scheduledPaymentDate) },
              { etiqueta: 'Fecha de cobro', valor: fechaConAnio(detail.paidAt) },
            ]} />
            <GrupoLectura
              titulo="Razón social, empresa y proyecto"
              filas={[
                { etiqueta: 'Razón social del cliente', valor: razonSocialActual ? `${razonSocialActual.legalName ?? 'Sin nombre'}${razonSocialActual.rfc ? ` (${razonSocialActual.rfc})` : ''}` : undefined },
                { etiqueta: 'Empresa operadora', valor: empresas.find(e => e.id === detail.billingEntityId)?.name },
                { etiqueta: 'Proyecto', valor: proyectoActual },
              ]}
              pie={catalogo ? <FichaDelCliente catalogo={catalogo} entidad={razonSocialActual} /> : undefined}
            />
          </>
        )}
      </section>

      {/* Al final y plegados, para que no alarguen la vista. */}
      <div className="space-y-2">
        {(canEdit || campos.notes.trim()) && (
          <Plegable titulo="Notas" icono={<StickyNote className="h-3.5 w-3.5 text-muted-foreground" />} adelanto={notasAdelanto || (canEdit ? 'Sin notas' : undefined)}>
            {canEdit ? (
              <Textarea aria-label="Notas" rows={3} className="resize-none text-sm" value={campos.notes} onChange={e => poner('notes', e.target.value)} />
            ) : (
              <p className="whitespace-pre-wrap text-sm">{campos.notes}</p>
            )}
          </Plegable>
        )}
        <Plegable titulo="Documentos" icono={<Paperclip className="h-3.5 w-3.5 text-muted-foreground" />} cuenta={adjuntos.length} adelanto={adjuntos.length === 0 ? 'Ninguno todavía' : undefined}>
          <CollectionAttachmentsSection
            collectionProcessId={processId}
            attachments={adjuntos}
            loading={false}
            canManage={canEdit}
            userEmail={user?.email ?? ''}
            onChange={atts => setDetail((prev: Detail | null) => prev ? { ...prev, attachments: atts } : prev)}
          />
        </Plegable>
        <Plegable
          titulo="Historial de cambios"
          icono={<History className="h-3.5 w-3.5 text-muted-foreground" />}
          cuenta={auditLog.length}
          adelanto={ultimo ? `Lo último: ${ultimo.action}${ultimo.timestamp ? `, ${fechaDePaso(hoyLocal(new Date(ultimo.timestamp)), hoy)}` : ''}` : undefined}
        >
          <AuditLog entries={auditLog} />
        </Plegable>
      </div>

      {/* Mientras haya algo sin guardar, la barra se queda pegada abajo: así se alcanza aunque lo editado esté arriba o en Notas. */}
      {canEdit && cambiados.length > 0 && (
        <div className="sticky bottom-0 z-20 flex flex-col gap-2 rounded-xl border border-border bg-background/95 px-4 py-3 shadow-lg backdrop-blur sm:flex-row sm:items-center sm:justify-between">
          <p className="min-w-0 text-sm">
            <span className="font-medium">Sin guardar: </span>
            <span className="text-muted-foreground">{cambiados.map(k => NOMBRE_DEL_CAMPO[k]).join(', ')}</span>
          </p>
          <div className="flex flex-shrink-0 justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={descartar} disabled={saving}>Descartar</Button>
            <Button size="sm" className="gap-1.5" onClick={handleSave} disabled={saving}>
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {saving ? 'Guardando...' : 'Guardar cambios'}
            </Button>
          </div>
        </div>
      )}

      <AlertDialog open={confirmarCancelar} onOpenChange={setConfirmarCancelar}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Cancelar esta factura?</AlertDialogTitle>
            <AlertDialogDescription>Deja de sumar en lo facturado, cobrado y por cobrar. Queda en el historial y se puede reactivar.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Volver</AlertDialogCancel>
            <AlertDialogAction onClick={() => cancelar(true)} disabled={saving}>Cancelar factura</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {canEdit && (
        <MoverFacturaDialog
          open={moviendo}
          onClose={() => setMoviendo(false)}
          processId={processId}
          factura={facturaPorMover}
          titulo={`${tituloFactura}: ${fmtCurrency(detail.subtotal ?? detail.collectionAmount, detail.currency)}${detail.subtotal != null ? ' sin IVA' : ''}`}
          onMoved={alMover}
        />
      )}
    </div>
  );
}
