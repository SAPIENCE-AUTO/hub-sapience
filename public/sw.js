// Service worker del Hub como app instalable (docs/app-instalable.md).
//
// A propósito NO guarda nada en el teléfono: cada vez que se abre el Hub se pide todo al servidor, igual que en el
// navegador, así nadie se queda con una versión vieja. Sirve para que el Hub se instale como app y es la pieza que
// después recibirá los avisos (push) cuando se configuren.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
