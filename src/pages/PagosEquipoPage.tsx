// «Pagos del equipo» (dic 2026): Ricardo, Luis y Sergio ven la cuenta de todos (moderaciones, management, fijos), validan lo que no tiene líder,
// cierran el management de cada proyecto y ponen las tarifas por nivel. En «Nómina», ellos y Administración suben los recibos de cada quincena
// y ven los de todos. El candado de verdad está en el servidor. Ver docs/mis-pagos.md.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from 'zite-auth-sdk';
import { Eye, Loader2, Plus, Search, Settings2, Users, X } from 'lucide-react';
import { getMisPagos, getPagosEquipo } from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { usePantallaCompacta } from '@/hooks/usePantallaCompacta';
import { useAtrasCierra } from '@/hooks/useAtrasCierra';
import { ALERTA, ManagementEnCamino, Movimientos, ResumenGrande, TEAL, dinero } from '@/components/cuentas/EstadoDeCuenta';
import { ConfigurarPersona } from '@/components/cuentas/ConfigurarPersona';
import { TarifasEditor } from '@/components/cuentas/TarifasEditor';
import { CierresManagement } from '@/components/cuentas/CierresManagement';
import { ValidarModeraciones } from '@/components/cuentas/ValidarModeraciones';
import { NominaEquipo } from '@/components/nomina/NominaEquipo';
import { ADMIN_CUENTAS } from '@/lib/cuentas/reglas';
import type { FilaEquipo, MisPagos, PagosEquipo, PersonaCuenta } from '@/components/cuentas/tipos';

type Pestana = 'personas' | 'validar' | 'management' | 'tarifas' | 'nomina';
const sinAcentos = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export default function PagosEquipoPage() {
  const { compacta } = usePantallaCompacta();
  const navigate = useNavigate();
  const { user } = useAuth();
  // Administración solo ve «Nómina»; las cuentas de moderación y management son de Ricardo, Luis y Sergio.
  const veCuentas = ADMIN_CUENTAS.includes(((user as { email?: string } | null)?.email ?? '').trim().toLowerCase());
  const [datos, setDatos] = useState<PagosEquipo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pestana, setPestana] = useState<Pestana>(veCuentas ? 'personas' : 'nomina');
  const [abierta, setAbierta] = useState<FilaEquipo | null>(null);
  const [cuentaAbierta, setCuentaAbierta] = useState<MisPagos | null>(null);
  const [configurando, setConfigurando] = useState<{ persona: Pick<PersonaCuenta, 'id' | 'nombre'> & Partial<PersonaCuenta>; fijos: FilaEquipo['fijos'] } | null>(null);
  const [agregando, setAgregando] = useState(false);
  const [buscar, setBuscar] = useState('');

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

  // Al abrir a alguien, se trae su cuenta completa (con cada movimiento).
  useEffect(() => {
    setCuentaAbierta(null);
    if (!abierta) return;
    let vivo = true;
    getMisPagos({ userId: abierta.persona.id }).then((r: MisPagos) => { if (vivo) setCuentaAbierta(r); }).catch(() => { if (vivo) setCuentaAbierta(null); });
    return () => { vivo = false; };
  }, [abierta]);

  useAtrasCierra(!!abierta || !!configurando || agregando, () => { setConfigurando(null); setAgregando(false); setAbierta(null); });

  const filas = datos?.filas ?? [];
  const totales = useMemo(() => ({
    porPagar: filas.reduce((s, f) => s + Math.max(f.cuenta.saldo, 0), 0),
    adelantado: filas.reduce((s, f) => s + Math.max(-f.cuenta.saldo, 0), 0),
    porValidar: (datos?.porValidar ?? []).length,
    porCerrar: (datos?.porCerrar ?? []).length,
  }), [filas, datos]);
  const filtradas = useMemo(() => {
    const q = sinAcentos(buscar.trim());
    const base = [...filas].sort((a, b) => b.cuenta.saldo - a.cuenta.saldo || a.persona.nombre.localeCompare(b.persona.nombre));
    return q ? base.filter((f) => sinAcentos(f.persona.nombre).includes(q)) : base;
  }, [filas, buscar]);
  const sinCuenta = useMemo(() => {
    const ya = new Set(filas.map((f) => f.persona.id));
    const q = sinAcentos(buscar.trim());
    return (datos?.usuarios ?? []).filter((u) => !ya.has(u.id) && (!q || sinAcentos(u.nombre).includes(q)));
  }, [datos, filas, buscar]);

  const PESTANAS: { clave: Pestana; nombre: string; cuantos?: number }[] = veCuentas ? [
    { clave: 'personas', nombre: 'Personas' },
    { clave: 'validar', nombre: 'Por validar', cuantos: totales.porValidar },
    { clave: 'management', nombre: 'Management', cuantos: totales.porCerrar },
    { clave: 'tarifas', nombre: 'Tarifas' },
    { clave: 'nomina', nombre: 'Nómina' },
  ] : [{ clave: 'nomina', nombre: 'Nómina' }];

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
    cuerpo = (
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-2">
          <Cifra titulo="Por pagar" valor={dinero(totales.porPagar)} color={TEAL} />
          <Cifra titulo="Adelantado" valor={dinero(totales.adelantado)} />
          <Cifra titulo="Por validar" valor={String(totales.porValidar)} color={totales.porValidar ? ALERTA : undefined} onClick={totales.porValidar ? () => setPestana('validar') : undefined} />
        </div>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar persona" className={`pl-9 ${compacta ? 'h-11 text-base rounded-xl' : ''}`} aria-label="Buscar persona" />
            {buscar && <button onClick={() => setBuscar('')} className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-muted-foreground" aria-label="Borrar la búsqueda"><X className="w-4 h-4" /></button>}
          </div>
          <Button variant="outline" className={`gap-1.5 ${compacta ? 'h-11 rounded-xl' : ''}`} onClick={() => setAgregando(true)}><Plus className="w-4 h-4" /> Agregar</Button>
        </div>
        {filtradas.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            {buscar ? 'Nadie con ese nombre tiene cuenta todavía.' : 'Todavía no hay nadie. Agrega a las personas que moderan o reciben management.'}
          </div>
        ) : (
          <div className="rounded-2xl border border-border bg-card divide-y divide-border overflow-hidden">
            {filtradas.map((f) => {
              const s = f.cuenta.saldo;
              return (
                <button key={f.persona.id} onClick={() => setAbierta(f)} className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-muted/40 active:bg-muted/60 focus-visible:outline-none focus-visible:bg-muted/50">
                  <span className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold shrink-0 text-white" style={{ background: TEAL }}>
                    {f.persona.nombre.split(' ').map((x) => x[0]).slice(0, 2).join('')}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[15px] font-semibold leading-tight truncate">{f.persona.nombre}</span>
                    <span className="block text-xs text-muted-foreground mt-0.5 truncate">
                      {[f.persona.nivel ?? 'Sin nivel', f.fijoActual ? `fijo ${dinero(f.fijoActual)} al mes` : null, f.persona.recibeManagement ? 'management' : null].filter(Boolean).join(', ')}
                    </span>
                    {f.cuenta.porValidar.cuantas > 0 && <span className="block text-[11px] mt-0.5" style={{ color: ALERTA }}>{f.cuenta.porValidar.cuantas} por validar</span>}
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
  } else if (pestana === 'validar') {
    cuerpo = (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">Todas las que esperan validación. Puedes validar las de proyectos sin líder o donde el líder moderó; las demás las valida su líder.</p>
        <ValidarModeraciones lista={datos.porValidar ?? []} onHecho={() => void cargar()} vacio="No hay nada por validar." />
      </div>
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
          <p className="text-xs text-muted-foreground">{veCuentas ? 'Nómina, moderaciones, management y fijos de cada persona' : 'Los recibos de nómina de todos'}</p>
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

      {/* La cuenta de una persona */}
      <Sheet open={!!abierta && !configurando} onOpenChange={(o) => { if (!o) setAbierta(null); }}>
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
                <Button variant="outline" className="w-full gap-2" onClick={() => navigate(`/mis-pagos?como=${abierta!.persona.id}`)}>
                  <Eye className="w-4 h-4" /> Ver como la ve {abierta!.persona.nombre.split(' ')[0]}
                </Button>
                <ResumenGrande datos={cuentaAbierta.cuenta} compacta={compacta} propia={false} />
                <ManagementEnCamino enCamino={cuentaAbierta.cuenta.enCamino} />
                <Movimientos datos={cuentaAbierta.cuenta} />
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>

      {/* Agregar a alguien que todavía no tiene cuenta */}
      <Sheet open={agregando} onOpenChange={(o) => { if (!o) setAgregando(false); }}>
        <SheetContent side={compacta ? 'bottom' : 'right'} className={`flex flex-col gap-0 p-0 ${compacta ? 'max-h-[85vh] rounded-t-2xl' : 'w-[420px] sm:max-w-[420px]'}`}>
          <SheetHeader className="px-4 pt-4 pb-3 border-b border-border text-left"><SheetTitle className="text-lg">Agregar persona</SheetTitle></SheetHeader>
          <div className="px-4 pt-3">
            <Input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar en el equipo" aria-label="Buscar en el equipo" className={compacta ? 'h-11 text-base rounded-xl' : ''} />
          </div>
          <div className="flex-1 overflow-y-auto px-4 py-3">
            <div className="rounded-xl border border-border divide-y divide-border overflow-hidden">
              {sinCuenta.slice(0, 60).map((u) => (
                <button key={u.id} onClick={() => { setAgregando(false); setConfigurando({ persona: { id: u.id, nombre: u.nombre }, fijos: [] }); }}
                  className="w-full text-left px-3 py-2.5 hover:bg-muted/40">
                  <span className="block text-sm font-semibold">{u.nombre}</span>
                  <span className="block text-xs text-muted-foreground">{u.email}</span>
                </button>
              ))}
              {sinCuenta.length === 0 && <p className="px-3 py-3 text-sm text-muted-foreground">No encontramos a nadie más.</p>}
            </div>
          </div>
        </SheetContent>
      </Sheet>

      {configurando && datos && (
        <ConfigurarPersona persona={configurando.persona} fijos={configurando.fijos} niveles={datos.niveles ?? []} hoy={datos.hoy} inicio={datos.inicio} compacta={compacta}
          onCerrar={() => setConfigurando(null)}
          onGuardada={() => { void cargar(); if (abierta) setAbierta({ ...abierta }); }} />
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
