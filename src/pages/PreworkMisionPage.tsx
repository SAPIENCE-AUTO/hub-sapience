import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, ExternalLink, Loader2 } from 'lucide-react';
import { preworkGetFeedSocial, preworkGetMisEntregas, preworkGetMisiones, preworkMarcarSeguimientosLeidos, preworkReaccionarRespuesta, preworkSubmitRespuesta } from 'zite-endpoints-sdk';
import { validarEntrega, type Paso, type RespuestaPaso } from '@/lib/prework/tipos';
import { YA_ENTREGADA, describirRespuesta, esNoAutorizado, mensajeDeError, mensajesDeMision, modoDePasos, textoSeAbre, type CargaPortal, type MisionPortal, type SeguimientoPortal } from '@/lib/prework/portal';
import { fechaMx } from '@/lib/nda';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, Marco, Mensaje, TextoError } from '@/components/prework/portal/comun';
import { MensajeDelEquipo } from '@/components/prework/portal/MensajeDelEquipo';
import { Captura } from '@/components/prework/captura';
import { PREWORK_TOKEN_KEY } from './PreworkLoginPage';

type Fase =
  | { tipo: 'cargando' }
  | { tipo: 'noDisponible'; texto: string }
  | { tipo: 'lista'; mision: MisionPortal; hoy: string }
  | { tipo: 'entregada'; mision: MisionPortal; hoy: string; recien?: boolean };

/**
 * Una misión en el celular (sharpli.mx/prework/mision/:id, ver docs/prework.md): título, instrucción, estímulo y los pasos del
 * catálogo, cada uno con su componente de captura (src/components/prework/captura). Con 1 o 2 pasos va todo seguido; con más,
 * un paso por pantalla. Antes de mandar se revisa con las mismas reglas del servidor (validarEntrega), así los dos dicen lo
 * mismo. No hay un endpoint de «una sola misión»: se reusa preworkGetMisiones y se busca por id. Los mensajes del equipo
 * sobre esta misión (follow-ups) van arriba, se marcan como leídos al abrirla y se contestan aquí; una misión ya entregada se
 * abre para leerlos y ver lo que la persona mandó (preworkGetMisEntregas).
 */
export default function PreworkMisionPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [token] = useState(() => localStorage.getItem(PREWORK_TOKEN_KEY));
  const [fase, setFase] = useState<Fase>({ tipo: 'cargando' });
  const [respuestas, setRespuestas] = useState<Record<string, RespuestaPaso>>({});
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [indice, setIndice] = useState(0);
  const [enviando, setEnviando] = useState(false);
  const [errorEnvio, setErrorEnvio] = useState('');
  const enviandoRef = useRef(false);
  const [mensajes, setMensajes] = useState<SeguimientoPortal[]>([]);

  const salir = () => { localStorage.removeItem(PREWORK_TOKEN_KEY); navigate('/prework/login', { replace: true }); };

  useEffect(() => {
    if (!token) { navigate('/prework/login', { replace: true }); return; }
    let vivo = true;
    preworkGetMisiones({ token })
      .then((r: CargaPortal) => {
        if (!vivo) return;
        const m = r.misiones.find((x) => x.id === id);
        if (!m) { setFase({ tipo: 'noDisponible', texto: 'Esta actividad no está disponible.' }); return; }
        document.title = m.titulo;
        const propios = mensajesDeMision(r.seguimientos, id);
        setMensajes(propios);
        // Abrir la misión es leer sus mensajes: se marcan en el servidor (aquí se quedan resaltados mientras está abierta).
        if (propios.some((s) => !s.leido)) preworkMarcarSeguimientosLeidos({ token, misionId: id }).catch(() => {});
        if (!m.disponible) { setFase({ tipo: 'noDisponible', texto: `${textoSeAbre(m, r.hoy)}. Te esperamos.` }); return; }
        if (m.pasos.length === 0) { setFase({ tipo: 'noDisponible', texto: 'Esta actividad todavía no está lista.' }); return; }
        if (m.entregas > 0 && !m.permiteVarias) { setFase({ tipo: 'entregada', mision: m, hoy: r.hoy, recien: false }); return; }
        setFase({ tipo: 'lista', mision: m, hoy: r.hoy });
      })
      .catch((e: unknown) => {
        if (!vivo) return;
        if (esNoAutorizado(e)) { salir(); return; }
        setFase({ tipo: 'noDisponible', texto: mensajeDeError(e, 'No pudimos abrir la actividad. Revisa tu conexión e inténtalo de nuevo.') });
      });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, token]);

  const volver = () => navigate('/prework');

  const actualizarMensaje = (nuevo: SeguimientoPortal) => setMensajes((prev) => prev.map((s) => (s.id === nuevo.id ? nuevo : s)));
  const bloqueMensajes = token && mensajes.length > 0 ? (
    <section className="mb-6 space-y-2.5" data-mensajes={mensajes.length}>
      {mensajes.map((s) => <MensajeDelEquipo key={s.id} s={s} token={token} onCambio={actualizarMensaje} />)}
    </section>
  ) : null;

  if (fase.tipo === 'cargando') {
    return <Marco><div className="flex justify-center py-16 text-[#8B93A1]"><Loader2 className="h-6 w-6 animate-spin" aria-label="Cargando" /></div></Marco>;
  }
  if (fase.tipo === 'noDisponible') {
    return (
      <Marco accion={<Atras onClick={volver} />}>
        <Mensaje compacto={mensajes.length > 0} titulo="Esta actividad no se puede abrir" accion={<button type="button" onClick={volver} className={BOTON_SECUNDARIO}>Volver a Hoy</button>}>{fase.texto}</Mensaje>
        {bloqueMensajes}
      </Marco>
    );
  }
  if (fase.tipo === 'entregada') {
    // Un diario: después de guardar, puede registrar otro momento sin volver a la lista.
    const registrarOtro = () => {
      setRespuestas({});
      setErrores({});
      setIndice(0);
      setErrorEnvio('');
      setFase({ tipo: 'lista', mision: fase.mision, hoy: fase.hoy });
      window.scrollTo({ top: 0 });
    };
    return (
      <Marco accion={<Atras onClick={volver} />}>
        {bloqueMensajes}
        <Mensaje
          compacto={mensajes.length > 0}
          titulo={fase.recien ? '¡Listo! Gracias' : 'Ya entregaste esta actividad'}
          accion={
            <div className="space-y-2">
              <button type="button" onClick={volver} className={BOTON_PRIMARIO}>Volver a Hoy</button>
              {fase.mision.permiteVarias && <button type="button" onClick={registrarOtro} className={BOTON_SECUNDARIO}>Registrar otro momento</button>}
            </div>
          }
        >
          {fase.mision.permiteVarias
            ? `Tu registro quedó guardado. ${fase.mision.entregas === 1 ? 'Es el primero' : `Ya llevas ${fase.mision.entregas}`}; puedes registrar otro momento cuando pase.`
            : fase.recien ? 'Ya quedó guardada. Abajo está lo que mandaste.' : 'Abajo está lo que mandaste.'}
        </Mensaje>
        {token && <LoQueEntregaste token={token} mision={fase.mision} />}
        {fase.mision.visibilidad === 'social' && token && <FeedSocial token={token} mision={fase.mision} />}
      </Marco>
    );
  }

  const { mision, hoy } = fase;
  const modo = modoDePasos(mision.pasos);
  const pasosEnPantalla: Paso[] = modo === 'todos' ? mision.pasos : [mision.pasos[indice]];
  const esUltimo = modo === 'todos' || indice === mision.pasos.length - 1;

  const cambiar = (pasoId: string, v: RespuestaPaso | undefined) => {
    setRespuestas((r) => { const n = { ...r }; if (v === undefined) delete n[pasoId]; else n[pasoId] = v; return n; });
    setErrores((e) => { if (!e[pasoId]) return e; const n = { ...e }; delete n[pasoId]; return n; });
    setErrorEnvio('');
  };

  /** Revisa solo los pasos que están en pantalla; devuelve si pasan. */
  const revisar = (pasos: Paso[]) => {
    const r = validarEntrega({ pasos }, { pasos: respuestas });
    if (r.ok) return true;
    setErrores((e) => ({ ...e, ...r.errores }));
    return false;
  };

  const siguiente = () => {
    if (!revisar(pasosEnPantalla)) return;
    setIndice((i) => Math.min(i + 1, mision.pasos.length - 1));
    window.scrollTo({ top: 0 });
  };

  const entregar = async () => {
    if (enviandoRef.current || !token) return;
    const r = validarEntrega({ pasos: mision.pasos }, { pasos: respuestas });
    if (!r.ok) {
      setErrores(r.errores);
      if (modo === 'uno') {
        const primero = mision.pasos.findIndex((p) => r.errores[p.id]);
        if (primero >= 0) setIndice(primero);
      }
      window.scrollTo({ top: 0 });
      return;
    }
    enviandoRef.current = true;
    setEnviando(true);
    setErrorEnvio('');
    try {
      await preworkSubmitRespuesta({ token, misionId: mision.id, contenido: r.contenido });
      setFase({ tipo: 'entregada', mision: { ...mision, entregas: mision.entregas + 1 }, hoy, recien: true });
      window.scrollTo({ top: 0 });
    } catch (e) {
      if (esNoAutorizado(e)) { salir(); return; }
      const texto = mensajeDeError(e, 'No se pudo entregar. Revisa tu conexión e inténtalo de nuevo.');
      if (texto === YA_ENTREGADA) { setFase({ tipo: 'entregada', mision: { ...mision, entregas: Math.max(1, mision.entregas) }, hoy, recien: false }); return; }
      setErrorEnvio(texto);
    } finally {
      enviandoRef.current = false;
      setEnviando(false);
    }
  };

  const otroRegistro = () => {
    setRespuestas({});
    setErrores({});
    setIndice(0);
    setErrorEnvio('');
  };

  return (
    <Marco
      accion={<Atras onClick={volver} />}
      arriba={
        <div className="pt-5">
          <h1 className="text-[22px] font-bold leading-tight">{mision.titulo}</h1>
          {modo === 'uno' && (
            <div className="mt-3">
              <p className="text-[13px] font-semibold text-[#F4C025]">Paso {indice + 1} de {mision.pasos.length}</p>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/20">
                <div className="h-full rounded-full bg-[#F4C025] transition-all" style={{ width: `${((indice + 1) / mision.pasos.length) * 100}%` }} />
              </div>
            </div>
          )}
        </div>
      }
    >
      {(modo === 'todos' || indice === 0) && bloqueMensajes}
      {(modo === 'todos' || indice === 0) && (mision.instruccion || mision.estimulo) && (
        <div className="mb-6 space-y-3">
          {mision.instruccion && <p className="text-[16px] leading-relaxed text-[#0F3D4D]">{mision.instruccion}</p>}
          {mision.estimulo && <Estimulo mision={mision} />}
        </div>
      )}
      {mision.permiteVarias && mision.entregas > 0 && (modo === 'todos' || indice === 0) && (
        <p className="mb-4 text-[13px] text-[#5B687B]">Ya llevas {mision.entregas} registro{mision.entregas === 1 ? '' : 's'}. Este es uno más.</p>
      )}

      <div className="space-y-8">
        {pasosEnPantalla.map((p) => (
          <Captura key={p.id} paso={p} valor={respuestas[p.id]} onChange={(v) => cambiar(p.id, v)} error={errores[p.id]} token={token ?? ''} />
        ))}
      </div>

      <TextoError>{errorEnvio}</TextoError>
      <div className="mt-8 space-y-2">
        {esUltimo ? (
          <button type="button" onClick={() => void entregar()} disabled={enviando} className={BOTON_PRIMARIO}>
            {enviando ? <Loader2 className="h-5 w-5 animate-spin" /> : <CheckCircle2 className="h-5 w-5" />}
            {enviando ? 'Entregando…' : 'Entregar'}
          </button>
        ) : (
          <button type="button" onClick={siguiente} className={BOTON_PRIMARIO}>Siguiente</button>
        )}
        {modo === 'uno' && indice > 0 && (
          <button type="button" onClick={() => { setIndice((i) => i - 1); window.scrollTo({ top: 0 }); }} className={BOTON_SECUNDARIO}>Atrás</button>
        )}
        {mision.permiteVarias && mision.entregas > 0 && Object.keys(respuestas).length > 0 && (
          <button type="button" onClick={otroRegistro} className="w-full py-2 text-center text-[14px] text-[#5B687B]">Borrar y empezar de nuevo</button>
        )}
      </div>
      <p className="mt-4 text-center text-[12px] text-[#8B93A1]">{mision.estudioNombre}</p>
    </Marco>
  );
}

function Atras({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex items-center gap-1 text-[13px] text-white/80 hover:text-white">
      <ArrowLeft className="h-4 w-4" />Hoy
    </button>
  );
}

/** Lo que ve antes de contestar: una imagen (liga firmada), un texto o una liga. */
function Estimulo({ mision }: { mision: MisionPortal }) {
  const e = mision.estimulo;
  if (!e) return null;
  if (e.tipo === 'imagen') {
    return (
      <figure className="overflow-hidden rounded-2xl border border-[#E4EAEE] bg-white">
        {mision.estimuloUrl ? <img src={mision.estimuloUrl} alt={e.pie ?? ''} className="w-full" /> : <div className="px-4 py-6 text-center text-[13px] text-[#8B93A1]">La imagen no se pudo cargar.</div>}
        {e.pie && <figcaption className="px-4 py-2.5 text-[13px] text-[#5B687B]">{e.pie}</figcaption>}
      </figure>
    );
  }
  if (e.tipo === 'texto') {
    return <blockquote className="whitespace-pre-wrap rounded-2xl border-l-4 border-[#F4C025] bg-white px-4 py-3 text-[15px] leading-relaxed text-[#0F3D4D]">{e.texto}</blockquote>;
  }
  return (
    <a href={e.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-2xl border border-[#E4EAEE] bg-white px-4 py-3 text-[15px] font-medium text-[#0F3D4D] underline underline-offset-2">
      <ExternalLink className="h-4 w-4 shrink-0" />{e.pie ?? 'Ábrelo aquí'}
    </a>
  );
}

type ArchivoVista = { pasoId?: string; tipo?: 'foto' | 'audio' | 'video'; ruta: string; url?: string; segundos?: number; aviso?: string; sinVoz?: boolean };
type ContenidoVista = { pasos?: Record<string, RespuestaPaso> } | null;

/** Una entrega paso por paso, como la ve la persona (la suya, o la de los demás en una misión social): fotos, audio, video y texto. */
function PasosDeEntrega({ mision, contenido, archivos }: { mision: MisionPortal; contenido: ContenidoVista; archivos: ArchivoVista[] }) {
  return (
    <div className="mt-2 space-y-2">
      {mision.pasos.map((p) => {
        const r = contenido?.pasos?.[p.id];
        if (!r) return null;
        const fotos = archivos.filter((a) => a.pasoId === p.id && a.tipo === 'foto' && a.url);
        const audio = archivos.find((a) => a.pasoId === p.id && a.tipo === 'audio' && a.url);
        const video = archivos.find((a) => a.pasoId === p.id && a.tipo === 'video' && a.url);
        return (
          <div key={p.id}>
            <p className="text-[12px] text-[#8B93A1]">{p.titulo}</p>
            {fotos.length > 0 && <div className="mt-1 grid grid-cols-3 gap-1.5">{fotos.map((f) => <img key={f.ruta} src={f.url} alt="" className="aspect-square w-full rounded-lg object-cover" />)}</div>}
            {audio && <audio controls src={audio.url} className="mt-1 w-full" />}
            {video && <video controls src={video.url} className="mt-1 w-full rounded-lg" playsInline />}
            {!(fotos.length && 'fotos' in r && !r.texto) && !audio && !video && <p className="text-[14px] text-[#0F3D4D]">{describirRespuesta(p, r)}</p>}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Lo que la persona ya mandó en esta misión (preworkGetMisEntregas): para verlo al volver a abrirla, por ejemplo cuando el
 * equipo le pregunta algo sobre esa entrega. En un diario, todos sus registros.
 */
function LoQueEntregaste({ token, mision }: { token: string; mision: MisionPortal }) {
  const [entregas, setEntregas] = useState<{ id: string; entregadaAt: string; contenido: ContenidoVista; archivos: ArchivoVista[] }[] | null>(null);
  useEffect(() => {
    let vivo = true;
    preworkGetMisEntregas({ token, misionId: mision.id })
      .then((r) => { if (vivo) setEntregas(r.entregas ?? []); })
      .catch(() => { if (vivo) setEntregas([]); });
    return () => { vivo = false; };
  }, [token, mision.id, mision.entregas]);
  if (entregas === null) return <p className="mt-4 text-center text-[14px] text-[#8B93A1]">Cargando lo que mandaste…</p>;
  if (entregas.length === 0) return null;
  return (
    <div className="mt-2 space-y-3" data-entregas={entregas.length}>
      <p className="text-[15px] font-semibold text-[#0F3D4D]">Lo que mandaste</p>
      {entregas.map((e) => (
        <div key={e.id} className="rounded-2xl border border-[#E4EAEE] bg-white p-4">
          <p className="text-[12px] text-[#8B93A1]">{fechaMx(e.entregadaAt)}</p>
          <PasosDeEntrega mision={mision} contenido={e.contenido} archivos={e.archivos} />
        </div>
      ))}
    </div>
  );
}

interface EntradaFeed {
  id: string;
  alias: string;
  esMia: boolean;
  contenido: ContenidoVista;
  archivos: ArchivoVista[];
  likes: number;
  meGusta: boolean;
  comentarios: { alias: string; comentario: string; createdAt: string }[];
}

/** En una misión «social», después de entregar se ve lo de los demás (nunca antes, para no sesgar); ver preworkGetFeedSocial.ts. */
function FeedSocial({ token, mision }: { token: string; mision: MisionPortal }) {
  const [entradas, setEntradas] = useState<EntradaFeed[] | null>(null);
  const [comentarios, setComentarios] = useState<Record<string, string>>({});

  const cargar = () => {
    preworkGetFeedSocial({ token, misionId: mision.id }).then((r) => setEntradas(r.entradas ?? [])).catch(() => setEntradas([]));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { cargar(); }, [mision.id]);

  const meGusta = async (respuestaId: string) => {
    setEntradas((prev) => (prev ?? []).map((e) => (e.id === respuestaId ? { ...e, meGusta: !e.meGusta, likes: e.likes + (e.meGusta ? -1 : 1) } : e)));
    try { await preworkReaccionarRespuesta({ token, respuestaId, tipo: 'like' }); } catch { cargar(); }
  };
  const comentar = async (respuestaId: string) => {
    const texto = (comentarios[respuestaId] ?? '').trim();
    if (!texto) return;
    setComentarios((c) => ({ ...c, [respuestaId]: '' }));
    try { await preworkReaccionarRespuesta({ token, respuestaId, comentario: texto }); cargar(); } catch { /* se queda sin mandar; puede reescribirlo */ }
  };

  if (entradas === null) return <p className="mt-4 text-center text-[14px] text-[#8B93A1]">Cargando lo de los demás…</p>;
  if (entradas.length === 0) return <p className="mt-4 text-center text-[14px] text-[#8B93A1]">Todavía nadie más ha contestado.</p>;
  return (
    <div className="mt-2 space-y-3">
      <p className="text-[15px] font-semibold text-[#0F3D4D]">Así contestaron los demás</p>
      {entradas.map((e) => (
        <div key={e.id} className="rounded-2xl border border-[#E4EAEE] bg-white p-4">
          <p className="text-[13px] font-bold text-[#0F3D4D]">{e.esMia ? 'Tú' : e.alias}</p>
          <PasosDeEntrega mision={mision} contenido={e.contenido} archivos={e.archivos} />
          <div className="mt-3 flex items-center gap-3">
            <button type="button" onClick={() => void meGusta(e.id)} className={`text-[14px] font-semibold ${e.meGusta ? 'text-[#0F3D4D]' : 'text-[#8B93A1]'}`}>♥ {e.likes}</button>
          </div>
          {e.comentarios.length > 0 && (
            <div className="mt-2 space-y-1 border-t border-[#F2F7F8] pt-2">
              {e.comentarios.map((c, i) => <p key={i} className="text-[13px] text-[#5B687B]"><b className="text-[#0F3D4D]">{c.alias}:</b> {c.comentario}</p>)}
            </div>
          )}
          <div className="mt-2 flex gap-2">
            <input
              value={comentarios[e.id] ?? ''}
              onChange={(ev) => setComentarios((c) => ({ ...c, [e.id]: ev.target.value }))}
              onKeyDown={(ev) => { if (ev.key === 'Enter') void comentar(e.id); }}
              placeholder="Comentar…"
              className="flex-1 rounded-full border border-[#D5DFE3] px-3 py-1.5 text-[13px] outline-none focus:border-[#0F3D4D]"
            />
            <button type="button" onClick={() => void comentar(e.id)} className="text-[13px] font-semibold text-[#0F3D4D]">Enviar</button>
          </div>
        </div>
      ))}
    </div>
  );
}
