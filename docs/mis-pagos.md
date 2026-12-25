# Mis pagos y Pagos del equipo

Guía viva de la nómina de cada persona y del estado de cuenta de moderaciones y management (dic 2026, arranca el **1 de enero de 2027**).

## Para qué es

Antes, Brenda y su equipo hacían una orden de compra por cada moderación y quien moderaba no veía nada. Ahora cada persona del equipo
registra sus moderaciones, el líder del proyecto las valida y la persona ve en todo momento cuánto lleva ganado, cuánto se le ha pagado y
cuánto falta. Lo mismo con su parte del management.

Decisiones de Sergio (25-dic-2026):

- **Valida el líder del proyecto.** Si el proyecto no tiene líder, o si quien moderó es el líder, validan Ricardo, Luis o Sergio. Nadie valida lo suyo.
- **El precio sale del nivel de la persona.** Cada nivel tiene un precio por tipo de dinámica (pestaña «Tarifas»). «Otro» lo pone quien registra y lleva nota.
- **El fijo a cuenta cubre moderaciones y management.** Se anota un monto al mes y desde qué mes vale; los meses de antes no cambian.
- **La cuenta corre sin parar; el trimestre es solo un corte.** En el corte se paga lo que se deba. Si alguien lleva adelantado no regresa nada:
  sigue en su cuenta y lo que vaya ganando lo cubre.
- **El management se cierra proyecto por proyecto** (la idea es cada semana). Al cerrarlo, la parte de cada persona del equipo que recibe management le cuenta con el monto de ese momento.
- **Las personas externas siguen con orden de compra.** Aquí solo está el equipo.
- **Lo de antes de enero de 2027** entra como un saldo inicial por persona («se le debía» o «llevaba adelantado»).
- **Es para todo el equipo** («mejor para todos de una vez para no arreglar después»): todos ven su nómina; quien modera, recibe management
  o valida, ve además «Moderación y management».

## Quién ve qué

**Hoy solo lo ve Sergio** (`CUENTAS_SOLO_PARA` en `src/lib/cuentas/reglas.ts`, 25-dic-2026: «de momento solo visible para mí»). Con esa lista
puesta, nadie más entra aunque escriba la dirección, el menú solo se lo enseña a Sergio y los avisos al celular solo le llegan a él. Para
abrirlo a todos, la lista va en `null`.

**«Ver como»:** arriba de «Mis pagos», Ricardo, Luis y Sergio eligen a una persona y ven su cuenta tal como la ve ella, con lo que a ella le
toca validar. Es solo para mirar: no se registra ni se valida desde ahí. En «Pagos del equipo», al abrir a alguien, el botón «Ver como la ve»
lleva a lo mismo (`/mis-pagos?como=<id>`).

| Pantalla | Dónde | Quién |
|---|---|---|
| Mis pagos | `/mis-pagos`, menú Personal | Cada persona, solo lo suyo: «Nómina» siempre, y «Moderación y management» si tiene cuenta o algo que validar |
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

- **Acumulado** = moderaciones validadas (cantidad por el precio con que se validaron) + management cerrado en pesos.
- **Pagado** = el fijo de cada mes, anotado el día 1, desde enero de 2027 hasta hoy.
- **Por pagar** = saldo inicial + acumulado − pagado. Si sale negativo, la pantalla dice «Llevas adelantado».
- Lo que espera validación y el management sin cerrar se ven aparte y no cuentan todavía.
- Al validar, el precio queda fijo en la moderación: si después cambia la tarifa, lo validado no cambia.
- Management en otra moneda se muestra aparte, sin convertir.

Toda la regla está en `src/lib/cuentas/reglas.ts` (`calcularCuenta`, `puedeValidar`, `errorDeModeracion`, `personasDelCierre`), sin base de datos.

## Piezas

- Servidor: `src/serverUtils/cuentas/servicio.ts` (consultas y escrituras) y `esquemas.ts` (lo que sale de cada endpoint).
- Endpoints: `getMisPagos`, `saveModeracion`, `deleteModeracion`, `validateModeraciones`, `getPagosEquipo`, `savePersonaCuenta`,
  `saveTarifasModeracion`, `closeManagementCuenta`.
- Pantallas: `src/pages/MisPagosPage.tsx`, `src/pages/PagosEquipoPage.tsx`, `src/components/cuentas/` y `src/components/nomina/`.
- Nómina: servidor en `src/serverUtils/nomina/servicio.ts`; endpoints `getMiNomina`, `getNominaReciboArchivo`, `uploadNominaRecibos`,
  `getNominaEquipo`, `confirmNominaPersona`, `deleteNominaRecibo`.
- Avisos al celular: al registrar, a quien valida (o a Ricardo, Luis y Sergio si no hay líder); al validar o regresar, a quien moderó; al cerrar management, a quien le cuenta. El aviso de «te toca validar» abre `/mis-pagos?validar=1`.
- Al registrar, si el calendario del Hub tiene sesiones de ese proyecto ese día, sugiere la cantidad («Usar 3»).

## Tablas

`moderacion_niveles`, `moderacion_tarifas`, `cuentas_personas`, `cuentas_fijos`, `moderaciones`, `cuentas_management_cierres`,
`cuentas_management_personas`. Viven fuera de `generate.py`, igual que las de Pagos de management, y las crea
`server/scripts/add-cuentas-tables.ts`, **que no se ejecuta solo y va antes de subir el código**. Sin las tablas, las pantallas dicen que
todavía no está listo y no truenan.

El mismo script marca como «ya se pagó antes» el management de todo proyecto que no esté En curso ni Stand by (ensayo en producción del
25-dic-2026: 247 repartos de proyectos finalizados; quedan 8 por cerrar, 7 en curso y 1 en stand by).

Nómina: `nomina_personas` (de quién es cada RFC) y `nomina_recibos` (uno por folio fiscal), más el bucket privado `nomina`. Los crea
`server/scripts/add-nomina-tables.ts`, **que no se ejecuta solo y va antes de subir el código**.

## Pruebas

`server/scripts/test-mis-pagos.ts`: 25 pruebas (reglas puras y endpoints de punta a punta contra PGlite con el esquema real; datos inventados).
`server/scripts/test-nomina.ts`: 17 pruebas (leer recibos, tandas de subida, subir y emparejar, confirmar, quién ve y baja qué, el candado;
recibos y RFC inventados).

## Pendiente

- **Etapa 2, antes del corte de marzo de 2027:** el corte del trimestre arma la orden de pago por lo que se deba, a nombre del proveedor
  ligado a la persona y aprobada por alguien más; ese pago cuenta como pagado y la cuenta sigue.
- Abrirlo al equipo (`CUENTAS_SOLO_PARA` en `null`) cuando Sergio lo diga; antes, subir la primera quincena real y confirmar los RFC.
