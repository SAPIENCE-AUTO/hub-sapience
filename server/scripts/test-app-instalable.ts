// Pruebas del Hub como app instalable (docs/app-instalable.md): el archivo de la app y sus íconos, el service worker que
// no guarda nada en el teléfono, que solo se arma en el dominio del Hub (nunca en sharpli.mx ni en la liga de
// «Compartir») y cómo se reconoce una versión nueva publicada.
// uso: node server/node_modules/.bin/tsx server/scripts/test-app-instalable.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const raiz = path.resolve(import.meta.dirname, '../..');
const leer = (r: string) => fs.readFileSync(path.join(raiz, r), 'utf8');
const sharp = createRequire(path.join(raiz, 'server/package.json'))('sharp');

let n = 0;
let fallas = 0;
async function prueba(nombre: string, fn: () => void | Promise<void>) {
  n++;
  try {
    await fn();
    console.log(`ok   ${nombre}`);
  } catch (e) {
    fallas++;
    console.log(`FALLA ${nombre}: ${(e as Error).message.split('\n')[0]}`);
  }
}

const manifest = JSON.parse(leer('public/manifest.webmanifest'));

await prueba('el archivo de la app se instala como app propia, con nombre, inicio y colores del Hub', () => {
  assert.equal(manifest.name, 'Hub Sapience');
  assert.equal(manifest.short_name, 'Hub');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.match(manifest.theme_color, /^#[0-9A-Fa-f]{6}$/);
  assert.match(manifest.background_color, /^#[0-9A-Fa-f]{6}$/);
});

await prueba('los íconos existen y miden lo que dice el archivo (192, 512 y el recortable de Android)', async () => {
  const propositos = new Set<string>();
  for (const icono of manifest.icons as { src: string; sizes: string; purpose: string }[]) {
    const archivo = path.join(raiz, 'public', icono.src);
    assert.ok(fs.existsSync(archivo), `falta ${icono.src}`);
    const { width, height } = await sharp(archivo).metadata();
    assert.equal(`${width}x${height}`, icono.sizes, icono.src);
    propositos.add(`${icono.sizes} ${icono.purpose}`);
  }
  for (const debe of ['192x192 any', '512x512 any', '512x512 maskable']) assert.ok(propositos.has(debe), `falta ${debe}`);
  const apple = await sharp(path.join(raiz, 'public/app/apple-touch-icon.png')).metadata();
  assert.equal(`${apple.width}x${apple.height}`, '180x180');
});

await prueba('el service worker no guarda nada en el teléfono (nadie se queda con una versión vieja)', () => {
  const sw = leer('public/sw.js').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(sw, /caches\.|addEventListener\(\s*['"]fetch['"]/);
  assert.match(sw, /skipWaiting/);
});

await prueba('solo se arma en el dominio del Hub: sharpli.mx no carga marcaDelHub ni la app', () => {
  const main = leer('src/main.tsx').replace(/\/\/.*$/gm, ''); // sin los comentarios
  const [formularios, hub] = main.split('} else {');
  assert.doesNotMatch(formularios, /marcaDelHub|appInstalable/);
  assert.match(hub, /import\('\.\/marcaDelHub'\)/);
  assert.match(leer('src/marcaDelHub.ts'), /prepararAppInstalable\(\);[\s\S]*vigilarVersionNueva\(\);/);
  assert.doesNotMatch(leer('index.html'), /manifest|apple-touch-icon/);
});

// Las funciones del navegador se prueban con un document mínimo.
const cabeza: { tag: string; attrs: Record<string, string> }[] = [];
const registrados: string[] = [];
(globalThis as any).location = { pathname: '/operacion/proyectos', href: 'https://hub.ejemplo.test/operacion/proyectos' };
(globalThis as any).document = {
  createElement: (tag: string) => ({ tag, attrs: {} as Record<string, string>, setAttribute(k: string, v: string) { this.attrs[k] = v; }, appendChild() {} }),
  createTextNode: (t: string) => t, // sonner mete su hoja de estilos al cargarse
  head: { appendChild: (el: { tag: string; attrs: Record<string, string> }) => { if (el.tag !== 'style') cabeza.push(el); } },
};
Object.defineProperty(globalThis, 'navigator', { value: { serviceWorker: { register: async (u: string) => { registrados.push(u); } } }, configurable: true });
const { prepararAppInstalable, archivoPrincipal } = await import('../../src/lib/appInstalable');

await prueba('en el Hub agrega el archivo de la app, el ícono del iPhone y el color de la barra', () => {
  cabeza.length = 0;
  prepararAppInstalable();
  const busca = (tag: string, k: string, v: string) => cabeza.find((e) => e.tag === tag && e.attrs[k] === v);
  assert.equal(busca('link', 'rel', 'manifest')?.attrs.href, '/manifest.webmanifest');
  assert.equal(busca('link', 'rel', 'apple-touch-icon')?.attrs.href, '/app/apple-touch-icon.png');
  assert.equal(busca('meta', 'name', 'theme-color')?.attrs.content, manifest.theme_color);
  assert.ok(busca('meta', 'name', 'apple-mobile-web-app-capable'));
});

await prueba('en la liga de «Compartir» (gente de fuera) no se ofrece instalar el Hub', () => {
  cabeza.length = 0;
  (globalThis as any).location.pathname = '/shared/abc123';
  prepararAppInstalable();
  assert.equal(cabeza.length, 0);
  (globalThis as any).location.pathname = '/operacion/proyectos';
});

await prueba('reconoce el archivo principal publicado para saber si hay versión nueva', () => {
  const html = '<script type="module" crossorigin src="/assets/index-DeUIv6XT.js"></script><link rel="modulepreload" href="/assets/rolldown-runtime-C0FnF6B9.js">';
  assert.equal(archivoPrincipal(html), '/assets/index-DeUIv6XT.js');
  assert.equal(archivoPrincipal('<script type="module" src="/src/main.tsx"></script>'), null); // en local no hay versión
  assert.notEqual(archivoPrincipal(html), archivoPrincipal(html.replace('DeUIv6XT', 'Xy12Ab_-')));
});

const { limpiarCodigo, codigoCompleto, mensajeAlPedirCodigo, MINUTOS_DEL_CODIGO } = await import('../../src/lib/accesoConCodigo');

await prueba('se entra con el código del correo en todos lados, sin crear cuentas nuevas', () => {
  const login = leer('src/pages/LoginPage.tsx');
  assert.match(login, /verifyOtp\(\{ email, token: limpiarCodigo\(codigo\), type: 'email' \}\)/);
  assert.match(login, /shouldCreateUser: false/);
  assert.doesNotMatch(login, /abiertoComoApp|comoApp &&/); // ya no depende de si es la app
  assert.doesNotMatch(login, /Enviar enlace|enlace de acceso/);
});

await prueba('el código acepta lo que la persona pega con espacios o guiones', () => {
  assert.equal(limpiarCodigo(' 123 456 '), '123456');
  assert.equal(limpiarCodigo('123-456'), '123456');
  assert.ok(codigoCompleto('123 456'));
  assert.ok(!codigoCompleto('12345'));
  assert.ok(!codigoCompleto('abcdef'));
});

await prueba('los errores al pedir el código salen en español llano', () => {
  assert.equal(mensajeAlPedirCodigo({ status: 429, message: 'For security purposes, you can only request this after 42 seconds.' }), 'Espera un minuto antes de pedir otro código.');
  assert.match(mensajeAlPedirCodigo({ status: 422, message: 'Signups not allowed for otp' }), /no tiene acceso al Hub/);
  assert.match(mensajeAlPedirCodigo({ status: 500, message: 'Error sending magic link email' }), /No pudimos mandar el código/);
});

await prueba('la plantilla del correo trae el código y ya no la liga', () => {
  const correo = leer('docs/correo-de-acceso.html').replace(/<!--[\s\S]*?-->/g, '');
  assert.match(correo, /\{\{ \.Token \}\}/);
  assert.doesNotMatch(correo, /ConfirmationURL/);
  assert.match(correo, /<html lang="es">/);
});

await prueba('la pantalla y el correo dicen lo mismo de cuánto dura el código (5 minutos)', () => {
  assert.equal(MINUTOS_DEL_CODIGO, 5);
  const correo = leer('docs/correo-de-acceso.html').replace(/<!--[\s\S]*?-->/g, '');
  assert.match(correo, new RegExp(`Vence en ${MINUTOS_DEL_CODIGO} minutos`));
  assert.doesNotMatch(correo, /1 hora/);
  assert.match(leer('src/pages/LoginPage.tsx'), /Vence en \{MINUTOS_DEL_CODIGO\} minutos/);
});

console.log(`\n${n - fallas}/${n} pruebas pasan`);
process.exit(fallas ? 1 : 0);
