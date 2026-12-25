// Service worker del Hub como app instalable (docs/app-instalable.md) y de los avisos (docs/avisos.md).
//
// A propósito NO guarda nada en el teléfono: cada vez que se abre el Hub se pide todo al servidor, igual que en el
// navegador, así nadie se queda con una versión vieja. Sirve para que el Hub se instale como app y para recibir avisos.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// ── Avisos ──────────────────────────────────────────────────────────────────────────────────────────────────────────
// El servidor (server/avisos/push.ts) manda { titulo, cuerpo, etiqueta, canalDelChat, ruta, siempre }.

const esIphone = () => /iPhone|iPad|iPod/.test(self.navigator.userAgent);

self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    let aviso = {};
    try {
      aviso = event.data ? event.data.json() : {};
    } catch {
      aviso = { cuerpo: event.data ? event.data.text() : '' };
    }
    // Con el Hub a la vista avisa el propio Hub (el chat ya suena y muestra su notificación). En el iPhone se muestra
    // siempre: si un aviso llega y no se muestra, Apple deja de mandarlos.
    const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const aLaVista = ventanas.some((v) => v.visibilityState === 'visible');
    if (aLaVista && !aviso.siempre && !esIphone()) return;
    await self.registration.showNotification(aviso.titulo || 'Hub Sapience', {
      body: aviso.cuerpo || '',
      tag: aviso.etiqueta || 'hub',
      renotify: true,
      icon: '/app/hub-192.png',
      badge: '/app/hub-insignia-96.png',
      data: {
        canalDelChat: aviso.canalDelChat || null,
        // Solo páginas del propio Hub: una ruta que empieza con «/» (y no con «//», que sería otro sitio).
        ruta: typeof aviso.ruta === 'string' && aviso.ruta.startsWith('/') && !aviso.ruta.startsWith('//') ? aviso.ruta : null,
      },
    });
  })());
});

// Tocar el aviso: abre el Hub (o lo trae al frente) en esa conversación del chat o en esa página.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const datos = event.notification.data || {};
  const canal = datos.canalDelChat;
  const ruta = datos.ruta;
  event.waitUntil((async () => {
    const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const ventana = ventanas.find((v) => new URL(v.url).origin === self.location.origin);
    if (ventana) {
      await ventana.focus();
      if (canal) ventana.postMessage({ tipo: 'abrir-chat', canal });
      else if (ruta) {
        try { await ventana.navigate(ruta); } catch { await self.clients.openWindow(ruta); }
      }
      return;
    }
    await self.clients.openWindow(canal ? `/chat?abrir=${encodeURIComponent(canal)}` : (ruta || '/'));
  })());
});
