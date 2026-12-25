// Tarifas de moderación por nivel (dic 2026): una tabla de niveles por tipo de dinámica. Lo validado conserva el precio con que se validó;
// un cambio aquí vale para lo que se valide después. «Otro» no lleva tarifa: lo pone quien registra. Ver docs/mis-pagos.md.
import { useEffect, useState } from 'react';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { saveTarifasModeracion } from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { TIPOS_MODERACION, TIPO_A_MANO } from '@/lib/cuentas/reglas';
import type { Nivel } from './tipos';

const TIPOS = TIPOS_MODERACION.map((t) => t.tipo).filter((t) => t !== TIPO_A_MANO);
interface Borrador { id?: string; nombre: string; precios: Record<string, string>; personas: number }
const aBorrador = (n: Nivel): Borrador => ({
  id: n.id, nombre: n.nombre, personas: n.personas,
  precios: Object.fromEntries(TIPOS.map((t) => [t, n.precios[t] != null ? String(n.precios[t]) : ''])),
});

export function TarifasEditor({ niveles, onGuardado }: { niveles: Nivel[]; onGuardado: () => void }) {
  const [lista, setLista] = useState<Borrador[]>(() => niveles.map(aBorrador));
  const [guardando, setGuardando] = useState(false);
  useEffect(() => { setLista(niveles.map(aBorrador)); }, [niveles]);
  const original = JSON.stringify(niveles.map(aBorrador));
  const cambio = JSON.stringify(lista) !== original;

  const poner = (i: number, cambioDe: Partial<Borrador>) => setLista((l) => l.map((x, j) => (j === i ? { ...x, ...cambioDe } : x)));
  const guardar = async () => {
    for (const n of lista) {
      if (!n.nombre.trim()) { toast.error('Cada nivel necesita un nombre.'); return; }
      for (const t of TIPOS) {
        const v = n.precios[t].replace(/[$,\s]/g, '');
        if (v && !(Number(v) >= 0)) { toast.error(`Revisa el precio de «${t}» en ${n.nombre}.`); return; }
      }
    }
    setGuardando(true);
    try {
      await saveTarifasModeracion({
        niveles: lista.map((n) => ({
          id: n.id ?? null, nombre: n.nombre.trim(),
          precios: Object.fromEntries(TIPOS.map((t) => { const v = n.precios[t].replace(/[$,\s]/g, ''); return [t, v ? Number(v) : null]; })),
        })),
      });
      toast.success('Tarifas guardadas');
      onGuardado();
    } catch (e) {
      toast.error((e as Error).message || 'No se pudo guardar.');
    } finally {
      setGuardando(false);
    }
  };
  const quitar = (i: number) => {
    const n = lista[i];
    if (n.personas > 0 && !window.confirm(`${n.personas === 1 ? 'Una persona tiene' : `${n.personas} personas tienen`} el nivel «${n.nombre}». Si lo borras se quedan sin nivel. ¿Borrarlo?`)) return;
    setLista((l) => l.filter((_, j) => j !== i));
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">Cuánto vale cada moderación según el nivel de quien modera. Lo ya validado conserva su precio.</p>
      {lista.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">Todavía no hay niveles. Agrega el primero.</div>
      ) : (
        <div className="rounded-2xl border border-border bg-card overflow-x-auto">
          <table className="w-full text-sm border-collapse min-w-[720px]">
            <thead>
              <tr className="border-b border-border bg-muted/40">
                <th className="text-left font-semibold px-3 py-2 w-40">Nivel</th>
                {TIPOS.map((t) => <th key={t} className="text-left font-semibold px-2 py-2 text-xs leading-tight">{t}</th>)}
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {lista.map((n, i) => (
                <tr key={n.id ?? `nuevo-${i}`} className="border-b border-border last:border-0">
                  <td className="px-3 py-2 align-top">
                    <Input value={n.nombre} onChange={(e) => poner(i, { nombre: e.target.value })} aria-label="Nombre del nivel" className="h-9 font-semibold" />
                    <p className="text-[11px] text-muted-foreground mt-1">{n.personas === 0 ? 'Nadie todavía' : n.personas === 1 ? '1 persona' : `${n.personas} personas`}</p>
                  </td>
                  {TIPOS.map((t) => (
                    <td key={t} className="px-2 py-2 align-top">
                      <div className="relative">
                        <span className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground text-xs">$</span>
                        <Input inputMode="decimal" value={n.precios[t]} onChange={(e) => poner(i, { precios: { ...n.precios, [t]: e.target.value } })}
                          aria-label={`${t}, ${n.nombre}`} className="h-9 pl-5 tabular-nums" placeholder="Sin precio" />
                      </div>
                    </td>
                  ))}
                  <td className="px-1 py-2 align-top">
                    <button onClick={() => quitar(i)} className="p-2 text-muted-foreground hover:text-[#D32222]" aria-label={`Borrar el nivel ${n.nombre}`}><Trash2 className="w-4 h-4" /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" className="gap-1.5" disabled={lista.length >= 12}
          onClick={() => setLista((l) => [...l, { nombre: `Nivel ${l.length + 1}`, personas: 0, precios: Object.fromEntries(TIPOS.map((t) => [t, ''])) }])}>
          <Plus className="w-4 h-4" /> Agregar nivel
        </Button>
        {cambio && (
          <>
            <Button variant="ghost" onClick={() => setLista(niveles.map(aBorrador))}>Deshacer cambios</Button>
            <Button onClick={guardar} disabled={guardando} className="gap-2 bg-[#0F3D4D] hover:bg-[#0F3D4D]/90 text-white">
              {guardando && <Loader2 className="w-4 h-4 animate-spin" />} Guardar tarifas
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
