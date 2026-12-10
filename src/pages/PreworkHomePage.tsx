import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, Loader2, MessageCircle } from 'lucide-react';
import { preworkGetMisiones } from 'zite-endpoints-sdk';
import { useRealtimePreworkParticipante } from '@/hooks/useRealtimePrework';
import {
  agruparPortal, esNoAutorizado, estadoTarjeta, mensajeDeError, primerNombre, sePuedeAbrir, sinLeer, subtituloTarjeta, textoDia, textoSeAbre,
  type CargaPortal, type MisionPortal,
} from '@/lib/prework/portal';
import { fechaMx } from '@/lib/nda';
import { Marco, Mensaje, Pastilla } from '@/components/prework/portal/comun';
import { PREWORK_CORREO_KEY, PREWORK_NOMBRE_KEY, PREWORK_TOKEN_KEY } from './PreworkLoginPage';

/**
 * «Hoy» del participante (sharpli.mx/prework, ver docs/prework.md): qué le toca hoy, qué dejó pendiente, qué viene y qué ya
 * entregó, con el «Día N de M» de cada estudio. Lo que se abre y cuándo lo decide el servidor (preworkGetMisiones, por la
 * fecha de México); aquí solo se agrupa (agruparPortal). Página pública: nunca pasa por useAuth().
 */
export default function PreworkHomePage() {
  const navigate = useNavigate();
  const [token] = useState(() => localStorage.getItem(PREWORK_TOKEN_KEY));
  const [carga, setCarga] = useState<CargaPortal | null>(null);
  const [error, setError] = useState('');

  useEffect(() => { document.title = 'Tus actividades'; }, []);

  const salir = useCallback(() => {
    localStorage.removeItem(PREWORK_TOKEN_KEY);
    localStorage.removeItem(PREWORK_NOMBRE_KEY);
    navigate('/prework/login', { replace: true });
  }, [navigate]);

  const cargar = useCallback(() => {
    if (!token) { navigate('/prework/login', { replace: true }); return; }
    preworkGetMisiones({ token })
      .then((r: CargaPortal) => { setCarga(r); setError(''); })
      .catch((e: unknown) => {
        if (esNoAutorizado(e)) { salir(); return; }
        setError(mensajeDeError(e, 'No pudimos cargar tus actividades. Revisa tu conexión e inténtalo de nuevo.'));
      });
  }, [token, navigate, salir]);

  useEffect(() => { cargar(); }, [cargar]);
  useRealtimePreworkParticipante({ token, onMisionNueva: cargar, onSeguimientoNuevo: cargar });

  const nombre = primerNombre(carga?.participanteNombre ?? localStorage.getItem(PREWORK_NOMBRE_KEY) ?? '');
  const grupos = carga ? agruparPortal(carga) : null;
  const variosEstudios = (carga?.estudios.length ?? 0) > 1;
  const noLeidos = carga ? carga.seguimientos.filter((s) => !s.leido) : [];

  return (
    <Marco
      accion={<button type="button" onClick={salir} className="text-[13px] text-white/70 hover:text-white">Salir</button>}
      arriba={
        <div className="pt-5">
          <h1 className="text-[24px] font-bold leading-tight">Hola{nombre ? `, ${nombre}` : ''}</h1>
          {carga?.estudios.map((e) => (
            <p key={e.id} className="mt-1 text-[15px] text-white/80">
              {e.nombre} <span className="text-white/50">·</span> <span className="font-semibold text-[#F4C025]">{textoDia(e.dia)}</span>
            </p>
          ))}
          {carga && carga.estudios.length === 0 && <p className="mt-1 text-[15px] text-white/80">Todavía no estás en ningún estudio.</p>}
        </div>
      }
    >
      {!carga && !error && <div className="flex justify-center py-16 text-[#8B93A1]"><Loader2 className="h-6 w-6 animate-spin" aria-label="Cargando" /></div>}
      {error && (
        <Mensaje titulo="No pudimos cargar tus actividades" accion={<button type="button" onClick={cargar} className="text-[15px] font-semibold text-[#0F3D4D] underline underline-offset-2">Volver a intentar</button>}>
          {error}
        </Mensaje>
      )}

      {carga && grupos && (
        <div className="space-y-7">
          {noLeidos.length > 0 && (
            <Seccion titulo={`Mensaje${noLeidos.length === 1 ? '' : 's'} del equipo`} icono={<MessageCircle className="h-4 w-4" />}>
              {noLeidos.map((s) => (
                <div key={s.id} className="rounded-2xl border border-[#F4C025] bg-[#FFF8E1] px-4 py-3">
                  <p className="text-[15px] text-[#0F3D4D]">{s.mensaje}</p>
                  <p className="mt-1 text-[12px] text-[#8B93A1]">{fechaMx(s.createdAt)}</p>
                </div>
              ))}
            </Seccion>
          )}

          {carga.misiones.length === 0 && (
            <Mensaje titulo="Todavía no hay actividades">Te avisamos por correo cuando haya algo que hacer.</Mensaje>
          )}

          {grupos.hoy.length > 0 && (
            <Seccion titulo="Hoy">
              {grupos.hoy.map((m) => <Tarjeta key={m.id} m={m} hoy={carga.hoy} estudio={variosEstudios} onAbrir={() => navigate(`/prework/mision/${m.id}`)} />)}
            </Seccion>
          )}
          {grupos.pendientes.length > 0 && (
            <Seccion titulo="Pendientes de otros días">
              {grupos.pendientes.map((m) => <Tarjeta key={m.id} m={m} hoy={carga.hoy} estudio={variosEstudios} onAbrir={() => navigate(`/prework/mision/${m.id}`)} />)}
            </Seccion>
          )}
          {carga.misiones.length > 0 && grupos.hoy.length === 0 && grupos.pendientes.length === 0 && (
            <div className="rounded-2xl border border-dashed border-[#B7C7CC] px-4 py-5 text-center text-[15px] text-[#5B687B]">
              {grupos.proximas.length > 0 ? 'Por hoy ya está. Mañana hay más.' : 'Ya entregaste todo. ¡Gracias!'}
            </div>
          )}
          {grupos.proximas.length > 0 && (
            <Seccion titulo="Próximas">
              {grupos.proximas.map((m) => <Tarjeta key={m.id} m={m} hoy={carga.hoy} estudio={variosEstudios} />)}
            </Seccion>
          )}
          {grupos.listas.length > 0 && (
            <Seccion titulo="Entregadas">
              {grupos.listas.map((m) => <Tarjeta key={m.id} m={m} hoy={carga.hoy} estudio={variosEstudios} />)}
            </Seccion>
          )}
          {sinLeer(carga.seguimientos) === 0 && carga.seguimientos.length > 0 && (
            <details className="text-[14px] text-[#5B687B]">
              <summary className="cursor-pointer font-medium text-[#0F3D4D]">Mensajes del equipo ({carga.seguimientos.length})</summary>
              <div className="mt-2 space-y-2">
                {carga.seguimientos.map((s) => (
                  <div key={s.id} className="rounded-xl bg-white px-4 py-3">
                    <p className="text-[14px] text-[#0F3D4D]">{s.mensaje}</p>
                    <p className="mt-1 text-[12px] text-[#8B93A1]">{fechaMx(s.createdAt)}</p>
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

function Tarjeta({ m, hoy, estudio, onAbrir }: { m: MisionPortal; hoy: string; estudio: boolean; onAbrir?: () => void }) {
  const estado = estadoTarjeta(m);
  const abre = !!onAbrir && sePuedeAbrir(m);
  const cuerpo = (
    <>
      <div className="min-w-0 flex-1">
        {estudio && <p className="mb-0.5 text-[12px] text-[#8B93A1]">{m.estudioNombre}</p>}
        <p className={`text-[16px] font-semibold leading-snug ${abre ? 'text-[#0F3D4D]' : 'text-[#5B687B]'}`}>{m.titulo}</p>
        <p className="mt-1 text-[13px] text-[#8B93A1]">{m.disponible ? subtituloTarjeta(m.pasos) : textoSeAbre(m, hoy)}</p>
        <div className="mt-2"><Pastilla tono={estado.tono}>{estado.texto}</Pastilla></div>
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
