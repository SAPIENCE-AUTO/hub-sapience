# El Hub como app instalable

El Hub se instala en el celular (y en la computadora) como una app: queda con su ícono, se abre sin la barra del
navegador y es el mismo Hub de siempre, así que cada cambio que se sube llega solo, sin tiendas ni versiones que
publicar. Zite lo traía (`pwaSettings`) y se perdió al salir de Zite; se rehízo el 23 de diciembre de 2026.

Los avisos (notificaciones) van después, sobre esta misma base: el service worker es la pieza que los recibirá.

## Cómo se instala

- **Android (Chrome):** abrir `hub.sapience.com.mx`, menú ⋮ → «Instalar app» (o «Agregar a la pantalla principal»).
  La app comparte la sesión con Chrome: si ya entraste en Chrome, la app ya entra.
- **iPhone (Safari):** abrir `hub.sapience.com.mx` en Safari → botón «Compartir» → «Agregar a inicio».
  En el iPhone la app guarda su sesión aparte de Safari: la primera vez hay que entrar desde la app, con el código.
- **Computadora (Chrome o Edge):** el ícono de instalar en la barra de direcciones.

## Las piezas

- `public/manifest.webmanifest`: nombre («Hub Sapience», «Hub» bajo el ícono), colores y los íconos.
- `public/app/`: los íconos, sacados de `public/favicon.svg` (la marca del Hub). El «maskable» lleva más aire porque
  Android lo recorta en círculo o en gota. Si cambia la marca, se vuelven a sacar de ahí mismo.
- `public/sw.js`: el service worker. **A propósito no guarda nada en el teléfono**: todo se pide al servidor como en el
  navegador, para que nadie se quede con una versión vieja.
- `src/lib/appInstalable.ts`: pone el archivo de la app, el ícono del iPhone y el color de la barra, y registra el
  service worker. Lo llama `src/marcaDelHub.ts`, que solo corre en el dominio del Hub: en `sharpli.mx` (participantes)
  no se carga nada de esto, y en la liga de «Compartir» (`/shared/...`, gente de fuera) tampoco se ofrece instalar.
- **«Hay una versión nueva del Hub»:** una app instalada casi nunca se recarga. Cuando vuelve a la pantalla (o cada 10
  minutos) compara el archivo principal publicado con el que está corriendo; si cambió, sale un aviso con «Actualizar».
  No recarga sola para no perder lo que la persona esté escribiendo.

## Entrar con el código del correo (todos, desde el 23 de diciembre de 2026)

Antes se entraba con una liga en el correo. Ahora **todos entran con un código de 6 dígitos**: se escribe el correo,
«Enviarme el código», llega el correo con el código y se escribe en la misma pantalla (`LoginPage.tsx`,
`supabase.auth.verifyOtp`; la lógica sin React en `src/lib/accesoConCodigo.ts`). Igual en el navegador, en la
computadora y en la app instalada. Por qué:

- En el iPhone la app instalada guarda su sesión aparte de Safari, y la liga del correo se abre en Safari: la app se
  quedaba sin entrar.
- Outlook (y otros correos de empresa) a veces abre las ligas por su cuenta para revisarlas y la deja usada antes de
  que la persona la toque.
- En el celular, la liga abierta desde la app de Outlook se queda en el navegador interno de Outlook.

Sigue sin poder entrar nadie que no esté dado de alta en la tabla de usuarios (`shouldCreateUser: false`; si el correo
no existe, el aviso dice «Ese correo no tiene acceso al Hub»). «Mandar otro código» pide uno nuevo (Supabase deja uno
por minuto); el anterior deja de servir.

**El código vence en 5 minutos** (Sergio, 23 dic 2026). Lo decide Supabase: Authentication → Sign In / Providers →
Email → «Email OTP Expiration» = 300 (segundos; antes 3600, una hora). La pantalla y el correo lo dicen con
`MINUTOS_DEL_CODIGO` (`src/lib/accesoConCodigo.ts`) y el texto de `docs/correo-de-acceso.html`: si se cambia el
tiempo, se cambian los tres. Si los correos empiezan a llegar tarde y el código ya llega vencido, subirlo a 10.

**El correo vive en Supabase, no en el código:** Authentication → Email Templates → «Magic Link». La plantilla nueva,
con el código grande y sin liga, está en `docs/correo-de-acceso.html` (se pega completa; asunto: «Tu código para entrar
al Hub»). **Se pega después de publicar la pantalla nueva**, no antes: la pantalla vieja no tiene dónde escribir el
código. Mientras tanto no pasa nada: con la plantilla vieja el correo trae la liga, y la liga sigue sirviendo
(`emailRedirectTo` se conserva).

Cuando se conecte la entrada con la cuenta de Microsoft (pendiente, ver CLAUDE.md §2) se revisa si el código se queda
como segunda forma de entrar.

## Pruebas

`server/scripts/test-app-instalable.ts` (12): el archivo de la app y el tamaño de cada ícono, que el service worker no
guarde nada, que solo se arme en el dominio del Hub y nunca en la liga de «Compartir», cómo se reconoce una versión
nueva, la entrada con código (lo pegado con espacios o guiones, los avisos en español, sin crear cuentas) y que la
plantilla del correo traiga el código y no la liga, y que la pantalla y el correo digan lo mismo de cuánto dura.
