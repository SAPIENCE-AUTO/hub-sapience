// La entrada de los participantes al Prework: liga general, correo y un código de 6 dígitos que llega por correo (sin contraseña).
// Pedido de Sergio (2026-12-10): la liga es la misma para todos; la «cuenta» la crea el equipo al invitar, nunca la persona.
//
//  · Solo recibe código quien está invitado (incluido) a un estudio activo. Si no, se le dice en claro.
//  · El código vale 15 minutos, se guarda como HMAC (nunca el código) y se gasta al entrar; 5 intentos fallidos lo anulan.
//  · No se puede pedir otro antes de 60 segundos (para no inundar un buzón ajeno).
//  · Al entrar por primera vez arranca su «Día 1» (prework_asignaciones.fecha_inicio), igual que antes con la contraseña.
// La sesión que se entrega es el mismo token firmado de siempre (server/preworkAuth.ts), que vale 30 días en ese celular.
//  · El correo del código sale en el idioma del estudio al que está invitada la persona (participanteInvitado lo trae); lo que
//    se le dice en pantalla (MENSAJES) va en el idioma que mande la pantalla o, si no manda, en el del estudio.
import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import { pool } from '../../../server/compat';
import { createSessionToken, secretoDePrework } from '../../../server/preworkAuth';
import { fechaHoyMexico } from '../../../server/preworkDate';
import { idiomaOEspanol, type Idioma } from '../../lib/prework/idioma';
import { EN, ES, PT } from '../../lib/prework/textos';
import { correoDeCodigo, depsCorreo, remitentePrework } from './correo';

export const CODIGO_MINUTOS = 15;
export const CODIGO_ESPERA_SEGUNDOS = 60;
export const CODIGO_INTENTOS = 5;

/** Lo que las pruebas reemplazan: el reloj y el azar (el envío se reemplaza en depsCorreo). */
export const depsCodigo: { ahora: () => Date; generarCodigo: () => string } = {
  ahora: () => new Date(),
  generarCodigo: () => String(randomInt(0, 1_000_000)).padStart(6, '0'),
};

export const normalizarCorreo = (email: string) => email.trim().toLowerCase();

const hashDe = (participanteId: string, codigo: string) => createHmac('sha256', secretoDePrework()).update(`${participanteId}:${codigo}`).digest('hex');

interface Fila {
  id: string; nombre: string; email: string;
  codigo_hash: string | null; codigo_expira: Date | string | null; codigo_intentos: number; codigo_pedido_at: Date | string | null;
  /** El idioma del estudio activo al que está invitada (el de la invitación más reciente si está en varios). */
  idioma: string | null;
}

/**
 * La persona, si existe y está invitada (incluida) a algún estudio activo, con el idioma de ese estudio; quien fue excluida o
 * cuyo estudio se apagó no entra. Si está en varios estudios activos manda el de la invitación más reciente.
 */
export async function participanteInvitado(email: string): Promise<(Fila & { idioma: Idioma }) | null> {
  const { rows } = await pool.query<Fila>(
    `select p.id, p.nombre, p.email, p.codigo_hash, p.codigo_expira, p.codigo_intentos, p.codigo_pedido_at,
            (select e.idioma
               from prework_asignaciones a join prework_estudios e on e.id = a.prework_estudio_id
              where a.prework_participante_id = p.id and a.incluido = true and e.activo = true
              order by a.invitado_at desc nulls last, a.created_at desc
              limit 1) as idioma
     from prework_participantes p
     where lower(p.email) = $1
       and exists (
         select 1 from prework_asignaciones a join prework_estudios e on e.id = a.prework_estudio_id
         where a.prework_participante_id = p.id and a.incluido = true and e.activo = true
       )
     limit 1`,
    [email],
  );
  return rows[0] ? { ...rows[0], idioma: idiomaOEspanol(rows[0].idioma) } : null;
}

export type ResultadoPedir =
  | { enviado: true; idioma: Idioma }
  | { enviado: false; motivo: 'no_invitado' }
  | { enviado: false; motivo: 'falla_envio'; idioma: Idioma }
  | { enviado: false; motivo: 'espera'; esperaSegundos: number; idioma: Idioma };

/** Manda el código al correo, en el idioma del estudio (`idioma` en lo que devuelve). Nunca revela el código ni lo deja en registros. */
export async function pedirCodigo(emailRaw: string): Promise<ResultadoPedir> {
  const email = normalizarCorreo(emailRaw);
  const p = await participanteInvitado(email);
  if (!p) return { enviado: false, motivo: 'no_invitado' };

  const ahora = depsCodigo.ahora();
  if (p.codigo_pedido_at) {
    const hace = (ahora.getTime() - new Date(p.codigo_pedido_at).getTime()) / 1000;
    if (hace < CODIGO_ESPERA_SEGUNDOS) return { enviado: false, motivo: 'espera', esperaSegundos: Math.ceil(CODIGO_ESPERA_SEGUNDOS - hace), idioma: p.idioma };
  }

  const codigo = depsCodigo.generarCodigo();
  const expira = new Date(ahora.getTime() + CODIGO_MINUTOS * 60_000);
  await pool.query(
    `update prework_participantes set codigo_hash = $2, codigo_expira = $3, codigo_intentos = 0, codigo_pedido_at = $4 where id = $1`,
    [p.id, hashDe(p.id, codigo), expira.toISOString(), ahora.toISOString()],
  );
  const { asunto, html } = correoDeCodigo({ nombre: p.nombre, codigo, minutos: CODIGO_MINUTOS, idioma: p.idioma });
  try {
    await depsCorreo.enviar({ desde: remitentePrework(), para: p.email, asunto, html });
  } catch (e) {
    // El código queda guardado por si el correo sí salió y Outlook solo contestó mal; quien no lo recibe pide otro en un minuto.
    console.error('[prework] no se pudo mandar el código', { error: (e as Error).message });
    return { enviado: false, motivo: 'falla_envio', idioma: p.idioma };
  }
  return { enviado: true, idioma: p.idioma };
}

export type ResultadoEntrar =
  | { ok: true; token: string; participante: { id: string; nombre: string; email: string } }
  | { ok: false; motivo: 'invalido' | 'vencido' | 'bloqueado'; intentosRestantes?: number };

/** Comprueba el código y entrega la sesión. Un código correcto se gasta; uno vencido o agotado pide otro. */
export async function entrarConCodigo(emailRaw: string, codigoRaw: string): Promise<ResultadoEntrar> {
  const email = normalizarCorreo(emailRaw);
  const codigo = codigoRaw.replace(/\D/g, '');
  const p = await participanteInvitado(email);
  // Sin persona o sin código pedido se contesta lo mismo que un código mal tecleado: no se dice quién está invitado por aquí.
  if (!p || !p.codigo_hash || !p.codigo_expira) return { ok: false, motivo: 'invalido' };

  const ahora = depsCodigo.ahora();
  if (new Date(p.codigo_expira).getTime() < ahora.getTime()) {
    await pool.query(`update prework_participantes set codigo_hash = null, codigo_expira = null where id = $1`, [p.id]);
    return { ok: false, motivo: 'vencido' };
  }
  if (p.codigo_intentos >= CODIGO_INTENTOS) {
    await pool.query(`update prework_participantes set codigo_hash = null, codigo_expira = null where id = $1`, [p.id]);
    return { ok: false, motivo: 'bloqueado' };
  }

  const esperado = Buffer.from(p.codigo_hash, 'hex');
  const recibido = Buffer.from(hashDe(p.id, codigo), 'hex');
  const coincide = codigo.length === 6 && esperado.length === recibido.length && timingSafeEqual(esperado, recibido);
  if (!coincide) {
    const intentos = p.codigo_intentos + 1;
    if (intentos >= CODIGO_INTENTOS) {
      await pool.query(`update prework_participantes set codigo_hash = null, codigo_expira = null, codigo_intentos = $2 where id = $1`, [p.id, intentos]);
      return { ok: false, motivo: 'bloqueado' };
    }
    await pool.query(`update prework_participantes set codigo_intentos = $2 where id = $1`, [p.id, intentos]);
    return { ok: false, motivo: 'invalido', intentosRestantes: CODIGO_INTENTOS - intentos };
  }

  await pool.query(
    `update prework_participantes set codigo_hash = null, codigo_expira = null, codigo_intentos = 0, ultimo_acceso_at = $2 where id = $1`,
    [p.id, ahora.toISOString()],
  );
  // «Día 1» de las misiones relativas: arranca solo la primera vez que entra, no lo fija el equipo.
  await pool.query(
    `update prework_asignaciones set fecha_inicio = $2 where prework_participante_id = $1 and incluido = true and fecha_inicio is null`,
    [p.id, fechaHoyMexico()],
  );
  return { ok: true, token: createSessionToken(p.id), participante: { id: p.id, nombre: p.nombre, email: p.email } };
}

export type MotivoCodigo = keyof typeof ES.motivo;

/** Lo que se le dice en pantalla a la persona por cada motivo, por idioma (en lenguaje llano, sin detalles técnicos). */
export const MENSAJES: Record<Idioma, Record<MotivoCodigo, string>> = { es: ES.motivo, en: EN.motivo, pt: PT.motivo };
