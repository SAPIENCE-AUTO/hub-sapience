import { useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { TEAL } from '@/lib/toolColors';
import { TEXTO_PERIODO, claveCliente, type FechaBase, type Filtros, type Periodo } from '@/lib/cobranza/filtros';
import type { Moneda } from '@/lib/cobranza/resumen';

interface Props {
  filtros: Filtros;
  onFiltros: (f: Filtros) => void;
  moneda: Moneda | null;
  onMoneda: (m: Moneda | null) => void;
  clientes: { clave: string; nombre: string }[];
  empresas: { id: string; name: string }[];
  /** En «Por deal» no hay periodo ni empresa: «falta facturar» no tiene fecha. */
  porDeal: boolean;
}

const CAJA = 'h-9 min-w-0 rounded-md border border-border bg-background px-2.5 text-sm';

// Una sola barra para las cifras, la gráfica y la lista (docs/cobranza.md, «Filtros»). Lo que está puesto, con su ficha para quitarlo y «Quitar todo»,
// se ve en el banner fijo de arriba (BannerCobranza), junto con lo que se apartó desde la tarjeta, la gráfica, la lista o la búsqueda.
export default function BarraFiltros({ filtros, onFiltros, moneda, onMoneda, clientes, empresas, porDeal }: Props) {
  const [buscar, setBuscar] = useState('');
  const poner = (cambio: Partial<Filtros>) => onFiltros({ ...filtros, ...cambio });
  const elegidos = clientes.filter(c => filtros.clientes.includes(c.clave));
  const textoClientes = elegidos.length === 0 ? 'Todos los clientes' : elegidos.length === 1 ? elegidos[0].nombre : `${elegidos.length} clientes`;
  const alternar = (clave: string) => poner({ clientes: filtros.clientes.includes(clave) ? filtros.clientes.filter(c => c !== clave) : [...filtros.clientes, clave] });

  return (
    <div>
      <div className="grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap" role="group" aria-label="Filtros de cobranza">
        {!porDeal && (
          <>
            <select className={CAJA} aria-label="Periodo" value={filtros.periodo} onChange={e => poner({ periodo: e.target.value as Periodo })}>
              {(Object.keys(TEXTO_PERIODO) as Periodo[]).map(p => <option key={p} value={p}>{TEXTO_PERIODO[p]}</option>)}
            </select>
            {filtros.periodo === 'rango' && (
              <>
                <Input type="date" className="h-9 w-full sm:w-40 text-sm" aria-label="Desde" value={filtros.desde} onChange={e => poner({ desde: e.target.value })} />
                <span className="hidden sm:inline text-xs text-muted-foreground">a</span>
                <Input type="date" className="h-9 w-full sm:w-40 text-sm" aria-label="Hasta" value={filtros.hasta} onChange={e => poner({ hasta: e.target.value })} />
              </>
            )}
            {filtros.periodo !== 'todo' && (
              <select className={CAJA} aria-label="Qué fecha mira el periodo" value={filtros.fecha} onChange={e => poner({ fecha: e.target.value as FechaBase })}>
                <option value="pago">por fecha de pago</option>
                <option value="factura">por fecha de factura</option>
              </select>
            )}
          </>
        )}

        <Popover onOpenChange={o => { if (!o) setBuscar(''); }}>
          <PopoverTrigger asChild>
            <button type="button" className={`${CAJA} inline-flex items-center justify-between gap-1.5 sm:max-w-[15rem]`}>
              <span className="truncate">{textoClientes}</span><ChevronDown className="w-3.5 h-3.5 flex-shrink-0 text-muted-foreground" aria-hidden />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72 p-2 space-y-2">
            <Input className="h-8 text-sm" placeholder="Buscar cliente..." aria-label="Buscar cliente" value={buscar} onChange={e => setBuscar(e.target.value)} />
            <div className="max-h-64 overflow-y-auto">
              {clientes.filter(c => c.clave.includes(claveCliente(buscar))).map(c => {
                const marcado = filtros.clientes.includes(c.clave);
                return (
                  <button key={c.clave} type="button" role="checkbox" aria-checked={marcado} onClick={() => alternar(c.clave)} className="w-full flex items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-muted/60">
                    <span className="flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-[4px] border border-border" style={marcado ? { backgroundColor: TEAL, borderColor: TEAL } : undefined}>
                      {marcado && <Check className="w-3 h-3 text-white" aria-hidden />}
                    </span>
                    <span className="truncate">{c.nombre}</span>
                  </button>
                );
              })}
            </div>
          </PopoverContent>
        </Popover>

        <select className={CAJA} aria-label="Moneda" value={moneda ?? ''} onChange={e => onMoneda((e.target.value || null) as Moneda | null)}>
          <option value="">Pesos y dólares</option>
          <option value="MXN">Solo pesos</option>
          <option value="USD">Solo dólares</option>
        </select>

        {!porDeal && (
          <select className={CAJA} aria-label="Empresa que factura" value={filtros.empresa} onChange={e => poner({ empresa: e.target.value })}>
            <option value="">Todas las empresas</option>
            {empresas.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        )}

      </div>
    </div>
  );
}
