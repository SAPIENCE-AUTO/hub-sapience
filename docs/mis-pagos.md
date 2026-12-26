# Mis pagos y Pagos del equipo

Guía viva de la nómina de cada persona y de su cuenta de pagos adicionales: moderaciones, management y otros pagos (dic 2026, arranca el **1 de enero de 2027**).

## Para qué es

Antes, Brenda y su equipo hacían una orden de compra por cada moderación y quien moderaba no veía nada. Ahora cada persona del equipo ve en
todo momento cuánto lleva ganado en pagos adicionales, cuánto se le ha pagado y cuánto falta.

Decisiones de Sergio (25-dic-2026):

- **Todos pueden recibir pagos adicionales** («todos son susceptibles a pagos adicionales que pueden ser management, moderaciones,
  producción, pagos extras»). Ya no se marca a nadie como «recibe management»: todo el equipo tiene cuenta sin tener que agregarlo.
- **Cada pago llega de su lado** («desde el registro de management, desde el módulo de moderaciones o directamente meterlo ahí»):
  - **Moderaciones: las registra el líder de cada proyecto**, a nombre de quien moderó, y cuentan en ese momento (ya no hay paso de
    validar). Las del propio líder, o de un proyecto sin líder, las registran Ricardo, Luis o Sergio. Nadie registra las suyas.
  - **Management: lo cierran Ricardo, Luis o Sergio** proyecto por proyecto (la idea es cada semana). Al cerrarlo, la parte de cada
    persona del equipo le cuenta con el monto de ese momento.
  - **Otros pagos: Producción, Bono, Extra y Otro** (con nota), que meten directo Ricardo, Luis o Sergio. Nadie se mete un pago a sí mismo.
- **El precio de una moderación sale del nivel de quien moderó.** Cada nivel tiene un precio por tipo de dinámica (pestaña «Tarifas»).
  «Otro» lo pone quien registra y lleva nota. Si esa persona no tiene precio para ese tipo, no se puede registrar hasta ponerle nivel.
- **El fijo a cuenta cubre todos los pagos adicionales.** Se anota un monto al mes y desde qué mes vale; los meses de antes no cambian.
- **La cuenta corre sin parar; el trimestre es solo un corte.** En el corte se paga lo que se deba. Si alguien lleva adelantado no regresa nada:
  sigue en su cuenta y lo que vaya ganando lo cubre.
- **Las personas externas siguen con orden de compra.** Aquí solo está el equipo.
- **Lo de antes de enero de 2027** entra como un saldo inicial por persona («se le debía» o «llevaba adelantado»).
- **Es para todo el equipo** («mejor para todos de una vez para no arreglar después»): todos ven su nómina y sus pagos adicionales; quien
  lidera proyectos ve además «De mis proyectos», donde registra las moderaciones.

## Quién ve qué

**Hoy solo lo ve Sergio** (`CUENTAS_SOLO_PARA` en `src/lib/cuentas/reglas.ts`, 25-dic-2026: «de momento solo visible para mí»). Con esa lista
puesta, nadie más entra aunque escriba la dirección, el menú solo se lo enseña a Sergio y los avisos al celular solo le llegan a él. Para
abrirlo a todos, la lista va en `null`.

**«Ver como»:** arriba de «Mis pagos», Ricardo, Luis y Sergio eligen a una persona y ven su cuenta tal como la ve ella, con «De mis
proyectos» si lidera alguno. Es solo para mirar: no se registra nada desde ahí. En «Pagos del equipo», al abrir a alguien, el botón «Ver como la ve»
lleva a lo mismo (`/mis-pagos?como=<id>`).

| Pantalla | Dónde | Quién |
|---|---|---|
| Mis pagos | `/mis-pagos`, menú Personal | Cada persona, solo lo suyo: «Pagos adicionales» y «Nómina»; si lidera proyectos, «De mis proyectos» |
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
  `savePersonaCuenta`, `saveTarifasModeracion`, `closeManagementCuenta`.
- Pantallas: `src/pages/MisPagosPage.tsx`, `src/pages/PagosEquipoPage.tsx`, `src/components/cuentas/` y `src/components/nomina/`.
- Nómina: servidor en `src/serverUtils/nomina/servicio.ts`; endpoints `getMiNomina`, `getNominaReciboArchivo`, `uploadNominaRecibos`,
  `getNominaEquipo`, `confirmNominaPersona`, `deleteNominaRecibo`.
- Avisos al celular, siempre a quien le cae el pago: al registrarle una moderación, al meterle otro pago y al cerrar un management.
- Al registrar, el proyecto ya va elegido si el líder tiene uno solo, sugiere a quienes ya moderaron en ese proyecto y, si el calendario
  del Hub tiene sesiones de ese proyecto ese día, sugiere la cantidad («Usar 3»).

## Tablas

`moderacion_niveles`, `moderacion_tarifas`, `cuentas_personas`, `cuentas_fijos`, `moderaciones`, `cuentas_management_cierres`,
`cuentas_management_personas` y `cuentas_pagos` (los otros pagos). Viven fuera de `generate.py`, igual que las de Pagos de management. Las
crean `server/scripts/add-cuentas-tables.ts` y `server/scripts/add-cuentas-pagos.ts`, **que no se ejecutan solos y van antes de subir el
código**. Sin las tablas, las pantallas dicen que todavía no está listo y no truenan. La columna `cuentas_personas.recibe_management` se
quedó en la tabla pero ya no se usa.

El mismo script marca como «ya se pagó antes» el management de todo proyecto que no esté En curso ni Stand by (ensayo en producción del
25-dic-2026: 247 repartos de proyectos finalizados; quedan 8 por cerrar, 7 en curso y 1 en stand by).

Nómina: `nomina_personas` (de quién es cada RFC) y `nomina_recibos` (uno por folio fiscal), más el bucket privado `nomina`. Los crea
`server/scripts/add-nomina-tables.ts`, **que no se ejecuta solo y va antes de subir el código**.

## Pruebas

`server/scripts/test-mis-pagos.ts`: 27 pruebas (reglas puras y endpoints de punta a punta contra PGlite con el esquema real: quién registra, precios, otros pagos, fijos, management para todo el equipo; datos inventados).
`server/scripts/test-nomina.ts`: 17 pruebas (leer recibos, tandas de subida, subir y emparejar, confirmar, quién ve y baja qué, el candado;
recibos y RFC inventados).

## Pendiente

- **Etapa 2, antes del corte de marzo de 2027:** el corte del trimestre arma la orden de pago por lo que se deba, a nombre del proveedor
  ligado a la persona y aprobada por alguien más; ese pago cuenta como pagado y la cuenta sigue.
- Abrirlo al equipo (`CUENTAS_SOLO_PARA` en `null`) cuando Sergio lo diga; antes, subir la primera quincena real y confirmar los RFC.
