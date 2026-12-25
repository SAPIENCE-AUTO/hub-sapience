// Validar o regresar moderaciones (dic 2026): el líder del proyecto ve las de su proyecto; Ricardo, Luis y Sergio, todas (las suyas salen sin
// poder validarlas: nadie valida lo suyo). Se eligen varias y se validan juntas; regresar pide el motivo. Ver docs/mis-pagos.md.
import { useMemo, useState } from 'react';
import { CheckCheck, Loader2, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { validateModeraciones } from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import { cuantasDe } from '@/lib/cuentas/reglas';
import { dinero, fechaLarga, TEAL } from './EstadoDeCuenta';
import type { PorValidar } from './tipos';

export function ValidarModeraciones({ lista, onHecho, vacio, soloMirar }: { lista: PorValidar[]; onHecho: () => void; vacio?: string; soloMirar?: boolean }) {
  const [elegidas, setElegidas] = useState<Set<string>>(new Set());
  const [regresando, setRegresando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [trabajando, setTrabajando] = useState<null | 'validar' | 'rechazar'>(null);
  const posibles = useMemo(() => (soloMirar ? [] : lista.filter((m) => m.puedo)), [lista, soloMirar]);
  const elegidasVivas = posibles.filter((m) => elegidas.has(m.id));
  const total = elegidasVivas.reduce((s, m) => s + (m.monto ?? 0), 0);

  const alternar = (id: string) => setElegidas((x) => { const y = new Set(x); if (y.has(id)) y.delete(id); else y.add(id); return y; });
  const todas = elegidasVivas.length === posibles.length && posibles.length > 0;

  const hacer = async (accion: 'validar' | 'rechazar') => {
    if (elegidasVivas.length === 0) return;
    if (accion === 'rechazar' && !motivo.trim()) { toast.error('Escribe por qué la regresas.'); return; }
    setTrabajando(accion);
    try {
      const r = await validateModeraciones({ ids: elegidasVivas.map((m) => m.id), accion, motivo: accion === 'rechazar' ? motivo.trim() : null });
      if (r.hechas > 0) toast.success(accion === 'validar' ? `${r.hechas === 1 ? 'Validada' : `${r.hechas} validadas`}` : `${r.hechas === 1 ? 'Regresada' : `${r.hechas} regresadas`} con tu comentario`);
      for (const s of r.saltadas.slice(0, 3)) toast.warning(s.motivo);
      setElegidas(new Set());
      setRegresando(false);
      setMotivo('');
      onHecho();
    } catch (e) {
      toast.error((e as Error).message || 'No se pudo. Intenta otra vez.');
    } finally {
      setTrabajando(null);
    }
  };

  if (lista.length === 0) return <p className="text-sm text-muted-foreground py-8 text-center">{vacio ?? 'No hay moderaciones por validar.'}</p>;
  return (
    <div className="space-y-3">
      {posibles.length > 1 && (
        <label className="flex items-center gap-2 text-sm font-medium px-1">
          <Checkbox checked={todas} onCheckedChange={(v) => setElegidas(v ? new Set(posibles.map((m) => m.id)) : new Set())} aria-label="Elegir todas" />
          Elegir todas ({posibles.length})
        </label>
      )}
      <div className="rounded-2xl border border-border bg-card divide-y divide-border overflow-hidden">
        {lista.map((m) => (
          <label key={m.id} className={`flex items-start gap-3 px-3.5 py-3 ${soloMirar ? '' : m.puedo ? 'cursor-pointer hover:bg-muted/30' : 'opacity-70'}`}>
            {!soloMirar && <Checkbox className="mt-1" checked={elegidas.has(m.id)} disabled={!m.puedo} onCheckedChange={() => alternar(m.id)} aria-label={`Elegir la de ${m.persona ?? 'esta persona'}`} />}
            <span className="flex-1 min-w-0">
              <span className="block text-[15px] font-semibold leading-tight">{m.persona ?? 'Alguien'}</span>
              <span className="block text-sm mt-0.5">{cuantasDe(m.tipo, m.cantidad)} de <b>{m.codigo}</b>{m.proyecto ? <span className="text-muted-foreground"> {m.proyecto}</span> : null}</span>
              <span className="block text-xs text-muted-foreground mt-0.5">{fechaLarga(m.fecha)}</span>
              {m.nota && <span className="block text-xs mt-1 italic text-muted-foreground">«{m.nota}»</span>}
              {!m.puedo && !soloMirar && <span className="block text-[11px] text-muted-foreground mt-1">{m.liderId && m.liderId !== m.userId && m.lider ? `La valida ${m.lider}` : 'Es tuya: la valida otra persona'}</span>}
            </span>
            <span className="text-right shrink-0">
              <span className="block text-[15px] font-bold tabular-nums" style={{ color: m.monto == null ? undefined : TEAL }}>{m.monto == null ? 'Sin precio' : dinero(m.monto)}</span>
              {m.precioVigente != null && m.cantidad !== 1 && <span className="block text-[11px] text-muted-foreground tabular-nums">{dinero(m.precioVigente)} c/u</span>}
            </span>
          </label>
        ))}
      </div>
      {posibles.length > 0 && (
        <div className="sticky bottom-0 -mx-1 px-1 pt-2 pb-1 bg-gradient-to-t from-background via-background to-transparent space-y-2">
          {regresando && (
            <div className="rounded-xl border border-[#D32222]/40 bg-card p-3 space-y-2">
              <p className="text-sm font-semibold">¿Por qué la regresas?</p>
              <Textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} maxLength={300} placeholder="Por ejemplo: fueron 3 sesiones, no 4" autoFocus />
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" onClick={() => { setRegresando(false); setMotivo(''); }}>Cancelar</Button>
                <Button className="flex-1 gap-1.5 bg-[#D32222] hover:bg-[#D32222]/90 text-white" disabled={!!trabajando || !motivo.trim()} onClick={() => hacer('rechazar')}>
                  {trabajando === 'rechazar' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Undo2 className="w-4 h-4" />} Regresar {elegidasVivas.length > 1 ? elegidasVivas.length : ''}
                </Button>
              </div>
            </div>
          )}
          {!regresando && (
            <div className="flex gap-2">
              <Button variant="outline" className="gap-1.5 h-11" disabled={elegidasVivas.length === 0 || !!trabajando} onClick={() => setRegresando(true)}>
                <Undo2 className="w-4 h-4" /> Regresar
              </Button>
              <Button className="flex-1 h-11 gap-2 text-base bg-[#257E55] hover:bg-[#257E55]/90 text-white" disabled={elegidasVivas.length === 0 || !!trabajando} onClick={() => hacer('validar')}>
                {trabajando === 'validar' ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCheck className="w-4 h-4" />}
                {elegidasVivas.length === 0 ? 'Elige cuáles validar' : `Validar ${elegidasVivas.length}${total > 0 ? `, ${dinero(total)}` : ''}`}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
