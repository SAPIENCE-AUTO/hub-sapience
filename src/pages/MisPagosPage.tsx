// «Mis pagos» (dic 2026): cada persona ve sus recibos de nómina y, si modera o recibe management, cuánto lleva ganado, cuánto se le ha pagado
// y cuánto falta; registra sus moderaciones y, si es líder de un proyecto, valida las de su equipo. Arranca el 1 de enero de 2027.
// Ver docs/mis-pagos.md.
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from 'zite-auth-sdk';
import { Eye, Loader2, Plus, Wallet } from 'lucide-react';
import { getMisPagos } from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { usePantallaCompacta } from '@/hooks/usePantallaCompacta';
import { useAtrasCierra } from '@/hooks/useAtrasCierra';
import { ManagementEnCamino, Movimientos, ResumenGrande, TEAL, dinero, fechaLarga } from '@/components/cuentas/EstadoDeCuenta';
import { RegistrarModeracion } from '@/components/cuentas/RegistrarModeracion';
import { ValidarModeraciones } from '@/components/cuentas/ValidarModeraciones';
import { MiNomina } from '@/components/nomina/MiNomina';
import type { MisPagos, ModeracionCuenta } from '@/components/cuentas/tipos';

export default function MisPagosPage() {
  const { compacta } = usePantallaCompacta();
  const { user } = useAuth();
  const miId = (user as { id?: string } | null)?.id ?? '';
  const [params, setParams] = useSearchParams();
  const [datos, setDatos] = useState<MisPagos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [registrando, setRegistrando] = useState(false);
  const [editando, setEditando] = useState<ModeracionCuenta | null>(null);
  const [validando, setValidando] = useState(false);
  // «Ver como» (solo Ricardo, Luis y Sergio): la cuenta de otra persona tal como la ve ella, sin poder cambiar nada.
  const como = params.get('como');
  // Dos apartados: Nómina (todos) y Moderación y management (quien tiene cuenta o algo que validar). El aviso de nómina trae ?ver=nomina.
  const [apartado, setApartado] = useState<'nomina' | 'extras' | null>(params.get('ver') === 'nomina' ? 'nomina' : null);

  const cargar = useCallback(async () => {
    try {
      setDatos(await getMisPagos(como ? { userId: como } : {}));
      setError(null);
    } catch (e) {
      setError((e as Error).message || 'No se pudo cargar.');
    }
  }, [como]);
  useEffect(() => { setDatos(null); void cargar(); }, [cargar]);
  const verComo = (id: string) => {
    const p = new URLSearchParams(params);
    if (id) p.set('como', id); else p.delete('como');
    setParams(p);
  };

  // El aviso al celular trae ?validar=1: abre directo lo que toca validar.
  useEffect(() => {
    if (params.get('validar') === '1' && datos && datos.porValidar.length > 0) {
      setApartado('extras');
      setValidando(true);
      const p = new URLSearchParams(params);
      p.delete('validar');
      setParams(p, { replace: true });
    }
  }, [params, datos, setParams]);

  useAtrasCierra(registrando || validando, () => { setRegistrando(false); setEditando(null); setValidando(false); });

  const abrirNueva = () => { setEditando(null); setRegistrando(true); };
  const porValidar = datos?.porValidar ?? [];
  const yoId = datos?.cuenta?.persona.id ?? '';
  const antesDeArrancar = !!datos && datos.hoy < datos.inicio;
  const mirando = !!datos && !datos.esYo;
  const tieneExtras = !!datos && !datos.sinTablas && (!!datos.cuenta || porValidar.length > 0);
  const viendo: 'nomina' | 'extras' = !tieneExtras ? 'nomina' : (apartado ?? 'extras');
  const puedeRegistrar = !!datos?.cuenta && !antesDeArrancar && !mirando && viendo === 'extras';
  const nombreMirado = mirando ? (datos?.personas.find((p) => p.id === como)?.nombre ?? datos?.cuenta?.persona.nombre ?? '') : '';

  let cuerpo: React.ReactNode;
  if (error) {
    cuerpo = (
      <div className="rounded-2xl border border-border bg-card p-6 text-center space-y-3">
        <p className="text-sm">{error}</p>
        <Button variant="outline" onClick={() => void cargar()}>Intentar otra vez</Button>
      </div>
    );
  } else if (!datos) {
    cuerpo = (
      <div className="space-y-4">
        <Skeleton className="h-56 rounded-2xl" />
        <Skeleton className="h-10 rounded-xl" />
        <Skeleton className="h-40 rounded-2xl" />
      </div>
    );
  } else if (viendo === 'nomina') {
    cuerpo = <MiNomina userId={mirando ? como : null} compacta={compacta} propia={!mirando} />;
  } else if (!datos.cuenta) {
    cuerpo = (
      <div className="space-y-5">
        <div className="rounded-2xl text-white px-4 py-3.5 flex items-center gap-4" style={{ background: TEAL }}>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-white/75">Te toca validar</p>
            <p className="text-2xl font-bold leading-tight">{porValidar.length} {porValidar.length === 1 ? 'moderación' : 'moderaciones'}</p>
          </div>
          <button onClick={() => setValidando(true)} className="shrink-0 rounded-lg bg-[#F4C025] text-[#0F3D4D] font-bold text-sm px-3.5 py-2">Ver</button>
        </div>
      </div>
    );
  } else {
    const c = datos.cuenta;
    const sinMovimientos = c.cuenta.movimientos.length === 0;
    cuerpo = (
      <div className="space-y-5">
        {porValidar.length > 0 && (
          <div className={`rounded-2xl text-white ${compacta ? 'px-4 py-3.5' : 'px-5 py-3'} flex items-center gap-4`} style={{ background: TEAL }}>
            <div className="min-w-0 flex-1">
              <p className="text-xs text-white/75">Te toca validar</p>
              <p className={`${compacta ? 'text-2xl' : 'text-lg'} font-bold leading-tight`}>{porValidar.length} {porValidar.length === 1 ? 'moderación' : 'moderaciones'}</p>
              <p className="text-xs text-white/75 mt-0.5">
                De tus proyectos{(() => { const t = porValidar.reduce((s, m) => s + (m.monto ?? 0), 0); return t > 0 ? `, ${dinero(t)}` : ''; })()}
              </p>
            </div>
            <button onClick={() => setValidando(true)}
              className="shrink-0 rounded-lg bg-[#F4C025] text-[#0F3D4D] font-bold text-sm px-3.5 py-2 hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">
              Ver
            </button>
          </div>
        )}
        {antesDeArrancar && (
          <p className="rounded-2xl bg-[#F4C025]/15 border border-[#F4C025]/50 px-4 py-3 text-sm">
            <b>Arranca el 1 de enero de 2027.</b> Desde ese día registras aquí cada moderación y ves lo que llevas.
          </p>
        )}
        <ResumenGrande datos={c} compacta={compacta} propia />
        <ManagementEnCamino enCamino={c.enCamino} />
        {sinMovimientos ? (
          <div className="rounded-2xl border border-dashed border-border p-6 text-center space-y-3">
            <p className="text-sm text-muted-foreground">Cuando registres tu primera moderación, aparece aquí.</p>
            {puedeRegistrar && <Button onClick={abrirNueva} className="gap-1.5 bg-[#0F3D4D] hover:bg-[#0F3D4D]/90 text-white"><Plus className="w-4 h-4" /> Registrar moderación</Button>}
          </div>
        ) : (
          <Movimientos datos={c}
            puedeAbrir={(m) => m.tipo === 'moderacion' && !!m.moderacion && m.moderacion.estado !== 'Validada' && !mirando}
            onAbrir={(m) => { if (m.moderacion) { setEditando(m.moderacion); setRegistrando(true); } }} />
        )}
        <p className="text-[11px] text-muted-foreground px-1">
          Lo que registras lo valida quien lidera el proyecto. Al corte de cada trimestre se te paga lo que se te deba y la cuenta sigue. Si llevas adelantado, no regresas nada.
          {c.fijos.length > 0 && ` Tu fijo a cuenta vale desde el ${fechaLarga(c.fijos[0].desde)}.`}
        </p>
      </div>
    );
  }

  return (
    <div className={compacta ? 'px-4 pt-3 pb-28' : 'p-6 max-w-3xl'}>
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="flex items-center gap-3 min-w-0">
          {!compacta && (
            <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0"><Wallet className="w-[18px] h-[18px] text-primary" /></div>
          )}
          <div className="min-w-0">
            <h1 className={`${compacta ? 'text-xl' : 'text-lg'} font-bold leading-tight`}>Mis pagos</h1>
            <p className="text-xs text-muted-foreground">{tieneExtras ? 'Nómina, moderaciones y management' : 'Tus recibos de nómina'}</p>
          </div>
        </div>
        {!compacta && puedeRegistrar && (
          <Button onClick={abrirNueva} className="gap-1.5 shrink-0 bg-[#0F3D4D] hover:bg-[#0F3D4D]/90 text-white"><Plus className="w-4 h-4" /> Registrar moderación</Button>
        )}
      </div>
      {datos?.esAdmin && datos.personas.length > 0 && (
        <div className={`mb-4 rounded-2xl border px-3 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 ${mirando ? 'border-[#F4C025] bg-[#F4C025]/15' : 'border-border bg-card'}`}>
          <Eye className="w-4 h-4 shrink-0" style={{ color: TEAL }} />
          <label htmlFor="ver-como" className="text-sm font-semibold">Ver como</label>
          <select id="ver-como" value={como ?? ''} onChange={(e) => verComo(e.target.value)}
            className="min-w-0 flex-1 h-9 rounded-lg border border-border bg-background px-2 text-sm">
            <option value="">Yo</option>
            {datos.personas.some((p) => p.configurada) && (
              <optgroup label="Con cuenta">
                {datos.personas.filter((p) => p.configurada && p.id !== miId).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </optgroup>
            )}
            <optgroup label="Todavía sin cuenta">
              {datos.personas.filter((p) => !p.configurada && p.id !== miId).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </optgroup>
          </select>
          {mirando && (
            <p className="basis-full text-xs">
              Así ve su cuenta <b>{nombreMirado}</b>. Solo para mirar: desde aquí no se registra ni se valida.{' '}
              <button onClick={() => verComo('')} className="font-semibold underline underline-offset-2">Volver a la mía</button>
            </p>
          )}
        </div>
      )}
      {tieneExtras && (
        <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-muted p-1" role="tablist" aria-label="Apartados">
          {([['extras', 'Moderación y management'], ['nomina', 'Nómina']] as const).map(([clave, nombre]) => (
            <button key={clave} role="tab" aria-selected={viendo === clave} onClick={() => setApartado(clave)}
              className={`rounded-lg px-2 py-2 text-sm font-semibold leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                viendo === clave ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
              {nombre}
              {clave === 'extras' && porValidar.length > 0 && viendo !== 'extras' && (
                <span className="ml-1.5 rounded-full px-1.5 text-[11px] font-bold tabular-nums bg-[#DC7A09]/15 text-[#DC7A09]">{porValidar.length}</span>
              )}
            </button>
          ))}
        </div>
      )}
      {cuerpo}

      {compacta && puedeRegistrar && (
        <div className="fixed inset-x-0 bottom-0 z-30 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-background via-background to-transparent">
          <Button onClick={abrirNueva} className="w-full h-12 text-base gap-2 rounded-xl bg-[#0F3D4D] hover:bg-[#0F3D4D]/90 text-white shadow-lg">
            <Plus className="w-5 h-5" /> Registrar moderación
          </Button>
        </div>
      )}

      {datos?.cuenta && !mirando && (
        <RegistrarModeracion abierta={registrando} onCerrar={() => { setRegistrando(false); setEditando(null); }} onGuardada={() => void cargar()}
          compacta={compacta} hoy={datos.hoy} inicio={datos.inicio} proyectos={datos.proyectos} sesiones={datos.sesiones}
          tarifa={datos.cuenta.tarifa} editando={editando} yoId={yoId} />
      )}

      <Sheet open={validando} onOpenChange={(o) => { if (!o) setValidando(false); }}>
        <SheetContent side={compacta ? 'bottom' : 'right'} className={`flex flex-col gap-0 p-0 ${compacta ? 'max-h-[92vh] rounded-t-2xl' : 'w-[520px] sm:max-w-[520px]'}`}>
          <SheetHeader className="px-4 pt-4 pb-3 border-b border-border text-left">
            <SheetTitle className="text-lg">Por validar</SheetTitle>
            <p className="text-sm text-muted-foreground">Revisa que sean las que de verdad se moderaron. Si algo no cuadra, regrésala con un comentario.</p>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto px-4 py-4">
            {datos ? <ValidarModeraciones lista={porValidar} soloMirar={mirando} onHecho={() => { void cargar(); }} vacio="Ya no te queda nada por validar." /> : <Loader2 className="w-5 h-5 animate-spin mx-auto" />}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
