// Los correos que el Prework le manda a los participantes: la invitación y el código para entrar. Salen por Outlook (Microsoft
// Graph) desde el buzón de sesiones, el mismo del NDA; PREWORK_SEND_AS_EMAIL lo cambia sin tocar el código.
import { enviarPorOutlook, type EnvioCorreo } from '../nda/outlook';

export const PREWORK_REMITENTE_POR_DEFECTO = 'sesiones@sapience.com.mx';
export const remitentePrework = () => process.env.PREWORK_SEND_AS_EMAIL?.trim() || PREWORK_REMITENTE_POR_DEFECTO;

/** Dónde entran los participantes: la liga general (la misma para todos), en el dominio de los participantes. */
export const urlDelPortal = () => process.env.PREWORK_PUBLIC_URL?.trim() || 'https://sharpli.mx/prework';

/** El envío real; las pruebas lo reemplazan para que nada salga a internet. */
export const depsCorreo: { enviar: EnvioCorreo } = { enviar: enviarPorOutlook };

const LOGO_URL = 'https://qmqtjfhifzxvnhiyifyh.supabase.co/storage/v1/object/public/zite-uploads/branding/sapience-logo.png';

const escapar = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function marco(titulo: string, cuerpo: string): string {
  return `<!doctype html>
<html lang="es">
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

/** El código para entrar. Vale 15 minutos y se teclea en la misma pantalla donde se pidió. */
export function correoDeCodigo(o: { nombre: string; codigo: string; minutos: number }): { asunto: string; html: string } {
  const codigo = o.codigo.replace(/\D/g, '');
  return {
    asunto: `Tu código para entrar: ${codigo}`,
    html: marco('Tu código para entrar', `
          <p style="margin:0; color:#111827; font-size:15px;">Hola ${escapar(o.nombre)},</p>
          <p style="margin:12px 0 0; color:#374151; font-size:15px;">Escribe este código en la pantalla donde lo pediste:</p>
          <p style="margin:20px 0; text-align:center; font-size:34px; font-weight:700; letter-spacing:8px; color:#0F3D4D;">${codigo}</p>
          <p style="margin:0; color:#6B7280; font-size:13px;">Vale ${o.minutos} minutos. Si no lo pediste, ignora este correo.</p>`),
  };
}

/** La invitación a un estudio: entra con su correo en la liga general y le llega un código. */
export function correoDeInvitacion(o: { nombre: string; estudioNombre: string; proyectoNombre: string; url: string }): { asunto: string; html: string } {
  return {
    asunto: `Te invitamos a ${o.estudioNombre}`,
    html: marco('Tienes actividades nuevas', `
          <p style="margin:0; color:#111827; font-size:15px;">Hola ${escapar(o.nombre)},</p>
          <p style="margin:12px 0 0; color:#374151; font-size:15px;">
            Te invitamos a participar en <b>${escapar(o.estudioNombre)}</b> (${escapar(o.proyectoNombre)}). Durante unos días te iremos
            pidiendo actividades cortas desde tu celular: una foto, una nota de voz, un par de preguntas.
          </p>
          <p style="margin:12px 0 0; color:#374151; font-size:15px;">Entra con este mismo correo y te mandamos un código; no necesitas contraseña.</p>
          <div style="text-align:center; padding:20px 0 4px;">
            <a href="${escapar(o.url)}" style="display:inline-block; background:#F4C025; color:#0A303D; text-decoration:none; font-weight:700; padding:12px 28px; border-radius:8px;">Entrar</a>
          </div>
          <p style="margin:12px 0 0; color:#6B7280; font-size:13px; text-align:center;">${escapar(o.url.replace(/^https?:\/\//, ''))}</p>`),
  };
}

/** El aviso de que hoy hay una actividad nueva (lo manda server/scripts/send-prework-reminders.ts). */
export function correoDeRecordatorio(o: { nombre: string; misionTitulo: string; estudioNombre: string; url: string }): { asunto: string; html: string } {
  return {
    asunto: `Nueva actividad — ${o.estudioNombre}`,
    html: marco('Nueva actividad hoy', `
          <p style="margin:0; color:#111827; font-size:15px;">Hola ${escapar(o.nombre)},</p>
          <p style="margin:12px 0 0; color:#374151; font-size:15px;">Ya está disponible <b>${escapar(o.misionTitulo)}</b> en <b>${escapar(o.estudioNombre)}</b>.</p>
          <div style="text-align:center; padding:20px 0 4px;">
            <a href="${escapar(o.url)}" style="display:inline-block; background:#F4C025; color:#0A303D; text-decoration:none; font-weight:700; padding:12px 28px; border-radius:8px;">Entrar</a>
          </div>`),
  };
}
