import { atenderAvisos, prepararAppInstalable, vigilarVersionNueva } from './lib/appInstalable';

/**
 * El título y el ícono del Hub. index.html no los trae porque en el dominio de
 * los participantes (sharpli.mx) no deben aparecer, ni siquiera en el código
 * que se descarga: main.tsx carga este archivo solo para el Hub.
 */
document.title = 'Hub Sapience';
for (const [type, href, sizes] of [['image/svg+xml', '/favicon.svg'], ['image/png', '/favicon-32.png', '32x32']]) {
  const link = Object.assign(document.createElement('link'), { rel: 'icon', type, href });
  if (sizes) link.setAttribute('sizes', sizes);
  document.head.appendChild(link);
}

// El Hub como app instalable: ícono, color y service worker, y el aviso de «versión nueva» (src/lib/appInstalable.ts).
prepararAppInstalable();
vigilarVersionNueva();
// Los avisos al celular: abrir la conversación al tocar uno y renovar la dirección de avisos (docs/avisos.md).
atenderAvisos();

export {};
