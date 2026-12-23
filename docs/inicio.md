# Inicio del Hub (las tarjetas de tus proyectos)

Lo primero que se ve al entrar al Hub (ruta `/dashboard`, en el menú todavía «Dashboard»): las tarjetas de **tus proyectos
en curso, el último que abriste primero**, y un buscador para saltar a cualquier proyecto.

Por qué (23 dic 2026): el tablero de cajas que había (mis proyectos en pastillas, mis tareas, próximos eventos, facturas,
«Personalizar») casi nadie lo usaba: en 30 días la gente pasó 10 horas ahí contra 198 en las páginas de proyecto. Además
la lista de tareas estaba llena de tareas vencidas de proyectos cerrados, leía solo parte de las tareas y eventos, y
prometía cajas («Órdenes de compra», «Menciones recientes») que fuera de Reclutamiento nunca aparecían. Sergio: «¿y si
hacemos un home con tarjetas de proyectos más recientes? (solo los activos)».

## Qué proyectos salen y en qué orden

- Solo los **en curso** (estado «En curso» o sin estado, la misma regla que `isActiveProjectStatus`).
- De esos, **los tuyos**: donde estás en el equipo (líder, analista, moderador o asistente) o que abriste en los últimos
  30 días. También para Owner y Socios (no ven los 361, solo los que abren o donde están).
- **Orden:** primero el que abriste más recientemente; luego los que son tuyos pero no abriste este mes, el más nuevo
  primero.
- La última visita sale del registro de uso (`user_activity`, sección `Proyecto · <código>`, ver
  `src/hooks/useActivityTracker.ts`). Si alguien cambia ese prefijo, la prueba lo detecta.

## Cada tarjeta

Código, nombre y cliente; «Entraste hoy / ayer / hace N días» (o «Sin abrir este mes»); la próxima sesión del calendario
del proyecto si hay una en las próximas dos semanas («Mañana, 6:00 pm», hora de la Ciudad de México); tu papel. Un toque
abre el proyecto. En el celular, una tarjeta por renglón; en la computadora, tres.

## Las piezas

- `src/lib/inicio.ts`: textos de la tarjeta y el buscador (sin pantalla ni servidor, con pruebas).
- `src/serverUtils/inicio/proyectos.ts`: una sola consulta (equipo + visitas + próxima sesión). ~90 ms por persona.
- `src/api/getInicioProyectos.ts`: el endpoint (la persona sale de la sesión).
- `src/components/inicio/InicioProyectos.tsx`: la pantalla. `src/pages/DashboardPage.tsx` la muestra a todos menos a
  Reclutamiento, que conserva su Dashboard propio (`RecruitmentDashboard`) igual que antes.
- El buscador usa la lista de proyectos que el menú ya carga (todos los estados).

`getDashboardData` y las cajas viejas (`components/dashboard/`) siguen ahí porque el Dashboard de Reclutamiento usa
varias; `getDashboardData` ya no lo llama nadie.

## Mi agenda (segunda pestaña)

Sergio, 23 dic 2026: «una pestaña con un calendario personal donde vengan los meetings de Outlook y los eventos agendados asignados a cada persona»,
y «la sección de Notetaker debería desaparecer y más bien ahí, en los meetings que vienen de Outlook y donde aplique, que salgan los features que tenemos
en Notetaker». Después: «quisiera también la vista de calendario, de la semana».

- Pestañas «Mis proyectos | Mi agenda» arriba del Inicio; la elegida va en la dirección (`/dashboard?vista=agenda`). Reclutamiento tiene «Dashboard | Mi agenda».
- Una semana a la vez (lunes a domingo, hora de México), con flechas y «Esta semana». Dos formas, «Lista» y «Semana»; se recuerda la última en cada
  aparato y la primera vez es «Semana» en la computadora y «Lista» en el celular.
  - **Lista:** por día; en la semana de hoy, los días que ya pasaron se pliegan en un botón para que «Hoy» quede arriba.
  - **Semana:** como Outlook, los 7 días lado a lado, cada cita del alto de su duración, las que se enciman en columnas y la raya de la hora actual.
    Al tocar una cita se abre la misma tarjeta de la lista.
- **Qué sale:** todas las citas de Outlook de la persona (también presenciales, de todo el día y privadas, estas con candado; sin canceladas ni rechazadas)
  y las sesiones del calendario de cualquier proyecto donde está invitada (su correo exacto en la lista de invitados que manda el Hub, también si se
  escribió «Nombre <correo>») o es «Responsable» (columna de persona). Si la sesión del Hub también le llegó como invitación de Outlook (misma hora
  ±5 min y su nombre como asunto), sale una sola vez, la de Outlook con la marca «Sesión PRY-…». Colores: azul Outlook, amarillo sesión del Hub, gris
  grabación suelta de un proyecto suyo; en la vista de semana, una clave arriba dice qué es cada color.
- **Cada sesión del Hub dice proyecto, evento y perfil** (Sergio, 23 dic 2026: «debe decir nombre del proyecto, nombre del evento y perfil... incluso en
  vista de semana»). El perfil es la columna «Perfil» del calendario del proyecto (texto; la tienen 264 de 276 eventos de los últimos 90 días). En la
  semana se ve hasta donde alcanza el alto de la cita (una sesión de 2 horas lo muestra; una corta, solo proyecto, hora y evento); la tarjeta lo trae
  completo. El proyecto va primero y en grueso, en las dos vistas («Proyecto se ve a golpe de vista verdad?»): casi ningún proyecto tiene nombre aparte
  del código (42 de 51 con sesiones recientes), así que se muestra el código, y el nombre solo si es distinto.
- **Cómo se asignan las sesiones** (Sergio, 23 dic 2026: «A con opción de ver las del equipo»): quien arma el calendario del proyecto pone a cada quien
  como invitado (si además debe recibir la invitación de Outlook) o como «Responsable». La columna «Moderador» es texto libre y no cuenta.
- **«Ver las de mis proyectos»** (interruptor junto a «Lista | Semana», apagado de entrada y recordado por aparato): suma las demás sesiones de los
  proyectos donde la persona está en el equipo (líder, analista, moderador o asistente, la misma regla de las tarjetas), marcadas como «No te asignaron»,
  claras y con borde punteado. Nunca salen las de proyectos donde no está. Si una de esas también le llegó por Outlook, ya cuenta como suya.
  En producción (solo lectura, 23 personas por 5 semanas): sin el interruptor, mediana de 6 sesiones por semana y máximo 19; con él, mediana de 7 y
  máximo 25; la consulta tarda lo mismo (~95 ms).
- **Lo del Notetaker en cada junta con liga de Teams o Zoom:** «Unirse» y «Agregar notetaker» antes; «En curso»; cómo va la grabación («Procesando»,
  «Minuta lista», «Error al transcribir»), «Ver minuta» (la misma ventana de siempre) y «Vincular a proyecto/deal». Las grabaciones de compañeros de la
  misma junta y el rescate de transcripciones atoradas funcionan igual, porque es la misma lógica: se sacó de `getMinutasOverview` a
  `src/serverUtils/minutas/juntas.ts` y la usan los dos. Se refresca cada minuto mientras está abierta.
- **Lo que no está en la agenda:** subir una grabación a mano sigue en la pestaña Minutas de cada proyecto (el Notetaker tampoco lo tenía); Talks sigue en
  el calendario del proyecto.
- Piezas: `src/lib/agenda.ts` (semana, días, juntar sin repetir, acomodo de la vista de semana; sin pantalla ni servidor),
  `src/serverUtils/inicio/agenda.ts` (sesiones del Hub, una consulta, ~90 ms; la columna de persona se busca por la fila del evento, nunca recorriendo
  `cell_values` por valor), `fetchCalendarEvents` en `src/serverUtils/graphMeetings.ts` (todas las citas; `fetchCalendarMeetings` del Notetaker no cambia),
  `src/api/getMiAgenda.ts`, `src/components/inicio/MiAgenda.tsx` (lista y tarjeta) y `SemanaAgenda.tsx` (vista de semana).
- **Pendiente:** cuando Sergio dé el visto bueno, quitar «Notetaker» del menú y mandar `/notetaker` a `/dashboard?vista=agenda`.

## Pruebas

`server/scripts/test-inicio-proyectos.ts` (11): qué proyectos salen (en curso, tuyos o abiertos este mes; no terminados ni
en stand by; las visitas de otros no cuentan), el orden, tu papel, la próxima sesión, la lista vacía, que el prefijo del
registro de uso coincida, y los textos de fecha y del buscador.

`server/scripts/test-mi-agenda.ts` (23): la semana y los días en hora de México (también al cruzar de año y de noche), que una sesión del Hub que llegó
por Outlook salga una sola vez, las de todo el día, el acomodo lado a lado, quién ve qué sesión (correo exacto, «Nombre <correo>», «Responsable», celdas
o tableros borrados), su perfil, «Ver las de mis proyectos» (las de su equipo marcadas, nunca las de otros proyectos), lo que se lee de Outlook, que el Notetaker
siga igual, y el servicio completo con Microsoft caído. Las del Notetaker
(`test-minutas-rango.ts`, `test-minutas-compartidas.ts`) siguen pasando con la lógica ya compartida.

## Pendiente

- El menú sigue diciendo «Dashboard»; si se quiere, cambiar el letrero a «Inicio» (la llave `Dashboard` de las páginas
  visibles se queda igual).
- Ver en 2 o 3 semanas, con el registro de uso, si la gente se queda en el inicio o sigue pasando de largo.
