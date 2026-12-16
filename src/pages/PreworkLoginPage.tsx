import { useEffect, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { preworkEntrarConCodigo, preworkPedirCodigo } from 'zite-endpoints-sdk';
import { PREWORK_IDIOMA_KEY, formatearSegundos, idiomaDeEntrada, mensajeDeError } from '@/lib/prework/portal';
import { textos } from '@/lib/prework/textos';
import { BOTON_PRIMARIO, CAMPO, ENLACE, Marco, TextoError, guardarIdioma, useDocumentoDelPortal } from '@/components/prework/portal/comun';

export const PREWORK_TOKEN_KEY = 'prework_token';
export const PREWORK_NOMBRE_KEY = 'prework_nombre';
export const PREWORK_CORREO_KEY = 'prework_correo';

type Paso = 'correo' | 'codigo';

/**
 * Entrada del portal del participante (sharpli.mx/prework, ver docs/prework.md): la misma liga para todos. La persona escribe
 * el correo al que la invitaron, le llega un código de 6 dígitos por correo y lo teclea aquí mismo; no hay contraseña. La
 * sesión (token firmado, 30 días) se guarda en el celular y la usan /prework y /prework/mision/:id. Página pública, hermana de
 * <Layout>: nunca pasa por useAuth() (esa es la sesión del equipo).
 *
 * El idioma (español, inglés o portugués): manda el `?idioma=` de la liga (la invitación lo trae cuando el estudio no es en
 * español); si no viene, lo guardado en este celular; si no, el del navegador (idiomaDeEntrada). Se guarda en localStorage para
 * que Hoy y la actividad abran igual; después de entrar, gana el idioma del estudio.
 */
export default function PreworkLoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [idioma] = useState(() => idiomaDeEntrada({ search: location.search, guardado: localStorage.getItem(PREWORK_IDIOMA_KEY), navegador: navigator.language }));
  const t = textos(idioma);
  const [paso, setPaso] = useState<Paso>('correo');
  const [email, setEmail] = useState(() => localStorage.getItem(PREWORK_CORREO_KEY) ?? '');
  const [codigo, setCodigo] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [espera, setEspera] = useState(0);

  useDocumentoDelPortal(idioma, t.tituloPortal);
  useEffect(() => { guardarIdioma(idioma); }, [idioma]);
  useEffect(() => { if (localStorage.getItem(PREWORK_TOKEN_KEY)) navigate('/prework', { replace: true }); }, [navigate]);

  // La cuenta regresiva para pedir otro código (el servidor también la cuida: un minuto entre códigos).
  useEffect(() => {
    if (espera <= 0) return;
    const id = window.setInterval(() => setEspera((s) => (s <= 1 ? 0 : s - 1)), 1000);
    return () => window.clearInterval(id);
  }, [espera]);

  const pedir = async (e?: FormEvent) => {
    e?.preventDefault();
    const correo = email.trim().toLowerCase();
    if (!correo) { setError(t.escribeTuCorreo); return; }
    setError('');
    setOcupado(true);
    try {
      const r = await preworkPedirCodigo({ email: correo, idioma });
      if (r.enviado) {
        setPaso('codigo');
        setCodigo('');
        setAviso(t.codigoEnviadoA(correo));
        setEspera(60);
      } else if (r.motivo === 'espera') {
        // Ya tiene un código en su buzón (quizá recargó la página): que lo teclee, y que pueda pedir otro cuando pase el minuto.
        setPaso('codigo');
        setAviso(r.mensaje ?? t.yaMandamosCodigo);
        setEspera(r.esperaSegundos ?? 60);
      } else {
        setError(r.mensaje ?? t.noPudimosMandarCodigo);
      }
    } catch (err) {
      setError(mensajeDeError(err, t.noPudimosMandarCodigoConexion));
    }
    setOcupado(false);
  };

  const entrar = async (e: FormEvent) => {
    e.preventDefault();
    const digitos = codigo.replace(/\D/g, '');
    if (digitos.length !== 6) { setError(t.escribeLos6); return; }
    setError('');
    setOcupado(true);
    try {
      const r = await preworkEntrarConCodigo({ email: email.trim().toLowerCase(), codigo: digitos, idioma });
      localStorage.setItem(PREWORK_TOKEN_KEY, r.token);
      localStorage.setItem(PREWORK_NOMBRE_KEY, r.participante?.nombre ?? '');
      localStorage.setItem(PREWORK_CORREO_KEY, email.trim().toLowerCase());
      navigate('/prework', { replace: true });
      return;
    } catch (err) {
      setError(mensajeDeError(err, t.noPudimosEntrar));
    }
    setOcupado(false);
  };

  return (
    <Marco
      arriba={
        <div className="pt-6">
          <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-[#F4C025]">Sapience</p>
          <h1 className="mt-1 text-[26px] font-bold leading-tight">{t.tituloPortal}</h1>
          <p className="mt-2 text-[15px] text-white/75">{t.entradaIntro}</p>
        </div>
      }
    >
      <div className="rounded-2xl border border-[#E4EAEE] bg-white p-5 shadow-sm">
        {paso === 'correo' ? (
          <form onSubmit={pedir} className="space-y-4" noValidate>
            <label className="block">
              <span className="mb-1.5 block text-[14px] font-semibold text-[#0F3D4D]">{t.tuCorreo}</span>
              <input
                autoFocus
                type="email"
                inputMode="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t.ejemploCorreo}
                className={CAMPO}
              />
            </label>
            <TextoError>{error}</TextoError>
            <button type="submit" disabled={ocupado} className={BOTON_PRIMARIO}>
              {ocupado ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
              {ocupado ? t.mandando : t.mandarmeCodigo}
            </button>
            <p className="text-center text-[13px] text-[#8B93A1]">{t.revisaSpam}</p>
          </form>
        ) : (
          <form onSubmit={entrar} className="space-y-4" noValidate>
            {aviso && <p className="rounded-xl bg-[#F2F7F8] px-3 py-2.5 text-[14px] text-[#0F3D4D]">{aviso}</p>}
            <label className="block">
              <span className="mb-1.5 block text-[14px] font-semibold text-[#0F3D4D]">{t.codigoDe6}</span>
              <input
                autoFocus
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={7}
                value={codigo}
                onChange={(e) => setCodigo(e.target.value.replace(/[^\d ]/g, ''))}
                placeholder="000000"
                className={`${CAMPO} text-center text-[26px] font-bold tracking-[0.3em]`}
              />
            </label>
            <TextoError>{error}</TextoError>
            <button type="submit" disabled={ocupado} className={BOTON_PRIMARIO}>
              {ocupado ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
              {ocupado ? t.entrando : t.entrar}
            </button>
            <div className="flex items-center justify-between pt-1 text-[14px]">
              <button type="button" disabled={ocupado || espera > 0} onClick={() => void pedir()} className={`${ENLACE} disabled:no-underline disabled:opacity-60`}>
                {espera > 0 ? t.pedirOtroCodigoEn(formatearSegundos(espera)) : t.pedirOtroCodigo}
              </button>
              <button type="button" onClick={() => { setPaso('correo'); setError(''); setAviso(''); }} className="text-[14px] text-[#5B687B]">{t.cambiarCorreo}</button>
            </div>
          </form>
        )}
      </div>
    </Marco>
  );
}
