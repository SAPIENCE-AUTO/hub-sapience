import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { exportPreworkFichas, exportPreworkFotos, exportPreworkPowerPoint } from 'zite-endpoints-sdk';
import { ChevronDown, Download, FileSpreadsheet, FileText, Images, Presentation } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useLlamadaLarga } from '@/components/propuestas/useLlamadaLarga';
import { Progreso } from '@/components/propuestas/PasoUi';
import { descargarExcelPrework, type DatosExcelPrework } from '@/lib/prework/excel';
import { nombreDeArchivo, TOPE_FOTOS_EXPORTE } from '@/lib/prework/exportes';
import { textoDeConteo, type Entrega } from '@/lib/prework/panel';

type Que = 'fotos' | 'powerpoint' | 'excel' | 'fichas';
const TITULO: Record<Que, string> = { fotos: 'el zip de fotos', powerpoint: 'el PowerPoint', excel: 'el Excel', fichas: 'las fichas' };

/**
 * Baja una liga firmada sin salir de la pantalla: la liga ya trae el nombre del archivo (Content-Disposition), así que un
 * clic en un <a> la descarga sin abrir pestañas ni pedir permiso de ventanas emergentes.
 */
export function descargarLiga(url: string, nombre: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * El menú «Bajar» del Material: el zip de fotos, el PowerPoint con fotos y frases y el Excel de las entregas salen con los
 * filtros puestos (las entregas que se ven); las fichas en PDF son de todas las personas. El zip, el PowerPoint y las fichas
 * los arma el servidor (tardan: se ve el avance y se puede detener); el Excel se arma aquí mismo.
 */
export function Exportar({ estudioId, estudioNombre, entregasVisibles, datosExcel, hayFiltro, conteo }: {
  estudioId: string;
  estudioNombre: string;
  /** Las entregas que están en pantalla con los filtros puestos (el zip, el PowerPoint y el Excel salen de ahí). */
  entregasVisibles: Entrega[];
  datosExcel: () => DatosExcelPrework;
  hayFiltro: boolean;
  conteo: { fotos: number; grabaciones: number; textos: number; personas: number };
}) {
  const llamada = useLlamadaLarga();
  const actual = useRef<{ cancelar: () => void } | null>(null);
  const [que, setQue] = useState<Que | null>(null);
  const [listo, setListo] = useState<{ que: Que; url: string; nombre: string; detalle: string } | null>(null);
  useEffect(() => () => actual.current?.cancelar(), []);

  const ids = entregasVisibles.map((e) => e.id);
  const alcance = hayFiltro ? 'con los filtros puestos' : 'de todo el estudio';

  async function correr(q: Que, arrancar: () => Promise<any> & AsyncIterable<any> & { cancelar: () => void }, detalleDe: (r: any) => string) {
    setQue(q);
    setListo(null);
    try {
      const l = arrancar();
      actual.current = l;
      const r = await llamada.correr(l);
      const detalle = detalleDe(r);
      setListo({ que: q, url: r.url, nombre: r.nombre, detalle });
      descargarLiga(r.url, r.nombre);
      toast.success(`Listo ${TITULO[q]}: ${detalle}`);
    } catch (e) {
      if ((e as { code?: string }).code !== 'DETENIDO') toast.error((e as Error).message || `No se pudo armar ${TITULO[q]}`);
    } finally {
      actual.current = null;
      setQue(null);
    }
  }

  const bajarFotos = () => correr('fotos', () => exportPreworkFotos({ estudioId, respuestaIds: hayFiltro ? ids : undefined }), (r) => {
    const partes = [`${r.fotos} foto${r.fotos === 1 ? '' : 's'}`];
    if (r.faltantes) partes.push(`${r.faltantes} no se pudieron leer`);
    return partes.join(', ');
  });
  const bajarPowerPoint = () => correr('powerpoint', () => exportPreworkPowerPoint({ estudioId, respuestaIds: hayFiltro ? ids : undefined }), (r) => {
    const partes = [`${r.laminas} lámina${r.laminas === 1 ? '' : 's'}`, `${r.fotos} foto${r.fotos === 1 ? '' : 's'}`, `${r.frases} frase${r.frases === 1 ? '' : 's'}`];
    if (r.oscurasOmitidas) partes.push(`${r.oscurasOmitidas} foto${r.oscurasOmitidas === 1 ? ' muy oscura no va' : 's muy oscuras no van'}`);
    return partes.join(', ');
  });
  const bajarFichas = () => correr('fichas', () => exportPreworkFichas({ estudioId }), (r) => `${r.personas} persona${r.personas === 1 ? '' : 's'}, ${r.fotos} foto${r.fotos === 1 ? '' : 's'}`);
  const bajarExcel = async () => {
    setQue('excel');
    try {
      const { filas } = await descargarExcelPrework(datosExcel(), nombreDeArchivo(estudioNombre, 'excel'));
      toast.success(`Excel listo: ${filas} fila${filas === 1 ? '' : 's'}`);
    } catch (e) {
      toast.error((e as Error).message || 'No se pudo armar el Excel');
    } finally {
      setQue(null);
    }
  };

  const ocupado = que !== null;
  const muchasFotos = conteo.fotos > TOPE_FOTOS_EXPORTE;

  return (
    <div className="flex flex-col items-end gap-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" size="sm" className="h-8 text-xs" disabled={ocupado}>
            <Download className="mr-1.5 h-3.5 w-3.5" />Bajar<ChevronDown className="ml-1.5 h-3.5 w-3.5 opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-80">
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
            {hayFiltro ? `Lo que se ve con los filtros: ${textoDeConteo({ entregas: entregasVisibles.length, fotos: conteo.fotos })}` : `Todo el estudio: ${textoDeConteo({ entregas: entregasVisibles.length, fotos: conteo.fotos })}`}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="flex-col items-start gap-0.5 py-2" disabled={conteo.fotos === 0 || muchasFotos} onClick={bajarFotos}>
            <span className="inline-flex items-center gap-1.5 text-sm font-medium"><Images className="h-4 w-4 text-[#0F3D4D]" />Fotos en zip ({conteo.fotos})</span>
            <span className="text-xs text-muted-foreground">{muchasFotos ? `Más de ${TOPE_FOTOS_EXPORTE}: filtra por misión, día o persona y baja por partes.` : `En carpetas por día y misión, con el nombre de la persona, y un índice en Excel.`}</span>
          </DropdownMenuItem>
          <DropdownMenuItem className="flex-col items-start gap-0.5 py-2" disabled={(conteo.fotos === 0 && conteo.grabaciones === 0 && conteo.textos === 0) || muchasFotos} onClick={bajarPowerPoint}>
            <span className="inline-flex items-center gap-1.5 text-sm font-medium"><Presentation className="h-4 w-4 text-[#0F3D4D]" />PowerPoint con fotos y frases</span>
            <span className="text-xs text-muted-foreground">Por misión: las fotos con quién y su línea, y las frases (voz, video y texto).</span>
          </DropdownMenuItem>
          <DropdownMenuItem className="flex-col items-start gap-0.5 py-2" disabled={entregasVisibles.length === 0} onClick={bajarExcel}>
            <span className="inline-flex items-center gap-1.5 text-sm font-medium"><FileSpreadsheet className="h-4 w-4 text-[#0F3D4D]" />Excel de las entregas</span>
            <span className="text-xs text-muted-foreground">Una fila por persona, misión y paso, con su perfil; más las hojas Personas y Misiones.</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="flex-col items-start gap-0.5 py-2" disabled={conteo.personas === 0} onClick={bajarFichas}>
            <span className="inline-flex items-center gap-1.5 text-sm font-medium"><FileText className="h-4 w-4 text-[#0F3D4D]" />Fichas en PDF ({conteo.personas} persona{conteo.personas === 1 ? '' : 's'})</span>
            <span className="text-xs text-muted-foreground">Una hoja por persona con sus fotos y lo que dijo, día por día. Sin filtros: todo el estudio.</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {ocupado && que !== 'excel' && (
        <div className="w-full max-w-md space-y-2">
          <Progreso pasos={llamada.pasos.length ? llamada.pasos : [`Armando ${TITULO[que!]} ${alcance}…`]} segundos={llamada.segundos} />
          <div className="flex justify-end">
            <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => actual.current?.cancelar()}>Detener</Button>
          </div>
        </div>
      )}
      {ocupado && que === 'excel' && <p className="text-xs text-muted-foreground">Armando el Excel…</p>}

      {listo && !ocupado && (
        <p className="text-xs text-muted-foreground">
          {listo.detalle} ·{' '}
          <a href={listo.url} target="_blank" rel="noreferrer" className="font-medium text-[#0F3D4D] underline-offset-2 hover:underline">Bajar {listo.nombre}</a>
          {' '}· la liga dura una hora
        </p>
      )}
    </div>
  );
}
