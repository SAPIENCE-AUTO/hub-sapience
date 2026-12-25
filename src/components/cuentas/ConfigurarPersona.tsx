// Configurar a una persona en «Pagos del equipo» (dic 2026): su nivel (de ahí sale el precio de cada moderación), su fijo a cuenta al mes y
// desde cuándo, si recibe management y lo que traía antes de enero de 2027. Solo Ricardo, Luis o Sergio. Ver docs/mis-pagos.md.
import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { savePersonaCuenta } from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { fijoDelMes, nombreDelMes } from '@/lib/cuentas/reglas';
import { dinero } from './EstadoDeCuenta';
import type { Fijo, Nivel, PersonaCuenta } from './tipos';

const numero = (s: string) => Number(s.replace(/[$,\s]/g, ''));

export function ConfigurarPersona({ persona, fijos, niveles, hoy, inicio, compacta, onCerrar, onGuardada }: {
  persona: Pick<PersonaCuenta, 'id' | 'nombre'> & Partial<PersonaCuenta>;
  fijos: Fijo[];
  niveles: Nivel[];
  hoy: string;
  inicio: string;
  compacta: boolean;
  onCerrar: () => void;
  onGuardada: () => void;
}) {
  const mesInicial = (hoy < inicio ? inicio : hoy).slice(0, 7);
  const [nivelId, setNivelId] = useState<string>(persona.nivelId ?? '');
  const [desde, setDesde] = useState(mesInicial);
  const [fijo, setFijo] = useState(String(fijoDelMes(fijos, mesInicial) || ''));
  const [management, setManagement] = useState(persona.recibeManagement ?? false);
  const saldo0 = persona.saldoInicial ?? 0;
  const [lado, setLado] = useState<'favor' | 'adelantado'>(saldo0 < 0 ? 'adelantado' : 'favor');
  const [saldo, setSaldo] = useState(saldo0 ? String(Math.abs(saldo0)) : '');
  const [guardando, setGuardando] = useState(false);

  // Al cambiar el mes, el fijo que se ve es el que vale ese mes.
  useEffect(() => { setFijo(String(fijoDelMes(fijos, desde) || '')); }, [desde, fijos]);

  const guardar = async () => {
    const f = fijo.trim() ? numero(fijo) : 0;
    const s = saldo.trim() ? numero(saldo) : 0;
    if (!Number.isFinite(f) || f < 0) { toast.error('Revisa el fijo al mes.'); return; }
    if (!Number.isFinite(s) || s < 0) { toast.error('Revisa el saldo de antes de enero.'); return; }
    setGuardando(true);
    try {
      await savePersonaCuenta({
        userId: persona.id, nivelId: nivelId || null, recibeManagement: management,
        saldoInicial: lado === 'adelantado' ? -s : s, fijoMensual: f, fijoDesde: `${desde}-01`,
      });
      toast.success('Guardado');
      onGuardada();
      onCerrar();
    } catch (e) {
      toast.error((e as Error).message || 'No se pudo guardar.');
    } finally {
      setGuardando(false);
    }
  };

  const etiqueta = 'text-[11px] font-bold uppercase tracking-wider text-muted-foreground';
  const historial = [...fijos].sort((a, b) => b.desde.localeCompare(a.desde));
  return (
    <Sheet open onOpenChange={(o) => { if (!o) onCerrar(); }}>
      <SheetContent side={compacta ? 'bottom' : 'right'} className={`flex flex-col gap-0 p-0 ${compacta ? 'max-h-[92vh] rounded-t-2xl' : 'w-[440px] sm:max-w-[440px]'}`}>
        <SheetHeader className="px-4 pt-4 pb-3 border-b border-border text-left">
          <SheetTitle className="text-lg">{persona.nombre}</SheetTitle>
          <p className="text-sm text-muted-foreground">Cómo se le cuenta y cuánto se le paga a cuenta.</p>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-6">
          <div className="space-y-2">
            <p className={etiqueta}>Nivel</p>
            <div className="flex flex-wrap gap-2">
              {[{ id: '', nombre: 'Sin nivel' }, ...niveles].map((n) => (
                <button key={n.id || 'ninguno'} onClick={() => setNivelId(n.id)} aria-pressed={nivelId === n.id}
                  className={`rounded-full px-3.5 py-1.5 text-sm font-medium border ${nivelId === n.id ? 'bg-[#0F3D4D] text-white border-[#0F3D4D]' : 'bg-card border-border hover:bg-muted/40'}`}>
                  {n.nombre}
                </button>
              ))}
            </div>
            {niveles.length === 0 && <p className="text-[11px] text-muted-foreground">Todavía no hay niveles. Créalos en la pestaña «Tarifas».</p>}
          </div>

          <div className="space-y-2">
            <p className={etiqueta}>Fijo a cuenta, al mes</p>
            <div className="grid grid-cols-2 gap-2">
              <Input inputMode="decimal" value={fijo} onChange={(e) => setFijo(e.target.value)} placeholder="$0" aria-label="Fijo al mes" className={compacta ? 'h-11 text-base rounded-xl' : ''} />
              <Input type="month" value={desde} min={inicio.slice(0, 7)} onChange={(e) => e.target.value && setDesde(e.target.value)} aria-label="Desde qué mes" className={compacta ? 'h-11 text-base rounded-xl' : ''} />
            </div>
            <p className="text-[11px] text-muted-foreground">Cubre moderaciones y management. Vale desde {nombreDelMes(desde)}; los meses de antes no cambian. Pon 0 para dejar de pagarlo.</p>
            {historial.length > 0 && (
              <ul className="text-xs text-muted-foreground space-y-0.5">
                {historial.map((f) => <li key={f.desde}>Desde {nombreDelMes(f.desde.slice(0, 7))}: <b className="text-foreground tabular-nums">{dinero(f.monto)}</b></li>)}
              </ul>
            )}
          </div>

          <label className="flex items-start justify-between gap-4 cursor-pointer">
            <span>
              <span className={`block ${etiqueta}`}>Recibe management</span>
              <span className="block text-[11px] text-muted-foreground mt-1">Si no, su parte de un reparto no le cuenta aquí.</span>
            </span>
            <Switch checked={management} onCheckedChange={setManagement} aria-label="Recibe management" />
          </label>

          <div className="space-y-2">
            <p className={etiqueta}>Lo que traía al 31 de diciembre de 2026</p>
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
              {(['favor', 'adelantado'] as const).map((l) => (
                <button key={l} onClick={() => setLado(l)} aria-pressed={lado === l}
                  className={`rounded-lg py-1.5 text-sm font-medium ${lado === l ? 'bg-card shadow-sm' : 'text-muted-foreground'}`}>
                  {l === 'favor' ? 'Se le debía' : 'Llevaba adelantado'}
                </button>
              ))}
            </div>
            <Input inputMode="decimal" value={saldo} onChange={(e) => setSaldo(e.target.value)} placeholder="$0" aria-label="Saldo de antes de enero" className={compacta ? 'h-11 text-base rounded-xl' : ''} />
            <p className="text-[11px] text-muted-foreground">Arranca su cuenta con esto. Déjalo vacío si empieza en ceros.</p>
          </div>
        </div>
        <div className="border-t border-border px-4 py-3 flex gap-2 bg-card">
          <Button variant="outline" onClick={onCerrar} className="h-11">Cancelar</Button>
          <Button onClick={guardar} disabled={guardando} className="flex-1 h-11 text-base gap-2 bg-[#0F3D4D] hover:bg-[#0F3D4D]/90 text-white">
            {guardando && <Loader2 className="w-4 h-4 animate-spin" />} Guardar
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
