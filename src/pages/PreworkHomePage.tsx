import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ChevronRight, Loader2, MessageCircle } from 'lucide-react';
import { preworkGetMisiones } from 'zite-endpoints-sdk';
import { useRealtimePreworkParticipante } from '@/hooks/useRealtimePrework';
import type { Idioma } from '@/lib/prework/idioma';
import {
  agruparPortal, avisoDeMensajes, esNoAutorizado, estadoTarjeta, fechaHora, idiomaDeEstudios, idiomaDeUrl, mensajeDeError, mensajesPorMision, primerNombre,
  seAbre, subtituloTarjeta, textoDeAvisoActividad, textoDeMensajes, textoDia, textoSeAbre, type CargaPortal, type MisionPortal, type SeguimientoPortal,
} from '@/lib/prework/portal';
import { textos } from '@/lib/prework/textos';
import { Marco, Mensaje, Pastilla, guardarIdioma, leerIdiomaGuardado, useDocumentoDelPortal } from '@/components/prework/portal/comun';
import { MensajeDelEquipo } from '@/components/prework/portal/MensajeDelEquipo';
import { PREWORK_CORREO_KEY, PREWORK_NOMBRE_KEY, PREWORK_TOKEN_KEY } from './PreworkLoginPage';

/**
 * «Hoy» del participante (sharpli.mx/prework, ver docs/prework.md): qué le toca hoy, qué dejó pendiente, qué viene y qué ya
 * entregó, con el «Día N de M» de cada estudio. Lo que se abre y cuándo lo decide el servidor (preworkGetMisiones, por la
 * fecha de México); aquí solo se agrupa (agruparPortal). Arriba, los mensajes del equipo: en qué actividades hay uno nuevo (el
 * texto se lee al abrir la actividad, con lo que la persona mandó) y los que no son sobre una actividad, que se leen y
 * contestan aquí. Página pública: nunca pasa por useAuth().
 *
 * El idioma: arranca con el `?idioma=` de la liga o lo guardado en el celular; en cuanto llega la carga, gana el del estudio
 * que corre hoy (idiomaDeEstudios) y se guarda para que la actividad y la entrada abran igual.
 */
export default function PreworkHomePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [token] = useState(() => localStorage.getItem(PREWORK_TOKEN_KEY));
  const [carga, setCarga] = useState<CargaPortal | null>(null);
  const [error, setError] = useState('');
  const [idioma, setIdioma] = useState<Idioma>(() => idiomaDeUrl(location.search) ?? leerIdiomaGuardado());
  const t = textos(idioma);
  // Para que `cargar` no cambie de identidad (y vuelva a pedir todo) cada vez que cambia el idioma.
  const idiomaActual = useRef(idioma);
  idiomaActual.current = idioma;

  useDocumentoDelPortal(idioma, t.tituloPortal);
  useEffect(() => { guardarIdioma(idioma); }, [idioma]);

  const salir = useCallback(() => {
    localStorage.removeItem(PREWORK_TOKEN_KEY);
    localStorage.removeItem(PREWORK_NOMBRE_KEY);
    navigate('/prework/login', { replace: true });
  }, [navigate]);

  const cargar = useCallback(() => {
    // Sin sesión, a la entrada, con el mismo `?idioma=` de la liga para que abra en ese idioma.
    if (!token) { navigate({ pathname: '/prework/login', search: location.search }, { replace: true }); return; }
    preworkGetMisiones({ token })
      .then((r: CargaPortal) => {
        setCarga(r);
        setError('');
        const delEstudio = idiomaDeEstudios(r.estudios);
        if (delEstudio) setIdioma(delEstudio);
      })
      .catch((e: unknown) => {
        if (esNoAutorizado(e)) { salir(); return; }
        setError(mensajeDeError(e, textos(idiomaActual.current).noPudimosCargarConexion));
      });
  }, [token, navigate, salir, location.search]);

  useEffect(() => { cargar(); }, [cargar]);
  useRealtimePreworkParticipante({ token, onMisionNueva: cargar, onSeguimientoNuevo: cargar });

  const nombre = primerNombre(carga?.participanteNombre ?? localStorage.getItem(PREWORK_NOMBRE_KEY) ?? '');
  const grupos = carga ? agruparPortal(carga) : null;
  const variosEstudios = (carga?.estudios.length ?? 0) > 1;
  const porMision = carga ? mensajesPorMision(carga.seguimientos) : new Map<string, { total: number; nuevos: number }>();
  const aviso = carga ? avisoDeMensajes(carga) : { actividades: [], generales: [] };
  const hayAviso = aviso.actividades.length > 0 || aviso.generales.length > 0;
  const actualizarMensaje = (nuevo: SeguimientoPortal) =>
    setCarga((c) => (c ? { ...c, seguimientos: c.seguimientos.map((s) => (s.id === nuevo.id ? nuevo : s)) } : c));
  const abrir = (m: MisionPortal) => navigate(`/prework/mision/${m.id}`);

  return (
    <Marco
      accion={<button type="button" onClick={salir} className="text-[13px] text-white/70 hover:text-white">{t.salir}</button>}
      arriba={
        <div className="pt-5">
          <h1 className="text-[24px] font-bold leading-tight">{t.hola(nombre)}</h1>
          {carga?.estudios.map((e) => (
            <p key={e.id} className="mt-1 text-[15px] text-white/80">
              {e.nombre} <span className="text-white/50">·</span> <span className="font-semibold text-[#F4C025]">{textoDia(e.dia, idioma)}</span>
            </p>
          ))}
          {carga && carga.estudios.length === 0 && <p className="mt-1 text-[15px] text-white/80">{t.sinEstudios}</p>}
        </div>
      }
    >
      {!carga && !error && <div className="flex justify-center py-16 text-[#8B93A1]"><Loader2 className="h-6 w-6 animate-spin" aria-label={t.cargando} /></div>}
      {error && (
        <Mensaje titulo={t.noPudimosCargar} accion={<button type="button" onClick={cargar} className="text-[15px] font-semibold text-[#0F3D4D] underline underline-offset-2">{t.volverAIntentar}</button>}>
          {error}
        </Mensaje>
      )}

      {carga && grupos && (
        <div className="space-y-7">
          {hayAviso && token && (
            <Seccion titulo={aviso.actividades.length + aviso.generales.length === 1 ? t.mensajeDelEquipo : t.mensajesDelEquipo} icono={<MessageCircle className="h-4 w-4" />}>
              {aviso.actividades.map(({ mision, nuevos }) => (
                <button
                  key={mision.id}
                  type="button"
                  onClick={() => abrir(mision)}
                  className="flex w-full items-start gap-3 rounded-2xl border border-[#F4C025] bg-[#FFF8E1] px-4 py-3 text-left transition-colors hover:border-[#0F3D4D]"
                  data-aviso={mision.id}
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-semibold leading-snug text-[#0F3D4D]">{mision.titulo}</p>
                    <p className="mt-0.5 text-[13px] text-[#5B687B]">{textoDeAvisoActividad(nuevos, idioma)}</p>
                  </div>
                  <ChevronRight className="mt-1 h-5 w-5 shrink-0 text-[#8B93A1]" />
                </button>
              ))}
              {aviso.generales.map((s) => <MensajeDelEquipo key={s.id} s={s} token={token} conEntendido onCambio={actualizarMensaje} idioma={idioma} />)}
            </Seccion>
          )}

          {carga.misiones.length === 0 && (
            <Mensaje titulo={t.sinActividades}>{t.teAvisamos}</Mensaje>
          )}

          {grupos.hoy.length > 0 && (
            <Seccion titulo={t.hoy}>
              {grupos.hoy.map((m) => <Tarjeta key={m.id} m={m} hoy={carga.hoy} estudio={variosEstudios} mensajes={porMision.get(m.id)} idioma={idioma} onAbrir={() => abrir(m)} />)}
            </Seccion>
          )}
          {grupos.pendientes.length > 0 && (
            <Seccion titulo={t.pendientesDeOtrosDias}>
              {grupos.pendientes.map((m) => <Tarjeta key={m.id} m={m} hoy={carga.hoy} estudio={variosEstudios} mensajes={porMision.get(m.id)} idioma={idioma} onAbrir={() => abrir(m)} />)}
            </Seccion>
          )}
          {carga.misiones.length > 0 && grupos.hoy.length === 0 && grupos.pendientes.length === 0 && (
            <div className="rounded-2xl border border-dashed border-[#B7C7CC] px-4 py-5 text-center text-[15px] text-[#5B687B]">
              {grupos.proximas.length > 0 ? t.porHoyYaEsta : t.yaEntregasteTodo}
            </div>
          )}
          {grupos.proximas.length > 0 && (
            <Seccion titulo={t.proximas}>
              {grupos.proximas.map((m) => <Tarjeta key={m.id} m={m} hoy={carga.hoy} estudio={variosEstudios} mensajes={porMision.get(m.id)} idioma={idioma} onAbrir={() => abrir(m)} />)}
            </Seccion>
          )}
          {grupos.listas.length > 0 && (
            <Seccion titulo={t.entregadas}>
              {grupos.listas.map((m) => <Tarjeta key={m.id} m={m} hoy={carga.hoy} estudio={variosEstudios} mensajes={porMision.get(m.id)} idioma={idioma} onAbrir={() => abrir(m)} />)}
            </Seccion>
          )}
          {!hayAviso && carga.seguimientos.length > 0 && (
            <details className="text-[14px] text-[#5B687B]">
              <summary className="cursor-pointer font-medium text-[#0F3D4D]">{t.mensajesDelEquipoN(carga.seguimientos.length)}</summary>
              <div className="mt-2 space-y-2">
                {carga.seguimientos.map((s) => (
                  <div key={s.id} className="rounded-xl bg-white px-4 py-3">
                    {s.misionTitulo && <p className="text-[12px] font-semibold text-[#5B687B]">{t.sobre(s.misionTitulo)}</p>}
                    <p className="text-[14px] text-[#0F3D4D]">{s.mensaje}</p>
                    {s.respuestaParticipante && <p className="mt-1 text-[13px] text-[#5B687B]">{t.tuRespuestaFue(s.respuestaParticipante)}</p>}
                    <p className="mt-1 text-[12px] text-[#8B93A1]">{fechaHora(s.createdAt, idioma)}</p>
                  </div>
                ))}
              </div>
            </details>
          )}
          {carga && <p className="pt-2 text-center text-[12px] text-[#8B93A1]">{localStorage.getItem(PREWORK_CORREO_KEY) ?? ''}</p>}
        </div>
      )}
    </Marco>
  );
}

function Seccion({ titulo, icono, children }: { titulo: string; icono?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2.5 flex items-center gap-1.5 text-[13px] font-bold uppercase tracking-[0.1em] text-[#5B687B]">{icono}{titulo}</h2>
      <div className="space-y-2.5">{children}</div>
    </section>
  );
}

function Tarjeta({ m, hoy, estudio, mensajes, idioma, onAbrir }: {
  m: MisionPortal; hoy: string; estudio: boolean; mensajes?: { total: number; nuevos: number }; idioma: Idioma; onAbrir?: () => void;
}) {
  const estado = estadoTarjeta(m, idioma);
  // Se abre para contestar, o solo para leer un mensaje del equipo (aunque ya esté entregada o todavía no se abra).
  const abre = !!onAbrir && seAbre(m, mensajes);
  const pastillaMensajes = textoDeMensajes(mensajes, idioma);
  const cuerpo = (
    <>
      <div className="min-w-0 flex-1">
        {estudio && <p className="mb-0.5 text-[12px] text-[#8B93A1]">{m.estudioNombre}</p>}
        <p className={`text-[16px] font-semibold leading-snug ${abre ? 'text-[#0F3D4D]' : 'text-[#5B687B]'}`}>{m.titulo}</p>
        <p className="mt-1 text-[13px] text-[#8B93A1]">{m.disponible ? subtituloTarjeta(m.pasos, idioma) : textoSeAbre(m, hoy, idioma)}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Pastilla tono={estado.tono}>{estado.texto}</Pastilla>
          {pastillaMensajes && <Pastilla tono={mensajes?.nuevos ? 'nueva' : 'proxima'}>{pastillaMensajes}</Pastilla>}
        </div>
      </div>
      {abre && <ChevronRight className="mt-1 h-5 w-5 shrink-0 text-[#8B93A1]" />}
    </>
  );
  if (abre) {
    return (
      <button type="button" onClick={onAbrir} className="flex w-full items-start gap-3 rounded-2xl border border-[#E4EAEE] bg-white px-4 py-4 text-left shadow-sm transition-colors hover:border-[#0F3D4D]">
        {cuerpo}
      </button>
    );
  }
  return <div className={`flex items-start gap-3 rounded-2xl px-4 py-4 ${m.entregas > 0 ? 'bg-white/70' : 'border border-dashed border-[#D5DFE3] bg-transparent'}`}>{cuerpo}</div>;
}
