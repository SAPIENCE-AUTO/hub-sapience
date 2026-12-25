// Acciones sobre varias ODC a la vez (L11): aprobar, regresar, mandar a aprobación, crear PDF y mandar correo al proveedor.
// Aprobar y mandar correos preguntan antes; «A la papelera» sale solo si todas las elegidas se pueden borrar. En el celular la barra
// ocupa el ancho de abajo.
import { useState } from 'react';
import { CheckCircle2, FileText, Loader2, Mail, Send, Trash2, X, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { generatePoPdf } from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { motivoNoSePuedeBorrar } from '../../lib/compras/odcReglas';
import { sumarPorMoneda, textoMontos } from '../../lib/compras/pasos';
import type { OdcFila } from './odcTipos';

const DESPUES_DE_APROBAR = ['Aprobada', 'Factura recibida', 'Factura validada', 'Pago programado', 'Pago parcial', 'Pagada'];

/** Si esta persona puede borrar la ODC: las mismas reglas que deletePurchaseOrder. */
export function sePuedeBorrar(o: OdcFila, nivel: string, email: string): boolean {
  const mia = (o.createdBy ?? '') === email;
  const permiso = (mia && o.status === 'Borrador') || (nivel === 'Finanzas' && o.status === 'Borrador') || nivel === 'Socios';
  return permiso && !motivoNoSePuedeBorrar({ emailSentAt: o.emailSentAt, tieneFacturas: !!o.invoiceStatus, tienePagos: !!o.paymentStatus });
}

const plural = (n: number, uno: string, varios: string) => `${n.toLocaleString('es-MX')} ${n === 1 ? uno : varios}`;

export function OdcSeleccion({ elegidas, puedeAprobar, nivel, email, compacta, onBorrar, onAprobar, onMandarAAprobacion, onRechazar, onMandarCorreos, onPdfs, onLimpiar }: {
  elegidas: OdcFila[]; puedeAprobar: boolean; nivel: string; email: string; compacta: boolean;
  onBorrar: (ods: OdcFila[]) => Promise<void>;
  onAprobar: (ods: OdcFila[]) => Promise<void>;
  onMandarAAprobacion: (ods: OdcFila[]) => Promise<void>;
  onRechazar: (ods: OdcFila[], motivo: string) => Promise<void>;
  onMandarCorreos: (ods: OdcFila[], avance: (n: number) => void) => Promise<void>;
  onPdfs: (cambios: Record<string, string>) => void;
  onLimpiar: () => void;
}) {
  const aprobables = elegidas.filter((o) => o.status === 'Enviada a aprobación' && o.aprobacion?.puedo !== false);
  const mandables = elegidas.filter((o) => o.status === 'Borrador' && !o.readOnly);
  const sinPdf = elegidas.filter((o) => !o.hasPdf && !o.pdfUrl && DESPUES_DE_APROBAR.includes(o.enrichedStatus ?? o.status ?? ''));
  const conCorreo = elegidas.filter((o) => DESPUES_DE_APROBAR.includes(o.enrichedStatus ?? o.status ?? '') && (o.hasPdf || !!o.pdfUrl));
  const borrables = elegidas.length > 0 && elegidas.every((o) => sePuedeBorrar(o, nivel, email));

  const [ocupado, setOcupado] = useState<string | null>(null);
  const [avance, setAvance] = useState(0);
  const [pregunta, setPregunta] = useState<null | 'aprobar' | 'correos' | 'borrar'>(null);
  const [rechazo, setRechazo] = useState(false);
  const [motivo, setMotivo] = useState('');

  const correr = async (clave: string, fn: () => Promise<void>) => {
    setOcupado(clave); setAvance(0);
    try { await fn(); } finally { setOcupado(null); setAvance(0); }
  };
  const crearPdfs = () => correr('pdf', async () => {
    const cambios: Record<string, string> = {};
    for (let i = 0; i < sinPdf.length; i++) {
      try { const r = await generatePoPdf({ id: sinPdf[i].id }); if (r.pdfUrl) cambios[sinPdf[i].id] = r.pdfUrl; } catch { /* la siguiente */ }
      setAvance(i + 1);
    }
    onPdfs(cambios);
    toast.success(`${plural(Object.keys(cambios).length, 'PDF creado', 'PDF creados')}`);
  });

  const boton = 'h-9 gap-1.5 shrink-0';
  return (
    <>
      <div className={compacta
        // En el celular parado queda arriba de la barra de abajo del Hub (3.5rem); de lado esa barra no sale.
        ? 'fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] md:bottom-0 z-50 border-t border-border bg-card shadow-[0_-6px_20px_rgba(0,0,0,0.08)] px-3 pt-2 pb-2'
        : 'fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-1.5 bg-card border border-border shadow-xl rounded-2xl px-3 py-2 max-w-[calc(100vw-2rem)]'}>
        <div className={compacta ? 'flex items-center justify-between mb-1.5' : 'contents'}>
          <span className={`text-sm font-semibold ${compacta ? '' : 'pr-2 mr-1 border-r border-border whitespace-nowrap'}`}>
            {plural(elegidas.length, 'elegida', 'elegidas')}
            <span className="font-normal text-muted-foreground"> {textoMontos(sumarPorMoneda(elegidas))}</span>
          </span>
          {compacta && <Button variant="ghost" size="sm" className="h-8 px-2" onClick={onLimpiar}><X className="w-4 h-4" /> Listo</Button>}
        </div>
        <div className={compacta ? 'flex gap-1.5 overflow-x-auto pb-0.5' : 'contents'}>
          {puedeAprobar && aprobables.length > 0 && (
            <>
              <Button size="sm" className={`${boton} bg-emerald-600 hover:bg-emerald-700 text-white`} disabled={!!ocupado} onClick={() => setPregunta('aprobar')}>
                {ocupado === 'aprobar' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />} Aprobar {aprobables.length}
              </Button>
              <Button size="sm" variant="outline" className={`${boton} text-destructive border-destructive/30`} disabled={!!ocupado} onClick={() => setRechazo(true)}>
                <XCircle className="w-3.5 h-3.5" /> Regresar {aprobables.length}
              </Button>
            </>
          )}
          {mandables.length > 0 && (
            <Button size="sm" variant="outline" className={boton} disabled={!!ocupado} onClick={() => correr('mandar', () => onMandarAAprobacion(mandables))}>
              {ocupado === 'mandar' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />} Mandar a aprobación {mandables.length}
            </Button>
          )}
          {sinPdf.length > 0 && (
            <Button size="sm" variant="outline" className={boton} disabled={!!ocupado} onClick={crearPdfs}>
              {ocupado === 'pdf' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
              {ocupado === 'pdf' ? `${avance} de ${sinPdf.length}` : `Crear PDF ${sinPdf.length}`}
            </Button>
          )}
          {conCorreo.length > 0 && (
            <Button size="sm" variant="outline" className={boton} disabled={!!ocupado} onClick={() => setPregunta('correos')}>
              {ocupado === 'correos' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />}
              {ocupado === 'correos' ? `${avance} de ${conCorreo.length}` : `Mandar correo ${conCorreo.length}`}
            </Button>
          )}
          {borrables && (
            <Button size="sm" variant="ghost" className={`${boton} text-destructive hover:bg-destructive/10`} disabled={!!ocupado} onClick={() => setPregunta('borrar')}>
              <Trash2 className="w-3.5 h-3.5" /> A la papelera
            </Button>
          )}
          {!compacta && <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground" onClick={onLimpiar} aria-label="Quitar la selección"><X className="w-4 h-4" /></Button>}
        </div>
      </div>

      <AlertDialog open={pregunta !== null} onOpenChange={(v) => { if (!v) setPregunta(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pregunta === 'aprobar' && `¿Aprobar ${plural(aprobables.length, 'ODC', 'ODC')}?`}
              {pregunta === 'correos' && `¿Mandar ${plural(conCorreo.length, 'correo', 'correos')} a los proveedores?`}
              {pregunta === 'borrar' && `¿Mandar ${plural(elegidas.length, 'ODC', 'ODC')} a la papelera?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pregunta === 'aprobar' && `Suman ${textoMontos(sumarPorMoneda(aprobables))}. Quedan aprobadas.`}
              {pregunta === 'correos' && `A cada proveedor le llega su ODC con el PDF, al correo que tiene en el catálogo. ${conCorreo.filter((o) => o.emailSentAt).length ? `${plural(conCorreo.filter((o) => o.emailSentAt).length, 'ya se había mandado', 'ya se habían mandado')} y se vuelve a mandar.` : ''}`}
              {pregunta === 'borrar' && 'Salen de la lista. Desde la papelera (en «Aparte») se pueden regresar igual que estaban.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>No</AlertDialogCancel>
            <AlertDialogAction
              className={pregunta === 'borrar' ? 'bg-destructive text-destructive-foreground hover:bg-destructive/90' : pregunta === 'aprobar' ? 'bg-emerald-600 hover:bg-emerald-700' : ''}
              onClick={() => {
                const que = pregunta; setPregunta(null);
                if (que === 'aprobar') void correr('aprobar', () => onAprobar(aprobables));
                if (que === 'correos') void correr('correos', () => onMandarCorreos(conCorreo, setAvance));
                if (que === 'borrar') void correr('borrar', () => onBorrar(elegidas));
              }}>
              {pregunta === 'aprobar' ? 'Sí, aprobar' : pregunta === 'correos' ? 'Sí, mandar' : 'Sí, a la papelera'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={rechazo} onOpenChange={(v) => { if (!v) { setRechazo(false); setMotivo(''); } }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Regresar {plural(aprobables.length, 'ODC', 'ODC')} para corregir</DialogTitle></DialogHeader>
          <div className="space-y-3 py-1">
            <p className="text-sm text-muted-foreground">Vuelven a borrador con tu comentario; quien las creó lo ve al abrirlas.</p>
            <div className="space-y-1.5">
              <Label className="text-xs">Qué hay que corregir</Label>
              <Textarea rows={3} className="resize-none text-sm" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Por ejemplo: falta el concepto del servicio" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => { setRechazo(false); setMotivo(''); }}>No</Button>
            <Button className="bg-destructive text-destructive-foreground hover:bg-destructive/90" disabled={!motivo.trim()}
              onClick={() => { const m = motivo.trim(); setRechazo(false); setMotivo(''); void correr('rechazar', () => onRechazar(aprobables, m)); }}>
              Regresar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
