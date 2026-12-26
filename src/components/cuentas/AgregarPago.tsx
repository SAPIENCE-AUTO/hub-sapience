// Meter o corregir un pago directo en la cuenta de alguien (dic 2026): Producción, Bono, Extra u Otro, con monto, fecha, proyecto opcional y
// nota. Solo Ricardo, Luis o Sergio; nadie se mete un pago a sí mismo. Cuenta en cuanto se guarda. Ver docs/mis-pagos.md.
import { useEffect, useMemo, useState } from 'react';
import { Loader2, Search, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { deletePagoCuenta, savePagoCuenta } from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { TIPOS_PAGO, errorDePago, type PagoCuenta } from '@/lib/cuentas/reglas';
import { EXITO, IconoPago, TEAL, dinero } from './EstadoDeCuenta';
import { Inicial } from './RegistrarModeracion';
import type { ProyectoParaRegistrar } from './tipos';

const sinAcentos = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const AYUDA: Record<string, string> = {
  Producción: 'Por producir sesiones, eventos o material',
  Bono: 'Por resultado o desempeño',
  Extra: 'Horas, fin de semana, un viaje',
  Otro: 'Explícalo en la nota',
};

export function AgregarPago({ abierta, onCerrar, onGuardado, compacta, hoy, inicio, personas, proyectos, yoId, paraQuien, editando }: {
  abierta: boolean;
  onCerrar: () => void;
  onGuardado: () => void;
  compacta: boolean;
  hoy: string;
  inicio: string;
  personas: { id: string; nombre: string }[];
  proyectos: ProyectoParaRegistrar[];
  yoId: string;
  /** Si se abre desde la cuenta de alguien, ya va elegido. */
  paraQuien?: string | null;
  editando?: PagoCuenta | null;
}) {
  const [userId, setUserId] = useState<string | null>(null);
  const [buscarPersona, setBuscarPersona] = useState('');
  const [tipo, setTipo] = useState<string>('Producción');
  const [monto, setMonto] = useState('');
  const [fecha, setFecha] = useState(hoy);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [buscarProyecto, setBuscarProyecto] = useState('');
  const [nota, setNota] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [borrando, setBorrando] = useState(false);

  useEffect(() => {
    if (!abierta) return;
    setUserId(editando?.userId ?? paraQuien ?? null);
    setTipo(editando?.tipo ?? 'Producción');
    setMonto(editando ? String(editando.monto) : '');
    setFecha(editando?.fecha ?? (hoy < inicio ? inicio : hoy));
    setProjectId(editando?.projectId ?? null);
    setNota(editando?.nota ?? '');
    setBuscarPersona('');
    setBuscarProyecto('');
  }, [abierta, editando, paraQuien, hoy, inicio]);

  const persona = personas.find((p) => p.id === userId) ?? null;
  const proyecto = proyectos.find((p) => p.id === projectId) ?? null;
  const elegibles = useMemo(() => personas.filter((p) => p.id !== yoId), [personas, yoId]);
  const personasEncontradas = useMemo(() => {
    const q = sinAcentos(buscarPersona.trim());
    return q ? elegibles.filter((p) => sinAcentos(p.nombre).includes(q)).slice(0, 8) : [];
  }, [buscarPersona, elegibles]);
  const proyectosEncontrados = useMemo(() => {
    const q = sinAcentos(buscarProyecto.trim());
    return q ? proyectos.filter((p) => sinAcentos(`${p.codigo} ${p.nombre ?? ''}`).includes(q)).slice(0, 6) : [];
  }, [buscarProyecto, proyectos]);

  const m = Number(monto.replace(/[$,\s]/g, ''));
  const entrada = { userId: userId ?? '', tipo, fecha, monto: m, projectId, nota };
  const error = errorDePago(entrada, hoy) ?? (userId === yoId ? 'Nadie se registra un pago a sí mismo.' : null);
  const antesDeArrancar = hoy < inicio;

  const guardar = async () => {
    if (error) { toast.error(error); return; }
    setGuardando(true);
    try {
      await savePagoCuenta({ ...entrada, id: editando?.id ?? null, nota: nota.trim() || null });
      toast.success(editando ? 'Pago corregido' : `${tipo} registrado: ya cuenta para ${(persona?.nombre ?? '').split(' ')[0]}`);
      onGuardado();
      onCerrar();
    } catch (e) {
      toast.error((e as Error).message || 'No se pudo guardar. Intenta otra vez.');
    } finally {
      setGuardando(false);
    }
  };
  const borrar = async () => {
    if (!editando) return;
    if (!window.confirm('¿Borrar este pago? Deja de contar en su cuenta y no se puede deshacer.')) return;
    setBorrando(true);
    try {
      await deletePagoCuenta({ id: editando.id });
      toast.success('Pago borrado');
      onGuardado();
      onCerrar();
    } catch (e) {
      toast.error((e as Error).message || 'No se pudo borrar.');
    } finally {
      setBorrando(false);
    }
  };

  const etiqueta = 'text-[11px] font-bold uppercase tracking-wider text-muted-foreground';
  const campo = compacta ? 'h-11 text-base rounded-xl' : '';
  return (
    <Sheet open={abierta} onOpenChange={(o) => { if (!o) onCerrar(); }}>
      <SheetContent side={compacta ? 'bottom' : 'right'} className={`flex flex-col gap-0 p-0 ${compacta ? 'max-h-[92vh] rounded-t-2xl' : 'w-[460px] sm:max-w-[460px]'}`}>
        <SheetHeader className="px-4 pt-4 pb-3 border-b border-border text-left">
          <SheetTitle className="text-lg">{editando ? 'Corregir pago' : 'Agregar pago'}</SheetTitle>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
          {antesDeArrancar && (
            <p className="rounded-xl bg-[#F4C025]/15 border border-[#F4C025]/50 px-3 py-2 text-sm">Esto arranca el 1 de enero de 2027. Lo de antes va en el saldo inicial de cada quien.</p>
          )}
          <div className="space-y-2">
            <p className={etiqueta}>¿Para quién?</p>
            {persona ? (
              <div className="flex items-center gap-3 rounded-xl border border-border px-3 py-2.5">
                <Inicial nombre={persona.nombre} />
                <span className="flex-1 min-w-0 font-semibold truncate">{persona.nombre}</span>
                {!editando && !paraQuien && <button onClick={() => setUserId(null)} className="text-sm font-medium text-[#0F3D4D] dark:text-sky-300 px-2 py-1">Cambiar</button>}
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input value={buscarPersona} onChange={(e) => setBuscarPersona(e.target.value)} placeholder="Busca por nombre" className={`pl-9 ${campo}`} aria-label="Buscar persona" autoFocus={!compacta} />
                </div>
                {personasEncontradas.length > 0 && (
                  <div className="rounded-xl border border-border divide-y divide-border overflow-hidden">
                    {personasEncontradas.map((x) => (
                      <button key={x.id} onClick={() => setUserId(x.id)} className="w-full flex items-center gap-3 text-left px-3 py-2.5 hover:bg-muted/40 active:bg-muted/60">
                        <Inicial nombre={x.nombre} chica /><span className="text-sm font-semibold truncate">{x.nombre}</span>
                      </button>
                    ))}
                  </div>
                )}
                {buscarPersona.trim() && personasEncontradas.length === 0 && <p className="text-sm text-muted-foreground">No encontramos a nadie con ese nombre.</p>}
              </>
            )}
          </div>

          <div className="space-y-2">
            <p className={etiqueta}>¿Qué tipo de pago?</p>
            <div className="grid grid-cols-2 gap-2">
              {TIPOS_PAGO.map((t) => {
                const elegido = tipo === t;
                return (
                  <button key={t} onClick={() => setTipo(t)} aria-pressed={elegido}
                    className={`rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      elegido ? 'border-[#0F3D4D] bg-[#0F3D4D] text-white' : 'border-border bg-card hover:bg-muted/40'}`}>
                    <span className="flex items-center gap-1.5 text-sm font-semibold leading-tight">
                      <span style={{ color: elegido ? '#F4C025' : EXITO }}><IconoPago tipo={t} className="w-4 h-4" /></span>{t}
                    </span>
                    <span className={`block text-[11px] mt-0.5 ${elegido ? 'text-white/75' : 'text-muted-foreground'}`}>{AYUDA[t]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <label htmlFor="pago-monto" className={etiqueta}>Monto</label>
              <Input id="pago-monto" inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="$0" className={`font-bold tabular-nums ${campo}`} />
            </div>
            <div className="space-y-2">
              <label htmlFor="pago-fecha" className={etiqueta}>Fecha</label>
              <Input id="pago-fecha" type="date" value={fecha} min={inicio} max={hoy < inicio ? inicio : hoy} onChange={(e) => setFecha(e.target.value)} className={campo} />
            </div>
          </div>

          <div className="space-y-2">
            <p className={etiqueta}>Proyecto (opcional)</p>
            {proyecto ? (
              <div className="flex items-center gap-2 rounded-xl border border-border px-3 py-2.5">
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold">{proyecto.codigo}</span>
                  {proyecto.nombre && <span className="block text-xs text-muted-foreground truncate">{proyecto.nombre}</span>}
                </span>
                <button onClick={() => setProjectId(null)} className="p-1.5 text-muted-foreground" aria-label="Quitar el proyecto"><X className="w-4 h-4" /></button>
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input value={buscarProyecto} onChange={(e) => setBuscarProyecto(e.target.value)} placeholder="Busca por código o nombre" className={`pl-9 ${campo}`} aria-label="Buscar proyecto" />
                </div>
                {proyectosEncontrados.length > 0 && (
                  <div className="rounded-xl border border-border divide-y divide-border overflow-hidden">
                    {proyectosEncontrados.map((x) => (
                      <button key={x.id} onClick={() => setProjectId(x.id)} className="w-full text-left px-3 py-2.5 hover:bg-muted/40">
                        <span className="block text-sm font-semibold">{x.codigo}</span>
                        {x.nombre && <span className="block text-xs text-muted-foreground truncate">{x.nombre}</span>}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="space-y-2">
            <label htmlFor="pago-nota" className={etiqueta}>Nota {tipo === 'Otro' ? '(de qué es)' : '(opcional)'}</label>
            <Textarea id="pago-nota" value={nota} onChange={(e) => setNota(e.target.value)} rows={2} maxLength={500} placeholder="La ve la persona en su cuenta" />
          </div>
        </div>

        <div className="border-t border-border px-4 py-3 space-y-2.5 bg-card">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-sm text-muted-foreground min-w-0 truncate">{tipo}{persona ? ` para ${persona.nombre.split(' ')[0]}` : ''}</span>
            <span className="text-xl font-bold tabular-nums shrink-0" style={{ color: TEAL }}>{Number.isFinite(m) && m > 0 ? dinero(m) : '$0'}</span>
          </div>
          {persona && <p className="text-[11px] text-muted-foreground">Cuenta en cuanto lo guardas y le llega un aviso.</p>}
          <div className="flex gap-2">
            {editando && (
              <Button variant="outline" onClick={borrar} disabled={borrando || guardando} className="gap-1.5 text-[#D32222] border-[#D32222]/40">
                {borrando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />} Borrar
              </Button>
            )}
            <Button onClick={guardar} disabled={guardando || borrando || antesDeArrancar} className="flex-1 h-11 text-base gap-2 bg-[#0F3D4D] hover:bg-[#0F3D4D]/90 text-white">
              {guardando && <Loader2 className="w-4 h-4 animate-spin" />}
              {editando ? 'Guardar cambios' : 'Agregar pago'}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
