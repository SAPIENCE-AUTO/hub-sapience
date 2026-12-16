# Prework (actividades previas a la sesión)

Guía viva del módulo **Prework** de Tools: lo que el equipo le pide a los participantes en los días previos a la sesión
(la foto del refri, el desayuno, el anaquel, una nota de voz contando un momento) y lo que el equipo ve de vuelta. Segunda
versión, diciembre de 2026: el prototipo de septiembre nunca se usó con un estudio real; esta versión es la que se puede
poner frente a participantes.

## En una línea

El equipo arma un plan por días con misiones hechas de pasos; cada participante entra con su correo y un código a
`sharpli.mx/prework`, ve solo lo de hoy y contesta desde el celular; el equipo ve las entregas paso por paso.

## Dónde vive

| Pieza | Archivos |
|---|---|
| Catálogo de pasos, validación y días del estudio (lo comparten servidor, celular y panel) | `src/lib/prework/tipos.ts` |
| Plantillas de misiones y el plan de 3 días | `src/lib/prework/plantillas.ts` |
| Entrada con código, misiones, archivos, correos, transcripción y texto para la IA | `src/serverUtils/prework/{codigo,misiones,storage,correo,transcribir,texto}.ts` |
| «Armar con IA»: de los insumos a las misiones (insumos por estudio, el mensaje a la IA, lectura de lo que contesta, referencia del prework) | `src/serverUtils/prework/{ia,insumos}.ts`, `src/serverUtils/prework/skill/prework.md` (lee archivos y reuniones con `src/serverUtils/formularios/insumos.ts`, el mismo lector de los Filtros) |
| Endpoints del participante (públicos, con su token) | `preworkPedirCodigo`, `preworkEntrarConCodigo`, `preworkGetMisiones`, `preworkSubmitRespuesta`, `preworkGetFeedSocial`, `preworkReaccionarRespuesta`, `preworkGetAblyToken` |
| Endpoints del equipo | `getPreworkEstudios`, `createPreworkEstudio`, `updatePreworkEstudio`, `getPreworkMisiones`, `createPreworkMision`, `updatePreworkMision`, `getPreworkRespuestas`, `transcribirPreworkRespuesta`, `analizarPreworkRespuesta`, `analizarPreworkEstudio`, `preworkInvitarParticipantes`, `getPreworkParticipacionStatus`, `getPreworkParticipantesCandidatos`, `generatePreworkPlan` (streaming), `getPreworkInsumos`, `savePreworkInsumos`, tags, seguimientos… |
| Portal del participante (sharpli.mx) | `src/pages/Prework{Login,Home,Mision}Page.tsx`, `src/components/prework/captura/*`, rutas en `src/SoloFormularios.tsx` (y las mismas en `App.tsx` para probar en el dominio del Hub) |
| Panel del equipo (Tools → Prework), cinco secciones | `src/components/project-hub/PreworkPanel.tsx` (las pestañas), `PreworkMisionesTab.tsx` (Plan), `PreworkParticipantesTab.tsx` (Personas), `prework/SeguimientoTab.tsx`, `prework/MaterialTab.tsx`, `prework/AnalisisTab.tsx`; piezas en `prework/*` (`ArmarConIA.tsx` es el panel de insumos y propuesta, `FilaEntrega.tsx`, `AnalisisDelEstudio.tsx`, `EntregaPorPasos.tsx`); la lógica pura (plan por días, seguimiento persona por día, fotos y grabaciones con sus filtros) en `src/lib/prework/panel.ts` |
| Tablas | `server/scripts/add-prework-tables.ts` (las crea) + `server/scripts/add-prework-v2.ts` (esta versión) + `server/scripts/add-prework-v3.ts` (los insumos de «Armar con IA») + `server/scripts/add-prework-v4.ts` (la estrella de inspirador). No salen de `generate.py`. |
| Pruebas | `server/scripts/test-prework.ts` (79 pruebas con PGlite, correo, Storage e IA simulados, datos inventados) y `test-prework-portal.ts` (la lógica pura del celular, 22) |
| Recordatorios por correo | `server/scripts/send-prework-reminders.ts` (a mano, sin cron) |

Quién ve Prework en Tools: `TOOLS_ALLOWED_EMAILS` en `src/pages/ProjectHubPage.tsx` (hoy solo Sergio y Luis).

## Qué se les puede pedir: los 7 tipos de paso

Una **misión** es lo que la persona contesta de una sentada («Tu refri por dentro», «Misión de compra»). Trae un título, una
instrucción, un **estímulo** opcional (una imagen, un texto o una liga que ve antes de contestar) y de 1 a 8 **pasos**. Cada
paso es de un tipo del catálogo y guarda su propia respuesta; así una «misión de compra» es foto del anaquel + qué compraste
(opciones) + por qué (nota de voz), sin un tipo especial para cada combinación.

| Paso | Qué hace la persona | Qué configura el equipo |
|---|---|---|
| **Foto** | Toma 1 a 10 fotos con la cámara o las elige de la galería, con una línea de texto si se pide | cuántas, si la línea no se pide / es opcional / es obligatoria, y la pista del cuadro («¿Qué es lo que nunca falta?») |
| **Nota de voz** | Graba con el micrófono (o sube un audio); se transcribe sola | segundos máximos (15 a 300) |
| **Video corto** | Graba con la cámara o sube un video | segundos máximos (10 a 180, informativo) |
| **Texto** | Escribe | corto o largo, mínimo de palabras |
| **Escala** | Califica del 1 al 5, 7 o 10 y dice por qué si se pide | tope, etiquetas de los extremos, «pedir por qué» |
| **Opciones** | Elige una o varias de una lista, con «Otro» si se permite | la lista, una o varias, tope, «Otro» |
| **Ordenar** | Acomoda una lista de lo que más a lo que menos | la lista y, si acaso, «solo las primeras N» |

Cada paso puede ser obligatorio u opcional. Una misión puede ser un **diario** («permite varias»): la misma persona entrega
las veces que quiera durante el estudio. Y puede ser **social**: los demás participantes ven las entregas (solo después de
entregar la suya, para no sesgar).

**Plantillas** (12, en `plantillas.ts`, para agregar con un clic y corregir): tu refri por dentro, tu desayuno de hoy, un
momento de consumo (diario), el anaquel donde compras, misión de compra, diario de consumo, quién vive contigo, lo que no puede
faltar, la última vez que…, reacción a un concepto (con estímulo), ordena estas marcas, mi semana en 3 fotos. **Armar plan de 3
días** crea de golpe el prework de siempre (Día 1: preséntanos tu casa + el refri; Día 2: el desayuno + un momento; Día 3: el
anaquel + lo que no puede faltar) como borrador, para revisar antes de publicar. Cuando haya preworks reales que hayan salido
bien, de ahí se afinan las plantillas.

## Cómo se programa y qué ve cada quien

- Dos formas de programar una misión (ya estaban en la base): **fecha fija** para todos, o **«Día N»** contado desde el día en
  que cada persona entra por primera vez (`prework_asignaciones.fecha_inicio`, se estampa sola con la primera entrada y no se
  edita). «Hoy» es la fecha de México (`server/preworkDate.ts`); no hay cron: lo que se abre, se abre al consultar.
- El participante ve **«Día N de M»** por estudio y su lista en cuatro partes: hoy, pendientes de otros días, próximas («Se abre
  el…») y entregadas (`agruparMisiones` en `tipos.ts`). Un diario entregado sigue en «hoy». Los borradores no existen para él.
- Una misión que no permite varias se entrega **una sola vez** («Ya entregaste esta actividad»). La validación es la misma en el
  celular y en el servidor (`validarEntrega`): los dos dicen el mismo error.

### Los mensajes del equipo (follow-ups) en el celular

Un follow-up va amarrado a una misión (o a ninguna, si se mandó desde la ficha de la persona). La regla es que **«Hoy» solo avisa
en qué actividades hay mensajes y la persona los lee al abrir la actividad**, junto con lo que mandó, para que entienda de qué le
hablan (`prework_seguimientos.mision_id`; la lógica sin React en `src/lib/prework/portal.ts`: `mensajesPorMision`,
`mensajesDeMision`, `avisoDeMensajes`, `textoDeMensajes`, `textoDeAvisoActividad`, `seAbre`).

- **En «Hoy»**: arriba, una sección «Mensaje(s) del equipo» con una tarjeta dorada por actividad con mensajes nuevos («Tu refri por
  dentro · 1 mensaje nuevo · Ábrela para leerlo y contestar») que abre esa actividad, y, completo, cada mensaje general sin misión,
  con su caja para contestar y «Entendido, sin contestar». Cada tarjeta de actividad lleva además la pastilla «N mensajes nuevos»
  (dorada) o «Mensaje del equipo» (gris, ya leído). Una actividad **entregada o que todavía no se abre se puede tocar si tiene un
  mensaje** (`seAbre`); sin mensaje, no. Cuando no queda nada nuevo, abajo un historial plegado «Mensajes del equipo (N)» con «Sobre:
  misión» y «Tu respuesta: …».
- **Dentro de la actividad** (`PreworkMisionPage.tsx`): los mensajes de esa misión van arriba, el más viejo primero
  (`MensajeDelEquipo.tsx`), y debajo **«Lo que mandaste»** (`preworkGetMisEntregas`, solo lo suyo, con ligas firmadas). Abrirla
  marca sus mensajes como leídos (`preworkMarcarSeguimientosLeidos` con `misionId`; un general se marca por `ids`); la tarjeta
  sigue dorada mientras la tiene abierta. La persona contesta con un texto corto (`preworkResponderSeguimiento`, tope de 2,000
  letras; contestar también es leer; «Cambiar mi respuesta» reemplaza la anterior). Los tres endpoints toman al participante de la
  sesión: nadie lee, marca ni contesta lo de otro.
- **En el panel**: en Seguimiento, debajo del correo de cada persona, cómo va su último follow-up («Follow-up sin ver» en ámbar,
  «Follow-up visto, sin contestar», «Contestó: «…»» en teal, con « · N más»; `textoDeFollowUps` en `panel.ts`), al momento por
  realtime (`seguimiento.leido` y `seguimiento.respondido` en el canal del estudio; una respuesta avisa con un toast). El diálogo
  de follow-up deja elegir la misión entre **«Le faltan»** y **«Ya entregó»** (`misionesParaFollowUp`), y dice dónde lo va a leer
  la persona. El detalle de una entrega lista los follow-ups de esa misión con su estado y la respuesta, y la ficha de la persona,
  todos los suyos. `getPreworkSeguimientos` sirve todo el estudio (sin `participanteId`) o una persona, con `participanteId`,
  `leido`, `respuestaParticipante` y `respondidoAt`.
- No sale correo ni aviso al celular: la persona lo ve cuando tiene el portal abierto (realtime) o cuando vuelve a entrar.

## El panel del equipo: cinco secciones

Tools → Prework → un estudio. Cada sección tiene un solo trabajo, en el orden en que se usa un prework (antes «Entregas»
mezclaba filtros, vistas, segmentación, comparación y el análisis en una misma pantalla):

1. **Plan**: las misiones por día, como tarjetas (`PreworkMisionesTab.tsx`). Dos botones: «Nueva misión» y «Armar ▾» (Armar con
   IA, Armar el plan de 3 días, o una de las 12 plantillas). Publicar, archivar, editar.
2. **Personas**: la liga general, invitar (desde un grupo de Reclutamiento o a mano), quién ya entró, reenviar la invitación, y la
   ficha de cada quien (incluir/excluir, estado, sus entregas, follow-ups).
3. **Seguimiento**: la cuadrícula persona × día (`prework/SeguimientoTab.tsx`, lógica en `armarSeguimiento` de `panel.ts`). Cada
   celda dice si ese día la persona **entregó todo**, **una parte**, lo tiene **pendiente**, **todavía no se le abre** o **no ha
   entrado** (misiones relativas sin fecha de inicio). Una persona va **atrasada** si dejó pendiente un día que se le abrió antes
   de hoy; **al día** si no; **sin entrar** si nunca entró y nada fijo se le abrió; **fuera** si está excluida, pausada o en
   abandono (se ve, pero no cuenta). Arriba, los totales; en cada fila, la estrella de «inspirador» (a quién llevarse a la
   sesión, `prework_asignaciones.inspirador`, se pone y quita con `updatePreworkAsignacion`), «Reenviar invitación» para quien
   no ha entrado y «Follow-up» (sobre una misión que le falta o que ya entregó, o sin misión; ver «Los mensajes del equipo»
   arriba: debajo del correo se ve si lo vio y qué contestó). Solo cuentan las misiones publicadas; un diario entregado
   varias veces cuenta una. En cada fila con entregas, **«Ficha»** abre la ficha de una página de esa persona
   (`prework/FichaDialog.tsx`): sus fotos y lo que dijo, día por día, con su perfil y la estrella, para llevársela a la sesión;
   se ve en la pantalla (un iframe con el mismo HTML del PDF), se imprime o se baja en PDF. Arriba, **«Fichas de todos (PDF)»**
   arma un solo PDF con una hoja por persona, en el orden de la cuadrícula (primero quien va al día; quien está fuera, al final).
4. **Material**: todo lo que ha llegado, por tipo (`prework/MaterialTab.tsx`). **Fotos** en galería (quién, día, «Muy oscura», la
   línea que escribió la persona; clic → en grande con ‹ › y las flechas del teclado, la estrella y «Ver la entrega completa»),
   **Voz y video** (reproductor, transcripción o «Sin sonido» o «Transcribir»), **Texto** (lo escrito, calificado, elegido y
   ordenado, agrupado **por pregunta**: cada paso con sus respuestas una debajo de otra, con el nombre y la estrella; también la
   línea que acompaña a las fotos) y **Todo** (cada entrega completa, la más reciente primero). Los mismos filtros para las
   cuatro vistas: misión, persona, día, perfil de Reclutamiento (género, edad, NSE, región, como en `getPreworkPerfilesEstudio`),
   «Solo inspiradores» y **buscar una palabra en todo el material** (transcripciones, textos, líneas de las fotos, opciones;
   sin acentos ni mayúsculas) (`fotosDeEntregas`, `grabacionesDeEntregas`, `textosDeEntregas`, `agruparPorPregunta`,
   `filtrarMaterial`, `buscarEnMaterial` en `panel.ts`). Las ligas firmadas duran 10 minutos: la pestaña las vuelve a pedir
   cada 9 y, si una venció, la tarjeta dice «La liga venció · Recargar». Arriba a la derecha, **«Bajar ▾»**
   (`prework/Exportar.tsx`) saca lo que está a la vista con los filtros puestos: **Fotos en zip** (carpetas por día y misión,
   cada foto con el nombre de la persona, más `fotos.csv` con quién, día, misión, paso, línea y aviso), **PowerPoint con fotos
   y frases** (por misión: láminas de fotos con quién y su línea, y láminas con las frases de voz, video, texto y escala;
   Montserrat, teal y oro), **Excel de las entregas** (una fila por persona, misión y paso, con su perfil y la estrella, más las
   hojas Personas y Misiones; se arma en el navegador) y **Fichas en PDF** (todas las personas invitadas, sin filtros). El zip, el
   PowerPoint y el PDF los arma el servidor (`src/serverUtils/prework/exportes.ts` y `fichas.ts`, endpoints `exportPreworkFotos`,
   `exportPreworkPowerPoint` y `exportPreworkFichas`, en streaming con avance y «Detener»), los guarda en el bucket privado en
   `prework/exportes/<estudio>/` y contestan una liga firmada que dura una hora y baja con nombre; la pantalla la abre sola y
   deja el botón «Bajar <archivo>» por si el navegador la bloqueó. Topes: 300 fotos por zip o PowerPoint (más, se filtra) y 400
   fotos en las fichas; las fotos se convierten a JPEG de 2000 px rotadas como las tomó el celular (`fotoParaExportar`); una foto
   que no se puede leer va al zip tal cual y no entra al PowerPoint; las muy oscuras no van al PowerPoint. La lógica sin React
   está en `src/lib/prework/exportes.ts` (plan de láminas, nombres de archivo, rutas en el zip, csv), `ficha.ts` (la ficha y su
   HTML) y `excel.ts` (filas y libro).
5. **Análisis**: «Analizar el estudio con IA» con avance y «Detener», y la tarjeta de resultado (`prework/AnalisisTab.tsx`).
   **Se guarda en el estudio** (`prework_estudios.analisis`, `analisis_at`, `analisis_entregas`): al abrir la pestaña se ve el
   último análisis con «Último análisis: <fecha>, con N entregas · M entregas nuevas desde entonces» y el botón pasa a «Volver a
   analizar (M nuevas)» (`getPreworkAnalisis`; `analizarPreworkEstudio` guarda al terminar y, si no puede, lo dice y devuelve el
   análisis igual).

El detalle de una entrega (`RespuestaDetailDialog.tsx`) ya no tiene el estado manual (entregada/revisada/destacada) ni el tag
escrito a mano: quedan las pastillas de tags con su X, los «+ tag» que sugiere la IA, el análisis y el follow-up (con los que ya
se le mandaron sobre esta misión, si los vio y qué contestó). La estrella reemplaza a «destacada».

## Entrar: liga general, correo y código (sin contraseña)

Pedido de Sergio (2026-12-10): nada de ligas personales. La liga es la misma para todos (`https://sharpli.mx/prework`,
`PREWORK_PUBLIC_URL` la cambia) y se pega en el grupo de WhatsApp o va en la invitación por correo.

1. La persona escribe su correo. Si el equipo la invitó a un estudio activo, le llega un **código de 6 dígitos** desde
   `sesiones@sapience.com.mx` (`PREWORK_SEND_AS_EMAIL` lo cambia). Si no: «Este correo no está en ningún estudio, escríbele a la
   persona que te invitó». Nadie de fuera puede crearse una cuenta: la crea el equipo al invitar.
2. Teclea el código en la misma pantalla y entra. La sesión queda abierta en ese celular 30 días (el mismo token firmado de
   antes, `server/preworkAuth.ts`); si cambia de teléfono pide otro código.

Reglas (`src/serverUtils/prework/codigo.ts`): el código vale **15 minutos**, se guarda como HMAC (nunca el código, ni en la base
ni en registros), **5 intentos** fallidos lo anulan, **un minuto** entre un código y otro, y un código bueno se gasta al entrar.
Un código mal tecleado contesta lo mismo que uno vencido o inexistente, sin decir quién está invitado. Quien fue **excluido** del
estudio o cuyo estudio se **apagó** ya no recibe código (y su token viejo tampoco le muestra misiones).

Por qué código y no un link al correo: en el celular el link se abre en el navegador de la app de correo y la persona acaba con
dos pestañas; con el código se queda en la misma pantalla. Por qué sin contraseña: la olvidan y «olvidé mi contraseña» acaba
mandando… un código al correo.

## Archivos: privados

Las fotos, notas de voz y videos van al **bucket privado** `formularios` (el mismo de los Filtros, `PREWORK_BUCKET` lo cambia)
en `prework/<participante>/…`; las imágenes de estímulo del equipo, en `prework/estimulos/…`. `server/upload.ts` los recibe con
el token del participante (fotos, audio y video, 50 MB) o con la sesión del Hub (`folder: 'prework-estimulos'`). El servidor
solo acepta en una entrega rutas de la carpeta de esa persona. El equipo y el feed social los ven con **ligas firmadas de 10
minutos**; nunca hay liga pública. Lo que ya estaba en `zite-uploads/prework/` (público) no se tocó: no había ninguna entrega
real.

## Transcripción e IA

Al entregar, las notas de voz y los videos se transcriben solos en segundo plano (OpenAI `gpt-4o-transcribe` con la llave que
ya tiene el Hub, `ZITE_OPENAI_ACCESS_TOKEN`; sin llave no se transcribe y el botón del panel lo dice). Cada archivo guarda su
texto en `prework_respuestas.archivos[i].transcripcion` y la columna `transcripcion` junta toda la entrega paso por paso
(`textoDeEntrega`). El botón «Transcribir» del panel rehace lo que falte.

**Lo que no se puede leer se marca, no se inventa** (desde el 15-dic-2026; en la primera prueba real una foto casi negra y una
nota sin sonido pasaron sin aviso, el transcriptor «oyó» «Он былем.» y el análisis de entonces, gpt-4o solo con texto, construyó
una «identidad cultural» de eso):

- **Nota sin voz.** El celular mide el volumen mientras graba (`nivelDeMuestras` / `hayVoz` en `src/lib/prework/portal.ts`,
  umbral 0.02 sobre el máximo de la grabación); si no se oyó nada, pide grabar de nuevo y deja «Mandarla así» por si el medidor
  se equivocó. En el servidor, `transcripcionDudosa` (`transcribir.ts`) toma como «sin voz» lo que el transcriptor inventa con
  silencio: texto vacío, otro alfabeto, frases de subtítulos («gracias por ver», «amara.org»), una o dos palabras para 8 segundos
  o más, o la misma palabra repetida. El archivo queda `sinVoz: true` sin transcripción, no se reintenta, el texto de la entrega
  dice «(nota de voz sin sonido: no se escuchó nada)» y el panel «Sin sonido».
- **Foto casi negra.** Al subirla, `server/upload.ts` mide el brillo medio (`revisarFoto` en `fotos.ts`, con sharp; menos de 26
  de 255 = `aviso: 'oscura'`) y el celular pregunta «¿La tomas otra vez?» con «Tomar otra» o «Dejarla así». Si la deja, el aviso
  viaja con la foto (`contenido.pasos[].fotos[].aviso` y `archivos[].aviso`) y el panel la etiqueta «Muy oscura». Una medición
  fallida nunca detiene una subida.

**El análisis con IA ve las fotos** (`src/serverUtils/prework/analisis.ts`, referencia `skill/analisis.md`, Claude
`claude-opus-5-5` o `PREWORK_MODELO_ANALISIS`, esfuerzo medio, con el cliente de los Filtros). Cada entrega va paso por paso:
el texto y las escalas tal cual, las transcripciones entre comillas, y cada foto como imagen (copia JPEG de lado mayor 1024,
`fotoParaIA`), con lo ilegible dicho en claro para que no lo rellene (una foto negra va adjunta «solo para que lo compruebes»).
La referencia prohíbe tomar el título del paso como contenido, inventar rasgos de la persona y las frases de relleno («podría
indicar», «diversidad cultural»). El servidor junta por su cuenta lo que no se pudo leer (`sinLeer`) y lo une a lo que diga la
IA, así que sale aunque la IA lo omita; si una entrega no tiene nada legible, no se llama a la IA y el resumen lo dice.

- `analizarPreworkRespuesta` (botón del detalle): hasta 20 fotos; guarda en `analisis_ai` `{ resumen, porPaso, sinLeer,
  tagsSugeridos, generadoAt, modelo }`. **Ya no marca la entrega «revisada»**: revisar es del equipo.
- `analizarPreworkEstudio` (pestaña Entregas, en streaming con «Detener»): las 300 entregas más recientes y hasta 40 fotos (las
  más recientes; las demás se anuncian sin adjuntar); contesta `{ resumenGeneral, porMision, porPersona, temas, sinLeer,
  alertas }` y no se guarda. Los bloques «Por tag» y «Por sentimiento» del prototipo se quitaron.

## Armar con IA desde los insumos

En el Plan, junto a «Armar plan de 3 días», el botón **«Armar con IA»** abre un panel con los **insumos del estudio**, los
mismos que en los Filtros y en la Muestra: las notas (el brief pegado, o lo que no dicen los archivos), archivos (PDF,
PowerPoint, Word, Excel o imagen, hasta 25 MB, varios de una vez, arrastrados a cualquier parte del panel o elegidos) y las
reuniones de Notetaker con transcripción del proyecto o de su deal (el kick-off, el brief con el cliente). Se guardan por
estudio (`savePreworkInsumos`, un archivo por llamada en base64, tabla `prework_insumos`) y quedan para la próxima vez; las
notas se guardan al salir del campo y la lista no muestra el texto de los archivos (`insumosParaNavegador`). Abajo se eligen
los días (1 a 7, 3 por defecto) y una nota para la IA («queremos ver el refri y el desayuno», «sin nombrar la marca»). Al
pedir «Proponer misiones», `generatePreworkPlan` (streaming, con el latido y el botón «Detener» de las propuestas) lee los
insumos guardados (si no hay nada que leer se niega en claro, sin llamar a la IA) y devuelve **una propuesta**: misiones por
día, cada una ya armada con pasos del catálogo, más lo que la IA asumió. El panel la muestra por día con una palomita por
misión (todas marcadas), el resumen «N misiones en D días · unos M min por persona» y los pasos con sus opciones; «Crear N
como borrador» las crea una por una con `createPreworkMision`, igual que las plantillas, y nada llega al participante hasta
que se publiquen. «Volver a los insumos» regresa al panel sin perder nada.

Cómo lo pide (`src/serverUtils/prework/ia.ts`, con el cliente de Claude de los Filtros, `formularios/claude.ts`): el mensaje
es una lista de bloques armada por `contenidoDeInsumos` (`formularios/insumos.ts`): los PDF van completos como documento y
las imágenes como imagen (la IA los lee tal cual, con tablas y fotos), y las notas, el texto del Word, del PowerPoint y del
Excel y las transcripciones van juntos en un bloque de texto con caché (más de 600,000 caracteres pide quitar algo); al final
va el pedido (`promptPlan`): los días, la nota, el nombre del proyecto y el estudio, el formato JSON con los 7 tipos y las 12
plantillas como ejemplos. El system prompt es `skill/prework.md`, la referencia de lo que es un buen prework de Sapience (qué
recibe el participante, la tabla de los 7 tipos, cómo se combinan: la foto va primero y la voz antes del texto, escala y
ordenar solo para calificar o comparar, opciones de 3 a 6 con «Otro», video casi nunca; día 1 conocer a la persona, en medio
ocasiones reales y diarios, el último día el cierre; dos misiones por día y 6 a 10 minutos por día; de tú, coloquial
mexicano, palabras de consumidor, lo espontáneo primero y la marca del cliente solo si los insumos lo piden). Lo que
contesta la IA pasa por `normalizarPlan`: ids `p1…`, máximo 8 pasos, día acotado a los pedidos, topes de cada tipo, opciones
sin repetir, estado `borrador` y programación «relativo al inicio»; lo que no cumple el catálogo (un tipo inventado, una
lista de una opción, una misión sin pasos) se descarta y se cuenta en `descartadas`, y si no queda ninguna el endpoint se
niega en claro. Modelo: `claude-opus-5-5` (`PREWORK_MODELO_IA` lo cambia); cuota de IA por usuario compartida con las guías
(`cuotaIA`). Calibrado solo con las 12 plantillas: **faltan 1 o 2 preworks reales que hayan salido bien** para afinar la
referencia.

## Base de datos

Las tablas las crea `server/scripts/add-prework-tables.ts`; esta versión agrega con `server/scripts/add-prework-v2.ts`
(idempotente, **no se ejecuta solo y hay que correrlo antes de desplegar este código**):

- `prework_participantes`: la contraseña deja de ser obligatoria (ya no se usa) y llegan `codigo_hash`, `codigo_expira`,
  `codigo_intentos`, `codigo_pedido_at` y `ultimo_acceso_at`.
- `prework_misiones`: se quita el `CHECK` de `tipo` (ahora guarda el tipo del primer paso, solo para listar; los pasos van en
  `configuracion.pasos` y el estímulo en `configuracion.estimulo`) y llega `permite_varias`.
- `prework_respuestas.contenido` = `{ pasos: { [pasoId]: respuesta } }` y `archivos` = los archivos aplanados
  (`{ pasoId, tipo, ruta, nombre?, segundos?, transcripcion? }`).

```
cd server && npx tsx --env-file=../.env scripts/add-prework-v2.ts
```

Los insumos de «Armar con IA» viven en `prework_insumos` (`prework_estudio_id` → `prework_estudios`, `insumos` jsonb con
`{ notas?, archivos, reuniones }` como en los Filtros, `updated_by`, `updated_at`), que crea `server/scripts/add-prework-v3.ts`
(idempotente, solo crea la tabla, **tampoco se ejecuta solo y va antes de desplegar**; si falta, el panel lo dice). Los PDF
e imágenes van al bucket privado de los Filtros en `insumos/prework-<estudioId>/`; del Word, PowerPoint y Excel se guarda el
texto en el jsonb.

```
cd server && npx tsx --env-file=../.env scripts/add-prework-v3.ts
```

La estrella de «inspirador» es `prework_asignaciones.inspirador` (boolean, por persona y por estudio), que agrega
`server/scripts/add-prework-v4.ts` (idempotente, una sola columna, **no se ejecuta solo y va antes de desplegar**; sin ella,
Seguimiento y Material truenan al cargar porque `getPreworkParticipacionStatus` la lee).

```
cd server && npx tsx --env-file=../.env scripts/add-prework-v4.ts
```

El análisis guardado del estudio son tres columnas de `prework_estudios` (`analisis` jsonb, `analisis_at`, `analisis_entregas`)
que agrega `server/scripts/add-prework-v5.ts` (idempotente, solo columnas, **no se ejecuta solo y va antes de desplegar**; sin
ellas, la pestaña Análisis lo dice en claro y el análisis se calcula pero no se guarda).

```
cd server && npx tsx --env-file=../.env scripts/add-prework-v5.ts
```

Los exportes (zip, PowerPoint, PDF de fichas) no tocan la base: quedan en el bucket privado en `prework/exportes/<estudio>/`
con la fecha y hora en el nombre, y la liga firmada dura una hora.

## Pruebas

```
node server/node_modules/.bin/tsx server/scripts/test-prework.ts
```

Base en memoria con el esquema real y el SQL real de los cinco scripts; correo, Storage y transcripción simulados; datos
inventados. Cuidan el catálogo (qué se valida de cada tipo, archivos aplanados, texto para la IA), los días del estudio, las
plantillas, la entrada con código (solo invitados, 15 minutos, 5 intentos, un minuto entre códigos, el código se gasta y nunca
queda en claro), las misiones con pasos (panel y participante), las entregas (una sola vez salvo diario, archivos solo de su
carpeta, ligas firmadas), la transcripción y «Armar con IA» (el pedido y la referencia, lo que contesta la IA vuelto misiones
válidas y lo inservible descartado, los insumos por estudio con un Excel y un Word reales leídos a texto, una reunión de
Notetaker, quitar y el aviso si falta la tabla, y el endpoint con una IA simulada que recibe los insumos en caché y el pedido
al final, con las misiones creadas tal cual), y lo que no se puede leer (qué transcripciones se toman como «sin voz», una
grabación que el transcriptor «oye» como «Он былем.» marcada y sin reintento, el brillo de fotos negras, grises y de noche
hechas con sharp, la copia de 1024 para la IA, el análisis de una entrega con las fotos como imagen y la referencia, el de una
entrega sin nada legible que no llama a la IA, el del estudio en streaming con lo ilegible unido y el tope de 40 fotos), y el
panel en cinco secciones (la cuadrícula de Seguimiento con personas al día, atrasadas, sin entrar y fuera, misiones relativas y
fijas, un diario que cuenta una vez; las fotos y grabaciones de las entregas reales con quién, misión, paso, día, línea, «oscura»
y «sin voz»; los filtros y la búsqueda sin acentos; la estrella que se pone y se quita y vuelve en el estatus), y las etapas 2 y 3
(el análisis que se guarda y vuelve con su fecha y cuántas entregas nuevas hay, y el aviso si falta la v5; «Texto» por pregunta,
la búsqueda en todo el material y los conteos; la ficha de una persona con sus fotos firmadas, «Muy oscura», el perfil, el nombre
escapado, el salto de página y la persona sin entregas; el plan del PowerPoint, los nombres de archivo, las rutas del zip y el csv;
un zip real abierto con JSZip y un PowerPoint real abierto con sus láminas e imágenes; las fichas en PDF con el impresor simulado,
de una persona, de todas y de un estudio sin gente; y el Excel real con ExcelJS, sus tres hojas y sus filas), y los follow-ups de
ida y vuelta (el equipo manda uno sobre una misión y otro general y la persona los ve con el título y sin leer, otra persona no ve
nada; abrir la misión marca solo los suyos de esa misión y un general se marca por id; la respuesta queda con su hora y marca
leído, se puede cambiar, y nadie contesta lo de otro ni manda vacío ni más de 2,000 letras; lo que mandó vuelve con ligas
firmadas y solo lo suyo; y en el panel el estado de cada follow-up, la línea de la fila y las misiones «le faltan» / «ya
entregó»). `test-prework-portal.ts` cuida además los avisos del celular: los mensajes por misión y los nuevos, el orden de las
actividades con mensajes, los generales sin leer, las pastillas y que una entregada o próxima se abre si tiene mensaje.

## Variables de entorno

**Obligatoria: `PREWORK_SESSION_SECRET`**, la llave que firma el código de 6 dígitos y la sesión de 30 días
(`secretoDePrework` en `server/preworkAuth.ts`). Existe desde el prototipo de septiembre, pero **en Render nunca se había puesto**
(nadie había entrado al portal): la primera prueba real, el 15-dic-2026, salió con «Error interno» al pedir el código. Se pone a
mano en las variables del servicio `hub-sapience-api` en Render (ya está declarada en `render.yaml`); vale cualquier texto largo al
azar, por ejemplo el de `openssl rand -hex 32`, y cambiarla cierra todas las sesiones abiertas (cada persona pide otro código).
Sin ella, pedir el código, entrar y cada consulta con sesión contestan en claro «…falta PREWORK_SESSION_SECRET», el servidor lo
avisa al arrancar, y no se guarda ni se manda nada.

Opcionales: `PREWORK_PUBLIC_URL` (liga general; por defecto `https://sharpli.mx/prework`), `PREWORK_SEND_AS_EMAIL` (remitente;
por defecto `sesiones@sapience.com.mx`), `PREWORK_BUCKET` (por defecto el de los Filtros), `PREWORK_MODELO_IA` (modelo de «Armar
con IA»; por defecto `claude-opus-5-5`). Compartidas con otros módulos: `ZITE_OPENAI_ACCESS_TOKEN`, `ZITE_ABLY_API_KEY`.

## Lo que sigue (no está hecho)

- El análisis con IA nunca se ha corrido con la IA real: la primera corrida de verdad dirá si la referencia aguanta.
- Los exportes se probaron con datos inventados y en el navegador con un servidor de mentira: falta bajar un zip, un PowerPoint
  y unas fichas de un prework real (fotos de celular de verdad, con EXIF) y abrirlos en PowerPoint y en Vista Previa.
- Los exportes viejos no se borran solos del bucket (`prework/exportes/`); si algún día pesan, una limpieza por fecha.
- Armar el plan desde la guía de tópicos (hoy desde los insumos: brief, propuesta, kick-off) y el Word del plan para correrlo
  por WhatsApp.
- Aviso por correo o al celular cuando llega un follow-up (hoy solo se ve dentro del portal), aviso en el Hub cuando llegan
  entregas, recordatorio como tarea programada, borrar.
- Que «pausado» y «abandono» cierren la puerta de verdad (hoy solo `incluido` y el estudio apagado).
- Abrirlo al equipo (hoy solo Sergio y Luis).
