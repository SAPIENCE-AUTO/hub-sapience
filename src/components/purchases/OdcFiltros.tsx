// Filtros de órdenes de compra (L7): proyecto, rubro, proveedor y fecha de la ODC, en una sola ventana. Los que están puestos se
// ven como etiquetas que se quitan con la ✕. Valen para los números de la entrada y para la lista.
import { useMemo, useState } from 'react';
import { Check, ListFilter, Search, X, ArrowDownUp } from 'lucide-react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ORDENES, fechaCorta, hoyLocal, type FiltrosOdc, type OrdenOdc } from '../../lib/compras/pasos';
import { rubroCorto, type OpcionesFiltros } from './odcTipos';

export const cuantosFiltros = (f: FiltrosOdc) =>
  (f.proyectos?.length ? 1 : 0) + (f.rubro ? 1 : 0) + (f.proveedor ? 1 : 0) + (f.desde || f.hasta ? 1 : 0);

function textoFechas(f: FiltrosOdc, hoy: string): string {
  if (f.desde && f.hasta) return `Del ${fechaCorta(f.desde, hoy)} al ${fechaCorta(f.hasta, hoy)}`;
  if (f.desde) return `Desde el ${fechaCorta(f.desde, hoy)}`;
  return `Hasta el ${fechaCorta(f.hasta, hoy)}`;
}

/** La línea de los filtros puestos, en palabras: para el Excel y para avisar que la lista está filtrada. */
export function textoDeFiltros(f: FiltrosOdc, hoy: string): string {
  const partes: string[] = [];
  if (f.proyectos?.length) partes.push(f.proyectos.length === 1 ? `Proyecto ${f.proyectos[0]}` : `Proyectos ${f.proyectos.join(', ')}`);
  if (f.rubro) partes.push(`Rubro ${f.rubro}`);
  if (f.proveedor) partes.push(`Proveedor ${f.proveedor}`);
  if (f.desde || f.hasta) partes.push(`Fecha de la ODC: ${textoFechas(f, hoy).toLowerCase()}`);
  return partes.join('; ');
}

/** Las etiquetas de los filtros puestos, el botón «Filtros» y, si se pasa, el menú de orden. */
export function FiltrosChips({ filtros, onCambiar, onAbrir, orden, onOrden, ordenDeOmision, agrupar, onAgrupar }: {
  filtros: FiltrosOdc; onCambiar: (f: FiltrosOdc) => void; onAbrir: () => void;
  orden?: OrdenOdc; onOrden?: (o: OrdenOdc) => void; ordenDeOmision?: OrdenOdc;
  agrupar?: boolean; onAgrupar?: (v: boolean) => void;
}) {
  const hoy = hoyLocal();
  const chip = 'inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[13px] leading-none';
  const puesto = `${chip} bg-[#0F3D4D] text-white dark:bg-white/15`;
  const quitar = (cambio: Partial<FiltrosOdc>) => onCambiar({ ...filtros, ...cambio });
  const n = cuantosFiltros(filtros);
  const ordenActual = orden ?? ordenDeOmision;
  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      {!!filtros.proyectos?.length && (
        <button className={puesto} onClick={() => quitar({ proyectos: [] })} aria-label="Quitar el filtro de proyecto">
          {filtros.proyectos.length === 1 ? `Proyecto: ${filtros.proyectos[0]}` : `${filtros.proyectos.length} proyectos`}<X className="w-3.5 h-3.5" />
        </button>
      )}
      {filtros.rubro && (
        <button className={puesto} onClick={() => quitar({ rubro: undefined })} aria-label="Quitar el filtro de rubro">
          {rubroCorto(filtros.rubro)}<X className="w-3.5 h-3.5" />
        </button>
      )}
      {filtros.proveedor && (
        <button className={`${puesto} max-w-[220px]`} onClick={() => quitar({ proveedor: undefined })} aria-label="Quitar el filtro de proveedor">
          <span className="truncate">{filtros.proveedor}</span><X className="w-3.5 h-3.5 shrink-0" />
        </button>
      )}
      {(filtros.desde || filtros.hasta) && (
        <button className={puesto} onClick={() => quitar({ desde: undefined, hasta: undefined })} aria-label="Quitar el filtro de fecha">
          {textoFechas(filtros, hoy)}<X className="w-3.5 h-3.5" />
        </button>
      )}
      <button className={`${chip} border border-border bg-card hover:bg-muted/50`} onClick={onAbrir}>
        <ListFilter className="w-3.5 h-3.5" />{n ? 'Cambiar filtros' : 'Filtros'}
      </button>
      {onOrden && ordenActual && <OrdenMenu orden={ordenActual} onOrden={onOrden} agrupar={agrupar} onAgrupar={onAgrupar} />}
    </div>
  );
}

/** El orden de la lista y «Agrupar por proyecto». */
export function OrdenMenu({ orden, onOrden, agrupar, onAgrupar }: {
  orden: OrdenOdc; onOrden: (o: OrdenOdc) => void; agrupar?: boolean; onAgrupar?: (v: boolean) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[13px] leading-none border border-border bg-card hover:bg-muted/50">
          <ArrowDownUp className="w-3.5 h-3.5" />{ORDENES.find((o) => o.clave === orden)?.nombre}{agrupar ? ', por proyecto' : ''}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="text-xs">Ordenar</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={orden} onValueChange={(v) => onOrden(v as OrdenOdc)}>
          {ORDENES.map((o) => <DropdownMenuRadioItem key={o.clave} value={o.clave}>{o.nombre}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
        {onAgrupar && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem checked={!!agrupar} onCheckedChange={(v) => onAgrupar(!!v)}>Agrupar por proyecto</DropdownMenuCheckboxItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const primeroDeMes = (hoy: string, atras = 0) => {
  const [y, m] = hoy.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 - atras, 1));
  return d.toISOString().slice(0, 10);
};
const ultimoDeMes = (hoy: string, atras = 0) => {
  const [y, m] = hoy.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - atras, 0));
  return d.toISOString().slice(0, 10);
};

/** La ventana de filtros: abajo en el celular, a la derecha en la computadora. */
export function FiltrosHoja({ abierta, onCerrar, filtros, onAplicar, opciones, compacta, nombreProyecto }: {
  abierta: boolean; onCerrar: () => void; filtros: FiltrosOdc; onAplicar: (f: FiltrosOdc) => void;
  opciones: OpcionesFiltros; compacta: boolean; nombreProyecto: (codigo: string) => string | undefined;
}) {
  const [borrador, setBorrador] = useState<FiltrosOdc>(filtros);
  const [buscaProyecto, setBuscaProyecto] = useState('');
  const [buscaProveedor, setBuscaProveedor] = useState('');
  const hoy = hoyLocal();

  // Cada vez que se abre, arranca de los filtros puestos.
  const [abiertaAntes, setAbiertaAntes] = useState(false);
  if (abierta !== abiertaAntes) {
    setAbiertaAntes(abierta);
    if (abierta) { setBorrador(filtros); setBuscaProyecto(''); setBuscaProveedor(''); }
  }

  const proyectos = useMemo(() => {
    const q = buscaProyecto.trim().toLowerCase();
    return opciones.proyectos.filter((p) => !q || `${p} ${nombreProyecto(p) ?? ''}`.toLowerCase().includes(q));
  }, [opciones.proyectos, buscaProyecto, nombreProyecto]);
  const proveedores = useMemo(() => {
    const q = buscaProveedor.trim().toLowerCase();
    return (q ? opciones.proveedores.filter((p) => p.toLowerCase().includes(q)) : opciones.proveedores).slice(0, 40);
  }, [opciones.proveedores, buscaProveedor]);

  const toggleProyecto = (p: string) => setBorrador((b) => {
    const ya = b.proyectos ?? [];
    return { ...b, proyectos: ya.includes(p) ? ya.filter((x) => x !== p) : [...ya, p] };
  });
  const rango = (desde: string, hasta: string) => setBorrador((b) => ({ ...b, desde, hasta }));
  const titulo = 'text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2';

  return (
    <Sheet open={abierta} onOpenChange={(v) => { if (!v) onCerrar(); }}>
      <SheetContent side={compacta ? 'bottom' : 'right'} className={`flex flex-col gap-0 p-0 ${compacta ? 'max-h-[88vh] rounded-t-2xl' : 'w-[420px] sm:max-w-[420px]'}`}>
        <SheetHeader className="px-5 pt-5 pb-3 border-b border-border">
          <SheetTitle>Filtros</SheetTitle>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">
          <section>
            <h3 className={titulo}>Proyecto</h3>
            <div className="relative mb-2">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input className="pl-9 h-10" placeholder="Buscar proyecto" value={buscaProyecto} onChange={(e) => setBuscaProyecto(e.target.value)} />
            </div>
            <div className="max-h-48 overflow-y-auto rounded-lg border border-border divide-y divide-border">
              {proyectos.length === 0 && <p className="text-xs text-muted-foreground px-3 py-3">Ningún proyecto con eso</p>}
              {proyectos.map((p) => (
                <label key={p} className="flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-muted/40">
                  <Checkbox checked={!!borrador.proyectos?.includes(p)} onCheckedChange={() => toggleProyecto(p)} />
                  <span className="text-sm leading-tight min-w-0">
                    <span className="font-semibold">{p}</span>
                    {nombreProyecto(p) && <span className="text-muted-foreground"> {nombreProyecto(p)}</span>}
                  </span>
                </label>
              ))}
            </div>
          </section>

          {opciones.rubros.length > 1 && (
            <section>
              <h3 className={titulo}>Rubro</h3>
              <div className="flex flex-wrap gap-1.5">
                {[undefined, ...opciones.rubros].map((r) => {
                  const elegido = borrador.rubro === r;
                  return (
                    <button key={r ?? 'todos'} onClick={() => setBorrador((b) => ({ ...b, rubro: r }))} aria-pressed={elegido}
                      className={`rounded-full border px-3 py-1.5 text-sm ${elegido ? 'bg-[#0F3D4D] text-white border-[#0F3D4D]' : 'bg-card border-border hover:bg-muted/50'}`}>
                      {r ? rubroCorto(r) : 'Todos'}
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          <section>
            <h3 className={titulo}>Proveedor</h3>
            {borrador.proveedor && (
              <button onClick={() => setBorrador((b) => ({ ...b, proveedor: undefined }))}
                className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-[#0F3D4D] text-white px-3 py-1.5 text-sm max-w-full">
                <span className="truncate">{borrador.proveedor}</span><X className="w-3.5 h-3.5 shrink-0" />
              </button>
            )}
            <div className="relative mb-2">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input className="pl-9 h-10" placeholder="Buscar proveedor" value={buscaProveedor} onChange={(e) => setBuscaProveedor(e.target.value)} />
            </div>
            {buscaProveedor.trim() && (
              <div className="max-h-48 overflow-y-auto rounded-lg border border-border divide-y divide-border">
                {proveedores.length === 0 && <p className="text-xs text-muted-foreground px-3 py-3">Ningún proveedor con eso</p>}
                {proveedores.map((p) => (
                  <button key={p} onClick={() => { setBorrador((b) => ({ ...b, proveedor: p })); setBuscaProveedor(''); }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted/40">
                    <span className="flex-1 min-w-0 truncate">{p}</span>
                    {borrador.proveedor === p && <Check className="w-4 h-4 text-primary" />}
                  </button>
                ))}
              </div>
            )}
          </section>

          <section>
            <h3 className={titulo}>Fecha de la ODC</h3>
            <div className="flex flex-wrap gap-1.5 mb-3">
              <button className="rounded-full border border-border bg-card px-3 py-1.5 text-sm hover:bg-muted/50" onClick={() => rango(primeroDeMes(hoy), ultimoDeMes(hoy))}>Este mes</button>
              <button className="rounded-full border border-border bg-card px-3 py-1.5 text-sm hover:bg-muted/50" onClick={() => rango(primeroDeMes(hoy, 1), ultimoDeMes(hoy, 1))}>Mes pasado</button>
              <button className="rounded-full border border-border bg-card px-3 py-1.5 text-sm hover:bg-muted/50" onClick={() => rango(`${hoy.slice(0, 4)}-01-01`, `${hoy.slice(0, 4)}-12-31`)}>Este año</button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-muted-foreground">Desde
                <Input type="date" className="h-10 mt-1" value={borrador.desde ?? ''} onChange={(e) => setBorrador((b) => ({ ...b, desde: e.target.value || undefined }))} />
              </label>
              <label className="text-xs text-muted-foreground">Hasta
                <Input type="date" className="h-10 mt-1" value={borrador.hasta ?? ''} onChange={(e) => setBorrador((b) => ({ ...b, hasta: e.target.value || undefined }))} />
              </label>
            </div>
          </section>
        </div>
        <div className="flex gap-2 px-5 py-3 border-t border-border bg-background">
          <Button variant="ghost" className="flex-1" onClick={() => setBorrador({})}>Quitar todos</Button>
          <Button className="flex-1 bg-[#0F3D4D] hover:bg-[#0F3D4D]/90 text-white" onClick={() => { onAplicar(borrador); onCerrar(); }}>Ver resultados</Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
