// Los correos que el Prework le manda a los participantes: la invitación, el código para entrar y el aviso de cada mañana. Salen por
// Outlook (Microsoft Graph) desde el buzón de sesiones, el mismo del NDA; PREWORK_SEND_AS_EMAIL lo cambia sin tocar el código.
// Cada correo va en el idioma del estudio (src/lib/prework/idioma.ts; los textos en src/lib/prework/textos.ts; español si no se
// dice): el <html lang>, el asunto y el cuerpo. El remitente y el logo no cambian.
import type { TipoAviso } from '../../lib/prework/avisos';
import type { Idioma } from '../../lib/prework/idioma';
import { textos } from '../../lib/prework/textos';
import { enviarPorOutlook, type EnvioCorreo } from '../nda/outlook';

export const PREWORK_REMITENTE_POR_DEFECTO = 'sesiones@sapience.com.mx';
export const remitentePrework = () => process.env.PREWORK_SEND_AS_EMAIL?.trim() || PREWORK_REMITENTE_POR_DEFECTO;

/**
 * Dónde entran los participantes: la liga general (la misma para todos), en el dominio de los participantes. Cuando el estudio
 * no es en español lleva `?idioma=en` o `?idioma=pt`, para que la pantalla de entrada ya abra en ese idioma.
 */
export const urlDelPortal = (idioma: Idioma = 'es') => {
  const base = process.env.PREWORK_PUBLIC_URL?.trim() || 'https://sharpli.mx/prework';
  if (idioma === 'es') return base;
  return `${base}${base.includes('?') ? '&' : '?'}idioma=${idioma}`;
};

/** El envío real; las pruebas lo reemplazan para que nada salga a internet. */
export const depsCorreo: { enviar: EnvioCorreo } = { enviar: enviarPorOutlook };

const LOGO_URL = 'https://qmqtjfhifzxvnhiyifyh.supabase.co/storage/v1/object/public/zite-uploads/branding/sapience-logo.png';

const escapar = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function marco(titulo: string, cuerpo: string, idioma: Idioma): string {
  return `<!doctype html>
<html lang="${idioma}">
<head><meta charset="utf-8" /></head>
<body style="margin:0; padding:0; background:#eef1f5; font-family:Arial, sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f5;">
    <tr><td align="center" style="padding:32px 16px;">
      <table role="presentation" width="480" cellpadding="0" cellspacing="0" style="background:#fff; border-radius:12px; overflow:hidden; border:1px solid #E4E9F0;">
        <tr><td style="background:#0F3D4D; padding:24px 32px;">
          <div style="color:#fff; font-size:20px; font-weight:700;">${titulo}</div>
        </td></tr>
        <tr><td style="padding:24px 32px;">${cuerpo}</td></tr>
        <tr><td style="background:#F9FAFB; padding:20px 32px; text-align:center; border-top:1px solid #E9EDF3;">
          <img src="${LOGO_URL}" alt="Sapience" width="120" style="display:block; margin:0 auto;">
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

const botonEntrar = (url: string, texto: string) => `
          <div style="text-align:center; padding:20px 0 4px;">
            <a href="${escapar(url)}" style="display:inline-block; background:#F4C025; color:#0A303D; text-decoration:none; font-weight:700; padding:12px 28px; border-radius:8px;">${texto}</a>
          </div>`;

/** El código para entrar. Vale 15 minutos y se teclea en la misma pantalla donde se pidió. */
export function correoDeCodigo(o: { nombre: string; codigo: string; minutos: number; idioma?: Idioma }): { asunto: string; html: string } {
  const idioma = o.idioma ?? 'es';
  const t = textos(idioma);
  const codigo = o.codigo.replace(/\D/g, '');
  return {
    asunto: t.correoCodigoAsunto(codigo),
    html: marco(t.correoCodigoTitulo, `
          <p style="margin:0; color:#111827; font-size:15px;">${escapar(t.correoHola(o.nombre))}</p>
          <p style="margin:12px 0 0; color:#374151; font-size:15px;">${t.correoCodigoEscribe}</p>
          <p style="margin:20px 0; text-align:center; font-size:34px; font-weight:700; letter-spacing:8px; color:#0F3D4D;">${codigo}</p>
          <p style="margin:0; color:#6B7280; font-size:13px;">${t.correoCodigoVale(o.minutos)}</p>`, idioma),
  };
}

/** La invitación a un estudio: entra con su correo en la liga general y le llega un código. */
export function correoDeInvitacion(o: { nombre: string; estudioNombre: string; proyectoNombre: string; url: string; idioma?: Idioma }): { asunto: string; html: string } {
  const idioma = o.idioma ?? 'es';
  const t = textos(idioma);
  return {
    asunto: t.correoInvitacionAsunto(o.estudioNombre),
    html: marco(t.correoInvitacionTitulo, `
          <p style="margin:0; color:#111827; font-size:15px;">${escapar(t.correoHola(o.nombre))}</p>
          <p style="margin:12px 0 0; color:#374151; font-size:15px;">
            ${t.correoInvitacionParrafo(`<b>${escapar(o.estudioNombre)}</b>`, escapar(o.proyectoNombre))}
          </p>
          <p style="margin:12px 0 0; color:#374151; font-size:15px;">${t.correoInvitacionSinContrasena}</p>${botonEntrar(o.url, t.correoBotonEntrar)}
          <p style="margin:12px 0 0; color:#6B7280; font-size:13px; text-align:center;">${escapar(o.url.replace(/^https?:\/\//, ''))}</p>`, idioma),
  };
}

/**
 * El recordatorio de cada mañana (src/serverUtils/prework/avisos.ts; la regla en src/lib/prework/avisos.ts): lo que se abre hoy,
 * lo que le falta (con lo de hoy en el mismo correo) o que todavía no entra. Uno al día como máximo, con la liga general.
 */
export function correoDeAviso(o: {
  tipo: TipoAviso; nombre: string; estudioNombre: string; pendientes: string[]; abreHoy: string[]; url: string; idioma?: Idioma;
}): { asunto: string; html: string } {
  const idioma = o.idioma ?? 'es';
  const t = textos(idioma);
  const estudio = `<b>${escapar(o.estudioNombre)}</b>`;
  const hola = `
          <p style="margin:0; color:#111827; font-size:15px;">${escapar(t.correoHola(o.nombre))}</p>`;
  const parrafo = (html: string) => `
          <p style="margin:12px 0 0; color:#374151; font-size:15px;">${html}</p>`;
  const lista = (titulos: string[]) => `
          <ul style="margin:8px 0 0; padding-left:20px; color:#111827; font-size:15px;">${titulos.map((x) => `<li style="margin:4px 0;"><b>${escapar(x)}</b></li>`).join('')}</ul>`;
  let asunto: string;
  let titulo: string;
  let cuerpo: string;
  if (o.tipo === 'no_entra') {
    asunto = t.avisoNoEntraAsunto(o.estudioNombre);
    titulo = t.avisoNoEntraTitulo;
    cuerpo = hola + parrafo(t.avisoNoEntraParrafo(estudio)) + parrafo(escapar(t.correoInvitacionSinContrasena));
  } else if (o.tipo === 'te_falta') {
    asunto = t.avisoTeFaltaAsunto(o.estudioNombre, o.pendientes.length);
    titulo = t.avisoTeFaltaTitulo(o.pendientes.length);
    cuerpo = hola + parrafo(t.avisoTeFaltaParrafo(estudio)) + lista(o.pendientes)
      + (o.abreHoy.length ? parrafo(escapar(t.avisoTambienHoy)) + lista(o.abreHoy) : '');
  } else {
    asunto = t.avisoSeAbreAsunto(o.estudioNombre, o.abreHoy.length);
    titulo = t.avisoSeAbreTitulo(o.abreHoy.length);
    cuerpo = hola + parrafo(t.avisoSeAbreParrafo(estudio)) + lista(o.abreHoy);
  }
  const direccion = `
          <p style="margin:12px 0 0; color:#6B7280; font-size:13px; text-align:center;">${escapar(o.url.replace(/^https?:\/\//, ''))}</p>`;
  return { asunto, html: marco(escapar(titulo), cuerpo + botonEntrar(o.url, t.correoBotonEntrar) + direccion, idioma) };
}
