// Mandar a aprobación (dic 2026): quien lidera un proyecto manda, a nombre de alguien de su equipo, una moderación que no vive en el
// calendario (con el precio de su nivel ya puesto) o un pago de Producción, Extra, Bono u Otro (sin monto). Cuenta cuando Ricardo, Luis o Sergio
// lo aprueban y ponen el monto; mientras espera se puede corregir o quitar. Ricardo, Luis o Sergio registran aquí moderaciones directo: cuentan
// en ese momento. En el celular sale desde abajo. Ver docs/mis-pagos.md.
import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Loader2, Mic, Minus, Plus, Search, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { deleteModeracion, deletePedidoPago, saveModeracion, savePedidoPago } from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { TIPOS_MODERACION, TIPOS_PAGO, TIPO_A_MANO, cuantasDe, errorDeModeracion, errorDePedido, precioDe, puedeRegistrar, redondear } from '@/lib/cuentas/reglas';
import { IconoPago, dinero, TEAL } from './EstadoDeCuenta';
import type { DeMisProyectos, Pedido, ProyectoParaRegistrar, QuienModera, SesionesDelDia } from './tipos';

const MODERACION = 'Moderación';
/** Qué se manda: una moderación o un pago (Producción, Extra, Bono, Otro). */
const QUE_SE_MANDA = [MODERACION, ...TIPOS_PAGO] as const;

const sinAcentos = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const primerNombre = (s: string) => s.split(' ')[0] || s;

export function RegistrarModeracion({ abierta, onCerrar, onGuardada, compacta, hoy, inicio, proyectos, equipo, recientes, sesiones, editando, yoId, esAdmin }: {
  abierta: boolean;
  onCerrar: () => void;
  onGuardada: () => void;
  compacta: boolean;
  hoy: string;
  inicio: string;
  proyectos: ProyectoParaRegistrar[];
  equipo: QuienModera[];
  recientes: DeMisProyectos[];
  sesiones: SesionesDelDia[];
  editando: { moderacion: DeMisProyectos } | { pedido: Pedido } | null;
  yoId: string;
  esAdmin: boolean;
}) {
  const modEditada = editando && 'moderacion' in editando ? editando.moderacion : null;
  const pedidoEditado = editando && 'pedido' in editando ? editando.pedido : null;
  const [que, setQue] = useState<string>(MODERACION);
  // Ricardo, Luis o Sergio eligen si lo registran directo o también lo mandan a aprobación.
  const [mandar, setMandar] = useState(false);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [buscar, setBuscar] = useState('');
  const [userId, setUserId] = useState<string | null>(null);
  const [buscarPersona, setBuscarPersona] = useState('');
  const [fecha, setFecha] = useState(hoy);
  const [tipo, setTipo] = useState<string>('Sesión de grupo');
  const [cantidad, setCantidad] = useState('1');
  const [precio, setPrecio] = useState('');
  const [nota, setNota] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [borrando, setBorrando] = useState(false);

  useEffect(() => {
    if (!abierta) return;
    setMandar(false);
    if (modEditada) {
      setQue(MODERACION);
      setProjectId(modEditada.projectId);
      setUserId(modEditada.userId);
      setFecha(modEditada.fecha);
      setTipo(modEditada.tipo);
      setCantidad(String(modEditada.cantidad));
      setPrecio(modEditada.tipo === TIPO_A_MANO && modEditada.precio != null ? String(modEditada.precio) : '');
      setNota(modEditada.nota ?? '');
    } else if (pedidoEditado) {
      setQue(pedidoEditado.tipo);
      setProjectId(pedidoEditado.projectId);
      setUserId(pedidoEditado.userId);
      setFecha(pedidoEditado.fecha);
      setNota(pedidoEditado.nota ?? '');
    } else {
      setQue(MODERACION);
      // Con un solo proyecto, ya va elegido.
      setProjectId(proyectos.length === 1 ? proyectos[0].id : null);
      setUserId(null);
      setFecha(hoy < inicio ? inicio : hoy);
      setTipo('Sesión de grupo');
      setCantidad('1');
      setPrecio('');
      setNota('');
    }
    setBuscar('');
    setBuscarPersona('');
  }, [abierta, modEditada, pedidoEditado, hoy, inicio, proyectos]);

  const proyecto = proyectos.find((p) => p.id === projectId) ?? null;
  const persona = equipo.find((p) => p.id === userId) ?? null;
  const tarifa = persona?.tarifa ?? {};
  const encontrados = useMemo(() => {
    const q = sinAcentos(buscar.trim());
    const lista = q ? proyectos.filter((p) => sinAcentos(`${p.codigo} ${p.nombre ?? ''}`).includes(q)) : proyectos.filter((p) => p.estado === 'En curso');
    return (lista.length ? lista : q ? [] : proyectos).slice(0, 8);
  }, [buscar, proyectos]);
  // Quién puede ser: todos menos quien registra y, si no es Ricardo, Luis o Sergio, menos el líder del proyecto (las suyas las registran ellos).
  const elegibles = useMemo(
    () => equipo.filter((p) => puedeRegistrar({ id: yoId, esAdmin }, { userId: p.id, liderId: proyecto?.liderId ?? null })),
    [equipo, yoId, esAdmin, proyecto],
  );
  // Sugeridas: quienes ya moderaron en este proyecto (lo más reciente primero).
  const sugeridas = useMemo(() => {
    if (!proyecto) return [];
    const ids: string[] = [];
    for (const m of recientes) if (m.projectId === proyecto.id && !ids.includes(m.userId)) ids.push(m.userId);
    return ids.map((id) => elegibles.find((p) => p.id === id)).filter(Boolean).slice(0, 6) as QuienModera[];
  }, [recientes, proyecto, elegibles]);
  const personasEncontradas = useMemo(() => {
    const q = sinAcentos(buscarPersona.trim());
    return q ? elegibles.filter((p) => sinAcentos(p.nombre).includes(q)).slice(0, 8) : [];
  }, [buscarPersona, elegibles]);

  // Quien lidera manda a aprobación (el precio de «Otro» y el monto de los pagos los ponen al aprobar); Ricardo, Luis o Sergio registran directo
  // o, si lo eligen, también lo mandan.
  const paraAprobar = !esAdmin || mandar || !!pedidoEditado;
  const esPago = que !== MODERACION;
  const n = Number(cantidad.replace(',', '.'));
  const precioEscrito = tipo === TIPO_A_MANO && !paraAprobar;
  const p = precioEscrito ? Number(precio.replace(/[$,\s]/g, '')) : null;
  const precioUnitario = tipo === TIPO_A_MANO ? (precioEscrito && Number.isFinite(p) && p! > 0 ? p : null) : precioDe({ tipo, precio: null }, tarifa);
  const total = precioUnitario != null && Number.isFinite(n) && n > 0 ? redondear(precioUnitario * n) : null;
  const delCalendario = proyecto && !esPago ? sesiones.find((s) => s.codigo === proyecto.codigo && s.fecha === fecha)?.cuantas ?? 0 : 0;
  const entrada = { userId: userId ?? '', projectId: projectId ?? '', fecha, tipo, cantidad: n, precio: precioEscrito ? (Number.isFinite(p) ? p : null) : null, nota };
  const sinPrecio = !esPago && !!persona && tipo !== TIPO_A_MANO && precioUnitario == null;
  const error = esPago
    ? errorDePedido({ userId: userId ?? '', projectId: projectId ?? '', fecha, tipo: que, nota }, hoy)
    : errorDeModeracion(entrada, hoy, paraAprobar) ?? (sinPrecio && !paraAprobar ? `${persona!.nombre} todavía no tiene precio para «${tipo}».` : null);
  const antesDeArrancar = hoy < inicio;
  const primer = primerNombre(persona?.nombre ?? '');

  const guardar = async () => {
    if (error) { toast.error(error); return; }
    setGuardando(true);
    try {
      if (esPago) {
        await savePedidoPago({ id: pedidoEditado?.id ?? null, userId, projectId, fecha, tipo: que, nota: nota.trim() || null });
      } else {
        await saveModeracion({ ...entrada, id: modEditada?.id ?? null, nota: nota.trim() || null, ...(esAdmin && mandar ? { paraAprobar: true } : {}) });
      }
      toast.success(editando ? 'Corregido' : paraAprobar ? 'Mandado a aprobación' : `Registrada: ya cuenta para ${primer}`);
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
    if (!window.confirm(paraAprobar ? '¿Quitar esto? Ya no llega a aprobación.' : '¿Borrar esta moderación? Deja de contar en su cuenta y no se puede deshacer.')) return;
    setBorrando(true);
    try {
      if (pedidoEditado) await deletePedidoPago({ id: pedidoEditado.id });
      else if (modEditada) await deleteModeracion({ id: modEditada.id });
      toast.success(paraAprobar ? 'Quitado' : 'Borrada');
      onGuardada();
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
          <SheetTitle className="text-lg">
            {paraAprobar ? (editando ? 'Corregir lo que mandaste' : 'Mandar a aprobación') : editando ? 'Corregir moderación' : 'Registrar moderación'}
          </SheetTitle>
          {!editando && <p className="text-xs text-muted-foreground">Lo que no está en el calendario.</p>}
        </SheetHeader>
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
          {esAdmin && !editando && (
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1" role="tablist" aria-label="Registrar o mandar">
              {([[false, 'Registrar'], [true, 'Mandar a aprobación']] as const).map(([v, t]) => (
                <button key={t} role="tab" aria-selected={mandar === v} onClick={() => { setMandar(v); if (!v) setQue(MODERACION); }}
                  className={`rounded-lg px-2 py-2 text-sm font-semibold leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    mandar === v ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
                  {t}
                </button>
              ))}
            </div>
          )}
          {antesDeArrancar && (
            <p className="rounded-xl bg-[#F4C025]/15 border border-[#F4C025]/50 px-3 py-2 text-sm">
              Arranca el 1 de enero de 2027.
            </p>
          )}
          {paraAprobar && !editando && (
            <div className="space-y-2">
              <p className={etiqueta}>¿Qué es?</p>
              <div className="grid grid-cols-5 gap-1">
                {QUE_SE_MANDA.map((q) => {
                  const elegido = que === q;
                  return (
                    <button key={q} onClick={() => setQue(q)} aria-pressed={elegido}
                      className={`rounded-xl border px-0.5 py-2 flex flex-col items-center gap-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        elegido ? 'border-[#0F3D4D] bg-[#0F3D4D] text-white' : 'border-border bg-card hover:bg-muted/40'}`}>
                      {q === MODERACION ? <Mic className="w-[18px] h-[18px]" /> : <IconoPago tipo={q} />}
                      <span className="text-[10px] font-semibold leading-none tracking-tight">{q}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <p className={etiqueta}>Proyecto</p>
            {proyecto ? (
              <div className="flex items-center gap-2 rounded-xl border border-border px-3 py-2.5">
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold">{proyecto.codigo}</span>
                  {proyecto.nombre && <span className="block text-xs text-muted-foreground truncate">{proyecto.nombre}</span>}
                </span>
                {proyectos.length > 1 && <button onClick={() => { setProjectId(null); setUserId(null); }} className="text-sm font-medium text-[#0F3D4D] dark:text-sky-300 px-2 py-1">Cambiar</button>}
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Busca por código o nombre" className={`pl-9 ${campo}`} aria-label="Buscar proyecto" />
                  {buscar && <button onClick={() => setBuscar('')} className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-muted-foreground" aria-label="Borrar la búsqueda"><X className="w-4 h-4" /></button>}
                </div>
                {!buscar && <p className="text-[11px] text-muted-foreground">{esAdmin ? 'Proyectos en curso. Escribe para buscar otro.' : 'Los proyectos que lideras.'}</p>}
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

          {proyecto && (
            <div className="space-y-2">
              <p className={etiqueta}>{esPago ? '¿Para quién?' : '¿Quién moderó?'}</p>
              {persona ? (
                <div className="flex items-center gap-3 rounded-xl border border-border px-3 py-2.5">
                  <Inicial nombre={persona.nombre} />
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold truncate">{persona.nombre}</span>
                    <span className="block text-xs text-muted-foreground">{persona.nivel ? `Nivel ${persona.nivel}` : 'Sin nivel todavía'}</span>
                  </span>
                  {!editando && <button onClick={() => setUserId(null)} className="text-sm font-medium text-[#0F3D4D] dark:text-sky-300 px-2 py-1">Cambiar</button>}
                </div>
              ) : (
                <>
                  {sugeridas.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {sugeridas.map((x) => (
                        <button key={x.id} onClick={() => setUserId(x.id)} className="inline-flex items-center gap-2 rounded-full border border-border bg-card pl-1 pr-3 py-1 text-sm font-medium hover:bg-muted/40">
                          <Inicial nombre={x.nombre} chica /> {x.nombre}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <Input value={buscarPersona} onChange={(e) => setBuscarPersona(e.target.value)} placeholder="Busca por nombre" className={`pl-9 ${campo}`} aria-label={esPago ? 'Buscar para quién es' : 'Buscar quién moderó'} />
                  </div>
                  {personasEncontradas.length > 0 && (
                    <div className="rounded-xl border border-border divide-y divide-border overflow-hidden">
                      {personasEncontradas.map((x) => (
                        <button key={x.id} onClick={() => setUserId(x.id)} className="w-full flex items-center gap-3 text-left px-3 py-2.5 hover:bg-muted/40 active:bg-muted/60">
                          <Inicial nombre={x.nombre} chica />
                          <span className="flex-1 min-w-0">
                            <span className="block text-sm font-semibold truncate">{x.nombre}</span>
                            <span className="block text-[11px] text-muted-foreground">{x.nivel ? `Nivel ${x.nivel}` : 'Sin nivel todavía'}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  {buscarPersona.trim() && personasEncontradas.length === 0 && <p className="text-sm text-muted-foreground">No encontramos a nadie con ese nombre.</p>}
                  {!esAdmin && proyecto.liderId === yoId && <p className="text-[11px] text-muted-foreground">Lo tuyo lo meten Ricardo, Luis o Sergio.</p>}
                </>
              )}
            </div>
          )}

          <div className="space-y-2">
            <label htmlFor="mod-fecha" className={etiqueta}>¿Cuándo?</label>
            <Input id="mod-fecha" type="date" value={fecha} min={inicio} max={hoy < inicio ? inicio : hoy} onChange={(e) => setFecha(e.target.value)} className={campo} />
          </div>

          {!esPago && (<>
          <div className="space-y-2">
            <p className={etiqueta}>¿Qué se moderó?</p>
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
                      {t.tipo === TIPO_A_MANO ? (paraAprobar ? 'Precio al aprobar' : 'Tú pones el precio') : !persona ? 'Según su nivel' : precioT != null ? `${dinero(precioT)} cada una` : 'Sin precio aún'}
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

          {precioEscrito && (
            <div className="space-y-2">
              <label htmlFor="mod-precio" className={etiqueta}>¿Cuánto vale cada una?</label>
              <Input id="mod-precio" inputMode="decimal" value={precio} onChange={(e) => setPrecio(e.target.value)} placeholder="$0" className={campo} />
            </div>
          )}
          </>)}

          <div className="space-y-2">
            <label htmlFor="mod-nota" className={etiqueta}>
              {esPago ? '¿Qué hizo?' : `Nota ${tipo === TIPO_A_MANO ? '(qué se moderó)' : '(opcional)'}`}
            </label>
            <Textarea id="mod-nota" value={nota} onChange={(e) => setNota(e.target.value)} rows={esPago ? 3 : 2} maxLength={500}
              placeholder={esPago ? 'Por ejemplo: produjo las 6 sesiones de la semana' : tipo === TIPO_A_MANO ? 'Por ejemplo: taller creativo con mamás' : 'Algo que deba saber quien moderó'} />
          </div>
        </div>

        <div className="border-t border-border px-4 py-3 space-y-2.5 bg-card">
          {esPago ? (
            <>
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm text-muted-foreground min-w-0 truncate">{que}{persona ? ` para ${primer}` : ''}</span>
                <span className="text-base font-bold shrink-0 text-muted-foreground">Monto por definir</span>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm text-muted-foreground min-w-0 truncate">
                  {Number.isFinite(n) && n > 0 ? cuantasDe(tipo, n) : 'Cuántas'}{precioUnitario != null ? ` × ${dinero(precioUnitario)}` : ''}
                </span>
                <span className="text-xl font-bold tabular-nums shrink-0" style={{ color: total != null ? TEAL : undefined }}>
                  {total != null ? dinero(total) : persona ? (paraAprobar ? 'Por definir' : 'Sin precio') : '$0'}
                </span>
              </div>
              {sinPrecio && !paraAprobar ? (
                <p className="text-[11px] text-[#DC7A09]">{primer} todavía no tiene precio para esto.</p>
              ) : persona && paraAprobar ? (
                <p className="text-[11px] text-muted-foreground">
                  {total != null
                    ? 'Precio de su nivel. Cuenta cuando lo aprueben.'
                    : 'El precio se pone al aprobar.'}
                </p>
              ) : persona && (
                <p className="text-[11px] text-muted-foreground">Cuenta al momento.</p>
              )}
            </>
          )}
          <div className="flex gap-2">
            {editando && (
              <Button variant="outline" onClick={borrar} disabled={borrando || guardando} className="gap-1.5 text-[#D32222] border-[#D32222]/40">
                {borrando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />} {paraAprobar ? 'Quitar' : 'Borrar'}
              </Button>
            )}
            <Button onClick={guardar} disabled={guardando || borrando || antesDeArrancar} className="flex-1 h-11 text-base gap-2 bg-[#0F3D4D] hover:bg-[#0F3D4D]/90 text-white">
              {guardando && <Loader2 className="w-4 h-4 animate-spin" />}
              {editando ? 'Guardar cambios' : paraAprobar ? 'Mandar' : 'Registrar'}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

export function Inicial({ nombre, chica }: { nombre: string; chica?: boolean }) {
  return (
    <span className={`${chica ? 'w-7 h-7 text-[11px]' : 'w-9 h-9 text-sm'} rounded-full flex items-center justify-center font-bold shrink-0 text-white`} style={{ background: TEAL }}>
      {nombre.split(' ').filter(Boolean).map((x) => x[0]).slice(0, 2).join('').toUpperCase()}
    </span>
  );
}
