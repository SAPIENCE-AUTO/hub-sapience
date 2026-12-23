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

## Pruebas

`server/scripts/test-inicio-proyectos.ts` (11): qué proyectos salen (en curso, tuyos o abiertos este mes; no terminados ni
en stand by; las visitas de otros no cuentan), el orden, tu papel, la próxima sesión, la lista vacía, que el prefijo del
registro de uso coincida, y los textos de fecha y del buscador.

## Pendiente

- El menú sigue diciendo «Dashboard»; si se quiere, cambiar el letrero a «Inicio» (la llave `Dashboard` de las páginas
  visibles se queda igual).
- Ver en 2 o 3 semanas, con el registro de uso, si la gente se queda en el inicio o sigue pasando de largo.
