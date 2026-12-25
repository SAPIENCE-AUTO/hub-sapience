// La entrada de órdenes de compra por pasos: «Te toca», los pasos con cuántas hay y cuánto suman, y lo que va aparte.
// En el celular es un camino de arriba abajo (cada paso, con su ícono, abre sus órdenes); en la computadora, una franja de
// recuadros arriba de la lista. «Enviadas, pendientes de pago» trae una barra que dice cuántas van sin factura, con la factura
// por revisar y por pagar. Solo dibuja: los números llegan hechos de getOdcPasos.
// Sergio, 24-dic-2026: «todo lo quiero super didáctico, fácil de entender a golpe de vista, catchy, visual».
import { ChevronRight, CircleCheckBig, Hourglass, PencilLine, Send, Stamp, Trash2, type LucideIcon } from 'lucide-react';
import { APARTE, PARTES_ENVIADAS, PASOS, textoMontos, type ClavePaso, type ResumenPaso, type TeToca } from '../../lib/compras/pasos';

const fmtN = (n: number) => n.toLocaleString('es-MX');

const del = (pasos: ResumenPaso[], clave: ClavePaso): ResumenPaso =>
  pasos.find((p) => p.clave === clave) ?? { clave, cantidad: 0, montos: [], atrasadas: 0 };

/** El ícono de cada paso del camino. */
export const ICONO_PASO: Partial<Record<ClavePaso, LucideIcon>> = {
  borrador: PencilLine,
  por_aprobar: Stamp,
  por_mandar: Send,
  enviadas: Hourglass,
  pagada: CircleCheckBig,
};

/** El círculo de color con el ícono del paso. En el dorado, el ícono va en azul oscuro para que se lea. */
export function IconoPaso({ clave, tamano = 'md', apagado = false }: { clave: ClavePaso; tamano?: 'sm' | 'md'; apagado?: boolean }) {
  const p = PASOS.find((x) => x.clave === clave);
  const Icono = ICONO_PASO[clave];
  if (!p || !Icono) return null;
  const caja = tamano === 'sm' ? 'w-7 h-7' : 'w-9 h-9';
  const icono = tamano === 'sm' ? 'w-3.5 h-3.5' : 'w-[18px] h-[18px]';
  return (
    <span className={`relative ${caja} rounded-full flex items-center justify-center shrink-0 ring-4 ring-card ${apagado ? 'opacity-45' : ''}`}
      style={{ backgroundColor: p.color, color: clave === 'por_mandar' ? '#0F3D4D' : '#fff' }} aria-hidden>
      <Icono className={icono} strokeWidth={2.25} />
    </span>
  );
}

/** Lo que dice el número rojo de cada paso. En borradores, lo rojo son las que regresaron para corregir. */
function textoAtrasadas(r: ResumenPaso, corto: boolean): string {
  const n = r.atrasadas;
  const uno = n === 1;
  if (r.clave === 'borrador') return `${fmtN(n)} ${uno ? 'devuelta' : 'devueltas'} para corregir`;
  if (r.clave === 'enviadas' && r.partes) {
    const sinFactura = r.partes.find((x) => x.clave === 'sin_factura')?.atrasadas ?? 0;
    const pago = r.partes.find((x) => x.clave === 'por_pagar')?.atrasadas ?? 0;
    return [
      sinFactura ? `${fmtN(sinFactura)} sin factura a tiempo` : '',
      pago ? `${fmtN(pago)} con pago vencido` : '',
    ].filter(Boolean).join(', ');
  }
  return `${fmtN(n)} ${corto ? (uno ? 'atrasada' : 'atrasadas') : (uno ? 'ya se atrasó' : 'ya se atrasaron')}`;
}

/** La barra de «Enviadas»: un tramo por parte (sin factura, factura por revisar, por pagar), del largo de lo que pesa. */
export function BarraEnviadas({ r, conLeyenda = true }: { r: ResumenPaso; conLeyenda?: boolean }) {
  const partes = r.partes ?? [];
  const total = partes.reduce((a, x) => a + x.cantidad, 0);
  if (!total) return null;
  return (
    <span className="block mt-1.5">
      <span className="flex gap-0.5 h-2 w-full" aria-hidden>
        {PARTES_ENVIADAS.map((p) => {
          const n = partes.find((x) => x.clave === p.clave)?.cantidad ?? 0;
          if (!n) return null;
          return <span key={p.clave} className="h-full rounded-full" style={{ backgroundColor: p.color, flexGrow: n, minWidth: 6 }} />;
        })}
      </span>
      {conLeyenda && (
        <span className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1 text-[11px] text-muted-foreground">
          {PARTES_ENVIADAS.map((p) => {
            const n = partes.find((x) => x.clave === p.clave)?.cantidad ?? 0;
            return (
              <span key={p.clave} className="inline-flex items-center gap-1 whitespace-nowrap">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                <span className="font-semibold text-foreground tabular-nums">{fmtN(n)}</span> {p.nombre.toLowerCase()}
              </span>
            );
          })}
        </span>
      )}
    </span>
  );
}


/** Lo que a ti te toca hacer. Si no te toca nada, no se dibuja. */
export function TeTocaAviso({ teToca, compacta, onIr }: { teToca: TeToca; compacta: boolean; onIr: (paso: ClavePaso) => void }) {
  const { porAprobar, devueltas, borradores } = teToca;
  if (!porAprobar && !devueltas && !borradores) return null;
  const principal = porAprobar
    ? { titulo: `${fmtN(porAprobar)} por aprobar`, detalle: textoMontos(teToca.montosPorAprobar), paso: 'por_aprobar' as ClavePaso }
    : devueltas
      ? { titulo: `${fmtN(devueltas)} ${devueltas === 1 ? 'devuelta' : 'devueltas'} para corregir`, detalle: 'Te las regresaron con un comentario', paso: 'borrador' as ClavePaso }
      : { titulo: `${fmtN(borradores)} ${borradores === 1 ? 'borrador' : 'borradores'} sin mandar`, detalle: 'Falta mandarlos a aprobación', paso: 'borrador' as ClavePaso };
  const extra = porAprobar && devueltas ? `Y ${fmtN(devueltas)} ${devueltas === 1 ? 'devuelta tuya' : 'devueltas tuyas'} para corregir` : null;
  return (
    <div className={`rounded-2xl bg-[#0F3D4D] text-white ${compacta ? 'px-4 py-3.5' : 'px-5 py-3'} flex items-center gap-4`}>
      <div className="min-w-0 flex-1">
        <p className="text-xs text-white/75">Te toca</p>
        <p className={`${compacta ? 'text-2xl' : 'text-lg'} font-bold leading-tight`}>{principal.titulo}</p>
        <p className="text-xs text-white/75 mt-0.5">{principal.detalle}</p>
        {extra && (
          <button onClick={() => onIr('borrador')} className="text-xs text-[#F4C025] font-semibold mt-1 underline-offset-2 hover:underline">
            {extra}
          </button>
        )}
      </div>
      <button onClick={() => onIr(principal.paso)}
        className="shrink-0 rounded-lg bg-[#F4C025] text-[#0F3D4D] font-bold text-sm px-3.5 py-2 hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">
        Ver
      </button>
    </div>
  );
}

/** Celular: los pasos como un camino de arriba abajo. Cada renglón abre las órdenes de ese paso. */
export function PasosLista({ pasos, onAbrir, papelera, onPapelera }: { pasos: ResumenPaso[]; onAbrir: (paso: ClavePaso) => void; papelera?: number; onPapelera?: () => void }) {
  return (
    <div className="space-y-4">
      <section>
        <h2 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5">Cómo van</h2>
        <div className="rounded-2xl border border-border bg-card overflow-hidden py-1">
          {PASOS.map((p, i) => {
            const r = del(pasos, p.clave);
            const vacio = r.cantidad === 0;
            const alerta = r.atrasadas > 0 ? textoAtrasadas(r, false) : '';
            return (
              <button key={p.clave} onClick={() => onAbrir(p.clave)}
                className="relative w-full flex items-start gap-3 px-4 py-3 text-left hover:bg-muted/40 active:bg-muted/60 focus-visible:outline-none focus-visible:bg-muted/50">
                {/* La línea que une los pasos: pasa por detrás de los círculos (cada círculo mide 2.25rem y arranca a 0.75rem). */}
                <span aria-hidden className="absolute w-0.5 bg-border"
                  style={{ left: 'calc(1rem + 1.125rem - 1px)', top: i === 0 ? '1.875rem' : 0, bottom: i === PASOS.length - 1 ? 'calc(100% - 1.875rem)' : 0 }} />
                <IconoPaso clave={p.clave} apagado={vacio} />
                <span className="flex-1 min-w-0 pt-0.5">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className={`text-[15px] font-semibold leading-tight ${vacio ? 'text-muted-foreground' : ''}`}>
                      {p.clave === 'pagada' ? 'Pagadas este mes' : p.nombre}
                    </span>
                    <span className={`text-xl font-bold tabular-nums leading-none shrink-0 ${vacio ? 'text-muted-foreground/60' : ''}`}>{fmtN(r.cantidad)}</span>
                  </span>
                  {!vacio && <span className="block text-xs text-muted-foreground tabular-nums mt-0.5">{textoMontos(r.montos)}</span>}
                  {alerta && <span className="block text-xs font-semibold text-destructive mt-0.5">{alerta}</span>}
                  {p.clave === 'enviadas' && <BarraEnviadas r={r} />}
                </span>
                <ChevronRight className="w-4 h-4 text-muted-foreground/60 shrink-0 mt-2.5" />
              </button>
            );
          })}
        </div>
      </section>
      <section>
        <h2 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5">Aparte</h2>
        <div className="rounded-2xl border border-border bg-card overflow-hidden divide-y divide-border">
          {APARTE.map((p) => {
            const r = del(pasos, p.clave);
            return (
              <button key={p.clave} onClick={() => onAbrir(p.clave)}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-muted/40 active:bg-muted/60 focus-visible:outline-none focus-visible:bg-muted/50">
                <span className="flex-1 min-w-0">
                  <span className="block text-sm text-foreground/85">{p.nombre}</span>
                  {p.explica && <span className="block text-[11px] text-muted-foreground leading-snug">{p.explica}</span>}
                </span>
                <span className="text-sm font-semibold tabular-nums text-foreground/80">{fmtN(r.cantidad)}</span>
                <ChevronRight className="w-4 h-4 text-muted-foreground/60 shrink-0" />
              </button>
            );
          })}
          {onPapelera && (
            <button onClick={onPapelera}
              className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-muted/40 active:bg-muted/60 focus-visible:outline-none focus-visible:bg-muted/50">
              <span className="flex-1 min-w-0">
                <span className="flex items-center gap-1.5 text-sm text-foreground/85"><Trash2 className="w-3.5 h-3.5 text-muted-foreground" /> Papelera</span>
                <span className="block text-[11px] text-muted-foreground leading-snug">Lo que se borró; de aquí se puede regresar.</span>
              </span>
              <span className="text-sm font-semibold tabular-nums text-foreground/80">{fmtN(papelera ?? 0)}</span>
              <ChevronRight className="w-4 h-4 text-muted-foreground/60 shrink-0" />
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

/** Computadora: los pasos en una franja de recuadros unidos por flechas; el elegido es el que se ve abajo. */
export function PasosFranja({ pasos, activo, onElegir, papelera, onPapelera }: { pasos: ResumenPaso[]; activo: ClavePaso | null; onElegir: (paso: ClavePaso) => void; papelera?: number; onPapelera?: () => void }) {
  return (
    <div className="space-y-2">
      <div className="flex items-stretch gap-1">
        {PASOS.map((p, i) => {
          const r = del(pasos, p.clave);
          const elegido = activo === p.clave;
          const vacio = r.cantidad === 0;
          const alerta = r.atrasadas > 0 ? textoAtrasadas(r, true) : '';
          return [
            i > 0 ? <ChevronRight key={`f-${p.clave}`} className="w-4 h-4 self-center shrink-0 text-muted-foreground/50" aria-hidden /> : null,
            <button key={p.clave} onClick={() => onElegir(p.clave)} aria-pressed={elegido}
              className={`min-w-0 text-left rounded-xl border px-3 py-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${p.clave === 'enviadas' ? 'flex-[1.5]' : 'flex-1'} ${elegido ? 'border-[#0F3D4D] bg-[#0F3D4D]/[0.06] dark:bg-white/5 dark:border-white/40' : 'border-border bg-card hover:bg-muted/40'}`}>
              <span className="flex items-center gap-2">
                <IconoPaso clave={p.clave} tamano="sm" apagado={vacio} />
                <span className="text-xs font-semibold text-muted-foreground leading-tight">{p.clave === 'pagada' ? 'Pagadas este mes' : p.nombre}</span>
              </span>
              <span className="flex items-baseline gap-2 mt-1.5">
                <span className={`text-2xl font-bold tabular-nums leading-none ${vacio ? 'text-muted-foreground/50' : ''}`}>{fmtN(r.cantidad)}</span>
                <span className="text-[11px] text-muted-foreground tabular-nums truncate">{vacio ? 'Ninguna' : textoMontos(r.montos)}</span>
              </span>
              {p.clave === 'enviadas' && <BarraEnviadas r={r} />}
              {alerta && <span className="block text-[11px] font-semibold text-destructive mt-1 leading-snug">{alerta}</span>}
            </button>,
          ];
        })}
      </div>
      <div className="flex items-center gap-1.5 flex-wrap text-xs">
        <span className="text-muted-foreground mr-1">Aparte:</span>
        {APARTE.map((p) => {
          const r = del(pasos, p.clave);
          const elegido = activo === p.clave;
          return (
            <button key={p.clave} onClick={() => onElegir(p.clave)} aria-pressed={elegido} aria-label={`${p.nombre}: ${fmtN(r.cantidad)}`} title={p.explica || undefined}
              className={`rounded-full border px-2.5 py-1 transition-colors ${elegido ? 'bg-[#0F3D4D] text-white border-[#0F3D4D]' : 'bg-card border-border text-foreground/80 hover:bg-muted/50'}`}>
              {p.nombre} <span className="font-semibold tabular-nums">{fmtN(r.cantidad)}</span>
            </button>
          );
        })}
        {onPapelera && (
          <button onClick={onPapelera} aria-label={`Papelera: ${fmtN(papelera ?? 0)}`} title="Lo que se borró; de aquí se puede regresar."
            className="inline-flex items-center gap-1 rounded-full border border-dashed border-border px-2.5 py-1 bg-card text-foreground/80 hover:bg-muted/50">
            <Trash2 className="w-3 h-3 text-muted-foreground" /> Papelera <span className="font-semibold tabular-nums">{fmtN(papelera ?? 0)}</span>
          </button>
        )}
      </div>
    </div>
  );
}
