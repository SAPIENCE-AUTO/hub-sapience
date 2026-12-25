/**
 * Avisos al celular (y a la computadora) aunque el Hub esté cerrado: Web Push (docs/avisos.md).
 *
 * Cada aparato donde alguien tocó «Activar avisos» deja aquí su «dirección de avisos» (la suscripción que da el navegador:
 * una URL del servicio de avisos de Google, Apple o Mozilla más dos llaves para cifrar). Para avisar a una persona se le
 * manda a todas sus direcciones. Hoy solo avisan las menciones del chat (src/api/sendMessage.ts).
 *
 * Las llaves (VAPID): la pública la pide la pantalla con getPushConfig para suscribirse; la privada firma cada aviso para
 * que Google o Apple sepan que viene del Hub. **El Hub las crea solo** la primera vez que hacen falta y las guarda en la
 * tabla push_config (una fila; RLS sin políticas, solo el servidor la lee; nadie tiene que verlas ni copiarlas). Si en
 * Render se ponen VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY, mandan esas (VAPID_SUBJECT, opcional: con quién hablar si hay
 * problemas; por omisión, la dirección del Hub). Cambiar las llaves obliga a cada aparato a volver a suscribirse (el Hub
 * lo hace solo al entrar).
 *
 * Las tablas push_subscriptions y push_config no salen de generate.py: las crea server/scripts/add-push-subscriptions.ts
 * (no se ejecuta solo). Si faltan, no hay llaves, la pantalla no ofrece activar y mandar no hace nada; nada truena.
 *
 * Seguridad: la dirección de avisos lleva un token del aparato; no se escribe en registros. El texto del aviso viaja
 * cifrado de punta a punta (solo el aparato lo puede leer).
 */

import webpush from 'web-push';
import { pool } from '../compat';

export const SQL_TABLA_AVISOS = `
create table if not exists push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_email text not null,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  aparato text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_sent_at timestamptz
);
create index if not exists push_subscriptions_user_email_idx on push_subscriptions (lower(user_email));
create table if not exists push_config (
  id int primary key default 1 check (id = 1),
  publica text not null,
  privada text not null,
  created_at timestamptz not null default now()
);
-- Sin políticas: la API pública de Supabase no las puede leer; el servidor del Hub sí (es el dueño de las tablas).
alter table push_subscriptions enable row level security;
alter table push_config enable row level security;
`;

export interface ConfiguracionAvisos {
  publica: string;
  privada: string;
  sujeto: string;
}

const sujetoDe = (env: NodeJS.ProcessEnv) => (env.VAPID_SUBJECT ?? '').trim() || 'https://hub.sapience.com.mx';

/** Las llaves puestas en Render, o null si no están (entonces se usan las que el Hub creó y guardó). */
export function configuracionAvisos(env: NodeJS.ProcessEnv = process.env): ConfiguracionAvisos | null {
  const publica = (env.VAPID_PUBLIC_KEY ?? '').trim();
  const privada = (env.VAPID_PRIVATE_KEY ?? '').trim();
  if (!publica || !privada) return null;
  return { publica, privada, sujeto: sujetoDe(env) };
}

let guardadas: ConfiguracionAvisos | null = null;
export function _olvidarLlavesParaPruebas() { guardadas = null; }

/**
 * Las llaves para mandar avisos: las de Render si están; si no, las que el Hub guardó en push_config, y si todavía no
 * hay, las crea en ese momento (una sola vez: si dos servidores las crean a la vez, se queda la primera). Null solo si
 * falta la tabla (no se ha corrido add-push-subscriptions.ts). La privada nunca sale de aquí hacia la pantalla.
 */
export async function obtenerConfiguracionAvisos(): Promise<ConfiguracionAvisos | null> {
  const deRender = configuracionAvisos();
  if (deRender) return deRender;
  if (guardadas) return guardadas;
  try {
    const leer = () => pool.query(`select publica, privada from push_config where id = 1`);
    let r = await leer();
    if (r.rows.length === 0) {
      const nuevas = webpush.generateVAPIDKeys();
      await pool.query(
        `insert into push_config (id, publica, privada) values (1, $1, $2) on conflict (id) do nothing`,
        [nuevas.publicKey, nuevas.privateKey],
      );
      r = await leer();
    }
    const fila = r.rows[0] as { publica: string; privada: string } | undefined;
    if (!fila) return null;
    guardadas = { publica: fila.publica, privada: fila.privada, sujeto: sujetoDe(process.env) };
    return guardadas;
  } catch (err) {
    console.warn('[avisos] sin llaves (¿falta correr add-push-subscriptions.ts?):', (err as Error).message);
    return null;
  }
}

/** Lo que viaja al aparato. Lo lee public/sw.js. */
export interface Aviso {
  titulo: string;
  cuerpo: string;
  /** Avisos con la misma etiqueta se reemplazan (uno por conversación, no una pila). */
  etiqueta: string;
  /** Al tocarlo: abrir esta conversación o canal del chat. */
  canalDelChat?: string;
  /** Al tocarlo: abrir esta página del Hub (por ejemplo una ODC por aprobar). Solo rutas internas, que empiezan con «/». */
  ruta?: string;
  /** Mostrarlo aunque el Hub esté a la vista (la prueba). Si no, con el Hub a la vista avisa el propio Hub. */
  siempre?: boolean;
}

export interface Suscripcion {
  endpoint: string;
  p256dh: string;
  auth: string;
}

type Enviar = (s: Suscripcion, cuerpo: string, cfg: ConfiguracionAvisos) => Promise<unknown>;

const enviarConWebPush: Enviar = (s, cuerpo, cfg) =>
  webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, cuerpo, {
    vapidDetails: { subject: cfg.sujeto, publicKey: cfg.publica, privateKey: cfg.privada },
    TTL: 60 * 60, // si el aparato está apagado, el aviso espera hasta una hora; después ya no sirve
    urgency: 'high',
  });

// Las pruebas cambian el envío real por uno de mentira.
let enviar: Enviar = enviarConWebPush;
export function _cambiarEnvioParaPruebas(f: Enviar | null) { enviar = f ?? enviarConWebPush; }

const correoNormal = (correo: string) => correo.trim().toLowerCase();

/** Guarda (o pone al día) la dirección de avisos de un aparato. Si el aparato era de otra persona, pasa a quien la manda ahora. */
export async function guardarSuscripcion(correo: string, s: Suscripcion, aparato?: string): Promise<void> {
  await pool.query(
    `insert into push_subscriptions (user_email, endpoint, p256dh, auth, aparato)
     values ($1, $2, $3, $4, $5)
     on conflict (endpoint) do update
       set user_email = excluded.user_email, p256dh = excluded.p256dh, auth = excluded.auth,
           aparato = excluded.aparato, updated_at = now()`,
    [correoNormal(correo), s.endpoint, s.p256dh, s.auth, aparato?.slice(0, 200) ?? null],
  );
}

/** Quita la dirección de avisos de un aparato, solo si es de esa persona. */
export async function borrarSuscripcion(correo: string, endpoint: string): Promise<void> {
  await pool.query(`delete from push_subscriptions where endpoint = $1 and lower(user_email) = $2`, [endpoint, correoNormal(correo)]);
}

export interface ResultadoAviso {
  enviados: number;
  /** Direcciones que el servicio de avisos ya no reconoce (se desinstaló la app o se quitó el permiso): se borran. */
  borrados: number;
  fallidos: number;
  sinConfigurar?: boolean;
}

/** Manda un aviso a todos los aparatos de cada persona. Nunca truena: un problema con avisos no debe tumbar lo que lo disparó. */
export async function avisarA(correos: string[], aviso: Aviso): Promise<ResultadoAviso> {
  const resultado: ResultadoAviso = { enviados: 0, borrados: 0, fallidos: 0 };
  const cfg = await obtenerConfiguracionAvisos();
  if (!cfg) return { ...resultado, sinConfigurar: true };
  const unicos = [...new Set(correos.map(correoNormal).filter(Boolean))];
  if (unicos.length === 0) return resultado;

  let filas: (Suscripcion & { id: string })[] = [];
  try {
    const r = await pool.query(
      `select id, endpoint, p256dh, auth from push_subscriptions where lower(user_email) = any($1::text[])`,
      [unicos],
    );
    filas = r.rows as typeof filas;
  } catch (err) {
    // Lo normal aquí es que todavía no se haya corrido add-push-subscriptions.ts.
    console.warn('[avisos] no se pudieron leer las direcciones de avisos:', (err as Error).message);
    return resultado;
  }

  const cuerpo = JSON.stringify(aviso);
  await Promise.allSettled(filas.map(async (fila) => {
    try {
      await enviar(fila, cuerpo, cfg);
      resultado.enviados++;
      await pool.query(`update push_subscriptions set last_sent_at = now() where id = $1`, [fila.id]).catch(() => {});
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        resultado.borrados++;
        await pool.query(`delete from push_subscriptions where id = $1`, [fila.id]).catch(() => {});
      } else {
        resultado.fallidos++;
        // Sin la dirección (lleva el token del aparato): solo el código.
        console.warn('[avisos] no se pudo mandar un aviso', { status: status ?? null });
      }
    }
  }));
  return resultado;
}

/** Cuántos aparatos tiene activados una persona (para la prueba). */
export async function contarAparatos(correo: string): Promise<number> {
  try {
    const r = await pool.query(`select count(*)::int as n from push_subscriptions where lower(user_email) = $1`, [correoNormal(correo)]);
    return Number((r.rows[0] as { n: number }).n) || 0;
  } catch {
    return 0;
  }
}
