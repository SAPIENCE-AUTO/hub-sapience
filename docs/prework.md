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
| Plantillas de misiones y el plan de 3 días, en los tres idiomas | `src/lib/prework/plantillas.ts` |
| El idioma del estudio (español, inglés, portugués) | `src/lib/prework/idioma.ts` (el tipo y los nombres), `src/lib/prework/textos.ts` (todo lo que lee el participante, en los tres idiomas) |
| La guía del prework en Word o PDF | `src/lib/prework/guia.ts` (el modelo y el HTML), `src/serverUtils/prework/guia.ts` (Word y PDF), `src/api/exportPreworkGuia.ts`, `src/components/project-hub/prework/BajarGuia.tsx` (el botón) |
| Entrada con código, misiones, archivos, correos, transcripción y texto para la IA | `src/serverUtils/prework/{codigo,misiones,storage,correo,transcribir,texto}.ts` |
| «Armar con IA»: de los insumos a las misiones (insumos por estudio, el mensaje a la IA, lectura de lo que contesta, referencia del prework) | `src/serverUtils/prework/{ia,insumos}.ts`, `src/serverUtils/prework/skill/prework.md` (lee archivos y reuniones con `src/serverUtils/formularios/insumos.ts`, el mismo lector de los Filtros) |
| Endpoints del participante (públicos, con su token) | `preworkPedirCodigo`, `preworkEntrarConCodigo`, `preworkGetMisiones`, `preworkSubmitRespuesta`, `preworkGetFeedSocial`, `preworkReaccionarRespuesta`, `preworkGetAblyToken` |
| Endpoints del equipo | `getPreworkEstudios`, `createPreworkEstudio`, `updatePreworkEstudio`, `getPreworkMisiones`, `createPreworkMision`, `updatePreworkMision`, `getPreworkRespuestas`, `transcribirPreworkRespuesta`, `analizarPreworkRespuesta`, `analizarPreworkEstudio`, `preworkInvitarParticipantes`, `getPreworkParticipacionStatus`, `getPreworkParticipantesCandidatos`, `generatePreworkPlan` (streaming), `getPreworkInsumos`, `savePreworkInsumos`, tags, seguimientos… |
| Portal del participante (sharpli.mx) | `src/pages/Prework{Login,Home,Mision}Page.tsx`, `src/components/prework/captura/*`, rutas en `src/SoloFormularios.tsx` (y las mismas en `App.tsx` para probar en el dominio del Hub) |
| Panel del equipo (Tools → Prework), cinco secciones | `src/components/project-hub/PreworkPanel.tsx` (la entrada con una tarjeta por estudio, `prework/EstudioCard.tsx`, y las pestañas de un estudio), `prework/colores.ts` (el lenguaje de color de toda la sección), `PreworkMisionesTab.tsx` (Plan), `PreworkParticipantesTab.tsx` (Personas), `prework/SeguimientoTab.tsx`, `prework/MaterialTab.tsx`, `prework/AnalisisTab.tsx`; piezas en `prework/*` (`ArmarConIA.tsx` es el panel de insumos y propuesta, `FilaEntrega.tsx`, `AnalisisDelEstudio.tsx`, `EntregaPorPasos.tsx`); la lógica pura (plan por días, seguimiento persona por día, fotos y grabaciones con sus filtros) en `src/lib/prework/panel.ts` |
| Tablas | `server/scripts/add-prework-tables.ts` (las crea) + `server/scripts/add-prework-v2.ts` (esta versión) + `server/scripts/add-prework-v3.ts` (los insumos de «Armar con IA») + `server/scripts/add-prework-v4.ts` (la estrella de inspirador) + `add-prework-v5.ts` (el análisis guardado) + `add-prework-v6.ts` (el idioma) + `add-prework-v7.ts` (los recordatorios). No salen de `generate.py`. |
| Pruebas | `server/scripts/test-prework.ts` (104 pruebas con PGlite, correo, Storage e IA simulados, datos inventados), `test-prework-portal.ts` (la lógica pura del celular y los textos en los tres idiomas, 31), `test-prework-idioma.ts` (el idioma de punta a punta con PGlite, 15) `test-prework-guia.ts` (la guía en Word y PDF, 11) y `test-prework-reclutamiento.ts` (la columna de Reclutamiento y la de la liga de «Compartir», 28) |
| Recordatorios por correo (salen solos cada mañana) | la regla en `src/lib/prework/avisos.ts`, el envío en `src/serverUtils/prework/avisos.ts`, la vuelta cada 10 minutos en `server/preworkAvisosProgramados.ts` (la arranca `server/index.ts`, solo en Render); a mano o en simulacro, `server/scripts/send-prework-reminders.ts` |

Quién ve Prework en Tools: `TOOLS_ALLOWED_EMAILS` en `src/lib/toolsAcceso.ts` (hoy solo Sergio y Luis; la usan `ProjectHubPage.tsx` y la columna «Prework» de Reclutamiento).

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
  edita). «Hoy» es la fecha de México (`server/preworkDate.ts`); lo que se abre, se abre al consultar (lo único que corre solo son
  los recordatorios de cada mañana, ver «Recordatorios por correo»).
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

## Recordatorios por correo: cada mañana, con tope

Criterio de Sergio (21-dic-2026): que nadie se quede sin saber que tiene algo pendiente, pero sin mandarle correos para siempre
a quien ya se fue.

**Un correo al día como máximo** por persona y estudio, desde las 9 de la mañana, hora de México. Cuál le toca:

| Cómo va la persona | Qué le llega | ¿Cuenta para el tope? |
|---|---|---|
| Al día | «Hoy se abre: …», solo si ese día se le abre algo | No |
| Atrasada (le falta algo que se abrió antes de hoy) | «Te falta: …», lo pendiente en el orden del plan y, en el mismo correo, lo que se abre hoy | Sí |
| No ha entrado | «Todavía no entras», con la liga, del día siguiente a la invitación hasta 3 días después (si el estudio solo tiene fechas fijas, desde el día siguiente a que se abre la primera) | Sí |
| Excluida, pausada, en abandono o completada; el estudio apagado; ya entregó todo | Nada | — |

- **El tope:** dos avisos seguidos sin respuesta y ya no se le manda otro. «Respuesta» es entrar, si no había entrado, o
  entregar algo, si ya estaba dentro. Si vuelve y entrega, la cuenta empieza de cero. Un «Hoy se abre» no cuenta.
- **Cuándo termina:** nada después de 2 días de su último día del prework, ni a quien lleva más de 3 días invitado sin entrar
  (así a los invitados de las pruebas de septiembre no les llega nada).
- **En Seguimiento**, debajo del correo de cada persona: «N avisos por correo · el último el 21 dic» y, cuando ya no se le
  mandan, **«Dejó de contestar · 2 avisos sin respuesta»** en rojo, para que el equipo decida si le escribe por WhatsApp o la
  pasa a abandono (`estadoDeAvisos` y `textoDeAvisos` en `avisos.ts`; `getPreworkParticipacionStatus` manda `avisos` en cada
  fila). Arriba de la cuadrícula, una línea explica la regla (`TEXTO_RECORDATORIOS`).
- **Cómo corre:** el servidor revisa cada 10 minutos (`server/preworkAvisosProgramados.ts`) y, a partir de las 9, manda lo del
  día (`enviarAvisosDelDia`). Cada aviso aparta su día en `prework_avisos` antes de mandarse (uno por persona, estudio y fecha),
  así que un servidor reiniciado a media mañana no repite y dos vueltas a la vez no duplican. Si Outlook no lo acepta, el día se
  suelta y la siguiente vuelta lo intenta de nuevo; después de las 8 de la noche ya no sale nada ese día. Solo corre en Render
  (`RENDER=true`): en una computadora no, porque ahí el `.env` es la base de producción. `PREWORK_AVISOS_AUTOMATICOS=off` lo
  apaga y `=on` lo prende en otro lado. Si falta la tabla, no sale ningún recordatorio (el servidor lo avisa en el registro una
  vez al día) y Seguimiento carga igual, sin la línea de avisos.
- **A mano:** `cd server && npx tsx --env-file=../.env scripts/send-prework-reminders.ts --simular` dice qué saldría hoy y por
  qué, sin mandar ni guardar nada (los correos salen tapados; `--fecha=AAAA-MM-DD` para otro día). Sin `--simular` manda lo de
  hoy, igual que la vuelta del servidor.
- Los textos están en `textos.ts` (`avisoSeAbre*`, `avisoTeFalta*`, `avisoTambienHoy`, `avisoNoEntra*`, en los tres idiomas) y
  el correo en `correoDeAviso` (`correo.ts`), en el idioma del estudio. La tabla vieja `prework_recordatorios_enviados` ya no se
  usa.

## El panel del equipo: cinco secciones

**La entrada (21-dic-2026, «me aparecen en lista y es confuso»).** Tools → Prework muestra una tarjeta por estudio
(`prework/EstudioCard.tsx`), los activos primero y el más nuevo arriba (`ordenarEstudios`). Cada tarjeta: el encabezado de
color con el nombre, «Activo» o «Inactivo», el idioma y la fecha; el plan con un cuadrito teal por día («6 misiones en 3 días ·
2 borradores», `textoDelPlan`; los días son los que tienen algo publicado, igual que en la guía); personas, cuántas entraron y
cuántas entregas; cómo va la gente en una barra con su leyenda («7 al día · 2 sin entrar · 3 atrasadas», `barraDeSeguimiento`
y `chipsDeSeguimiento`; quien está fuera no entra en la barra); la última entrega y la fecha del último análisis. Todo sale de
`getPreworkEstudios` en cuatro consultas por proyecto (estudios, misiones, asignaciones y entregas), con el mismo
`armarSeguimiento` de la pestaña Seguimiento. «Nuevo prework» abre una ventanita con el nombre y el idioma y deja el estudio
abierto en su Plan. Dentro de un estudio, arriba, el mismo color de su tarjeta, el idioma, el interruptor Activo / Inactivo
(antes se cambiaba con un clic en la pastilla de la lista, sin aviso) y las cinco secciones como fichas de carpeta con su número
(misiones del plan, personas invitadas, atrasadas en rojo si hay, entregas); los números se refrescan al cambiar de sección.

**El color es lenguaje (21-dic-2026, «no color por color mismo sino para organizar, ordenar, separar visualmente»).** Cada color
tiene un solo trabajo en toda la sección y siempre va con su texto o su ícono (en el equipo hay una persona daltónica); todo
está en `prework/colores.ts`:

| Color | Quiere decir | Dónde |
| --- | --- | --- |
| Teal | la estructura y lo que está vivo | encabezado de un estudio activo, el cuadrito de cada día del plan, la sección en la que estás |
| Azul | fotos | pastillas de cada misión en el Plan, vista «Fotos» de Material |
| Dorado | voz y video | pastillas del Plan, vista «Voz y video» de Material (de fondo, con letra oscura: sobre blanco no se lee) |
| Teal claro | texto y preguntas (texto, escala, opciones, ordenar) | pastillas del Plan, vista «Texto» de Material |
| Verde, gris, rojo | al día, sin entrar, atrasada | barra de la tarjeta, números de Seguimiento, cuadrícula |
| Verde, gris punteado, neutro | publicada, borrador, archivada | pastillas y bordes de las misiones del Plan |

Medido con la simulación de daltonismo del Hub (la de `server/scripts/test-colores-reclutadores.ts`): las tres familias de
material se separan por 27 o más; el verde y el rojo quedan en 7.3 («apenas»), por eso en la barra el gris va en medio y cada
color lleva su número y su nombre. En el Plan cada día va en su caja con su número, sus misiones y los minutos por persona
(`textoDeDia`); cada misión con una pastilla por tipo de paso del color de su familia (`tiposDeMision`); el borrador con borde
punteado y «Nadie la ve todavía»; las archivadas aparte, en gris.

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
   arriba: debajo del correo se ve si lo vio y qué contestó). Debajo también va cuántos recordatorios lleva o «Dejó de
   contestar» (ver «Recordatorios por correo»). Solo cuentan las misiones publicadas; un diario entregado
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

## En la tabla de Reclutamiento: la columna «Prework»

Para que las coordinadoras de reclutamiento, y los reclutadores de fuera por su liga, sepan cómo va cada persona sin entrar a
Tools (22-dic-2026, Sergio: «que quede claro que hay que dar click para ver el detalle»; y después, porque la pastilla sola no se
leía de un vistazo: «no sé si deberían tener un puntito de color por día»).

- **Cuándo sale:** solo si el proyecto tiene un prework lanzado, es decir activo, con al menos una misión publicada, con gente
  invitada y con al menos una de esas personas en la tabla. Si hay más de uno, sale una columna por prework, con su nombre
  («Prework: Oleada 1»). Va junto a la de NDA y se puede esconder desde «Columnas», como cualquier otra.
- **Un punto por día:** cada celda es un botón con un punto por cada día del prework y, al lado, cómo va la persona. Cada
  punto cambia de forma además de color, para que se distinga aunque alguien no vea bien los colores (`clavePunto` y
  `TEXTO_PUNTO` en `src/lib/prework/reclutamiento.ts`, `PuntoPrework` en `PreworkPastilla.tsx`): palomita verde (entregó todo),
  medio lleno oro (entregó una parte), anillo (abierto, todavía a tiempo), signo de admiración rojo (ya pasó el día y no
  entregó), medio lleno rojo (entregó una parte y ya pasó el día), punto chico (todavía no se abre) y anillo punteado (se abre
  cuando entre, para quien no ha entrado con «Día N»). A quien está fuera no se le pinta nada en rojo y sus puntos van tenues.
  Al pasar el mouse por un punto dice «Día 2, atrasado: ya pasó y no ha entregado».
- **Cómo va, junto a los puntos:** lo mismo que Seguimiento, en su color: «Al día» verde, «Atrasada» roja, «No ha entrado»
  gris, «Fuera» (en pausa, abandonó o la quitaron) y «Dejó de contestar» vino cuando ya le llegaron 2 recordatorios sin
  respuesta (la misma regla de `src/lib/prework/avisos.ts`; solo si va atrasada o no ha entrado). Vacía si la persona no está
  en ese prework. Para que se note que se toca: es un botón con borde, sombra y flecha, cursor de mano y un letrero al pasar el
  mouse que termina en «Toca para ver el detalle.».
- **La leyenda:** el signo de interrogación junto al nombre de la columna abre qué significa cada punto y cada estado.
- **Al tocarla:** una ventana con lo que dice Seguimiento en una frase («Va atrasada: le falta lo del día 1»), cuándo entró, la
  última entrega, los recordatorios, el teléfono (se puede marcar) y día por día, con el mismo punto, qué entregó y qué le
  falta, con el nombre de cada misión. Quien tiene todo Tools ve además «Abrir en Prework», que abre en otra pestaña el Seguimiento de ese prework
  (`/operacion/proyectos/<código>?tab=tools&tool=prework&estudio=<id>&seccion=seguimiento`; lo leen `ProjectToolsTab.tsx` y
  `PreworkPanel.tsx`).
- **El encabezado de cada grupo** dice cuántas van al día, atrasadas, dejaron de contestar, sin entrar y fuera. En el celular
  no cabe junto al nombre del grupo y se esconde; los puntos siguen en su columna.
- **Qué fila es cada persona:** la de la invitación (`prework_asignaciones.recruitment_row_id`) si sigue viva; si no, la fila
  del mismo proyecto con el mismo correo (sin importar mayúsculas ni espacios). Una fila borrada nunca se usa y una fila es de
  una sola persona.
- **Lo que viaja:** solo el avance (estados, cuentas, fechas, nombres de las misiones). Nada de fotos, voz, textos, correos ni
  nombres: eso se queda en Tools. Lo ve todo el que ve Reclutamiento.
- **En la liga de «Compartir» (los reclutadores de fuera):** «Prework» es una columna más que se elige al crear la liga,
  apagada de entrada, como el NDA (`SharedViewDialog.tsx`). Si la liga se armó desde una vista interna, sale a menos que esa vista
  la esconda, igual que el NDA. Se ven los mismos puntos y la misma ventana, de solo lectura: sin el nombre de las misiones
  (`sinNombresDeMisiones`), sin «Abrir en Prework» y con el teléfono solo si la liga muestra el teléfono. Solo sale si el
  proyecto tiene un prework lanzado; si no, la columna no aparece aunque esté elegida. `getSharedViewData` la llena solo si la
  liga muestra esa columna (`preworkParaVistaCompartida`); si la lectura falla, la liga sale igual, sin la columna.
- **La liga en el celular, parado o de lado** (menos de 768 px de ancho o menos de 500 de alto): sigue siendo tabla, pero
  armada como app: el encabezado cabe en dos renglones con los botones de expandir, contraer y actualizar como íconos, sin pie
  de página; la tabla llena el resto de la pantalla y se desliza dentro de su caja, así los títulos de las columnas y el nombre
  siempre se ven. Sin la columna del número, el nombre más angosto (128 px parado, 168 de lado) y en dos renglones, letra de
  13, el teléfono se puede marcar, el nombre del grupo no se va al deslizar de lado (la fecha de la sesión baja de renglón), una
  sombra en el nombre cuando ya se deslizó y un difuminado en la orilla derecha mientras haya más columnas. Vale para todas las
  ligas, tengan o no prework (`Diseno` en `SharedViewPage.tsx`); en la computadora todo sigue igual.
- **La tabla de Reclutamiento del equipo en el celular, parado o de lado** (la misma regla, `src/hooks/usePantallaCompacta.ts`):
  antes el nombre (220 px) y los tres íconos de duplicados y elegibilidad estaban fijos y medían más que la pantalla, así que al
  deslizar no se veía nada más. Ahora solo la casilla y el nombre se quedan fijos (136 px parado, 176 de lado, en dos renglones,
  con sombra); los tres íconos se deslizan con lo demás y son más angostos; el lápiz y el bote del nombre solo salen al tocar la
  fila; la barra de botones cabe en un renglón que se desliza de lado; la tabla va de orilla a orilla. Un botón al principio de esa
  barra pone la tabla en toda la pantalla (arriba solo el nombre del tablero, cuántas personas y «Salir»); las ventanas y los
  menús siguen abriendo encima. En el celular de lado (ancho de computadora pero menos de 500 px de alto) el menú lateral del Hub
  arranca cerrado, sin tocar lo que cada quien dejó guardado en su computadora, y la barra de arriba del Hub se quita
  (`CONSULTA_DE_LADO` en `Layout.tsx`). En la computadora todo sigue igual.
- **Se actualiza** cada minuto mientras la pantalla está a la vista y al volver a la pestaña. Sin cambios en la base: si faltan
  las tablas del Prework, la columna no sale y nada truena.
- **Archivos:** la lógica pura en `src/lib/prework/reclutamiento.ts`, la consulta y los esquemas de lo que viaja en
  `src/serverUtils/prework/reclutamiento.ts`, el endpoint `getPreworkReclutamiento`, los puntos, la leyenda y la ventana en
  `src/components/prework/reclutamiento/`, la columna en `src/pages/RecruitmentPage.tsx` (el resumen del grupo entra por la
  propiedad `extra` de `GroupSectionHeader.tsx`) y, en la liga, `getSharedViewData.ts` y `SharedViewPage.tsx`.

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

## CORS: lo que el celular puede llamar desde sharpli.mx

El portal vive en `sharpli.mx` y la API en otro dominio, así que el navegador solo deja pasar los servicios que están en
`FORMULARIO_ENDPOINTS` de `server/corsFormularios.ts`. **Todo endpoint público del Prework (`authenticated: false`,
`prework*`) tiene que estar ahí**; si falta, la pantalla falla solo en producción y en silencio («Revisa tu conexión»),
porque las pruebas en el navegador corren con un servidor de mentira sin CORS. Pasó el 16-dic-2026 con los tres de los
follow-ups (`preworkGetMisEntregas`, `preworkMarcarSeguimientosLeidos`, `preworkResponderSeguimiento`): la primera
respuesta real de Sergio a un follow-up no salió. Desde entonces una prueba de `test-prework.ts` recorre `src/api/prework*.ts`
y exige que cada público esté en la lista.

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

**La propuesta se revisa antes de crear nada** (pedido de Sergio, 16-dic-2026: «poder ver los días, las actividades y poder
editarlas, comentarlas y pedir ajustes, como en Guías»). En la misma pantalla, cada misión se corrige a mano: el título y la
instrucción son cajas de texto, el día es un selector (la misión pasa al final del día elegido), la pregunta de cada paso se
edita en su renglón y un paso se quita con su X (nunca el último), la misión se sube o baja dentro de su día con las flechas
y la palomita decide si se crea. Nada de eso llama al servidor: es estado de la pantalla (`src/lib/prework/panel.ts`:
`renumerarOrden`, `moverMisionEnDia`, `cambiarDiaDeMision`, `quitarPasoDeMision`). Abajo, **«Pedir un ajuste a la IA»**: una
frase («que el día 2 sea sobre la compra», «menos pasos en la del refri», «quita la escala y pide una nota de voz») y
«Ajustar» llama a `adjustPreworkPlan` (streaming, con avance y «Detener»), que manda a la IA los insumos del estudio (si los
hay, primero y en caché), **el plan tal como está en pantalla** (solo las misiones con palomita, con lo ya corregido a mano,
aplanadas con `aplanarMision` al mismo formato de los ejemplos) y el pedido, con la regla de aplicar solo ese cambio y
conservar todo lo demás (`promptAjuste`; la referencia `skill/prework.md` tiene su sección «Cuando se pide un ajuste»). Lo que
vuelve pasa por la misma `normalizarPlan` y reemplaza la propuesta (todas con palomita otra vez); si la IA no devuelve ni una
misión válida, el error lo dice y la propuesta se queda como estaba. «Pedirle un cambio a la IA» en cada misión prellena la
caja con «Sobre «título»: » para comentar una sola. El recuadro dorado «Lo que la IA asumió» se cierra con «Ya lo revisé».
Y «Bajar la guía ▾» baja la propuesta tal como está (sin guardarla) en Word o PDF, igual que desde el Plan (ver «La guía del
prework en Word o PDF»). Las misiones se crean en el idioma del estudio: si corre en inglés o portugués, la IA escribe en ese
idioma lo que lee el participante y los ejemplos que recibe son las 12 plantillas ya traducidas (`promptPlan` con `idioma`,
`instruccionDeIdioma`); los supuestos siguen en español.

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

## La guía del prework en Word o PDF

Pedido de Sergio (16-dic-2026): «poder bajar esa guía de prework, de actividades, en un Word o PDF, igual que la guía de
tópicos». En el Plan, el botón **«Bajar la guía ▾»** (junto a «Armar») ofrece **Word (.docx)**, sobre la plantilla de
Sapience de las guías de tópicos, para corregirla o mandarla al cliente, y **PDF**, tal cual, para compartirlo por WhatsApp
o imprimirlo. El mismo botón está al pie de la propuesta de «Armar con IA» y ahí baja la propuesta tal como está en
pantalla (solo las misiones con palomita), sin guardar nada.

Qué trae (`guiaDePlan` en `src/lib/prework/guia.ts`): una portada con el estudio, el proyecto y el cliente, el idioma en
palabras, «N misiones en M días · unos X min por persona en total» y la fecha; la tabla **El plan** (día, misiones y
minutos por persona); y después un encabezado por día con cada misión: el título, «Diario» si se entrega varias veces, los
minutos, la instrucción tal cual la lee el participante, el estímulo (el texto completo, el pie de una imagen o la liga) y
los pasos como lista, cada uno con lo que pide en palabras en español para el equipo («Hasta 3 fotos · con una línea de
texto obligatoria», «Nota de voz, hasta 90 s», «Una opción: … · con "Otro"», «Del 1 al 5», «Ordena 4 opciones») y la ayuda
como sub-viñeta. Las misiones de fecha fija van al final, bajo «Con fecha», con su fecha en palabras; las archivadas no van.
Los textos del participante salen en el idioma del estudio y lo que describe cada paso, en español.

Cómo se arma: `exportPreworkGuia` (`{ estudioId, formato: 'word' | 'pdf', misiones? }` → `{ nombre, base64 }`; sin
`misiones` carga las del estudio, borradores y publicadas, y se niega si no hay ninguna). El Word lo construye
`wordDeGuia` (`src/serverUtils/prework/guia.ts`) con los helpers de `src/serverUtils/guias/skill/scripts/word.mjs` (ahora
exportados, más `construirWordDesdeCuerpo` para armar un documento sobre la plantilla a partir de un cuerpo ya hecho;
`construirWord` de las guías sigue igual) y la plantilla `plantilla-guia.docx`; el PDF, `pdfDeGuia` con el mismo impresor
de las fichas (`depsFichas.pdf`, Chrome) sobre `htmlDeGuia` con el look de las fichas (A4, cabecera teal, filo oro). El
archivo se llama «<estudio> - Guía del prework - <fecha>.docx|pdf» y se baja en el navegador como el Word de la guía de
tópicos (`base64ABlob` + `descargarArchivo`).

## El idioma del estudio: español, inglés o portugués

Pedido de Sergio (16-dic-2026): «poder ejecutar el prework en inglés o portugués, porque a veces tenemos participantes de
otros países». Cada estudio tiene un idioma (`prework_estudios.idioma`: `es`, `en` o `pt`, español por defecto; el tipo y los
nombres en `src/lib/prework/idioma.ts`): se elige al crear el estudio (selector junto al nombre) y se cambia en el
encabezado del estudio (`updatePreworkEstudio`), con el aviso de que las misiones que ya existen no se traducen solas. El
panel del equipo sigue en español siempre. El idioma manda en todo lo que lee el participante:

- **El portal** (`sharpli.mx/prework`): cada texto de las tres pantallas y de los siete pasos sale de
  `src/lib/prework/textos.ts` (`ES`, `EN` y `PT`, 208 llaves cada uno; el tipado obliga a que coincidan), con el `lang` del
  documento y el título de la pestaña en el idioma. Cómo se decide: la invitación lleva `?idioma=en|pt` cuando el estudio no
  es en español; la entrada toma la liga, si no lo guardado en el celular (`prework_idioma`), si no el idioma del navegador
  (en*/pt*, lo demás español), y lo guarda; «Hoy» toma el idioma del estudio que trae `preworkGetMisiones` (el que tiene día
  de hoy, si no el primero) y lo guarda; la misión, el de su estudio. Las pantallas mandan `idioma` al pedir el código,
  entrar, entregar, contestar y marcar leídos, y los endpoints públicos contestan en ese idioma (los errores de entrega,
  «ya entregaste», «no disponible», la sesión vencida, «Te quedan N intentos»). Lo que escribió el equipo (títulos,
  instrucciones, opciones, follow-ups) va tal cual, en el idioma en que lo escribió.
- **Los correos** (invitación, código y recordatorios, `src/serverUtils/prework/correo.ts`) salen en el idioma del estudio,
  con `<html lang>`; el del código siempre en el del estudio activo con la invitación más reciente (`participanteInvitado`
  en `codigo.ts`), aunque la persona esté en dos estudios; cada recordatorio, en el del estudio que lo manda.
- **Las plantillas y el plan de 3 días** salen traducidos (`plantillas(idioma)` y `plantilla(clave, idioma)`, diccionarios
  `EN` y `PT` en `plantillas.ts` con todo lo que lee el participante; el nombre y la descripción de cada plantilla, que ve el
  equipo en el menú, siguen en español) y **«Armar con IA»** escribe las misiones en el idioma del estudio, con los
  supuestos en español (`instruccionDeIdioma` en `ia.ts`, y la referencia tiene su sección «Cuando el participante no lee
  en español»).
- **La transcripción** le dice al transcriptor el idioma del estudio (`depsTranscribir.transcribir(archivo, nombre,
  idioma)`: sin eso una nota en inglés o portugués se «oía» como español), y `transcripcionDudosa` reconoce las frases
  inventadas en portugués y las letras ã, õ, ç.
- **El análisis** sigue en español, con las citas en el idioma en que la persona lo dijo (`skill/analisis.md`).
- **La guía** en Word o PDF lleva los textos del participante en su idioma y lo que describe cada paso en español.

Lo que sigue en español aunque el estudio no lo sea: los errores de subida de archivos de `server/upload.ts` (en inglés y
portugués el celular muestra un mensaje genérico), el nombre del archivo de la nota de voz y el campo del código.

## Base de datos

Las tablas las crea `server/scripts/add-prework-tables.ts`; esta versión agrega con `server/scripts/add-prework-v2.ts`
(idempotente, **no se ejecuta solo y hay que correrlo antes de desplegar este código**):

- `prework_participantes`: la contraseña deja de ser obligatoria (ya no se usa) y llegan `codigo_hash`, `codigo_expira`,
  `codigo_intentos`, `codigo_pedido_at` y `ultimo_acceso_at`.
- `prework_misiones`: se quita el `CHECK` de `tipo` (ahora guarda el tipo del primer paso, solo para listar; los pasos van en
  `configuracion.pasos` y el estímulo en `configuracion.estimulo`) y llega `permite_varias`.
- `prework_respuestas.contenido` = `{ pasos: { [pasoId]: respuesta } }` y `archivos` = los archivos aplanados
  (`{ pasoId, tipo, ruta, nombre?, segundos?, transcripcion? }`).

La v6 (`server/scripts/add-prework-v6.ts`, 16-dic-2026) agrega `prework_estudios.idioma` (`text`, `'es'` por defecto, `CHECK`
es/en/pt): el idioma en que corre el estudio. Idempotente, no se ejecuta solo y va antes del código que lo usa (sin la columna,
listar o crear estudios truena).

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

Los recordatorios de cada mañana se apuntan en `prework_avisos`, que crea `server/scripts/add-prework-v7.ts` (21-dic-2026):
un renglón por persona, estudio y día con el tipo (`se_abre`, `te_falta`, `no_entra`), las misiones que nombró y `enviado_at`
(vacío mientras se manda). La llave única de estudio, persona y fecha es lo que impide mandar dos el mismo día. Idempotente,
**no se ejecuta solo y va antes de desplegar**; sin ella no sale ningún recordatorio, pero lo demás funciona igual.

```
cd server && npx tsx --env-file=../.env scripts/add-prework-v7.ts
```

Los exportes (zip, PowerPoint, PDF de fichas) no tocan la base: quedan en el bucket privado en `prework/exportes/<estudio>/`
con la fecha y hora en el nombre, y la liga firmada dura una hora.

## Pruebas

```
node server/node_modules/.bin/tsx server/scripts/test-prework.ts
```

Base en memoria con el esquema real y el SQL real de los siete scripts; correo, Storage y transcripción simulados; datos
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
panel en cinco secciones (la entrada en tarjetas: el plan, la gente, la barra de cómo va con el gris en medio, la última entrega, el
análisis, el orden de los estudios y `getPreworkEstudios` con la base; la cuadrícula de Seguimiento con personas al día, atrasadas, sin entrar y fuera, misiones relativas y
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
entregó»), y lo de este corte (la propuesta de «Armar con IA» que se corrige a mano con las funciones puras del panel, el pedido
de ajuste con el plan aplanado y `adjustPreworkPlan` de punta a punta con una IA simulada, el idioma del estudio al crearlo,
cambiarlo y leerlo, las plantillas completas en inglés y portugués, el idioma en el pedido a la IA y en el transcriptor), y los recordatorios (a quién le toca qué cada día: al día,
atrasada, sin entrar, fuera, el estudio apagado, las fechas fijas, los dos días de gracia y nunca dos el mismo día; el tope de
dos avisos sin respuesta y la cuenta que vuelve a cero al entregar; la línea de Seguimiento; la hora de México y que solo corra
en Render; y con la base, el simulacro que no manda ni guarda, el envío en el idioma de cada estudio, la misma mañana sin
repetir, dos vueltas a la vez sin duplicar, el reintento cuando Outlook falla, la línea en el estatus y todo funcionando sin
la tabla).
`test-prework-portal.ts` cuida además los avisos del celular (los mensajes por misión y los nuevos, el orden de las actividades
con mensajes, los generales sin leer, las pastillas y que una entregada o próxima se abre si tiene mensaje) y los textos del
portal en los tres idiomas (mismas llaves, los textos con número, `validarEntrega`, cómo se decide el idioma, las fechas).
`test-prework-idioma.ts` (PGlite) sigue el idioma de punta a punta: invitación y código en inglés con `?idioma=en`, los
mensajes de pantalla en el idioma del estudio o el que mande el celular, los errores de entrega y los follow-ups por idioma,
una persona en dos estudios, los recordatorios en portugués, inglés y español, y el transcriptor en portugués. `test-prework-reclutamiento.ts` (PGlite) cuida la columna de Reclutamiento: qué fila es cada persona, qué preworks salen, cada pastilla y su cuenta, «Dejó de contestar», el resumen del grupo, las frases de la ventana, el punto de cada día (también para quien está fuera), que la respuesta no lleve correos ni lo que mandó la persona, que sin tablas no truene, la liga a Seguimiento y la columna en la liga de «Compartir» (solo si se eligió, sin nombres de misiones ni correos, escondida desde una vista interna y sin columna vacía en un proyecto sin prework). `test-prework-guia.ts` cuida la guía: el modelo
con los 7 tipos, diario, estímulos, fecha fija, archivadas y minutos, el HTML, un Word real abierto con JSZip, el PDF con el
impresor simulado y el endpoint con y sin `misiones`.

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
con IA»; por defecto `claude-opus-5-5`), `PREWORK_AVISOS_AUTOMATICOS` (`off` apaga los recordatorios de cada mañana;
`on` los prende fuera de Render). Compartidas con otros módulos: `ZITE_OPENAI_ACCESS_TOKEN`, `ZITE_ABLY_API_KEY`.

## Lo que sigue (no está hecho)

- El análisis con IA nunca se ha corrido con la IA real: la primera corrida de verdad dirá si la referencia aguanta.
- Los exportes se probaron con datos inventados y en el navegador con un servidor de mentira: falta bajar un zip, un PowerPoint
  y unas fichas de un prework real (fotos de celular de verdad, con EXIF) y abrirlos en PowerPoint y en Vista Previa.
- Los exportes viejos no se borran solos del bucket (`prework/exportes/`); si algún día pesan, una limpieza por fecha.
- La guía en Word solo se vio con Quick Look (sin Word en la máquina): falta abrir una en Word de verdad y en el celular.
- «Pedir un ajuste» y las misiones en inglés o portugués tampoco se han corrido con la IA real.
- Armar el plan desde la guía de tópicos (hoy desde los insumos: brief, propuesta, kick-off) y el Word del plan para correrlo
  por WhatsApp.
- Aviso por correo o al celular cuando llega un follow-up (hoy solo se ve dentro del portal), aviso en el Hub cuando llegan
  entregas, borrar.
- Los recordatorios no se han visto con gente real: la primera mañana con un estudio de verdad dirá si la hora y el tono sirven.
- Que «pausado» y «abandono» cierren la puerta de verdad (hoy solo `incluido` y el estudio apagado; ya no les llegan
  recordatorios, pero todavía pueden entrar).
- Abrirlo al equipo (hoy solo Sergio y Luis).
