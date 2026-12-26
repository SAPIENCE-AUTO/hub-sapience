// «Pagos del equipo» (dic 2026): Ricardo, Luis y Sergio ven la cuenta de pagos adicionales de todo el equipo (moderaciones, management, otros
// pagos y fijos), meten los pagos directos (Producción, Bono, Extra, Otro), cierran el management de cada proyecto y ponen las tarifas por nivel.
// En «Nómina», ellos y Administración suben los recibos de cada quincena y ven los de todos. El candado de verdad está en el servidor.
// Ver docs/mis-pagos.md.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from 'zite-auth-sdk';
import { Eye, HandCoins, Loader2, Plus, Search, Settings2, Users, X } from 'lucide-react';
import { getMisPagos, getPagosEquipo, resolvePorAprobarCuenta } from 'zite-endpoints-sdk';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { usePantallaCompacta } from '@/hooks/usePantallaCompacta';
import { useAtrasCierra } from '@/hooks/useAtrasCierra';
import { EXITO, IconoPago, ManagementEnCamino, Movimientos, ORIGENES, ResumenGrande, TEAL, dinero } from '@/components/cuentas/EstadoDeCuenta';
import { ConfigurarPersona } from '@/components/cuentas/ConfigurarPersona';
import { TarifasEditor } from '@/components/cuentas/TarifasEditor';
import { CierresManagement } from '@/components/cuentas/CierresManagement';
import { AgregarPago } from '@/components/cuentas/AgregarPago';
import { Inicial } from '@/components/cuentas/RegistrarModeracion';
import { NominaEquipo } from '@/components/nomina/NominaEquipo';
import { PorAprobarLista } from '@/components/cuentas/DelCalendario';
import { ADMIN_CUENTAS, nombreDelMes, type PagoCuenta } from '@/lib/cuentas/reglas';
import type { FilaEquipo, MisPagos, PagosEquipo, PersonaCuenta } from '@/components/cuentas/tipos';

type Pestana = 'personas' | 'aprobar' | 'pagos' | 'management' | 'tarifas' | 'nomina';
const sinAcentos = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const fechaCorta = (f: string) => new Date(`${f}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });

export default function PagosEquipoPage() {
  const { compacta } = usePantallaCompacta();
  const navigate = useNavigate();
  const { user } = useAuth();
  // Administración solo ve «Nómina»; las cuentas de pagos adicionales son de Ricardo, Luis y Sergio.
  const veCuentas = ADMIN_CUENTAS.includes(((user as { email?: string } | null)?.email ?? '').trim().toLowerCase());
  const [datos, setDatos] = useState<PagosEquipo | null>(null);
  const [error, setError] = useState<string | null>(null);
  // El aviso de «Para aprobar» trae ?ver=aprobar.
  const [pestana, setPestana] = useState<Pestana>(!veCuentas ? 'nomina' : new URLSearchParams(window.location.search).get('ver') === 'aprobar' ? 'aprobar' : 'personas');
  const [abierta, setAbierta] = useState<FilaEquipo | null>(null);
  const [cuentaAbierta, setCuentaAbierta] = useState<MisPagos | null>(null);
  const [configurando, setConfigurando] = useState<{ persona: Pick<PersonaCuenta, 'id' | 'nombre'> & Partial<PersonaCuenta>; fijos: FilaEquipo['fijos'] } | null>(null);
  const [pagando, setPagando] = useState<{ paraQuien: string | null; editando: PagoCuenta | null } | null>(null);
  const [buscar, setBuscar] = useState('');
  const [vuelta, setVuelta] = useState(0);

  const cargar = useCallback(async () => {
    if (!veCuentas) return;
    try {
      setDatos(await getPagosEquipo({}));
      setError(null);
    } catch (e) {
      setError((e as Error).message || 'No se pudo cargar.');
    }
  }, [veCuentas]);
  useEffect(() => { void cargar(); }, [cargar]);

  // Al abrir a alguien, se trae su cuenta completa (con cada movimiento). `vuelta` la vuelve a traer después de guardar algo.
  useEffect(() => {
    setCuentaAbierta(null);
    if (!abierta) return;
    let vivo = true;
    getMisPagos({ userId: abierta.persona.id }).then((r: MisPagos) => { if (vivo) setCuentaAbierta(r); }).catch(() => { if (vivo) setCuentaAbierta(null); });
    return () => { vivo = false; };
  }, [abierta, vuelta]);

  useAtrasCierra(!!abierta || !!configurando || !!pagando, () => { setConfigurando(null); setPagando(null); setAbierta(null); });

  const filas = datos?.filas ?? [];
  const pagos = datos?.pagos ?? [];
  const totales = useMemo(() => ({
    porPagar: filas.reduce((s, f) => s + Math.max(f.cuenta.saldo, 0), 0),
    adelantado: filas.reduce((s, f) => s + Math.max(-f.cuenta.saldo, 0), 0),
    porCerrar: (datos?.porCerrar ?? []).length,
    porOrigen: ORIGENES.map((o) => ({ ...o, monto: filas.reduce((s, f) => s + f.cuenta.porOrigen[o.clave], 0) })),
  }), [filas, datos]);
  // Primero quien tiene algo (saldo, algo ganado o un fijo), por lo que se le debe; luego los demás, por nombre.
  const filtradas = useMemo(() => {
    const q = sinAcentos(buscar.trim());
    const conAlgo = (f: FilaEquipo) => f.cuenta.saldo !== 0 || f.cuenta.acumulado > 0 || f.fijoActual > 0 || f.cuenta.pagado > 0;
    const base = [...filas].sort((a, b) => Number(conAlgo(b)) - Number(conAlgo(a)) || b.cuenta.saldo - a.cuenta.saldo || a.persona.nombre.localeCompare(b.persona.nombre, 'es'));
    return q ? base.filter((f) => sinAcentos(f.persona.nombre).includes(q)) : base;
  }, [filas, buscar]);
  const pagosPorMes = useMemo(() => {
    const grupos: { mes: string; filas: typeof pagos; total: number }[] = [];
    for (const g of pagos) {
      const mes = g.fecha.slice(0, 7);
      const ult = grupos[grupos.length - 1];
      if (ult && ult.mes === mes) { ult.filas.push(g); ult.total += g.monto; } else grupos.push({ mes, filas: [g], total: g.monto });
    }
    return grupos;
  }, [pagos]);

  const PESTANAS: { clave: Pestana; nombre: string; cuantos?: number }[] = veCuentas ? [
    { clave: 'personas', nombre: 'Personas' },
    { clave: 'aprobar', nombre: 'Por aprobar', cuantos: (datos?.porAprobar ?? []).length },
    { clave: 'pagos', nombre: 'Otros pagos' },
    { clave: 'management', nombre: 'Management', cuantos: totales.porCerrar },
    { clave: 'tarifas', nombre: 'Tarifas' },
    { clave: 'nomina', nombre: 'Nómina' },
  ] : [{ clave: 'nomina', nombre: 'Nómina' }];
  const personasParaPagar = (datos?.usuarios ?? []).map((u) => ({ id: u.id, nombre: u.nombre }));
  const botonPago = (paraQuien: string | null) => (
    <Button className={`gap-1.5 bg-[#0F3D4D] hover:bg-[#0F3D4D]/90 text-white ${compacta ? 'h-11 rounded-xl' : ''}`} onClick={() => setPagando({ paraQuien, editando: null })}>
      <Plus className="w-4 h-4" /> Agregar pago
    </Button>
  );

  let cuerpo: React.ReactNode;
  if (pestana === 'nomina') {
    cuerpo = <NominaEquipo compacta={compacta} />;
  } else if (error) {
    cuerpo = <div className="rounded-2xl border border-border bg-card p-6 text-center space-y-3"><p className="text-sm">{error}</p><Button variant="outline" onClick={() => void cargar()}>Intentar otra vez</Button></div>;
  } else if (!datos) {
    cuerpo = <div className="space-y-3"><Skeleton className="h-20 rounded-2xl" /><Skeleton className="h-64 rounded-2xl" /></div>;
  } else if (datos.sinTablas) {
    cuerpo = <div className="rounded-2xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">Todavía no se crean las tablas de «Mis pagos». Cuando se creen, aquí se ve la cuenta de cada persona.</div>;
  } else if (pestana === 'personas') {
    const ganado = totales.porOrigen.reduce((s, o) => s + o.monto, 0);
    cuerpo = (
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-2">
          <Cifra titulo="Por pagar" valor={dinero(totales.porPagar)} color={TEAL} />
          <Cifra titulo="Adelantado" valor={dinero(totales.adelantado)} />
          <Cifra titulo="Management por cerrar" valor={String(totales.porCerrar)} onClick={totales.porCerrar ? () => setPestana('management') : undefined} />
        </div>
        {ganado > 0 && (
          <div className="rounded-2xl border border-border bg-card px-3.5 py-3">
            <p className="text-[11px] text-muted-foreground">Ganado por todo el equipo, por origen</p>
            <div className="h-2.5 rounded-full bg-muted mt-1.5 overflow-hidden flex gap-px" role="presentation">
              {totales.porOrigen.filter((o) => o.monto > 0).map((o) => (
                <div key={o.clave} className="h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${(o.monto / ganado) * 100}%`, minWidth: 4, background: o.color }} />
              ))}
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1.5">
              {totales.porOrigen.filter((o) => o.monto > 0).map((o) => (
                <span key={o.clave} className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span className="w-2 h-2 rounded-full" style={{ background: o.color }} />{o.nombre} <b className="text-foreground tabular-nums">{dinero(o.monto)}</b>
                </span>
              ))}
            </div>
          </div>
        )}
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar persona" className={`pl-9 ${compacta ? 'h-11 text-base rounded-xl' : ''}`} aria-label="Buscar persona" />
            {buscar && <button onClick={() => setBuscar('')} className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-muted-foreground" aria-label="Borrar la búsqueda"><X className="w-4 h-4" /></button>}
          </div>
          {botonPago(null)}
        </div>
        {filtradas.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">Nadie con ese nombre.</div>
        ) : (
          <div className="rounded-2xl border border-border bg-card divide-y divide-border overflow-hidden">
            {filtradas.map((f) => {
              const s = f.cuenta.saldo;
              const origenes = ORIGENES.filter((o) => f.cuenta.porOrigen[o.clave] > 0);
              return (
                <button key={f.persona.id} onClick={() => setAbierta(f)} className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-muted/40 active:bg-muted/60 focus-visible:outline-none focus-visible:bg-muted/50">
                  <Inicial nombre={f.persona.nombre} />
                  <span className="flex-1 min-w-0">
                    <span className="block text-[15px] font-semibold leading-tight truncate">{f.persona.nombre}</span>
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground mt-0.5 min-w-0">
                      {origenes.length > 0 && <span className="flex gap-0.5 shrink-0">{origenes.map((o) => <span key={o.clave} className="w-2 h-2 rounded-full" style={{ background: o.color }} title={o.nombre} />)}</span>}
                      <span className="truncate">{[f.persona.nivel ?? 'Sin nivel', f.fijoActual ? `fijo ${dinero(f.fijoActual)} al mes` : null].filter(Boolean).join(', ')}</span>
                    </span>
                  </span>
                  <span className="text-right shrink-0">
                    <span className="block text-[11px] text-muted-foreground">{s >= 0 ? 'Por pagar' : 'Adelantado'}</span>
                    <span className="block text-base font-bold tabular-nums" style={{ color: s > 0 ? TEAL : undefined }}>{dinero(Math.abs(s))}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  } else if (pestana === 'pagos') {
    cuerpo = (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">Producción, bonos, extras y otros pagos que se meten directo a la cuenta de alguien.</p>
          {!compacta && botonPago(null)}
        </div>
        {pagosPorMes.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border p-6 text-center space-y-3">
            <span className="mx-auto w-11 h-11 rounded-full flex items-center justify-center" style={{ background: `${EXITO}1a`, color: EXITO }}><HandCoins className="w-5 h-5" /></span>
            <p className="text-sm text-muted-foreground">Todavía no hay pagos directos.</p>
          </div>
        ) : pagosPorMes.map((g) => (
          <div key={g.mes}>
            <div className="flex items-baseline justify-between mb-1.5">
              <p className="text-xs font-semibold text-muted-foreground first-letter:uppercase">{nombreDelMes(g.mes)}</p>
              <p className="text-xs font-bold tabular-nums">{dinero(g.total)}</p>
            </div>
            <div className="rounded-2xl border border-border bg-card divide-y divide-border overflow-hidden">
              {g.filas.map((x) => {
                const propio = x.userId === datos.yoId;
                const Cont = propio ? 'div' : 'button';
                return (
                  <Cont key={x.id} {...(propio ? {} : { onClick: () => setPagando({ paraQuien: null, editando: x }), type: 'button' as const })}
                    className={`w-full flex items-center gap-3 px-3.5 py-3 text-left ${propio ? '' : 'hover:bg-muted/40 active:bg-muted/60'}`}>
                    <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: `${EXITO}1a`, color: EXITO }}><IconoPago tipo={x.tipo} /></span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-[15px] font-semibold leading-tight truncate">{x.persona}</span>
                      <span className="block text-xs text-muted-foreground mt-0.5 truncate">{[x.tipo, fechaCorta(x.fecha), x.codigo, x.nota].filter(Boolean).join(', ')}</span>
                    </span>
                    <span className="text-[15px] font-bold tabular-nums shrink-0" style={{ color: EXITO }}>+{dinero(x.monto)}</span>
                  </Cont>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    );
  } else if (pestana === 'aprobar') {
    cuerpo = (
      <PorAprobarLista lista={datos.porAprobar ?? []} yoId={datos.yoId} onResolver={async (m, r) => {
        try {
          await resolvePorAprobarCuenta({ origen: m.origen, id: m.id, ...r });
          toast.success(r.aprobar ? `Aprobado: ya cuenta para ${m.persona.split(' ')[0]}` : 'Listo: no se paga');
        } catch (e) {
          toast.error((e as Error).message || 'No se pudo guardar.');
        }
        await cargar();
      }} />
    );
  } else if (pestana === 'management') {
    cuerpo = <CierresManagement porCerrar={datos.porCerrar ?? []} cerrados={datos.cerrados ?? []} onHecho={() => void cargar()} />;
  } else {
    cuerpo = <TarifasEditor niveles={datos.niveles ?? []} onGuardado={() => void cargar()} />;
  }

  return (
    <div className={compacta ? 'px-4 pt-3 pb-24' : 'p-6 max-w-5xl'}>
      <div className="flex items-center gap-3 mb-4">
        {!compacta && <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0"><Users className="w-[18px] h-[18px] text-primary" /></div>}
        <div className="min-w-0">
          <h1 className={`${compacta ? 'text-xl' : 'text-lg'} font-bold leading-tight`}>Pagos del equipo</h1>
          <p className="text-xs text-muted-foreground">{veCuentas ? 'Nómina y pagos adicionales de cada persona' : 'Los recibos de nómina de todos'}</p>
        </div>
      </div>
      {PESTANAS.length > 1 && <div className="flex gap-1.5 overflow-x-auto -mx-1 px-1 pb-1 mb-4" role="tablist" aria-label="Secciones">
        {PESTANAS.map((p) => (
          <button key={p.clave} role="tab" aria-selected={pestana === p.clave} onClick={() => setPestana(p.clave)}
            className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              pestana === p.clave ? 'bg-[#0F3D4D] text-white border-[#0F3D4D]' : 'bg-card border-border hover:bg-muted/50'}`}>
            {p.nombre}
            {!!p.cuantos && <span className={`rounded-full px-1.5 text-[11px] font-bold tabular-nums ${pestana === p.clave ? 'bg-[#F4C025] text-[#0F3D4D]' : 'bg-[#DC7A09]/15 text-[#DC7A09]'}`}>{p.cuantos}</span>}
          </button>
        ))}
      </div>}
      {cuerpo}

      {compacta && pestana === 'pagos' && datos && !datos.sinTablas && (
        <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] md:bottom-0 z-40 px-4 pt-3 pb-3 bg-gradient-to-t from-background via-background to-transparent">
          <Button onClick={() => setPagando({ paraQuien: null, editando: null })} className="w-full h-12 text-base gap-2 rounded-xl bg-[#0F3D4D] hover:bg-[#0F3D4D]/90 text-white shadow-lg">
            <Plus className="w-5 h-5" /> Agregar pago
          </Button>
        </div>
      )}

      {/* La cuenta de una persona */}
      <Sheet open={!!abierta && !configurando && !pagando} onOpenChange={(o) => { if (!o) setAbierta(null); }}>
        <SheetContent side={compacta ? 'bottom' : 'right'} className={`flex flex-col gap-0 p-0 ${compacta ? 'h-[94vh] rounded-t-2xl' : 'w-[520px] sm:max-w-[520px]'}`}>
          <SheetHeader className="px-4 pt-4 pb-3 border-b border-border text-left">
            <div className="flex items-center justify-between gap-3 pr-8">
              <SheetTitle className="text-lg truncate">{abierta?.persona.nombre}</SheetTitle>
              {abierta && (
                <Button size="sm" variant="outline" className="gap-1.5 shrink-0" onClick={() => setConfigurando({ persona: abierta.persona, fijos: abierta.fijos })}>
                  <Settings2 className="w-4 h-4" /> Configurar
                </Button>
              )}
            </div>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
            {!cuentaAbierta?.cuenta ? <Loader2 className="w-5 h-5 animate-spin mx-auto mt-8 text-muted-foreground" /> : (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="outline" className="gap-2" onClick={() => navigate(`/mis-pagos?como=${abierta!.persona.id}`)}>
                    <Eye className="w-4 h-4" /> Ver como la ve
                  </Button>
                  {abierta!.persona.id !== datos?.yoId
                    ? <Button className="gap-2 bg-[#0F3D4D] hover:bg-[#0F3D4D]/90 text-white" onClick={() => setPagando({ paraQuien: abierta!.persona.id, editando: null })}><Plus className="w-4 h-4" /> Agregar pago</Button>
                    : <span className="text-[11px] text-muted-foreground self-center">Tus pagos los agregan Ricardo o Luis.</span>}
                </div>
                <ResumenGrande datos={cuentaAbierta.cuenta} compacta={compacta} propia={false} />
                <ManagementEnCamino enCamino={cuentaAbierta.cuenta.enCamino} />
                <Movimientos datos={cuentaAbierta.cuenta}
                  puedeAbrir={(m) => m.tipo === 'pago' && !!m.pago && m.pago.userId !== datos?.yoId}
                  onAbrir={(m) => { if (m.pago) setPagando({ paraQuien: null, editando: m.pago }); }} />
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>

      {datos && !datos.sinTablas && (
        <AgregarPago abierta={!!pagando} onCerrar={() => setPagando(null)} compacta={compacta} hoy={datos.hoy} inicio={datos.registroDesde ?? datos.inicio}
          personas={personasParaPagar} proyectos={datos.proyectos ?? []} yoId={datos.yoId} paraQuien={pagando?.paraQuien ?? null} editando={pagando?.editando ?? null}
          onGuardado={() => { void cargar(); setVuelta((v) => v + 1); }} />
      )}

      {configurando && datos && (
        <ConfigurarPersona persona={configurando.persona} fijos={configurando.fijos} niveles={datos.niveles ?? []} hoy={datos.hoy} inicio={datos.inicio} compacta={compacta}
          onCerrar={() => setConfigurando(null)}
          onGuardada={() => { void cargar(); setVuelta((v) => v + 1); }} />
      )}
    </div>
  );
}

function Cifra({ titulo, valor, color, onClick }: { titulo: string; valor: string; color?: string; onClick?: () => void }) {
  const Cont = onClick ? 'button' : 'div';
  return (
    <Cont onClick={onClick} className={`rounded-2xl border border-border bg-card px-3 py-2.5 text-left ${onClick ? 'hover:bg-muted/40' : ''}`}>
      <span className="block text-[11px] text-muted-foreground">{titulo}</span>
      <span className="block text-lg font-bold tabular-nums leading-tight mt-0.5 truncate" style={color ? { color } : undefined}>{valor}</span>
    </Cont>
  );
}
