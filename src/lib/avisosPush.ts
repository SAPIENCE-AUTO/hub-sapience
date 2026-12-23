import { deletePushSubscription, getPushConfig, savePushSubscription, sendTestPush } from 'zite-endpoints-sdk';
import { abiertoComoApp } from './appInstalable';
import { llaveEnBytes } from './avisosLlave';

// Avisos del Hub en este aparato (Web Push, docs/avisos.md): suscribirse, guardar la dirección en el servidor, renovarla y probar.
// La pantalla (components/chat/AvisosEnEsteAparato.tsx y el letrero del chat) solo llama a estas funciones.

/** Se dispara cuando se activan los avisos (desde el letrero o el botón), para que el otro se ponga al día. */
export const EVENTO_AVISOS = 'hub-avisos-cambio';

export type EstadoAvisos =
  | 'no-soportado' // este navegador no tiene avisos
  | 'instalar' // iPhone o iPad en Safari: los avisos solo llegan con el Hub instalado en la pantalla de inicio
  | 'sin-configurar' // el servidor no tiene llaves (faltan las tablas de avisos)
  | 'bloqueado' // la persona (o el navegador) bloqueó las notificaciones del Hub
  | 'por-activar'
  | 'activados';

export type ResultadoActivar = 'activados' | 'solo-escritorio' | 'bloqueado' | 'no-soportado' | 'instalar' | 'error';

const esIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function avisosSoportados(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && typeof Notification !== 'undefined';
}

function mismaLlave(sub: PushSubscription, llave: Uint8Array): boolean {
  const actual = sub.options?.applicationServerKey;
  if (!actual) return true; // no se puede saber: se deja como está
  const a = new Uint8Array(actual);
  return a.length === llave.length && a.every((b, i) => b === llave[i]);
}

/** Algo para reconocer el aparato en la base (no es dato personal: tipo de aparato y si es la app instalada). */
function describirAparato(): string {
  const ua = navigator.userAgent;
  const que = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) || esIphone() ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Otro';
  return `${que}${abiertoComoApp() ? ' (app)' : ' (navegador)'}`;
}

async function registro(): Promise<ServiceWorkerRegistration> {
  const ya = await navigator.serviceWorker.getRegistration('/');
  if (!ya) await navigator.serviceWorker.register('/sw.js');
  return navigator.serviceWorker.ready;
}

async function guardar(sub: PushSubscription): Promise<void> {
  const j = sub.toJSON();
  if (!j.endpoint || !j.keys?.p256dh || !j.keys?.auth) throw new Error('Suscripción incompleta');
  await savePushSubscription({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, aparato: describirAparato() });
}

// Lo que se deja listo antes del toque: el iPhone solo pide permiso si la suscripción se pide en el mismo toque, sin esperar
// nada antes (ni la llave ni el service worker).
let listo: { reg: ServiceWorkerRegistration; llave: Uint8Array } | null = null;

/** Revisa cómo están los avisos en este aparato y deja todo listo para activarlos con un toque. */
export async function estadoDeAvisos(): Promise<EstadoAvisos> {
  const iphoneSinInstalar = esIphone() && !abiertoComoApp();
  if (!iphoneSinInstalar && !avisosSoportados()) return 'no-soportado';
  let llavePublica: string | null = null;
  try {
    llavePublica = (await getPushConfig({})).llavePublica ?? null;
  } catch {
    return 'sin-configurar';
  }
  if (!llavePublica) return 'sin-configurar';
  if (iphoneSinInstalar) return 'instalar';
  if (Notification.permission === 'denied') return 'bloqueado';
  const reg = await registro();
  const llave = llaveEnBytes(llavePublica);
  listo = { reg, llave };
  const sub = await reg.pushManager.getSubscription();
  if (sub && Notification.permission === 'granted' && mismaLlave(sub, llave)) {
    await guardar(sub).catch(() => {});
    return 'activados';
  }
  return 'por-activar';
}

/**
 * Activa los avisos. Hay que llamarla directo desde el toque de la persona (onClick), sin esperar nada antes: así el
 * navegador muestra la pregunta de permiso. Si el servidor no tiene llaves (faltan las tablas de avisos), solo pide el
 * permiso de las notificaciones del escritorio (lo que el chat hacía antes).
 */
export function activarAvisosDesdeUnToque(): Promise<ResultadoActivar> {
  if (esIphone() && !abiertoComoApp()) return Promise.resolve('instalar');
  if (!avisosSoportados()) return Promise.resolve('no-soportado');
  if (!listo) {
    return Notification.requestPermission().then((p) => (p === 'granted' ? 'solo-escritorio' : 'bloqueado'));
  }
  const { reg, llave } = listo;
  return reg.pushManager
    .subscribe({ userVisibleOnly: true, applicationServerKey: llave })
    .then(guardar)
    .then(() => 'activados' as const)
    .catch(() => (Notification.permission === 'denied' ? 'bloqueado' : 'error'));
}

/** Al entrar al Hub: si este aparato ya dio permiso, renueva (o crea) su dirección de avisos sin preguntar nada. */
export async function renovarAvisosSiHayPermiso(): Promise<void> {
  try {
    if (!avisosSoportados() || Notification.permission !== 'granted') return;
    if (esIphone() && !abiertoComoApp()) return;
    const { llavePublica } = await getPushConfig({});
    if (!llavePublica) return;
    const reg = await registro();
    const llave = llaveEnBytes(llavePublica);
    let sub = await reg.pushManager.getSubscription();
    if (sub && !mismaLlave(sub, llave)) {
      await deletePushSubscription({ endpoint: sub.endpoint }).catch(() => {});
      await sub.unsubscribe().catch(() => {});
      sub = null;
    }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: llave });
    await guardar(sub);
  } catch {
    /* sin avisos el Hub funciona igual */
  }
}

/** Manda un aviso de prueba a todos mis aparatos. */
export async function probarAviso(): Promise<{ enviados: number; aparatos: number; sinConfigurar: boolean }> {
  return sendTestPush({});
}
