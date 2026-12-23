import { toast } from 'sonner';

// El Hub como app instalable (docs/app-instalable.md). Lo llama marcaDelHub.ts, que solo corre en el dominio del Hub:
// en sharpli.mx (participantes) no se carga nada de esto.

/** Páginas del Hub que abren personas de fuera (la liga de «Compartir»): ahí no se ofrece instalar el Hub. */
function esPaginaDeFuera(ruta: string): boolean {
  return ruta.startsWith('/shared/');
}

function agregarAlHead(etiqueta: string, atributos: Record<string, string>) {
  const el = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(atributos)) el.setAttribute(k, v);
  document.head.appendChild(el);
}

/** ¿El Hub está abierto desde el ícono instalado (sin barra del navegador)? */
export function abiertoComoApp(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(display-mode: standalone)').matches === true
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** El archivo de la app, el ícono para el iPhone y el color de la barra; registra el service worker. */
export function prepararAppInstalable() {
  if (esPaginaDeFuera(location.pathname)) return;
  agregarAlHead('link', { rel: 'manifest', href: '/manifest.webmanifest' });
  agregarAlHead('link', { rel: 'apple-touch-icon', href: '/app/apple-touch-icon.png' });
  agregarAlHead('meta', { name: 'theme-color', content: '#0B3041' });
  agregarAlHead('meta', { name: 'apple-mobile-web-app-capable', content: 'yes' });
  agregarAlHead('meta', { name: 'mobile-web-app-capable', content: 'yes' });
  agregarAlHead('meta', { name: 'apple-mobile-web-app-title', content: 'Hub' });
  if (import.meta.env?.PROD && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* sin service worker el Hub funciona igual */ });
  }
}

// ── «Hay una versión nueva del Hub» ──────────────────────────────────────────────────────────────────────────────
// Una app instalada casi nunca se recarga: se queda abierta días. Cuando vuelve a la pantalla (o cada 10 minutos) se
// compara el archivo principal publicado con el que está corriendo; si cambió, un aviso con «Actualizar». No recarga
// sola para no perder lo que la persona esté escribiendo.

const PRINCIPAL = /\/assets\/index-[A-Za-z0-9_-]+\.js/;

/** El nombre del archivo principal dentro de un index.html (o null si no hay, como en local). Exportada para las pruebas. */
export function archivoPrincipal(html: string): string | null {
  return html.match(PRINCIPAL)?.[0] ?? null;
}

function archivoCorriendo(): string | null {
  for (const s of Array.from(document.scripts)) {
    const m = s.src && archivoPrincipal(new URL(s.src, location.href).pathname);
    if (m) return m;
  }
  return null;
}

export function vigilarVersionNueva() {
  const corriendo = archivoCorriendo();
  if (!corriendo) return; // en local no hay archivo con nombre de versión
  let avisado = false;
  let ultimaRevision = 0;
  const revisar = async () => {
    if (avisado || document.visibilityState !== 'visible' || Date.now() - ultimaRevision < 60_000) return;
    ultimaRevision = Date.now();
    try {
      const publicado = archivoPrincipal(await (await fetch('/', { cache: 'no-store' })).text());
      if (!publicado || publicado === corriendo) return;
      avisado = true;
      toast('Hay una versión nueva del Hub', {
        description: 'Actualiza cuando termines lo que estás haciendo.',
        duration: Infinity,
        action: { label: 'Actualizar', onClick: () => location.reload() },
      });
    } catch { /* sin conexión: se vuelve a intentar después */ }
  };
  document.addEventListener('visibilitychange', () => { void revisar(); });
  window.setInterval(() => { void revisar(); }, 10 * 60_000);
}

// ── Avisos (docs/avisos.md) ──────────────────────────────────────────────────────────────────────────────────────────
// Tocar un aviso abre esa conversación del chat. Con el Hub cerrado llega como /chat?abrir=<canal>; con el Hub abierto,
// como mensaje del service worker. En los dos casos se deja el pedido donde ChatPage ya lo busca (sessionStorage
// «chat-open-request», el mismo que usa la notificación del escritorio).

/** El canal que pide abrir la dirección (?abrir=...), o null. Exportada para las pruebas. */
export function pedidoDeAbrirChat(busqueda: string): string | null {
  const canal = new URLSearchParams(busqueda).get('abrir');
  return canal && canal.length <= 200 ? canal : null;
}

function pedirAbrirChat(canal: string) {
  try { sessionStorage.setItem('chat-open-request', JSON.stringify({ channel: canal, at: Date.now() })); } catch { /* ignore */ }
  window.dispatchEvent(new CustomEvent('chat-open-request'));
}

export function atenderAvisos() {
  if (esPaginaDeFuera(location.pathname)) return;
  if (location.pathname === '/chat') {
    const canal = pedidoDeAbrirChat(location.search);
    if (canal) {
      history.replaceState(history.state, '', '/chat');
      pedirAbrirChat(canal);
    }
  }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (e) => {
      const d = e.data as { tipo?: string; canal?: unknown } | null;
      if (d?.tipo !== 'abrir-chat' || typeof d.canal !== 'string') return;
      if (location.pathname !== '/chat') {
        // El router del Hub escucha popstate: así cambia de página sin recargar.
        history.pushState(null, '', '/chat');
        window.dispatchEvent(new PopStateEvent('popstate'));
      }
      pedirAbrirChat(d.canal);
    });
  }
  // Al entrar con sesión: si este aparato ya dio permiso, renueva (o crea) su dirección de avisos sin preguntar nada.
  void import('./supabaseClient').then(({ supabase }) => {
    let hecho = false;
    supabase.auth.onAuthStateChange((_evento, sesion) => {
      if (!sesion || hecho) return;
      hecho = true;
      window.setTimeout(() => { void import('./avisosPush').then((m) => m.renovarAvisosSiHayPermiso()); }, 4000);
    });
  }).catch(() => { /* sin avisos el Hub funciona igual */ });
}
