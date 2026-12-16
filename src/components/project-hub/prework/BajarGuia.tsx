import { useState } from 'react';
import { toast } from 'sonner';
import { exportPreworkGuia } from 'zite-endpoints-sdk';
import { ChevronDown, Download, FileText, Loader2, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { base64ABlob, descargarArchivo, TIPO_WORD } from '@/lib/guias/texto';
import type { MisionParaGuardar } from '@/lib/prework/panel';

type Formato = 'word' | 'pdf';
const TIPO_PDF = 'application/pdf';
const NOMBRE: Record<Formato, string> = { word: 'Word', pdf: 'PDF' };

/**
 * «Bajar la guía ▾»: el plan del prework (las misiones por día, con sus pasos en palabras) en Word o en PDF, para revisarlo,
 * mandárselo al cliente o correr el prework por WhatsApp. Sin `misiones` baja las del estudio (borradores y publicadas); con
 * `misiones` baja esa lista tal cual, sin guardar nada (la propuesta de «Armar con IA»). El archivo llega en base64 y se baja
 * aquí mismo, como el Word de la guía de tópicos.
 */
export function BajarGuia({ estudioId, misiones, disabled, size = 'sm', variant = 'outline' }: {
  estudioId: string;
  /** La propuesta sin guardar; si no viene, las misiones del estudio. */
  misiones?: MisionParaGuardar[];
  disabled?: boolean;
  size?: 'sm' | 'default';
  variant?: 'outline' | 'ghost';
}) {
  const [armando, setArmando] = useState<Formato | null>(null);

  const bajar = async (formato: Formato) => {
    setArmando(formato);
    try {
      const r = await exportPreworkGuia({ estudioId, formato, misiones });
      descargarArchivo(base64ABlob(r.base64, formato === 'word' ? TIPO_WORD : TIPO_PDF), r.nombre);
      toast.success(`Lista la guía en ${NOMBRE[formato]}: ${r.nombre}`);
    } catch (e) {
      toast.error((e as Error).message || `No se pudo armar la guía en ${NOMBRE[formato]}`);
    } finally {
      setArmando(null);
    }
  };

  const icono = size === 'sm' ? 'mr-1.5 h-3.5 w-3.5' : 'mr-1.5 h-4 w-4';
  const cuantas = misiones ? `${misiones.length} ${misiones.length === 1 ? 'misión' : 'misiones'}` : '';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant={variant} size={size} disabled={disabled || armando !== null}>
          {armando ? <Loader2 className={`${icono} animate-spin`} /> : <Download className={icono} />}
          {armando ? 'Armando…' : 'Bajar la guía'}
          {!armando && <ChevronDown className="ml-1.5 h-3.5 w-3.5 opacity-60" />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          {misiones ? `La propuesta tal como está (${cuantas}), sin guardarla.` : 'Las misiones del plan, día por día, con sus pasos en palabras.'}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="flex-col items-start gap-0.5 py-2" onClick={() => bajar('word')}>
          <span className="inline-flex items-center gap-1.5 text-sm font-medium"><FileText className="h-4 w-4 text-[#0F3D4D]" />Word (.docx)</span>
          <span className="text-xs text-muted-foreground">Con la plantilla de Sapience, para corregirla o mandarla al cliente.</span>
        </DropdownMenuItem>
        <DropdownMenuItem className="flex-col items-start gap-0.5 py-2" onClick={() => bajar('pdf')}>
          <span className="inline-flex items-center gap-1.5 text-sm font-medium"><Printer className="h-4 w-4 text-[#0F3D4D]" />PDF</span>
          <span className="text-xs text-muted-foreground">Tal cual, para compartir por WhatsApp o imprimir.</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
