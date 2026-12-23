# Avisos al celular (y a la computadora)

Cuando alguien te menciona en el chat del Hub, o te escribe en un chat directo (1 a 1), te llega una notificación al
celular o a la computadora **aunque tengas el Hub cerrado**. Por ahora solo avisa el chat: las menciones (Sergio, 23 de
diciembre de 2026: «de momento debería mandar notificación en las menciones del chat») y, desde el mismo día, los
mensajes 1 a 1 aunque no te mencionen (Luis le escribió 1 a 1 y le llegó a Chrome pero no al celular). En los canales de
proyecto y en los grupos solo avisa la mención, para que el celular no suene con cada mensaje. Los demás avisos se
agregan sobre esta misma base.

**Sonido del chat en el iPhone:** el mp3 se toca con Web Audio, no con un `<audio>`. Con `<audio>` el iPhone lo
mostraba como una canción en la pantalla bloqueada y el Centro de control, e ignoraba el volumen
(`src/lib/chatNotifications.ts`).

Va encima del Hub instalable (`docs/app-instalable.md`): el service worker (`public/sw.js`) es el que recibe los avisos.

## Cómo se activan

- **En el chat**, el ícono del celular junto a la campana: con punto ámbar, «Activar avisos en este aparato»; con punto
  verde, ya están activos y tocarlo manda un aviso de prueba. El letrero de arriba del chat («Activa los avisos para
  enterarte cuando te mencionen…») hace lo mismo.
- **En el celular**, la campana solo se ve dentro de una conversación, así que arriba de la lista del chat sale la tarjeta
  «Avisos de menciones» con «Activar avisos» (se va sola al activarlos; con la X no vuelve a salir) y el ícono del celular
  junto a la lupa (Sergio, 23 dic 2026: «¿dónde está la campanita?»).
- Cada aparato se activa por separado (el celular, la computadora del trabajo…). El navegador pregunta una vez.
- **iPhone:** solo con el Hub instalado (Safari → «Compartir» → «Agregar a inicio») y abierto desde el ícono; iOS 16.4 o
  más nuevo. En Safari normal el botón explica cómo instalarlo.
- **Android:** en Chrome o en la app instalada (comparten el permiso).
- Si el aparato ya había dado permiso de notificaciones al Hub, se activa solo al entrar, sin preguntar.

## Qué llega y cuándo

- El mismo título y texto que la notificación del escritorio del chat (`construirNotificacion` en `src/lib/chatAvisos.ts`):
  «Ana López en #PRJ-001», «Ana López en Equipo Campo» o solo «Ana López» en un directo, y «Te mencionó: …».
- Uno por conversación: si llegan varios de la misma, el nuevo reemplaza al anterior.
- Tocarlo abre el Hub en esa conversación (`/chat?abrir=<canal>` con el Hub cerrado; con el Hub abierto, el service worker
  se lo pide a la pantalla). Usa el mismo pedido que la notificación del escritorio (`chat-open-request`).
- **Con el Hub a la vista no llega doble:** avisa el propio chat (su sonido y su notificación). En el iPhone sí se muestra
  siempre, porque si un aviso llega y no se muestra, Apple deja de mandarlos.
- Quien escribe no se avisa a sí mismo. Un mensaje sin mención no manda nada.
- Lo que se silencia en el chat (la campana de cada conversación) vive en cada navegador y el servidor no lo sabe: una
  mención en una conversación silenciada sí manda aviso al celular.
- Si el aparato está apagado, el aviso espera hasta una hora; después ya no llega.

## Las piezas

- `server/avisos/push.ts`: guarda la «dirección de avisos» de cada aparato y manda los avisos con la librería `web-push`
  (en `server/package.json`). Un aparato que ya no existe (se desinstaló la app o se quitó el permiso) se borra solo.
  Nunca truena: un problema con avisos no tumba el envío del mensaje. La dirección lleva un token del aparato y no se
  escribe en registros; el texto del aviso viaja cifrado y solo el aparato lo puede leer.
- `src/api/sendMessage.ts`: al detectar una mención (`@Nombre Apellido`, la misma regla que ya marcaba `hasMention`),
  manda el aviso sin esperar la respuesta.
- Endpoints: `getPushConfig` (la llave pública), `savePushSubscription`, `deletePushSubscription`, `sendTestPush` («Probar»).
  El correo sale siempre de la sesión.
- Pantalla: `src/lib/avisosPush.ts` (activar, renovar, probar), `src/components/chat/AvisosEnEsteAparato.tsx` (el botón) y
  `src/lib/appInstalable.ts` (abrir la conversación al tocar el aviso y renovar al entrar). **La suscripción se pide
  directo en el toque**, sin esperar nada antes: si no, el iPhone no muestra la pregunta de permiso.
- Tablas `push_subscriptions` (correo, dirección, llaves del aparato, tipo de aparato, último envío) y `push_config` (las
  llaves del Hub). No salen de `generate.py`: las crea `server/scripts/add-push-subscriptions.ts`, que **no se ejecuta
  solo** y va antes de subir el código. Tienen RLS encendido y sin políticas: la API pública de Supabase no las puede
  leer; el servidor sí.

## Las llaves

Los avisos se firman con un par de llaves (VAPID). **El Hub las crea solo** la primera vez que hacen falta y las guarda
en la tabla `push_config` (una sola fila; RLS sin políticas: solo el servidor la lee). Nadie tiene que generarlas,
verlas ni copiarlas (Sergio, 23 dic 2026, desde el celular: «¿cómo puedo generar las keys aquí?»). La pública la entrega
`getPushConfig` a la pantalla (así funciona Web Push); la privada nunca sale del servidor ni se escribe en registros.

Si algún día se quieren llaves propias, se ponen `VAPID_PUBLIC_KEY` y `VAPID_PRIVATE_KEY` en las variables del servicio
`hub-sapience-api` de Render (opcional `VAPID_SUBJECT`; por omisión, la dirección del Hub) y mandan esas. Cambiar las
llaves obliga a cada aparato a volver a suscribirse; el Hub lo hace solo la próxima vez que la persona entra.

## Pruebas

`server/scripts/test-avisos.ts` (21): las llaves que el Hub crea una sola vez y nunca entrega la privada, guardar el aparato con el correo de la sesión y pasarlo de persona, solo https,
sin tablas no se manda nada, la mención avisa a quien mencionaron en todos sus aparatos (y no a quien escribe ni a quien
no mencionaron), en un directo avisa a la otra persona sin mención (un solo aviso si además la mencionan), en un grupo sin mención no avisa, título de grupo, aparatos vencidos se borran, la dirección no sale en registros, «Probar», el service
worker (Hub cerrado, Hub a la vista, iPhone, tocar el aviso) y que el botón pida la suscripción directo en el toque.

## Pendiente

- Otros avisos (tareas asignadas, órdenes de compra por aprobar, follow-ups de Prework…): `avisarA(correos, aviso)` desde
  el endpoint que corresponda.
- Respetar lo silenciado en el chat también en el celular.
