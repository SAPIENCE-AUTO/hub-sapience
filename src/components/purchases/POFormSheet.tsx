import { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import SearchableSelect from '@/components/SearchableSelect';
import { Checkbox } from '@/components/ui/checkbox';
import { CATEGORIES } from '../../lib/constants';
import { Trash2, Plus, AlertTriangle, Send, CheckCircle2, UserRound, Undo2, Copy, Link2 } from 'lucide-react';
import { savePurchaseOrder, submitPurchaseOrder, approvePurchaseOrder, getPoLineItems, getOdcAnticipos, GetPurchaseOrdersOutputType } from 'zite-endpoints-sdk';
import { toast } from 'sonner';
import { faltantesOdc, lineaVacia } from '../../lib/compras/odcReglas';
import { fechaCorta, hoyLocal } from '../../lib/compras/pasos';
import { fmtCurrency } from '../../lib/format';
import { alcanza, areaDeOdc, enPesos, quienRecibe, type MiAprobacionOdc, type Tope } from '../../lib/compras/topes';
import { useProject } from '@/context/ProjectContext';

type PO = GetPurchaseOrdersOutputType['pos'][0];
type Supplier = GetPurchaseOrdersOutputType['suppliers'][0];
type BillingEntity = GetPurchaseOrdersOutputType['billingEntities'][0];

interface LineItem { id?: string; description: string; category: string; quantity: number; unitPrice: number; total: number; }



function newLine(): LineItem { return { description: '', category: '', quantity: 1, unitPrice: 0, total: 0 }; }
const fmtNum = (n: number) => n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function detectsAnticipo(form: FormState): boolean {
  const haystack = [form.serviceDescription, form.notes, form.supplierName].join(' ').toLowerCase();
  return haystack.includes('anticipo') && form.orderType !== 'Anticipo';
}

type FormState = {
  projectCode: string; supplierName: string; issueDate: string; category: string;
  paymentTerms: string; currency: string; notes: string;
  serviceDescription: string; billingEntity: string; orderType: string;
};

interface Props {
  open: boolean; onClose: () => void; onSaved: () => void;
  po: PO | null; suppliers: Supplier[]; userCostCenters: string[];
  billingEntities: BillingEntity[];
  /** Tus topes, el tipo de cambio y quiénes del equipo reciben dinero (getPurchaseOrders.miAprobacion). */
  miAprobacion?: MiAprobacionOdc;
  userEmail?: string;
  /** D5: ODC nueva copiada de esta (proveedor, proyecto, rubro, condiciones, descripción y líneas; fecha de hoy, sin notas). */
  copiaDe?: PO | null;
}

/** D6: un anticipo que se puede descontar en esta orden (getOdcAnticipos). */
type AnticipoCandidato = { id: string; poNumber: string; projectCode?: string; total: number; moneda: string; status?: string; seDebe: number; pagado: number; falta: number; ligado: boolean; proyectoNombre?: string; concepto?: string; fecha?: string };

/** Guardar como borrador, mandar a aprobación, o aprobar de una vez si cabe en tu tope (A3). */
type Modo = 'borrador' | 'enviar' | 'aprobar';

export default function POFormSheet({ open, onClose, onSaved, po, suppliers, userCostCenters, billingEntities, miAprobacion, userEmail = '', copiaDe = null }: Props) {
  const { projects } = useProject();
  const [saving, setSaving] = useState(false);
  const [savingAndSubmitting, setSavingAndSubmitting] = useState(false);
  const [lineItems, setLineItems] = useState<LineItem[]>([newLine()]);
  const [deletedIds, setDeletedIds] = useState<string[]>([]);
  const [anticipoWarn, setAnticipo] = useState(false);
  // E7: si se creó la ODC pero no se pudo mandar a aprobación, el siguiente clic trabaja sobre esa misma
  // en vez de crear otra con otro número.
  const [creadaId, setCreadaId] = useState<string | null>(null);
  const [intento, setIntento] = useState(false);
  // D6: los anticipos que se pueden descontar (null mientras se buscan) y los marcados (null hasta que llega la lista).
  const [anticipos, setAnticipos] = useState<AnticipoCandidato[] | null>(null);
  const [elegidos, setElegidos] = useState<string[] | null>(null);
  const [form, setForm] = useState<FormState>({
    projectCode: '', supplierName: '', issueDate: '', category: '',
    paymentTerms: '', currency: 'MXN', notes: '',
    serviceDescription: '', billingEntity: '', orderType: 'Normal',
  });

  useEffect(() => {
    if (!open) return;
    const defaultCat = userCostCenters.length === 1 ? userCostCenters[0] : '';
    if (po) {
      setForm({
        projectCode: po.projectCode ?? '', supplierName: po.supplierName ?? '',
        issueDate: po.issueDate ?? '', category: po.category ?? '',
        paymentTerms: po.paymentTerms ?? '', currency: po.currency ?? 'MXN',
        notes: po.notes ?? '', serviceDescription: po.serviceDescription ?? '',
        billingEntity: po.billingEntity ?? '', orderType: po.orderType ?? 'Normal',
      });
      getPoLineItems({ poId: po.id })
        .then(d => setLineItems(d.lineItems.length > 0 ? d.lineItems : [newLine()]))
        .catch(() => setLineItems([newLine()]));
    } else if (copiaDe) {
      // D5: lo mismo que la original, con fecha de hoy y sin notas (cada orden lleva las suyas). Las líneas se copian sin su id,
      // así que se guardan como líneas nuevas de la ODC nueva.
      setForm({
        projectCode: copiaDe.projectCode ?? '', supplierName: copiaDe.supplierName ?? '',
        issueDate: hoyLocal(), category: copiaDe.category ?? defaultCat,
        paymentTerms: copiaDe.paymentTerms ?? '', currency: copiaDe.currency ?? 'MXN', notes: '',
        serviceDescription: copiaDe.serviceDescription ?? '', billingEntity: copiaDe.billingEntity ?? '',
        orderType: copiaDe.orderType ?? 'Normal',
      });
      setLineItems([newLine()]);
      getPoLineItems({ poId: copiaDe.id })
        .then(d => setLineItems(d.lineItems.length > 0
          ? d.lineItems.map((l: LineItem) => ({ description: l.description, category: l.category, quantity: l.quantity, unitPrice: l.unitPrice, total: l.total }))
          : [newLine()]))
        .catch(() => setLineItems([newLine()]));
    } else {
      setForm({
        projectCode: '', supplierName: '', issueDate: hoyLocal(),
        category: defaultCat, paymentTerms: '', currency: 'MXN', notes: '',
        serviceDescription: '', billingEntity: '', orderType: 'Normal',
      });
      setLineItems([newLine()]);
    }
    setDeletedIds([]);
    setCreadaId(null);
    setIntento(false);
    setElegidos(null);
  }, [open, po?.id, copiaDe?.id]);

  // D6: en cualquier orden que no sea anticipo, los anticipos libres del mismo proveedor (primero los que ya descuenta y
  // los del mismo proyecto). La primera vez se marcan los que ya descuenta; después se conserva lo marcado.
  useEffect(() => {
    if (!open || form.orderType === 'Anticipo' || !form.supplierName) { setAnticipos(null); return; }
    let vigente = true;
    setAnticipos(null);
    const t = setTimeout(() => {
      getOdcAnticipos({ supplierName: form.supplierName, projectCode: form.projectCode || undefined, ordenId: po?.id })
        .then((d: { anticipos: AnticipoCandidato[] }) => {
          if (!vigente) return;
          setAnticipos(d.anticipos);
          setElegidos((antes) => (antes === null
            ? d.anticipos.filter((a) => a.ligado).map((a) => a.id)
            : antes.filter((id) => d.anticipos.some((a) => a.id === id))));
        })
        .catch(() => { if (vigente) setAnticipos([]); });
    }, 250);
    return () => { vigente = false; clearTimeout(t); };
  }, [open, form.orderType, form.supplierName, form.projectCode, po?.id]);
  const anticiposElegidos = (anticipos ?? []).filter((a) => elegidos?.includes(a.id));
  const marcarAnticipo = (id: string, si: boolean) => setElegidos((antes) => {
    const resto = (antes ?? []).filter((x) => x !== id);
    return si ? [...resto, id] : resto;
  });

  const updateLine = (i: number, field: keyof LineItem, value: string | number) => {
    setLineItems(prev => prev.map((l, idx) => {
      if (idx !== i) return l;
      const updated = { ...l, [field]: value };
      if (field === 'quantity' || field === 'unitPrice') updated.total = Number(updated.quantity) * Number(updated.unitPrice);
      return updated;
    }));
  };

  const removeLine = (i: number) => {
    const item = lineItems[i];
    if (item.id) setDeletedIds(d => [...d, item.id!]);
    setLineItems(prev => prev.filter((_, idx) => idx !== i));
  };

  const total = lineItems.reduce((s, l) => s + (l.total || 0), 0);

  // `datos` viene aparte cuando hay que guardar un cambio recién hecho al formulario (E6: «Cambiar a Anticipo
  // y guardar» guardaba el tipo anterior porque leía el formulario de antes del cambio).
  const doSave = async (modo: Modo = 'borrador', datos: FormState = form) => {
    const andSubmit = modo !== 'borrador';
    setIntento(true);
    const faltan = faltantesOdc(datos, lineItems);
    if (faltan.length > 0) { toast.error(faltan[0]); return; }
    // Las líneas vacías no se guardan; si una ya existía y se vació, se borra.
    const lineas = lineItems.filter(l => !lineaVacia(l));
    const borradas = [...deletedIds, ...lineItems.filter(l => lineaVacia(l) && l.id).map(l => l.id!)];
    const idActual = po?.id ?? creadaId ?? undefined;
    if (andSubmit) setSavingAndSubmitting(true); else setSaving(true);
    let guardadaId: string | null = null;
    try {
      const result = await savePurchaseOrder({
        id: idActual, ...datos, totalAmount: total, lineItems: lineas, deletedLineItemIds: borradas,
        ...(!idActual && copiaDe ? { copiaDe: String(copiaDe.poNumber ?? '') } : {}),
        // D6: los anticipos que descuenta. Mientras la lista no carga, no se tocan los que ya tenía; una orden que se
        // vuelve anticipo los suelta en el servidor.
        ...(datos.orderType !== 'Anticipo' && anticipos !== null && elegidos !== null ? { anticipoIds: elegidos } : {}),
      });
      guardadaId = result?.id ?? null;
      if (modo === 'aprobar' && result?.id) {
        await approvePurchaseOrder({ id: result.id });
        toast.success('ODC guardada y aprobada');
      } else if (modo === 'enviar' && result?.id) {
        const r = await submitPurchaseOrder({ id: result.id });
        const aprueban: string[] = r?.aprueban ?? [];
        toast.success(aprueban.length ? `ODC enviada a aprobación. Le llegó aviso a: ${aprueban.join(', ')}` : 'OC creada y enviada a aprobación');
      } else {
        toast.success(po ? 'OC actualizada' : 'OC guardada como borrador');
      }
      onSaved(); onClose();
    } catch (e: unknown) {
      const msg = (e as Error).message ?? 'Error al guardar la OC';
      if (guardadaId && !po) {
        // Se guardó pero no se mandó: se queda abierta sobre la misma ODC, con sus líneas ya guardadas.
        setCreadaId(guardadaId);
        setDeletedIds([]);
        getPoLineItems({ poId: guardadaId }).then(d => { if (d.lineItems.length > 0) setLineItems(d.lineItems); }).catch(() => {});
        onSaved();
        toast.error(`La ODC quedó guardada como borrador, pero no se pudo ${modo === 'aprobar' ? 'aprobar' : 'mandar a aprobación'}: ${msg}`);
      } else {
        toast.error(msg);
      }
    }
    if (andSubmit) setSavingAndSubmitting(false); else setSaving(false);
  };

  const [pendingSubmit, setPendingSubmit] = useState<Modo>('borrador');

  const handleSave = (modo: Modo = 'borrador') => {
    setPendingSubmit(modo);
    if (detectsAnticipo(form)) { setAnticipo(true); return; }
    doSave(modo);
  };

  const handleFixAndSave = () => {
    setAnticipo(false);
    const conAnticipo = { ...form, orderType: 'Anticipo' };
    setForm(conAnticipo);
    doSave(pendingSubmit, conAnticipo);
  };

  const allowedCats = userCostCenters.length > 0 ? userCostCenters : CATEGORIES;

  // A3 y P1: «Guardar y aprobar» si la ODC cabe en tu tope de esa área y no es para ti. El servidor lo vuelve a revisar.
  const para = miAprobacion ? quienRecibe(form.supplierName, miAprobacion.equipo) : null;
  const esParaMi = !!para && !!userEmail && para.email.toLowerCase() === userEmail.toLowerCase();
  const miTope = miAprobacion?.topes[areaDeOdc(form.category)] as Tope | undefined;
  const totalEnPesos = miAprobacion ? enPesos(total, form.currency, miAprobacion.tiposDeCambio) : null;
  const esBorradorMio = !po || (po.status === 'Borrador' && (po.createdBy ?? '').toLowerCase() === userEmail.toLowerCase());
  const puedeAprobarla = !!miAprobacion && esBorradorMio && total > 0 && !!form.category && (
    miAprobacion.libertadTotal || (!esParaMi && !!miTope && totalEnPesos !== null && alcanza(miTope, totalEnPesos))
  );
  const faltan = intento ? faltantesOdc(form, lineItems) : [];
  const showBanner = detectsAnticipo(form);

  return (
    <>
      <Dialog open={open} onOpenChange={v => { if (!v) onClose(); }}>
        <DialogContent className="max-w-4xl w-full p-0 gap-0 flex flex-col max-h-[90vh]" onInteractOutside={e => e.preventDefault()}>
          <DialogHeader className="px-6 py-4 border-b flex-shrink-0">
            <DialogTitle className="text-base">{po ? `Editar OC #${po.poNumber}` : copiaDe ? `Nueva ODC, copia de ${copiaDe.poNumber}` : 'Nueva Orden de Compra'}</DialogTitle>
          </DialogHeader>

          <div className="flex-1 min-h-0 overflow-y-auto">
            <div className="px-6 py-5 space-y-5">

              {/* D5: al duplicar, qué se copió y qué revisar. */}
              {!po && copiaDe && (
                <div className="flex items-start gap-2.5 px-4 py-3 rounded-lg bg-sky-50 border border-sky-200 dark:bg-sky-950/40 dark:border-sky-800 text-sky-900 dark:text-sky-200">
                  <Copy className="w-4 h-4 shrink-0 mt-0.5" />
                  <p className="text-sm leading-snug">
                    Copiamos todo de la {copiaDe.poNumber} menos la fecha y las notas. Revisa cantidades y montos antes de guardar: se guarda con su propio número.
                  </p>
                </div>
              )}

              {/* D7: al corregir una ODC que te regresaron, el comentario de quien la regresó a la vista. */}
              {po?.status === 'Borrador' && po.rejectionReason && (
                <div className="flex items-start gap-2.5 px-4 py-3 rounded-lg bg-amber-50 border border-amber-300 dark:bg-amber-950/40 dark:border-amber-700 text-amber-900 dark:text-amber-200">
                  <Undo2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="text-sm leading-snug">
                    <span className="font-semibold">Te la regresaron para corregir:</span> {po.rejectionReason}
                  </div>
                </div>
              )}

              {showBanner && (
                <div className="flex items-start gap-2.5 px-4 py-3 rounded-lg bg-orange-50 border border-orange-300 dark:bg-orange-950/40 dark:border-orange-700 text-orange-800 dark:text-orange-300">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="text-sm leading-snug">
                    <span className="font-semibold">¿Es un anticipo?</span> Detectamos la palabra "anticipo" en la descripción o notas,
                    pero el <span className="font-semibold">Tipo de OC</span> está como <span className="font-semibold">"{form.orderType}"</span>.
                    {' '}Cambia el tipo a <button className="underline font-semibold hover:opacity-70 transition-opacity" onClick={() => setForm(f => ({ ...f, orderType: 'Anticipo' }))}>Anticipo</button> si corresponde.
                  </div>
                </div>
              )}

              {po && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-muted/50 border border-border">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                  <p className="text-xs text-muted-foreground">
                    Solo se pueden editar OCs en estatus <strong>Borrador</strong>. El estatus se cambia mediante el flujo de aprobación.
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">Proveedor</Label>
                  <SearchableSelect
                    value={form.supplierName}
                    onChange={v => setForm(f => ({ ...f, supplierName: v }))}
                    options={suppliers.map(s => ({ value: s.supplierName, label: s.supplierName }))}
                    placeholder="Seleccionar..."
                    className="w-full h-9 text-sm min-w-0 max-w-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">Proyecto</Label>
                  <SearchableSelect
                    value={form.projectCode || '__none__'}
                    onChange={v => setForm(f => ({ ...f, projectCode: v === '__none__' ? '' : v }))}
                    options={[{ value: '__none__', label: 'Sin proyecto' }, ...projects.map(p => ({ value: p.projectCode ?? '', label: p.projectCode ?? '', sub: p.fullName ?? '' }))]}
                    placeholder="Sin proyecto"
                    className="w-full h-9 text-sm min-w-0 max-w-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">Rubro / Centro de costos</Label>
                  <Select value={form.category} onValueChange={v => setForm(f => ({ ...f, category: v }))}>
                    <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Seleccionar..." /></SelectTrigger>
                    <SelectContent>{allowedCats.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">Fecha de emisión</Label>
                  <Input type="date" className="h-9 text-sm" value={form.issueDate} onChange={e => setForm(f => ({ ...f, issueDate: e.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">Moneda</Label>
                  <Select value={form.currency} onValueChange={v => setForm(f => ({ ...f, currency: v }))}>
                    <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="MXN">MXN</SelectItem><SelectItem value="USD">USD</SelectItem></SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">Condiciones de pago</Label>
                  <Input className="h-9 text-sm" placeholder="Ej: 30 días, Contado..." value={form.paymentTerms} onChange={e => setForm(f => ({ ...f, paymentTerms: e.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">Tipo de OC</Label>
                  <Select value={form.orderType} onValueChange={v => setForm(f => ({ ...f, orderType: v }))}>
                    <SelectTrigger className={`h-9 text-sm ${showBanner ? 'border-orange-400 ring-1 ring-orange-300' : ''}`}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Normal">Normal</SelectItem>
                      <SelectItem value="Anticipo">Anticipo</SelectItem>
                      <SelectItem value="Cierre">Cierre</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label className="text-xs font-medium">Facturar a</Label>
                  <Select value={form.billingEntity} onValueChange={v => setForm(f => ({ ...f, billingEntity: v }))}>
                    <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Seleccionar entidad..." /></SelectTrigger>
                    <SelectContent>
                      {billingEntities.map(b => (
                        <SelectItem key={b.id} value={b.companyName}>
                          <span>{b.companyName}</span>
                          {b.rfc && <span className="text-muted-foreground ml-1.5 text-xs">RFC {b.rfc}</span>}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* D6: los anticipos que descuenta esta orden, cuánto se pagó de verdad de ellos y cuánto suma el servicio. En un
                  cierre siempre se pregunta; en una normal, solo si el proveedor tiene anticipos libres. */}
              {form.orderType !== 'Anticipo' && form.supplierName && (form.orderType === 'Cierre' || (anticipos?.length ?? 0) > 0) && (() => {
                const pagado = anticiposElegidos.reduce((t, a) => t + a.pagado, 0);
                const sumaAnticipos = anticiposElegidos.reduce((t, a) => t + a.seDebe, 0);
                const mismaMoneda = anticiposElegidos.every((a) => a.moneda === form.currency);
                const conFalta = anticiposElegidos.filter((a) => a.falta > 0);
                return (
                  <div className="rounded-lg border border-violet-200 bg-violet-50/60 dark:border-violet-900 dark:bg-violet-950/20 px-4 py-3 space-y-2">
                    <Label className="text-xs font-medium flex items-center gap-1.5"><Link2 className="w-3.5 h-3.5 text-violet-700 dark:text-violet-300" /> ¿Qué anticipos descuenta esta orden?</Label>
                    {anticipos === null ? (
                      <p className="text-xs text-muted-foreground">Buscando sus anticipos...</p>
                    ) : anticipos.length === 0 ? (
                      <p className="text-xs text-muted-foreground">Este proveedor no tiene anticipos sin usar. Si no hubo anticipo, déjalo así.</p>
                    ) : (
                      <div className="rounded-md border bg-background divide-y max-h-72 overflow-y-auto">
                        {anticipos.map(a => {
                          const pago = a.falta <= 0 && a.pagado > 0
                            ? { texto: 'Pagado', clase: 'text-emerald-700 dark:text-emerald-400' }
                            : a.pagado > 0
                              ? { texto: `Pagado ${fmtCurrency(a.pagado, a.moneda)}`, clase: 'text-amber-700 dark:text-amber-400' }
                              : { texto: 'Sin pagar', clase: 'text-muted-foreground' };
                          const marcado = !!elegidos?.includes(a.id);
                          return (
                            <label key={a.id} className={`flex items-start gap-2.5 px-3 py-2.5 cursor-pointer ${marcado ? 'bg-violet-50/70 dark:bg-violet-950/20' : 'hover:bg-muted/40'}`}>
                              <Checkbox className="mt-0.5" checked={marcado} onCheckedChange={(v) => marcarAnticipo(a.id, v === true)} />
                              <span className="flex-1 min-w-0 space-y-0.5">
                                <span className="flex items-baseline gap-2">
                                  <span className="font-semibold text-sm whitespace-nowrap">{a.poNumber}</span>
                                  <span className="ml-auto text-sm font-semibold tabular-nums whitespace-nowrap">{fmtCurrency(a.seDebe, a.moneda)}</span>
                                </span>
                                {(a.projectCode || a.proyectoNombre) && (
                                  <span className="block text-xs font-medium text-foreground leading-snug truncate">
                                    {a.projectCode}{a.projectCode && a.proyectoNombre ? ' ' : ''}<span className="font-normal text-foreground/70">{a.proyectoNombre}</span>
                                  </span>
                                )}
                                <span className="block text-xs text-foreground/80 leading-snug line-clamp-2">{a.concepto || 'Sin descripción'}</span>
                                <span className="block text-[11px] text-muted-foreground leading-snug">
                                  {a.fecha ? `${fechaCorta(a.fecha, hoyLocal())}, ` : ''}<span className={`font-medium ${pago.clase}`}>{pago.texto}</span>
                                </span>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                    {anticiposElegidos.length > 0 && (
                      <div className="text-xs leading-snug space-y-1">
                        {mismaMoneda ? (
                          <p className="text-foreground">
                            {pagado > 0
                              ? <>De {anticiposElegidos.length === 1 ? 'ese anticipo' : 'esos anticipos'} ya se pagaron <span className="font-semibold tabular-nums">{fmtCurrency(pagado, form.currency)}</span></>
                              : `De ${anticiposElegidos.length === 1 ? 'ese anticipo' : 'esos anticipos'} todavía no se paga nada`}
                            {' '}y con esta orden el servicio suma <span className="font-semibold tabular-nums">{fmtCurrency(sumaAnticipos + total, form.currency)}</span>.
                          </p>
                        ) : (
                          <p className="text-foreground">Hay anticipos en otra moneda: revisa los montos a mano.</p>
                        )}
                        {conFalta.map(a => (
                          <p key={a.id} className="text-amber-800 dark:text-amber-300">
                            Ojo: de {a.poNumber} faltan {fmtCurrency(a.falta, a.moneda)} por pagar. Si no se van a pagar ahí, súmalos a esta orden.
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Servicio / Descripción</Label>
                <Textarea className="text-sm resize-none" rows={2} value={form.serviceDescription} onChange={e => setForm(f => ({ ...f, serviceDescription: e.target.value }))} placeholder="Ej: Pago de incentivos a 20 participantes..." />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium">Notas internas</Label>
                <Textarea className="text-sm resize-none" rows={2} value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="Notas opcionales..." />
              </div>

              {/* Line items */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-medium">Líneas de detalle</Label>
                  <Button variant="ghost" size="sm" className="h-7 text-xs gap-1 text-primary" onClick={() => setLineItems(p => [...p, newLine()])}>
                    <Plus className="w-3 h-3" /> Agregar línea
                  </Button>
                </div>
                <div className="border border-border rounded-lg overflow-hidden">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/50">
                      <tr>
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground">Descripción</th>
                        <th className="text-right px-3 py-2 font-medium text-muted-foreground w-16">Cant.</th>
                        <th className="text-right px-3 py-2 font-medium text-muted-foreground w-32">Precio unit.</th>
                        <th className="text-right px-3 py-2 font-medium text-muted-foreground w-28">Total</th>
                        <th className="w-8" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {lineItems.map((line, i) => (
                        <tr key={i} className="hover:bg-muted/20">
                          <td className="px-2 py-1.5"><Input className="h-7 text-xs border-0 focus-visible:ring-0 bg-transparent" value={line.description} onChange={e => updateLine(i, 'description', e.target.value)} placeholder="Descripción..." /></td>
                          <td className="px-2 py-1.5"><Input type="number" className="h-7 text-xs border-0 focus-visible:ring-0 bg-transparent text-right w-14" value={line.quantity === 0 ? '' : line.quantity} placeholder="1" onChange={e => updateLine(i, 'quantity', e.target.value === '' ? 0 : Number(e.target.value))} min={1} /></td>
                          <td className="px-2 py-1.5"><Input type="number" className="h-7 text-xs border-0 focus-visible:ring-0 bg-transparent text-right" value={line.unitPrice === 0 ? '' : line.unitPrice} placeholder="0.00" onChange={e => updateLine(i, 'unitPrice', e.target.value === '' ? 0 : Number(e.target.value))} /></td>
                          <td className={`px-3 py-1.5 text-right font-medium ${line.total < 0 ? 'text-destructive' : line.total === 0 ? 'text-muted-foreground/50' : ''}`}>{line.total === 0 ? '—' : fmtNum(line.total)}</td>
                          <td className="px-1 py-1.5 text-center">
                            <button onClick={() => removeLine(i)} disabled={lineItems.length === 1} className="p-1 rounded text-muted-foreground hover:text-destructive disabled:opacity-20 transition-colors">
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-muted/30 border-t border-border">
                      <tr>
                        <td colSpan={3} className="px-3 py-2 text-right text-xs font-semibold text-muted-foreground">Total {form.currency}</td>
                        <td className="px-3 py-2 text-right text-sm font-bold">{fmtNum(total)}</td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            </div>
          </div>

          {faltan.length > 0 && (
            <div className="px-6 py-3 border-t bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-300 text-xs space-y-0.5 flex-shrink-0" role="alert">
              <p className="font-semibold">Antes de guardar:</p>
              <ul className="list-disc pl-4 space-y-0.5">{faltan.map(f => <li key={f}>{f}</li>)}</ul>
            </div>
          )}
          {para && (
            <div className="px-6 py-2.5 border-t bg-violet-50 text-violet-900 dark:bg-violet-950/40 dark:text-violet-100 text-xs flex items-center gap-2 flex-shrink-0">
              <UserRound className="w-3.5 h-3.5 flex-shrink-0" />
              {esParaMi && !miAprobacion?.libertadTotal
                ? 'Esta ODC es para ti: la tiene que aprobar otra persona con tope suficiente.'
                : `Es para alguien del equipo: ${para.nombre}. ${para.nombre} no la puede aprobar.`}
            </div>
          )}
          <DialogFooter className="px-6 py-4 border-t flex flex-wrap gap-2 flex-shrink-0">
            <Button variant="ghost" onClick={onClose} disabled={saving || savingAndSubmitting}>Cancelar</Button>
            {po ? (
              <Button variant={puedeAprobarla ? 'outline' : 'default'} onClick={() => handleSave('borrador')} disabled={saving || savingAndSubmitting} className="gap-1.5">
                {saving ? 'Guardando...' : 'Actualizar OC'}
              </Button>
            ) : (
              <>
                <Button variant="outline" onClick={() => handleSave('borrador')} disabled={saving || savingAndSubmitting} className="gap-1.5">
                  {saving ? 'Guardando...' : 'Guardar borrador'}
                </Button>
                <Button variant={puedeAprobarla ? 'outline' : 'default'} onClick={() => handleSave('enviar')} disabled={saving || savingAndSubmitting} className="gap-1.5">
                  {savingAndSubmitting && pendingSubmit !== 'aprobar' ? 'Enviando...' : <><Send className="w-3.5 h-3.5" /> Guardar y enviar a aprobación</>}
                </Button>
              </>
            )}
            {puedeAprobarla && (
              <Button onClick={() => handleSave('aprobar')} disabled={saving || savingAndSubmitting} className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white">
                {savingAndSubmitting && pendingSubmit === 'aprobar' ? 'Aprobando...' : <><CheckCircle2 className="w-3.5 h-3.5" /> Guardar y aprobar</>}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={anticipoWarn} onOpenChange={setAnticipo}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-orange-500" /> ¿Esta OC es un anticipo?
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>Detectamos la palabra <strong>"anticipo"</strong> en la descripción o notas, pero el <strong>Tipo de OC</strong> está configurado como <strong>"{form.orderType}"</strong>.</p>
                <p>¿Qué deseas hacer?</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col sm:flex-row gap-2">
            <AlertDialogCancel onClick={() => setAnticipo(false)}>Volver y revisar</AlertDialogCancel>
            <AlertDialogAction onClick={handleFixAndSave} className="bg-orange-500 hover:bg-orange-600 text-white">
              Cambiar a "Anticipo" y guardar
            </AlertDialogAction>
            <AlertDialogAction onClick={() => { setAnticipo(false); doSave(pendingSubmit); }}>
              Guardar como "{form.orderType}"
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
