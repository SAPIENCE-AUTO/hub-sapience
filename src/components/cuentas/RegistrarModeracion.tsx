// Registrar o corregir una moderación (dic 2026): proyecto, fecha, tipo, cuántas y, en «Otro», cuánto vale cada una. Muestra cuánto va a contar
// y quién la valida. En el celular sale desde abajo. Ver docs/mis-pagos.md.
import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Loader2, Minus, Plus, Search, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { deleteModeracion, saveModeracion } from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { TIPOS_MODERACION, TIPO_A_MANO, cuantasDe, errorDeModeracion, precioDe, redondear, type Tarifa } from '@/lib/cuentas/reglas';
import { dinero, TEAL } from './EstadoDeCuenta';
import type { ModeracionCuenta, ProyectoParaRegistrar, SesionesDelDia } from './tipos';

const sinAcentos = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function RegistrarModeracion({ abierta, onCerrar, onGuardada, compacta, hoy, inicio, proyectos, sesiones, tarifa, editando, yoId }: {
  abierta: boolean;
  onCerrar: () => void;
  onGuardada: () => void;
  compacta: boolean;
  hoy: string;
  inicio: string;
  proyectos: ProyectoParaRegistrar[];
  sesiones: SesionesDelDia[];
  tarifa: Tarifa;
  editando: ModeracionCuenta | null;
  yoId: string;
}) {
  const [projectId, setProjectId] = useState<string | null>(null);
  const [buscar, setBuscar] = useState('');
  const [fecha, setFecha] = useState(hoy);
  const [tipo, setTipo] = useState<string>('Sesión de grupo');
  const [cantidad, setCantidad] = useState('1');
  const [precio, setPrecio] = useState('');
  const [nota, setNota] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [borrando, setBorrando] = useState(false);

  useEffect(() => {
    if (!abierta) return;
    if (editando) {
      setProjectId(editando.projectId);
      setFecha(editando.fecha);
      setTipo(editando.tipo);
      setCantidad(String(editando.cantidad));
      setPrecio(editando.tipo === TIPO_A_MANO && editando.precio != null ? String(editando.precio) : '');
      setNota(editando.nota ?? '');
    } else {
      setProjectId(null);
      setFecha(hoy < inicio ? inicio : hoy);
      setTipo('Sesión de grupo');
      setCantidad('1');
      setPrecio('');
      setNota('');
    }
    setBuscar('');
  }, [abierta, editando, hoy, inicio]);

  const proyecto = proyectos.find((p) => p.id === projectId) ?? null;
  const encontrados = useMemo(() => {
    const q = sinAcentos(buscar.trim());
    const lista = q ? proyectos.filter((p) => sinAcentos(`${p.codigo} ${p.nombre ?? ''}`).includes(q)) : proyectos.filter((p) => p.estado === 'En curso');
    return lista.slice(0, 8);
  }, [buscar, proyectos]);

  const n = Number(cantidad.replace(',', '.'));
  const p = tipo === TIPO_A_MANO ? Number(precio.replace(/[$,\s]/g, '')) : null;
  const precioUnitario = tipo === TIPO_A_MANO ? (Number.isFinite(p) && p! > 0 ? p : null) : precioDe({ tipo, precio: null }, tarifa);
  const total = precioUnitario != null && Number.isFinite(n) && n > 0 ? redondear(precioUnitario * n) : null;
  const delCalendario = proyecto ? sesiones.find((s) => s.codigo === proyecto.codigo && s.fecha === fecha)?.cuantas ?? 0 : 0;
  const entrada = { projectId: projectId ?? '', fecha, tipo, cantidad: n, precio: tipo === TIPO_A_MANO ? (Number.isFinite(p) ? p : null) : null, nota };
  const error = errorDeModeracion(entrada, hoy);
  const antesDeArrancar = hoy < inicio;

  const guardar = async () => {
    if (error) { toast.error(error); return; }
    setGuardando(true);
    try {
      await saveModeracion({ ...entrada, id: editando?.id ?? null, nota: nota.trim() || null });
      toast.success(editando ? 'Corregida: va otra vez a validar' : 'Registrada: ya está por validar');
      onGuardada();
      onCerrar();
    } catch (e) {
      toast.error((e as Error).message || 'No se pudo guardar. Intenta otra vez.');
    } finally {
      setGuardando(false);
    }
  };
  const borrar = async () => {
    if (!editando) return;
    if (!window.confirm('¿Borrar esta moderación? No se puede deshacer.')) return;
    setBorrando(true);
    try {
      await deleteModeracion({ id: editando.id });
      toast.success('Borrada');
      onGuardada();
      onCerrar();
    } catch (e) {
      toast.error((e as Error).message || 'No se pudo borrar.');
    } finally {
      setBorrando(false);
    }
  };

  const etiqueta = 'text-[11px] font-bold uppercase tracking-wider text-muted-foreground';
  return (
    <Sheet open={abierta} onOpenChange={(o) => { if (!o) onCerrar(); }}>
      <SheetContent side={compacta ? 'bottom' : 'right'} className={`flex flex-col gap-0 p-0 ${compacta ? 'max-h-[92vh] rounded-t-2xl' : 'w-[460px] sm:max-w-[460px]'}`}>
        <SheetHeader className="px-4 pt-4 pb-3 border-b border-border text-left">
          <SheetTitle className="text-lg">{editando ? 'Corregir moderación' : 'Registrar moderación'}</SheetTitle>
          {editando?.estado === 'Rechazada' && editando.motivo && (
            <p className="text-sm text-[#D32222]">Te la regresaron: «{editando.motivo}»</p>
          )}
        </SheetHeader>
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
          {antesDeArrancar && (
            <p className="rounded-xl bg-[#F4C025]/15 border border-[#F4C025]/50 px-3 py-2 text-sm">
              Esto arranca el 1 de enero de 2027. Las moderaciones de antes se pagan como siempre.
            </p>
          )}
          <div className="space-y-2">
            <p className={etiqueta}>Proyecto</p>
            {proyecto ? (
              <div className="flex items-center gap-2 rounded-xl border border-border px-3 py-2.5">
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold">{proyecto.codigo}</span>
                  {proyecto.nombre && <span className="block text-xs text-muted-foreground truncate">{proyecto.nombre}</span>}
                </span>
                <button onClick={() => setProjectId(null)} className="text-sm font-medium text-[#0F3D4D] dark:text-sky-300 px-2 py-1">Cambiar</button>
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Busca por código o nombre" className={`pl-9 ${compacta ? 'h-11 text-base rounded-xl' : ''}`} aria-label="Buscar proyecto" />
                  {buscar && <button onClick={() => setBuscar('')} className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-muted-foreground" aria-label="Borrar la búsqueda"><X className="w-4 h-4" /></button>}
                </div>
                {!buscar && <p className="text-[11px] text-muted-foreground">Proyectos en curso. Escribe para buscar otro.</p>}
                <div className="rounded-xl border border-border divide-y divide-border overflow-hidden">
                  {encontrados.length === 0 ? <p className="px-3 py-3 text-sm text-muted-foreground">No encontramos ese proyecto.</p> : encontrados.map((x) => (
                    <button key={x.id} onClick={() => setProjectId(x.id)} className="w-full text-left px-3 py-2.5 hover:bg-muted/40 active:bg-muted/60">
                      <span className="block text-sm font-semibold">{x.codigo}</span>
                      {x.nombre && <span className="block text-xs text-muted-foreground truncate">{x.nombre}</span>}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="space-y-2">
            <label htmlFor="mod-fecha" className={etiqueta}>¿Cuándo?</label>
            <Input id="mod-fecha" type="date" value={fecha} min={inicio} max={hoy < inicio ? inicio : hoy} onChange={(e) => setFecha(e.target.value)} className={compacta ? 'h-11 text-base rounded-xl' : ''} />
          </div>

          <div className="space-y-2">
            <p className={etiqueta}>¿Qué moderaste?</p>
            <div className="grid grid-cols-2 gap-2">
              {TIPOS_MODERACION.map((t) => {
                const elegido = tipo === t.tipo;
                const precioT = t.tipo === TIPO_A_MANO ? null : tarifa[t.tipo];
                return (
                  <button key={t.tipo} onClick={() => setTipo(t.tipo)} aria-pressed={elegido}
                    className={`rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      elegido ? 'border-[#0F3D4D] bg-[#0F3D4D] text-white' : 'border-border bg-card hover:bg-muted/40'}`}>
                    <span className="block text-sm font-semibold leading-tight">{t.tipo}</span>
                    <span className={`block text-[11px] mt-0.5 ${elegido ? 'text-white/75' : 'text-muted-foreground'}`}>
                      {t.tipo === TIPO_A_MANO ? 'Tú pones el precio' : precioT != null ? `${dinero(precioT)} cada una` : 'Sin precio aún'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <label htmlFor="mod-cantidad" className={etiqueta}>¿Cuántas?</label>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="icon" className="h-11 w-11 rounded-xl" aria-label="Una menos"
                onClick={() => setCantidad(String(Math.max(1, (Number.isFinite(n) ? n : 1) - 1)))}><Minus className="w-4 h-4" /></Button>
              <Input id="mod-cantidad" inputMode="decimal" value={cantidad} onChange={(e) => setCantidad(e.target.value)} className="h-11 w-20 text-center text-lg font-bold rounded-xl tabular-nums" />
              <Button type="button" variant="outline" size="icon" className="h-11 w-11 rounded-xl" aria-label="Una más"
                onClick={() => setCantidad(String((Number.isFinite(n) ? n : 0) + 1))}><Plus className="w-4 h-4" /></Button>
            </div>
            {delCalendario > 0 && String(delCalendario) !== cantidad && (
              <button onClick={() => setCantidad(String(delCalendario))}
                className="flex items-center gap-2 w-full rounded-xl bg-[#1795D3]/10 border border-[#1795D3]/30 px-3 py-2 text-left text-sm">
                <CalendarDays className="w-4 h-4 text-[#1795D3] shrink-0" />
                <span className="flex-1">El calendario tiene {delCalendario} {delCalendario === 1 ? 'sesión' : 'sesiones'} de {proyecto!.codigo} ese día.</span>
                <span className="font-semibold text-[#1795D3]">Usar {delCalendario}</span>
              </button>
            )}
          </div>

          {tipo === TIPO_A_MANO && (
            <div className="space-y-2">
              <label htmlFor="mod-precio" className={etiqueta}>¿Cuánto vale cada una?</label>
              <Input id="mod-precio" inputMode="decimal" value={precio} onChange={(e) => setPrecio(e.target.value)} placeholder="$0" className={compacta ? 'h-11 text-base rounded-xl' : ''} />
            </div>
          )}

          <div className="space-y-2">
            <label htmlFor="mod-nota" className={etiqueta}>Nota {tipo === TIPO_A_MANO ? '(qué moderaste)' : '(opcional)'}</label>
            <Textarea id="mod-nota" value={nota} onChange={(e) => setNota(e.target.value)} rows={2} maxLength={500} placeholder={tipo === TIPO_A_MANO ? 'Por ejemplo: taller creativo con mamás' : 'Algo que deba saber quien la valida'} />
          </div>
        </div>

        <div className="border-t border-border px-4 py-3 space-y-2.5 bg-card">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-sm text-muted-foreground">
              {Number.isFinite(n) && n > 0 ? cuantasDe(tipo, n) : 'Cuántas'}{precioUnitario != null ? ` × ${dinero(precioUnitario)}` : ''}
            </span>
            <span className="text-xl font-bold tabular-nums" style={{ color: TEAL }}>{total != null ? dinero(total) : 'Sin precio aún'}</span>
          </div>
          {total == null && tipo !== TIPO_A_MANO && (
            <p className="text-[11px] text-muted-foreground">Tu nivel todavía no tiene precio para esto. La puedes registrar igual; cuenta cuando Ricardo, Luis o Sergio pongan el precio.</p>
          )}
          {proyecto && (
            <p className="text-[11px] text-muted-foreground">
              {proyecto.liderId && proyecto.lider && proyecto.liderId !== yoId
                ? `La valida ${proyecto.lider}, líder de ${proyecto.codigo}.`
                : proyecto.liderId === yoId ? `Eres líder de ${proyecto.codigo}: la validan Ricardo, Luis o Sergio.` : `${proyecto.codigo} no tiene líder: la validan Ricardo, Luis o Sergio.`}
            </p>
          )}
          <div className="flex gap-2">
            {editando && (
              <Button variant="outline" onClick={borrar} disabled={borrando || guardando} className="gap-1.5 text-[#D32222] border-[#D32222]/40">
                {borrando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />} Borrar
              </Button>
            )}
            <Button onClick={guardar} disabled={guardando || borrando || antesDeArrancar} className="flex-1 h-11 text-base gap-2 bg-[#0F3D4D] hover:bg-[#0F3D4D]/90 text-white">
              {guardando && <Loader2 className="w-4 h-4 animate-spin" />}
              {editando ? 'Guardar y mandar a validar' : 'Registrar'}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
