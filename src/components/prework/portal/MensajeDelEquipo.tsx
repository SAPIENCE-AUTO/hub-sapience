import { useState } from 'react';
import { Loader2, MessageCircle } from 'lucide-react';
import { preworkMarcarSeguimientosLeidos, preworkResponderSeguimiento } from 'zite-endpoints-sdk';
import { fechaMx } from '@/lib/nda';
import { mensajeDeError, type SeguimientoPortal } from '@/lib/prework/portal';
import { CAMPO, ENLACE, TextoError } from './comun';

/**
 * Un mensaje del equipo (follow-up) como lo ve la persona: el texto, cuándo llegó, su respuesta si ya contestó o la caja
 * para contestar. Con `conEntendido` (los mensajes generales en «Hoy») también puede darlo por leído sin contestar; dentro
 * de una misión no hace falta, porque abrirla ya los marca como leídos.
 */
export function MensajeDelEquipo({ s, token, conEntendido, onCambio }: {
  s: SeguimientoPortal;
  token: string;
  conEntendido?: boolean;
  onCambio: (nuevo: SeguimientoPortal) => void;
}) {
  const [texto, setTexto] = useState('');
  const [editando, setEditando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');

  const responder = async () => {
    const t = texto.trim();
    if (!t || enviando) return;
    setEnviando(true);
    setError('');
    try {
      const r = await preworkResponderSeguimiento({ token, seguimientoId: s.id, respuesta: t });
      onCambio({ ...s, leido: true, respuestaParticipante: t, respondidoAt: r.respondidoAt });
      setTexto('');
      setEditando(false);
    } catch (e) {
      setError(mensajeDeError(e, 'No se pudo mandar tu respuesta. Revisa tu conexión e inténtalo de nuevo.'));
    } finally {
      setEnviando(false);
    }
  };

  const entendido = async () => {
    if (enviando) return;
    setEnviando(true);
    setError('');
    try {
      await preworkMarcarSeguimientosLeidos({ token, ids: [s.id] });
      onCambio({ ...s, leido: true });
    } catch (e) {
      setError(mensajeDeError(e, 'No se pudo marcar. Inténtalo de nuevo.'));
    } finally {
      setEnviando(false);
    }
  };

  const mostrarCaja = !s.respuestaParticipante || editando;
  return (
    <div className={`rounded-2xl border px-4 py-3 ${s.leido && !conEntendido ? 'border-[#E4EAEE] bg-white' : 'border-[#F4C025] bg-[#FFF8E1]'}`} data-mensaje={s.id}>
      <p className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.08em] text-[#5B687B]">
        <MessageCircle className="h-3.5 w-3.5" />Mensaje del equipo
      </p>
      <p className="mt-1 whitespace-pre-wrap text-[15px] leading-relaxed text-[#0F3D4D]">{s.mensaje}</p>
      <p className="mt-1 text-[12px] text-[#8B93A1]">{fechaMx(s.createdAt)}</p>

      {s.respuestaParticipante && !editando && (
        <div className="mt-3 rounded-xl bg-[#F2F7F8] px-3 py-2">
          <p className="text-[12px] font-semibold text-[#5B687B]">Tu respuesta</p>
          <p className="whitespace-pre-wrap text-[14px] text-[#0F3D4D]">{s.respuestaParticipante}</p>
          <button type="button" onClick={() => { setTexto(s.respuestaParticipante ?? ''); setEditando(true); }} className={`mt-1 ${ENLACE}`}>Cambiar mi respuesta</button>
        </div>
      )}

      {mostrarCaja && (
        <div className="mt-3 space-y-2">
          <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={3} placeholder="Escribe tu respuesta…" className={CAMPO} aria-label="Tu respuesta" />
          <TextoError>{error}</TextoError>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <button
              type="button"
              onClick={() => void responder()}
              disabled={enviando || !texto.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#F4C025] px-4 py-2.5 text-[14px] font-bold text-[#0A303D] disabled:opacity-50"
            >
              {enviando && <Loader2 className="h-4 w-4 animate-spin" />}{editando ? 'Guardar' : 'Contestar'}
            </button>
            {editando && <button type="button" onClick={() => { setEditando(false); setTexto(''); }} className={ENLACE}>Dejar la de antes</button>}
            {conEntendido && !s.leido && !editando && (
              <button type="button" onClick={() => void entendido()} disabled={enviando} className={ENLACE}>Entendido, sin contestar</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
