import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { Check } from 'lucide-react';
import { getDinamicaEstado, joinDinamica, submitDinamicaRespuesta } from 'zite-endpoints-sdk';
import { CampoCalificar, CampoElegir, CampoOrdenar, faltanPorCalificar } from '@/components/dinamicas/Campos';
import { validarRespuesta } from '@/lib/dinamicas/validar';
import type { Config, ConfigCalificar, ConfigElegir, ConfigOrdenar, TipoActividad, Valor, ValorCalificar } from '@/lib/dinamicas/tipos';

// Mismo logo que SwipePage / EjesPage / LoginPage.
const LOGO_URL = 'https://qmqtjfhifzxvnhiyifyh.supabase.co/storage/v1/object/public/publico/logo%20sapience%20blanco%2015%20ene%2026.png';
const CADA_CUANTO_MS = 3000;

interface Guardado { participanteId: string; alias: string; deviceToken: string }
interface ActividadAbierta { id: string; orden: number; total: number; tipo: TipoActividad; titulo: string; config: Config }
interface Estado { found: boolean; nombre?: string; estadoSesion?: string; actividad?: ActividadAbierta | null; miRespuesta?: Valor }

const llave = (codigo: string) => `dinamica_participante_${codigo}`;
const vacio = (tipo: TipoActividad): Valor => (tipo === 'calificar' ? {} : []);

/**
 * Página pública `/d/:codigo` (la de Dinámicas): hermana de <Layout> en App.tsx, nunca pasa por useAuth(). La persona escribe su alias, y desde ahí ve la actividad que el
 * facilitador tenga abierta (se consulta cada 3 s); contesta, y mientras siga abierta puede cambiar su respuesta. Lo que va escribiendo se queda en el celular aunque
 * llegue otra consulta: el borrador no se pisa con lo que trae el servidor.
 */
export default function DinamicaPage() {
  const { codigo = '' } = useParams();
  const [persona, setPersona] = useState<Guardado | null>(null);
  const [estado, setEstado] = useState<Estado | undefined>(undefined);
  const [alias, setAlias] = useState('');
  const [entrando, setEntrando] = useState(false);
  const [errorEntrada, setErrorEntrada] = useState('');
  /** Lo que se va contestando, por actividad (así volver a una actividad no borra lo escrito). */
  const [borradores, setBorradores] = useState<Record<string, Valor>>({});
  /** Las actividades cuya respuesta ya está guardada en el servidor (y no se ha vuelto a tocar). */
  const [enviadas, setEnviadas] = useState<Record<string, boolean>>({});
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState('');
  const vistas = useRef<Set<string>>(new Set());

  useEffect(() => {
    try {
      const crudo = localStorage.getItem(llave(codigo));
      if (crudo) setPersona(JSON.parse(crudo));
    } catch { /* localStorage no disponible o corrupto: se vuelve a pedir el alias */ }
  }, [codigo]);

  const consultar = useCallback(async () => {
    try {
      setEstado(await getDinamicaEstado({ codigo, participanteId: persona?.participanteId }));
    } catch {
      setEstado((anterior) => anterior ?? { found: false });
    }
  }, [codigo, persona?.participanteId]);

  useEffect(() => { void consultar(); }, [consultar]);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') void consultar(); }, CADA_CUANTO_MS);
    return () => clearInterval(t);
  }, [consultar]);

  const actividad = estado?.actividad ?? null;

  // La respuesta que el servidor ya tiene de esta persona se toma una sola vez por actividad (al abrir la página o al volver a ella).
  useEffect(() => {
    if (!actividad || vistas.current.has(actividad.id)) return;
    if (estado?.miRespuesta !== undefined) {
      vistas.current.add(actividad.id);
      setBorradores((b) => ({ ...b, [actividad.id]: estado.miRespuesta as Valor }));
      setEnviadas((e) => ({ ...e, [actividad.id]: true }));
    } else if (persona) {
      vistas.current.add(actividad.id);
    }
  }, [actividad, estado?.miRespuesta, persona]);

  const entrar = async (ev: FormEvent) => {
    ev.preventDefault();
    const nombre = alias.trim();
    if (!nombre) return;
    setErrorEntrada('');
    setEntrando(true);
    try {
      const deviceToken = crypto.randomUUID();
      const r = await joinDinamica({ codigo, alias: nombre, deviceToken });
      if (!r.found || !r.participanteId) { setErrorEntrada('Este código no corresponde a ninguna dinámica.'); setEntrando(false); return; }
      const g: Guardado = { participanteId: r.participanteId, alias: nombre, deviceToken };
      try { localStorage.setItem(llave(codigo), JSON.stringify(g)); } catch { /* sin almacenamiento: funciona igual, pero al recargar vuelve a pedir el alias */ }
      setPersona(g);
    } catch (e) {
      setErrorEntrada((e as Error)?.message || 'No se pudo entrar. Revisa tu conexión e inténtalo otra vez.');
    }
    setEntrando(false);
  };

  const cambiar = (v: Valor) => {
    if (!actividad) return;
    setAviso('');
    setBorradores((b) => ({ ...b, [actividad.id]: v }));
    setEnviadas((e) => ({ ...e, [actividad.id]: false }));
  };

  /** Una casilla de calificar: se acomoda sobre lo último que haya (no sobre lo que se pintó), así dos toques seguidos nunca se pisan. */
  const ponerCalificacion = (muestra: string, atributo: string, n: number) => {
    if (!actividad) return;
    const id = actividad.id;
    setAviso('');
    setBorradores((b) => {
      const actual = (b[id] ?? {}) as ValorCalificar;
      return { ...b, [id]: { ...actual, [muestra]: { ...(actual[muestra] ?? {}), [atributo]: n } } };
    });
    setEnviadas((e) => ({ ...e, [id]: false }));
  };

  const enviar = async () => {
    if (!actividad || !persona) return;
    setEnviando(true);
    setAviso('');
    try {
      const r = await submitDinamicaRespuesta({ participanteId: persona.participanteId, actividadId: actividad.id, valor: borradores[actividad.id] ?? vacio(actividad.tipo) });
      if (r.ok) setEnviadas((e) => ({ ...e, [actividad.id]: true }));
      else { setAviso(r.motivo ?? 'No se pudo guardar tu respuesta.'); void consultar(); }
    } catch (e) {
      setAviso((e as Error)?.message || 'No se pudo guardar tu respuesta. Inténtalo otra vez.');
    }
    setEnviando(false);
  };

  if (estado === undefined) return <Centro claro>Cargando…</Centro>;
  if (!estado.found) return <Centro claro>Este código no corresponde a ninguna dinámica.</Centro>;

  if (!persona) {
    return (
      <Pantalla>
        <div className="flex flex-1 flex-col justify-center">
          <h1 className="mb-2 text-[26px] font-bold leading-tight">{estado.nombre}</h1>
          <p className="mb-8 text-[15px] text-[#8FB6C0]">Escribe tu nombre o cómo quieres que te vean en esta sesión.</p>
          <form onSubmit={entrar} className="space-y-4">
            <input
              required autoFocus maxLength={40} value={alias} onChange={(e) => setAlias(e.target.value)} placeholder="Tu nombre"
              className="w-full rounded-[10px] border-[1.5px] border-white/15 bg-white/5 px-4 py-3.5 text-[16px] text-white outline-none placeholder:text-white/40 focus:border-[#3FA9C4]"
            />
            {errorEntrada && <p className="text-[13px] text-[#F2A19B]">{errorEntrada}</p>}
            <button type="submit" disabled={entrando} className="w-full rounded-[10px] bg-[#027495] px-5 py-3.5 text-[15px] font-semibold text-white transition-colors hover:enabled:bg-[#025F7A] disabled:opacity-60">
              {entrando ? 'Entrando…' : 'Entrar'}
            </button>
          </form>
        </div>
      </Pantalla>
    );
  }

  if (!actividad) {
    const termino = estado.estadoSesion === 'cerrada';
    return (
      <Pantalla>
        <div className="flex flex-1 flex-col items-center justify-center text-center">
          <p className="mb-2 text-[13px] font-semibold uppercase tracking-[0.14em] text-[#6FC2DA]">{estado.nombre}</p>
          <h1 className="text-[24px] font-bold leading-tight">{termino ? 'Gracias, la dinámica terminó' : 'Esperando la siguiente actividad'}</h1>
          <p className="mt-3 max-w-xs text-[15px] text-[#8FB6C0]">
            {termino ? 'Ya puedes cerrar esta página.' : `Hola, ${persona.alias}. Cuando el facilitador abra algo, aparecerá aquí solo.`}
          </p>
        </div>
      </Pantalla>
    );
  }

  const valor = borradores[actividad.id] ?? vacio(actividad.tipo);
  const revision = validarRespuesta(actividad.tipo, actividad.config, valor);
  const faltan = actividad.tipo === 'calificar' ? faltanPorCalificar(actividad.config as ConfigCalificar, valor as ValorCalificar) : 0;
  const yaEnviada = !!enviadas[actividad.id];
  const ayudaDeEnvio = actividad.tipo === 'calificar'
    ? (faltan > 0 ? `Falta${faltan === 1 ? '' : 'n'} ${faltan} por calificar` : '')
    : revision.ok ? '' : actividad.tipo === 'ordenar' ? 'Termina de ordenar' : 'Elige una opción';

  return (
    <Pantalla>
      <p className="mb-1 text-[12px] font-semibold uppercase tracking-[0.14em] text-[#6FC2DA]">Actividad {actividad.orden} de {actividad.total}</p>
      <h1 className="mb-5 text-[22px] font-bold leading-snug">{actividad.titulo}</h1>
      <div className="flex-1 pb-4">
        {actividad.tipo === 'elegir' && <CampoElegir config={actividad.config as ConfigElegir} valor={valor as string[]} onChange={cambiar} />}
        {actividad.tipo === 'ordenar' && <CampoOrdenar config={actividad.config as ConfigOrdenar} valor={valor as string[]} onChange={cambiar} />}
        {actividad.tipo === 'calificar' && <CampoCalificar config={actividad.config as ConfigCalificar} valor={valor as ValorCalificar} onPoner={ponerCalificacion} />}
      </div>
      <div className="sticky bottom-0 -mx-6 bg-gradient-to-t from-[#0F3D4D] via-[#0F3D4D] to-transparent px-6 pb-6 pt-4">
        {aviso && <p role="alert" className="mb-2 text-[13px] text-[#F2A19B]">{aviso}</p>}
        {yaEnviada ? (
          <p role="status" className="flex items-center justify-center gap-2 rounded-[10px] bg-white/10 px-5 py-3.5 text-[15px] font-semibold text-white">
            <Check className="h-5 w-5 text-[#6FD6A0]" strokeWidth={3} /> Respuesta enviada. Si cambias algo, vuelve a enviar.
          </p>
        ) : (
          <>
            {ayudaDeEnvio && <p className="mb-2 text-center text-[13px] text-[#8FB6C0]">{ayudaDeEnvio}</p>}
            <button
              type="button" onClick={enviar} disabled={!revision.ok || enviando}
              className="w-full rounded-[10px] bg-[#027495] px-5 py-3.5 text-[16px] font-semibold text-white transition-colors hover:enabled:bg-[#025F7A] disabled:opacity-50"
            >
              {enviando ? 'Enviando…' : 'Enviar respuesta'}
            </button>
          </>
        )}
      </div>
    </Pantalla>
  );
}

function Pantalla({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-[#0F3D4D] px-6 pb-0 pt-8 text-white">
      <img src={LOGO_URL} alt="Sapience" className="mb-6 h-7 w-auto self-start" />
      {children}
    </div>
  );
}

function Centro({ children, claro }: { children: React.ReactNode; claro?: boolean }) {
  return (
    <div className={`flex min-h-dvh items-center justify-center px-6 text-center text-sm ${claro ? 'bg-[#F2F7F8] text-[#6E8388]' : 'bg-[#0F3D4D] text-white'}`}>
      {children}
    </div>
  );
}
