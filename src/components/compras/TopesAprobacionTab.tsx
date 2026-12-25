// Configuración → Límites de aprobación (dic 2026): la tabla de topes de ODC por área y nivel (A1) y las excepciones
// personales con su motivo (A2). Vacío = sin límite; 0 = no aprueba (manda su ODC a aprobación). La edita un Owner o un Socio.
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { getTopesAprobacion, saveTopeAprobacion } from 'zite-endpoints-sdk';
import { fmtCurrency } from '@/lib/format';

interface Datos {
  areas: string[];
  roles: string[];
  topes: { area: string; rol: string; monto: number | null }[];
  excepciones: { nombre: string; monto: number; motivo: string }[];
  puedeEditar: boolean;
}

const llave = (area: string, rol: string) => `${area}|${rol}`;
const texto = (m: number | null) => (m == null ? '' : m.toLocaleString('es-MX', { maximumFractionDigits: 2 }));
const leer = (t: string): number | null | 'mal' => {
  const limpio = t.replace(/[$,\s]/g, '');
  if (!limpio) return null;
  const n = Number(limpio);
  return Number.isFinite(n) && n >= 0 ? n : 'mal';
};
const etiqueta = (m: number | null) => (m == null ? 'Sin límite' : m === 0 ? 'No aprueba' : fmtCurrency(m));

export default function TopesAprobacionTab() {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [valores, setValores] = useState<Record<string, string>>({});
  const [guardando, setGuardando] = useState<string | null>(null);

  useEffect(() => {
    getTopesAprobacion({})
      .then((d: Datos) => {
        setDatos(d);
        setValores(Object.fromEntries(d.topes.map((t) => [llave(t.area, t.rol), texto(t.monto)])));
      })
      .catch(() => toast.error('No se pudieron cargar los topes de aprobación'));
  }, []);

  if (!datos) return <div className="space-y-3 p-6">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</div>;

  const montoGuardado = (area: string, rol: string) => datos.topes.find((t) => t.area === area && t.rol === rol)?.monto ?? 0;

  const guardar = async (area: string, rol: string) => {
    const k = llave(area, rol);
    const nuevo = leer(valores[k] ?? '');
    const antes = montoGuardado(area, rol);
    if (nuevo === 'mal') {
      toast.error('Escribe un monto en pesos, 0 para «no aprueba» o déjalo vacío para «sin límite».');
      setValores((v) => ({ ...v, [k]: texto(antes) }));
      return;
    }
    if (nuevo === antes) { setValores((v) => ({ ...v, [k]: texto(antes) })); return; }
    setGuardando(k);
    try {
      await saveTopeAprobacion({ area, rol, monto: nuevo });
      setDatos((d) => d && ({ ...d, topes: d.topes.map((t) => (t.area === area && t.rol === rol ? { ...t, monto: nuevo } : t)) }));
      setValores((v) => ({ ...v, [k]: texto(nuevo) }));
      toast.success(`${rol} en ${area}: ${etiqueta(nuevo)}`);
    } catch (e) {
      toast.error((e as Error).message || 'No se pudo guardar el tope');
      setValores((v) => ({ ...v, [k]: texto(antes) }));
    }
    setGuardando(null);
  };

  return (
    <div>
      <div className="px-6 py-4 border-b border-border">
        <p className="text-sm font-semibold">Topes de aprobación de órdenes de compra</p>
        <p className="text-xs text-muted-foreground mt-0.5 max-w-3xl">
          Cada quien aprueba según su nivel en cada una de sus áreas. Lo que pasa de su tope le llega a quien sigue. Vacío quiere decir
          sin límite, y 0 quiere decir que no aprueba: crea la ODC y la manda a aprobación. Las ODC en dólares se pasan a pesos con
          el tipo de cambio del día. Quien recibe el dinero de una ODC nunca la aprueba.
        </p>
        {!datos.puedeEditar && <p className="text-xs text-amber-700 dark:text-amber-400 mt-2">Los topes los cambia un Owner o un Socio.</p>}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 border-b border-border">
            <tr>
              <th className="px-4 py-2.5 text-left text-xs font-semibold text-muted-foreground">Área</th>
              {datos.roles.map((r) => <th key={r} className="px-2 py-2.5 text-left text-xs font-semibold text-muted-foreground">{r}</th>)}
            </tr>
          </thead>
          <tbody>
            {datos.areas.map((area) => (
              <tr key={area} className="border-b border-border">
                <td className="px-4 py-2.5 font-medium whitespace-nowrap">{area}</td>
                {datos.roles.map((rol) => {
                  const k = llave(area, rol);
                  const guardado = montoGuardado(area, rol);
                  return (
                    <td key={rol} className="px-2 py-2">
                      {datos.puedeEditar ? (
                        <div className="relative w-[6.5rem]">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground pointer-events-none">$</span>
                          <Input
                            inputMode="decimal"
                            className="h-8 text-xs pl-5 tabular-nums"
                            placeholder="Sin límite"
                            aria-label={`Tope de ${rol} en ${area}`}
                            value={valores[k] ?? ''}
                            onChange={(e) => setValores((v) => ({ ...v, [k]: e.target.value }))}
                            onBlur={() => guardar(area, rol)}
                            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                            disabled={guardando === k}
                          />
                          {guardando === k && <Loader2 className="w-3 h-3 animate-spin absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground" />}
                        </div>
                      ) : (
                        <span className={`text-xs tabular-nums ${guardado === 0 ? 'text-muted-foreground' : 'font-semibold'}`}>{etiqueta(guardado)}</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="px-6 py-4 border-t border-border">
        <p className="text-sm font-semibold">Excepciones personales</p>
        <p className="text-xs text-muted-foreground mt-0.5">
          Reemplazan a la tabla en todas las áreas de esa persona. Se ponen en Usuarios, con monto y motivo; sin motivo no cuentan.
        </p>
        {datos.excepciones.length === 0 ? (
          <p className="text-xs text-muted-foreground mt-3">No hay excepciones.</p>
        ) : (
          <ul className="mt-3 divide-y divide-border border border-border rounded-lg">
            {datos.excepciones.map((x) => (
              <li key={x.nombre} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-3 py-2">
                <span className="text-sm font-medium">{x.nombre}</span>
                <span className="text-xs text-muted-foreground flex-1 min-w-[12rem]">{x.motivo}</span>
                <span className="text-sm font-semibold tabular-nums">{etiqueta(x.monto)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
