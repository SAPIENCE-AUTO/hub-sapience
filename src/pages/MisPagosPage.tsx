// «Mis pagos» (dic 2026): cada persona del equipo ve, en este orden, sus recibos de nómina y su cuenta de pagos adicionales (moderaciones,
// management y otros pagos: cuánto lleva ganado, cuánto se le ha pagado y cuánto falta). Quien lidera proyectos tiene una tercera pestaña,
// «Revisar y mandar»: las sesiones de su calendario que necesitan algo y lo que manda a aprobación (moderaciones que no viven en el calendario
// y Producción, Extra, Bono u Otro, sin monto). Arranca el 1 de enero de 2027. Ver docs/mis-pagos.md.
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from 'zite-auth-sdk';
import { Eye, Plus, Wallet } from 'lucide-react';
import { getMisPagos } from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { usePantallaCompacta } from '@/hooks/usePantallaCompacta';
import { useAtrasCierra } from '@/hooks/useAtrasCierra';
import { ManagementEnCamino, Movimientos, ResumenGrande, TEAL, fechaLarga } from '@/components/cuentas/EstadoDeCuenta';
import { RegistrarModeracion } from '@/components/cuentas/RegistrarModeracion';
import { ModeracionesDeMisProyectos } from '@/components/cuentas/ModeracionesDeMisProyectos';
import { EnEsperaYProximas, PendientesDelCalendario } from '@/components/cuentas/DelCalendario';
import { MiNomina } from '@/components/nomina/MiNomina';
import type { DeMisProyectos, MisPagos, Pedido } from '@/components/cuentas/tipos';

type Apartado = 'nomina' | 'extras' | 'proyectos';
const APARTADOS: Apartado[] = ['nomina', 'extras', 'proyectos'];
/** Lo que se abre para corregir: una moderación o un pago mandado a aprobación. */
export type Editando = { moderacion: DeMisProyectos } | { pedido: Pedido };

export default function MisPagosPage() {
  const { compacta } = usePantallaCompacta();
  const { user } = useAuth();
  const miId = (user as { id?: string } | null)?.id ?? '';
  const [params, setParams] = useSearchParams();
  const [datos, setDatos] = useState<MisPagos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [registrando, setRegistrando] = useState(false);
  const [editando, setEditando] = useState<Editando | null>(null);
  // «Ver como» (solo Ricardo, Luis y Sergio): la cuenta de otra persona tal como la ve ella, sin poder cambiar nada.
  const como = params.get('como');
  // Apartados: Nómina y Pagos adicionales (todos) y, a quien lidera proyectos, Revisar y mandar. Los avisos traen ?ver=nomina o ?ver=extras.
  const [apartado, setApartado] = useState<Apartado | null>(() => {
    const v = params.get('ver') as Apartado | null;
    return v && APARTADOS.includes(v) ? v : null;
  });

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

  useAtrasCierra(registrando, () => { setRegistrando(false); setEditando(null); });

  const antesDeArrancar = !!datos && datos.hoy < datos.inicio;
  const mirando = !!datos && !datos.esYo;
  const tieneExtras = !!datos && !datos.sinTablas && !!datos.cuenta;
  const lidera = tieneExtras && datos!.registro.proyectos.length > 0;
  const apartados: [Apartado, string][] = [['nomina', 'Nómina'], ['extras', 'Pagos adicionales'], ...(lidera ? [['proyectos', 'Revisar y mandar'] as [Apartado, string]] : [])];
  const viendo: Apartado = !tieneExtras ? 'nomina' : apartado && apartados.some(([c]) => c === apartado) ? apartado : 'nomina';
  const puedeRegistrar = lidera && !antesDeArrancar && !mirando && viendo === 'proyectos';
  const nombreMirado = mirando ? (datos?.personas.find((p) => p.id === como)?.nombre ?? datos?.cuenta?.persona.nombre ?? '') : '';
  const primer = (s: string) => s.split(' ')[0] || s;
  const abrirNueva = () => { setEditando(null); setRegistrando(true); };
  // Quien lidera manda a aprobación; Ricardo, Luis o Sergio registran directo (cuenta al momento).
  const textoBoton = datos?.esAdmin ? 'Registrar moderación' : 'Mandar a aprobación';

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
  } else if (viendo === 'proyectos') {
    cuerpo = (
      <div className="space-y-5">
        <PendientesDelCalendario pendientes={datos.registro.pendientes} plazoHoy={datos.plazo.hoy} hoy={datos.hoy} inicio={datos.inicio} compacta={compacta} />
        <ModeracionesDeMisProyectos lista={datos.registro.recientes} pedidos={datos.registro.pedidos} hoy={datos.hoy} compacta={compacta} soloMirar={mirando}
          cuantosProyectos={datos.registro.proyectos.length} esAdmin={mirando ? false : datos.esAdmin}
          onAbrir={(e) => { setEditando(e); setRegistrando(true); }} />
      </div>
    );
  } else {
    const c = datos.cuenta!;
    const sinMovimientos = c.cuenta.movimientos.length === 0;
    cuerpo = (
      <div className="space-y-5">
        {antesDeArrancar && (
          <p className="rounded-2xl bg-[#F4C025]/15 border border-[#F4C025]/50 px-4 py-3 text-sm">
            <b>Arranca el 1 de enero de 2027.</b> Desde ese día ves aquí cada moderación, management u otro pago que {mirando ? 'le' : 'te'} registren.
          </p>
        )}
        <ResumenGrande datos={c} compacta={compacta} propia={!mirando} />
        <ManagementEnCamino enCamino={c.enCamino} />
        <EnEsperaYProximas enEspera={c.enEspera ?? []} proximas={c.proximas ?? []} propia={!mirando} />
        {sinMovimientos ? (
          <div className="rounded-2xl border border-dashed border-border p-6 text-center">
            <p className="text-sm text-muted-foreground">
              Cuando {mirando ? 'le' : 'te'} registren una moderación, un management u otro pago, aparece aquí al momento.
            </p>
          </div>
        ) : (
          <Movimientos datos={c} />
        )}
        <p className="text-[11px] text-muted-foreground px-1">
          Las moderaciones salen del calendario de cada proyecto: cuentan solas cuando pasa la sesión, si el moderador se puso a tiempo. Lo que no
          vive en el calendario, y otros pagos como producción o extras, lo manda quien lidera y cuenta cuando lo aprueban Ricardo, Luis o Sergio.
          El management cuenta cuando se cierra cada proyecto. Al corte de cada trimestre se paga lo que se deba y la cuenta sigue. Si se lleva
          adelantado, no se regresa nada.
          {c.fijos.length > 0 && ` El fijo a cuenta vale desde el ${fechaLarga(c.fijos[0].desde)}.`}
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
            <p className="text-xs text-muted-foreground">{tieneExtras ? 'Nómina y pagos adicionales' : 'Tus recibos de nómina'}</p>
          </div>
        </div>
        {!compacta && puedeRegistrar && (
          <Button onClick={abrirNueva} className="gap-1.5 shrink-0 bg-[#0F3D4D] hover:bg-[#0F3D4D]/90 text-white"><Plus className="w-4 h-4" /> {textoBoton}</Button>
        )}
      </div>
      {datos?.esAdmin && datos.personas.length > 0 && (
        <div className={`mb-4 rounded-2xl border px-3 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 ${mirando ? 'border-[#F4C025] bg-[#F4C025]/15' : 'border-border bg-card'}`}>
          <Eye className="w-4 h-4 shrink-0" style={{ color: TEAL }} />
          <label htmlFor="ver-como" className="text-sm font-semibold">Ver como</label>
          <select id="ver-como" value={como ?? ''} onChange={(e) => verComo(e.target.value)}
            className="min-w-0 flex-1 h-9 rounded-lg border border-border bg-background px-2 text-sm">
            <option value="">Yo</option>
            {datos.personas.filter((p) => p.id !== miId).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </select>
          {mirando && (
            <p className="basis-full text-xs">
              Así ve su cuenta <b>{nombreMirado}</b>. Solo para mirar: desde aquí no se registra nada.{' '}
              <button onClick={() => verComo('')} className="font-semibold underline underline-offset-2">Volver a la mía</button>
            </p>
          )}
        </div>
      )}
      {tieneExtras && (
        <div className={`mb-4 grid ${apartados.length === 3 ? 'grid-cols-3' : 'grid-cols-2'} gap-1 rounded-xl bg-muted p-1`} role="tablist" aria-label="Apartados">
          {apartados.map(([clave, nombre]) => (
            <button key={clave} role="tab" aria-selected={viendo === clave} onClick={() => setApartado(clave)}
              className={`rounded-lg px-2 py-2 text-sm font-semibold leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                viendo === clave ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
              {nombre}
            </button>
          ))}
        </div>
      )}
      {cuerpo}

      {compacta && puedeRegistrar && (
        <div className="fixed inset-x-0 bottom-0 z-30 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-background via-background to-transparent">
          <Button onClick={abrirNueva} className="w-full h-12 text-base gap-2 rounded-xl bg-[#0F3D4D] hover:bg-[#0F3D4D]/90 text-white shadow-lg">
            <Plus className="w-5 h-5" /> {textoBoton}
          </Button>
        </div>
      )}

      {lidera && !mirando && datos && (
        <RegistrarModeracion abierta={registrando} onCerrar={() => { setRegistrando(false); setEditando(null); }} onGuardada={() => void cargar()}
          compacta={compacta} hoy={datos.hoy} inicio={datos.inicio} proyectos={datos.registro.proyectos} equipo={datos.registro.equipo}
          recientes={datos.registro.recientes} sesiones={datos.registro.sesiones} editando={editando} yoId={miId} esAdmin={datos.esAdmin} />
      )}
      {mirando && lidera && viendo === 'proyectos' && (
        <p className="mt-4 text-[11px] text-muted-foreground px-1">{primer(nombreMirado)} manda aquí a aprobación lo de los proyectos que lidera.</p>
      )}
    </div>
  );
}
