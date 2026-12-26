# Mis pagos y Pagos del equipo

Guía viva de la nómina de cada persona y de su cuenta de pagos adicionales: moderaciones, management y otros pagos (dic 2026; la cuenta arranca el **1 de enero de 2027** y se puede registrar desde el **26 de diciembre de 2026**).

## Para qué es

Antes, Brenda y su equipo hacían una orden de compra por cada moderación y quien moderaba no veía nada. Ahora cada persona del equipo ve en
todo momento cuánto lleva ganado en pagos adicionales, cuánto se le ha pagado y cuánto falta.

Decisiones de Sergio (25-dic-2026):

- **Todos pueden recibir pagos adicionales** («todos son susceptibles a pagos adicionales que pueden ser management, moderaciones,
  producción, pagos extras»). Ya no se marca a nadie como «recibe management»: todo el equipo tiene cuenta sin tener que agregarlo.
- **Cada pago llega de su lado** («desde el registro de management, desde el módulo de moderaciones o directamente meterlo ahí»):
  - **Moderaciones: salen del calendario de cada proyecto** (ver «Moderaciones desde el calendario» abajo). Lo que no vive en el
    calendario (comunidades online, preworks, seguimientos) lo manda a aprobación el líder de cada proyecto, a nombre de quien moderó (ver
    «Mandar a aprobación» abajo). Las del propio líder, o de un proyecto sin líder, las registran Ricardo, Luis o Sergio. Nadie registra las suyas.
  - **Management: lo cierran Ricardo, Luis o Sergio** proyecto por proyecto (la idea es cada semana). Al cerrarlo, la parte de cada
    persona del equipo le cuenta con el monto de ese momento.
  - **Otros pagos: Producción, Bono, Extra y Otro** (con nota), que meten directo Ricardo, Luis o Sergio, o que manda el líder de un
    proyecto sin monto para que ellos lo pongan al aprobar. Nadie se mete un pago a sí mismo.
- **El precio de una moderación sale del nivel de quien moderó.** Cada nivel tiene un precio por tipo de dinámica (pestaña «Tarifas»).
  Llega sugerido a «Por aprobar» y ahí se puede cambiar; «Otro» no tiene precio de nivel: lo pone quien aprueba, y lleva nota.
- **El fijo a cuenta cubre todos los pagos adicionales.** Se anota un monto al mes y desde qué mes vale; los meses de antes no cambian.
- **La cuenta corre sin parar; el trimestre es solo un corte.** En el corte se paga lo que se deba. Si alguien lleva adelantado no regresa nada:
  sigue en su cuenta y lo que vaya ganando lo cubre.
- **Las personas externas siguen con orden de compra.** Aquí solo está el equipo.
- **Lo de antes de enero de 2027** entra como un saldo inicial por persona («se le debía» o «llevaba adelantado»).
- **Funciona desde el 26 de diciembre de 2026** (Sergio, 26-dic-2026: «el 1 de enero es simbólico... debería funcionar desde ahora porque
  necesito hacer pruebas»; eligió «En todos los proyectos desde hoy»). Desde ese día se aceptan fechas al registrar y mandar a aprobación, y
  cuentan las sesiones del calendario (`REGISTRO_DESDE` en `src/lib/cuentas/reglas.ts`). Los fijos, el saldo inicial y el primer corte siguen
  con el 1 de enero (`INICIO_CUENTAS`). Abrirlo a la gente no pasa solo: lo decide Sergio («Lo abro cuando yo diga»). **Antes de abrirlo,
  borrar lo que se haya registrado para probar.**
- **Es para todo el equipo** («mejor para todos de una vez para no arreglar después»): todos ven su nómina y sus pagos adicionales; quien
  lidera proyectos ve además «Revisar y mandar», donde ve lo que falta en sus calendarios y manda lo demás a aprobación.
- **Poco texto en pantalla** (Sergio, 26-dic-2026: «Trae mucho texto no? Incluso cosas que platicamos aquí que ni al caso que vean los
  usuarios»): las reglas viven en esta guía, no en las pantallas. Cada persona ve cifras, estados y el plazo de hoy; nada de quién decide qué,
  las etapas del plazo, el nivel ni el corte del trimestre.
- **El orden de «Mis pagos»** (Sergio: «primero va nómina, después mis pagos adicionales y luego lo que tienen que revisar y mandar al
  aprobacion»): Nómina, Pagos adicionales y, a quien lidera proyectos, Revisar y mandar. Abre en Nómina; los avisos traen `?ver=nomina`
  o `?ver=extras`.

## Mandar a aprobación

Decisión de Sergio (25-dic-2026): «en ese modulo de mandar a aprobación, a lo mejor tener la posibilidad de mandar mas cosas a aprobación
y ya yo les pongo el monto cuando me llegue». Eligió que las moderaciones a mano también pasen por aprobación, que el líder pueda mandar
«Producción, Extra, Bono, Otro» y que lo mande «el líder, por su equipo».

- **Qué manda el líder** (botón «Mandar a aprobación» en «Revisar y mandar»; primero elige «¿Qué es?»):
  - **Una moderación** que no vive en el calendario: quien la manda no ve ni pone precio; a «Por aprobar» llega sugerido el del nivel
    de quien moderó (en «Otro», sin precio).
  - **Un pago de Producción, Extra, Bono u Otro**: sin monto, contando qué hizo la persona.
- **Para quién:** alguien que trabajó en un proyecto que lidera; nunca para sí mismo (lo suyo lo meten Ricardo, Luis o Sergio).
- **Mientras espera** no cuenta: la persona lo ve en «Esperando visto bueno» de su cuenta y el líder, en su lista con «Esperando». El líder lo
  puede corregir o quitar; ya resuelto, ya no.
- **Lo aprueban Ricardo, Luis o Sergio** en «Pagos del equipo», pestaña «Por aprobar», junto con las sesiones del calendario puestas tarde.
  Les llega un aviso al celular que abre esa pestaña. En un pago escriben el monto; en una moderación mandada pueden cambiar el precio de cada
  una; en las del calendario el precio ya está fijo. «No pagar» la deja fuera. Nadie aprueba lo suyo. A quien le toca le llega un aviso.
- **Una sola forma de mandar, sin monto** (Sergio, 26-dic-2026: «deberíamos unificarlo no? O sea va a ser difícil que entiendan la
  diferencia... y por otro lado no poner el monto porque ese lo fijamos nosotros»). Ya no hay «Registrar»: Ricardo, Luis o Sergio también
  mandan a aprobación desde «Mis pagos» (las del líder, las de un proyecto sin líder o lo que sea), y cuenta cuando se aprueba. La ventana de
  mandar no enseña precios, niveles ni montos, y la lista de quien manda solo trae nombres. A quien manda no le llega el aviso de su propio
  envío. Lo ya aprobado (o no pagado) solo lo corrigen Ricardo, Luis o Sergio, y vuelve a «Por aprobar» con el precio de nivel de ese día
  («Otro» conserva el que tenía). Los pagos con monto ya decidido los siguen metiendo ellos directo en «Pagos del equipo».

## Moderaciones desde el calendario

Decisión de Sergio (25-dic-2026): «para moderaciones, se lleve un control desde el calendario de cada proyecto... si condiciono el pago de
moderaciones a haberlas registrado en tiempo, pues se van a disciplinar a irlo llenando».

- **La columna «Moderador».** La columna de persona «Responsable» de los calendarios se llamó «Moderador» (178 calendarios, una por
  calendario; los timelines conservan su «Responsable»). Los calendarios nuevos ya nacen con «Moderador». Ahí se pone a quien modera cada
  sesión; lo puede poner cualquiera del proyecto, también quien modera.
- **Cuenta sola cuando pasa la sesión** («sola cuando pasa la fecha»): al terminar (inicio + duración; una hora si no tiene), la sesión se
  vuelve moderación en la cuenta de quien moderó, con el precio de su nivel en ese momento, que ya no cambia. No cuentan las que tengan
  Status «Cancelada», «Caída» o «Reprogramada»; si una sesión se cancela después, se quita, y si cambian al moderador, pasa a la otra persona.
- **El tipo sale de la columna «Dinámica»** (sesión, grupo, focus → Sesión de grupo; entrevista, IDI → Entrevista; tríada, díada, dupla;
  in-home, shop along, acompañamiento, visita, salida, comida → Etnografía o acompañamiento). Si no se reconoce o está vacía, la sesión no
  cuenta y el líder la ve como «Falta la dinámica»: la corrige en el calendario.
- **El plazo se aprieta por etapas** («idealmente antes de la sesión pero no quiero ser super rígido al inicio»), en `PLAZOS` de
  `src/lib/cuentas/calendario.ts`: en enero de 2027, a más tardar el viernes de la semana de la sesión; en febrero, a más tardar el día
  siguiente; desde marzo, antes de que empiece. Las fechas se cambian ahí si se quiere ir más lento. La hora en que se puso al moderador
  se guarda al guardar la celda (`moderador_asignaciones`); volver a poner a la misma persona no la cambia.
- **Si se puso tarde, espera visto bueno**: queda «Por validar», no cuenta y quien moderó lo ve en «Esperando visto bueno». Ricardo,
  Luis o Sergio la aprueban o no en «Pagos del equipo», pestaña «Por aprobar»; nadie la suya. A quien moderó le llega un aviso en los dos casos.
- **Quien lidera** ve en «Revisar y mandar», bloque «Moderadores del calendario», las sesiones de sus proyectos que necesitan algo (sin moderador, sin
  dinámica, sin precio, esperando visto bueno), con el plazo que corre hoy (las etapas no se enseñan); tocar una abre el calendario de ese proyecto. Arriba de
  cada calendario sale una franja con cuántas sesiones no tienen moderador (del último mes y de los próximos 7 días). Además, cada día a
  las 10 de la mañana le llega un aviso al celular si mañana hay sesiones suyas sin moderador (`server/moderadoresAvisosProgramados.ts`,
  solo en Render; `MODERADORES_AVISOS=off` lo apaga).
- **Cada persona** ve sus próximas sesiones como moderador, con lo que contarían.
- **A mano ya no van las del calendario**: el líder no puede mandar una sesión de grupo, entrevista, tríada o etnografía de un proyecto
  que ese día tiene sesiones en su calendario; las que salieron del calendario no se corrigen ni se borran a mano (se corrigen en el calendario).
- La revisión corre cada vez que alguien abre «Mis pagos» o «Pagos del equipo» (`sincronizarCalendario`); no hay que hacer nada más.

## Quién ve qué

**Hoy solo lo ve Sergio** (`CUENTAS_SOLO_PARA` en `src/lib/cuentas/reglas.ts`, 25-dic-2026: «de momento solo visible para mí»). Con esa lista
puesta, nadie más entra aunque escriba la dirección, el menú solo se lo enseña a Sergio y los avisos al celular solo le llegan a él. Para
abrirlo a todos, la lista va en `null`.

**«Ver como»:** arriba de «Mis pagos», Ricardo, Luis y Sergio eligen a una persona y ven su cuenta tal como la ve ella, con «Revisar y
mandar» si lidera algún proyecto. Es solo para mirar: no se registra nada desde ahí. En «Pagos del equipo», al abrir a alguien, el botón «Ver como la ve»
lleva a lo mismo (`/mis-pagos?como=<id>`).

| Pantalla | Dónde | Quién |
|---|---|---|
| Mis pagos | `/mis-pagos`, menú Personal | Cada persona, solo lo suyo: «Nómina» y «Pagos adicionales»; si lidera proyectos, «Revisar y mandar» |
| Pagos del equipo | `/admin/pagos-equipo`, menú Administración | Ricardo, Luis y Sergio (`ADMIN_CUENTAS`); Administración (admin@) solo ve la pestaña «Nómina» (`ADMIN_NOMINA`) |

El candado de verdad está en el servidor: `getMisPagos` solo da otra cuenta a esos tres, los endpoints de equipo llaman a `exigirAdminCuentas`
y los de nómina del equipo a `exigirAdminNomina` (Ricardo, Luis, Administración y Sergio: «Ricardo, Luis, admin y yo»).

## Nómina

Decisiones de Sergio (25-dic-2026): los recibos se **suben cada quincena**; los ven **Ricardo, Luis, Administración y él** (de todos) y cada
persona los suyos con **recibos para bajar, el neto de cada pago, el desglose y el total del año**.

- **Subir:** en «Pagos del equipo», pestaña «Nómina», se arrastran todos los XML y PDF timbrados de la quincena juntos (o «Elegir archivos»).
  La pantalla los manda en tandas chicas (`src/lib/nomina/subida.ts`): cada XML con el PDF del mismo nombre y los PDF sueltos al final. El
  servidor lee cada XML (`src/lib/nomina/cfdi.ts`, sin librerías: CFDI 4.0 o 3.3 con complemento de nómina 1.2), y un PDF se acomoda con su
  recibo por el nombre, por el folio fiscal en el nombre o por el folio escrito en el PDF. El folio fiscal no se repite: subir lo mismo dos
  veces no duplica nada. Lo que no es un recibo de nómina timbrado se dice en llano («Es una factura, no un recibo de nómina»).
- **De quién es:** la primera vez que llega un RFC, alguien confirma de quién es (el Hub sugiere a la persona por la ficha de proveedor ligada
  con ese RFC o por el nombre). Mientras no se confirma, nadie lo ve. Ya confirmado, los recibos de esa persona (los de antes y los que
  vengan) le llegan solos, con aviso al celular.
- **Ver:** en «Mis pagos», apartado «Nómina»: lo cobrado en el año en grande con la barra de ganado contra descuentos, cada recibo por mes con
  su neto, y al abrirlo lo depositado, lo ganado y lo descontado concepto por concepto, «Ver PDF» y «Bajar XML» (ligas firmadas de 5 minutos).
- **Quitar:** un recibo subido por error se quita desde su ventana en «Pagos del equipo»; se borran también sus archivos.
- **Privacidad:** en la base solo queda lo que se muestra (fechas, montos, conceptos, RFC y nombre del recibo); la CURP, el NSS y lo demás se
  quedan en el XML, en el bucket privado `nomina`. Nada de esto sale en los registros del servidor.

## Cómo se calcula

- **Ganado** = moderaciones (cantidad por el precio con que se registraron) + management cerrado en pesos + otros pagos. La pantalla lo
  enseña en una barra partida por origen, cada uno con su color: moderaciones en oro, management en azul, otros pagos en verde.
- **Pagado** = el fijo de cada mes, anotado el día 1, desde enero de 2027 hasta hoy.
- **Por pagar** = saldo inicial + ganado − pagado. Si sale negativo, la pantalla dice «Llevas adelantado».
- El management sin cerrar se ve aparte («en camino») y no cuenta todavía.
- Al registrar una moderación, el precio queda fijo: si después cambia la tarifa, lo registrado no cambia. Si el líder la corrige, se
  toma el precio de ese momento.
- Management en otra moneda se muestra aparte, sin convertir.
- Las moderaciones que hubieran quedado «Por validar» o «Rechazada» con el flujo anterior no cuentan (en producción no había ninguna).

Toda la regla está en `src/lib/cuentas/reglas.ts` (`calcularCuenta`, `puedeRegistrar`, `errorDeModeracion`, `errorDePago`,
`personasDelCierre`), sin base de datos.

## Piezas

- Servidor: `src/serverUtils/cuentas/servicio.ts` (consultas y escrituras) y `esquemas.ts` (lo que sale de cada endpoint).
- Endpoints: `getMisPagos`, `saveModeracion`, `deleteModeracion`, `getPagosEquipo`, `savePagoCuenta`, `deletePagoCuenta`,
  `savePersonaCuenta`, `saveTarifasModeracion`, `closeManagementCuenta`, `savePedidoPago` y `deletePedidoPago` (el líder manda un pago sin
  monto) y `resolvePorAprobarCuenta` (aprobar o no lo que espera, con su precio o monto; reemplazó a `resolveModeracionTarde`).
- «Por aprobar» en un solo lugar: `src/serverUtils/cuentas/aprobaciones.ts`.
- Pantallas: `src/pages/MisPagosPage.tsx`, `src/pages/PagosEquipoPage.tsx`, `src/components/cuentas/` y `src/components/nomina/`.
- Nómina: servidor en `src/serverUtils/nomina/servicio.ts`; endpoints `getMiNomina`, `getNominaReciboArchivo`, `uploadNominaRecibos`,
  `getNominaEquipo`, `confirmNominaPersona`, `deleteNominaRecibo`.
- Avisos al celular, siempre a quien le cae el pago: al registrarle una moderación, al meterle otro pago, al cerrar un management y al
  aprobar (o no) lo que esperaba visto bueno. A Ricardo, Luis y Sergio, cuando un líder manda algo a aprobación. Al líder, el de «mañana hay
  sesiones sin moderador».
- Calendario: reglas puras en `src/lib/cuentas/calendario.ts` (plazos, tipo de dinámica), servidor en `src/serverUtils/cuentas/calendario.ts`
  (anotar al moderador desde `saveCellValue`, sincronizar, pendientes, próximas), pantallas
  en `src/components/cuentas/DelCalendario.tsx` y la franja `src/components/pm/AvisoSinModerador.tsx`.
- Al mandar, el proyecto ya va elegido si el líder tiene uno solo, sugiere a quienes ya moderaron en ese proyecto y, si el calendario
  del Hub tiene sesiones de ese proyecto ese día, sugiere la cantidad («Usar 3»).

## Tablas

`moderacion_niveles`, `moderacion_tarifas`, `cuentas_personas`, `cuentas_fijos`, `moderaciones`, `cuentas_management_cierres`,
`cuentas_management_personas` y `cuentas_pagos` (los otros pagos). Viven fuera de `generate.py`, igual que las de Pagos de management. Las
crean `server/scripts/add-cuentas-tables.ts` y `server/scripts/add-cuentas-pagos.ts`, **que no se ejecutan solos y van antes de subir el
código**. Sin las tablas, las pantallas dicen que todavía no está listo y no truenan. La columna `cuentas_personas.recibe_management` se
quedó en la tabla pero ya no se usa.

El mismo script marca como «ya se pagó antes» el management de todo proyecto que no esté En curso ni Stand by (ensayo en producción del
25-dic-2026: 247 repartos de proyectos finalizados; quedan 8 por cerrar, 7 en curso y 1 en stand by).

Calendario: `moderador_asignaciones` (quién y cuándo se puso al moderador de cada sesión) y la columna `moderaciones.event_id` (la sesión
de donde salió). Las crea `server/scripts/add-moderador-calendario.ts`, que además cambia «Responsable» por «Moderador» en los calendarios y
anota a los moderadores ya puestos, con la hora de su celda (ensayo en producción del 25-dic-2026: 178 columnas, 82 moderadores). **No se
ejecuta solo y va antes de subir el código.** Sin esa tabla, «Mis pagos» dice que todavía no está listo y el calendario sigue funcionando.

Mandar a aprobación: `cuentas_pagos.estado` («Por aprobar», «Aprobado», «Rechazado»; los pagos directos nacen «Aprobado»), el monto ya
puede ir vacío mientras espera, `resuelto_por` y `resuelto_at`, y `moderaciones.registrada_por` (quién la mandó). Los crea
`server/scripts/add-cuentas-aprobaciones.ts`, **que no se ejecuta solo y va antes de subir el código**. Sin esas columnas, «Mis pagos» dice
que todavía no está listo.

Nómina: `nomina_personas` (de quién es cada RFC) y `nomina_recibos` (uno por folio fiscal), más el bucket privado `nomina`. Los crea
`server/scripts/add-nomina-tables.ts`, **que no se ejecuta solo y va antes de subir el código**.

## Pruebas

`server/scripts/test-mis-pagos.ts`: 31 pruebas (reglas puras y endpoints de punta a punta contra PGlite con el esquema real: quién manda, lo que espera visto bueno, aprobar con precio o monto, «No pagar», nadie aprueba lo suyo, precios, otros pagos, fijos, management para todo el equipo; datos inventados).
`server/scripts/test-moderador-calendario.ts`: 16 pruebas (tipo de dinámica, plazos por etapa, la hora al guardar la celda, que cuente sola,
cancelada, sin precio, puesta tarde y su visto bueno, nadie aprueba la suya, cambio de moderador, bloqueo a mano, aviso al líder, cambio de
nombre solo en calendarios; datos inventados).
`server/scripts/test-nomina.ts`: 17 pruebas (leer recibos, tandas de subida, subir y emparejar, confirmar, quién ve y baja qué, el candado;
recibos y RFC inventados).

## Pendiente

- **Etapa 2, antes del corte de marzo de 2027:** el corte del trimestre arma la orden de pago por lo que se deba, a nombre del proveedor
  ligado a la persona y aprobada por alguien más; ese pago cuenta como pagado y la cuenta sigue.
- Abrirlo al equipo (`CUENTAS_SOLO_PARA` en `null`) cuando Sergio lo diga; antes, subir la primera quincena real y confirmar los RFC.
