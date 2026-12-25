# Órdenes de compra (ODC): candados y aprobaciones

Guía viva del módulo `/admin/ordenes`. Lo que aquí se describe lo decidió Sergio el 24-dic-2026 en el documento
«Órdenes de compra: cambios propuestos» (claves A, P, E, L y D).

## Quién aprueba qué

- **Tope por área y nivel (A1).** Cada quien aprueba hasta el tope de su nivel (el `role` del usuario: Owner, Socio,
  Head, Líder, Coordinador, Analista) en cada una de sus áreas (`users.cost_centers`). La tabla vive en
  `topes_aprobacion` y se edita en Configuración, pestaña de límites (solo Owner o Socio). Vacío quiere decir sin límite y 0 quiere
  decir que ese nivel no aprueba. Montos de arranque, en pesos:

  | Área | Owner | Socio | Head | Líder, Coordinador, Analista |
  |---|---|---|---|---|
  | Reclutamiento e Incentivos | sin límite | $1,000,000 | $30,000 | $0 |
  | Moderaciones | sin límite | $1,000,000 | $40,000 | $0 |
  | Logística | sin límite | $1,000,000 | $40,000 | $0 |
  | Management | sin límite | $1,000,000 | $50,000 | $0 |
  | Otros | sin límite | $1,000,000 | $40,000 | $0 |

- **Excepción personal (A2).** `users.max_approval_amount` reemplaza a la tabla en todas las áreas de esa persona, pero
  solo si trae su motivo (`users.tope_motivo`). Sin motivo no cuenta. Ponerla, cambiarla o quitarla lo hace un Owner
  o un Socio. Una excepción de $0 con motivo sirve para que alguien no apruebe (la cuenta de prueba MAIN ADMIN).
- **Libertad total (A5).** Solo Sergio (`LIBERTAD_TOTAL_PARA` en `src/lib/compras/topes.ts`): sin límite, y puede
  aprobar las ODC que le pagan a él.
- **Visor** nunca aprueba. Coordinadores y analistas crean ODC pero no aprueban (A6).
- **Dólares (A8).** Se pasan a pesos con el tipo de cambio del día. Si ese día no se puede traer el tipo de cambio, la ODC no
  se aprueba sin él (salvo libertad total).
- **Quien recibe el dinero no aprueba (P1).** Una ODC es «para alguien del equipo» si su proveedor está ligado a un
  usuario (`suppliers.user_id`, campo «Es del equipo» en la ficha del proveedor) o si el nombre del proveedor es
  idéntico al nombre completo de alguien del Hub (sin acentos ni mayúsculas). Marcar a alguien como del equipo lo
  hace cualquiera. Quitarlo o cambiarlo, solo un Owner o un Socio. El 24-dic-2026 se ligaron los 12 proveedores del
  catálogo que eran personas del equipo.
- **A quién le llega (A4).** Al mandar a aprobación le llega un aviso al celular (y la campana) a la gente del
  siguiente escalón: quienes pueden aprobarla con el tope más chico que alcanza. Si nadie alcanza, a Sergio. El aviso
  abre la ODC (`/admin/ordenes?abrir=<id>`).
- **«Guardar y aprobar» (A3).** Si una ODC tuya cabe en tu tope, se aprueba en un paso y queda en su historial.
- **P4.** La ventana de la ODC dice para quién es y quién la puede aprobar.

## La pantalla, por pasos (etapa 2, L2 a L11)

Sergio, 24-dic-2026: «Me sigue pareciendo confuso o poco fácil de usar/ navegar (sobre todo en movil)»; con el dibujo
de la propuesta, «Sí». La pantalla se ordena por lo que le falta a cada ODC:

| Paso | Qué hay ahí | En rojo |
|---|---|---|
| Borradores | Falta mandarlas a aprobación | Las devueltas para corregir |
| Por aprobar | Esperan a alguien con tope suficiente; primero las que tú apruebas | |
| Por mandar al proveedor | Aprobadas sin correo | Más de 3 días sin mandar |
| Enviadas, pendientes de pago | Ya las tiene el proveedor; falta su factura o el pago | Más de 10 días sin factura, factura rechazada o pago programado que ya pasó su fecha |
| Pagadas | Este mes, el mes pasado o todas | |

«Enviadas, pendientes de pago» junta lo que primero eran tres pasos (esperando factura, factura por revisar y por pagar).
Sergio, 24-dic-2026: «no es suficiente con tener las enviadas a proveedor pendientes de pago... y las pagadas?». La factura
y el pago los trabaja Administración en «Facturas de proveedores» y «Pagos a proveedores» (hoy las ven 6 personas); aquí
quien hizo la orden ve cómo va. Adentro del paso:

- Una **barra de tres colores** dice cuántas van sin factura, con la factura por revisar y por pagar (`partes` del resumen).
- **«Todas | Sin factura | Con factura»** filtra la lista. «Sin factura» es la lista que hay que perseguir y la única que no
  sale en ninguna otra pantalla.
- «Más viejas primero» acomoda cada orden por la fecha que importa en su parte: cuándo se mandó (sin factura), cuándo llegó
  la factura (por revisar) o para cuándo es el pago (por pagar). Así arriba queda lo atrasado y al final los pagos que vienen.

Cada paso lleva su ícono y un color, unidos por una línea en el celular y por flechas en la computadora. Cada ODC lleva una
**línea de cinco puntos** (creada, aprobada, mandada al proveedor, con factura, pagada), como la de Cobranza: lo hecho en
azul, donde va en dorado (rojo si se atrasó) y lo pagado con palomita verde. Las de «Aparte» y las canceladas no la llevan.
Sergio: «todo lo quiero super didáctico, fácil de entender a golpe de vista, catchy, visual».

Aparte (no se mandan al proveedor; nada se borra y siguen contando en los costos por proyecto):

- **Moderación**: se paga de otra forma (decisión de Sergio, 24-dic-2026).
- **Para alguien del equipo**: se le paga a alguien de la casa.
- **Traídas de Monday** (`origen = 'Migrada'`): historial que se manejó allá. También van aquí las traídas que sí se
  mandaron pero no tienen ni factura ni pago en el Hub: su estatus lo dejó Monday («Factura recibida», «Pagada») y
  nadie las va a mover aquí. Sin esta regla, «Factura por revisar» tenía 185 y solo una era de verdad.
- **Canceladas**.

Cómo se usa:

- **Celular**: la entrada dice «Te toca» (lo que puedes aprobar, tus devueltas y tus borradores), y «Cómo van» con
  cuántas hay en cada paso y cuánto suman por moneda. Tocar un paso abre sus ODC en tarjetas; el botón de atrás del
  teléfono regresa. «Seleccionar varias» abre la barra de acciones encima del menú de abajo.
- **Computadora**: los pasos van en una franja de recuadros y abajo una tabla corta del paso elegido.
- **Filtros** (proyecto, rubro, proveedor y fecha de la ODC) valen para los números y para la lista. Se recuerdan, junto
  con el orden de cada paso y «Agrupar por proyecto», en el navegador (`odc-vista-pasos`).
- **Buscar** recorre todos los pasos: por número (sin importar prefijo ni ceros: «3293» encuentra «RI-03293»),
  proveedor, proyecto, rubro o concepto.
- **Lo filtrado** dice cuántas ODC y cuánto suman, por moneda (nunca se suman pesos con dólares).
- **Bajar a Excel** baja lo que se ve, completo: paso, qué le falta, proveedor, concepto, proyecto, rubro, monto,
  fecha, quién la creó y la liga directa a cada ODC; totales por moneda con fórmula.
- **Liga directa**: «Copiar liga» en la ventana de cada ODC (`/admin/ordenes?abrir=<id>`).
- **Varias a la vez**: aprobar y mandar correos preguntan antes; «A la papelera» sale solo si todas las elegidas se pueden borrar.
- **Rápida**: la pantalla baja solo lo que se ve, de 60 en 60 (`getOdcPasos`). Antes bajaba las 3,400 ODC (2.4 MB) cada vez.

## Papelera, retirar de aprobación y la ventana de cada ODC (etapa 3, primera parte: E8, D7 y D8)

- **Papelera (E8)**: borrar una ODC ya no la borra para siempre. Se guarda completa en `odc_papelera` (la orden tal
  cual, sus líneas y qué renglones del historial y qué adjuntos eran suyos) y sale de la lista. Se ve en «Aparte», como
  «Papelera», y de ahí se regresa igual que estaba: mismo id, líneas, historial y adjuntos. Si mientras tanto otra ODC
  tomó su número, regresa con el siguiente libre de su serie y el aviso lo dice. Al borrar sale «Deshacer».
  Socios, Finanzas y quien tiene libertad total ven toda la papelera y regresan cualquiera; los demás, lo que ellos
  borraron. Qué se puede borrar no cambió: nada con factura, con pago o ya mandado al proveedor (eso se cancela).
  Nada se borra solo de la papelera.
- **Retirar de aprobación (D7)**: quien creó la ODC (o Socios) la regresa a borrador para corregirla mientras nadie
  la haya aprobado, sin pedir que se la rechacen. Queda en el historial. Al corregir una ODC devuelta, el comentario de
  quien la regresó sale arriba del formulario.
- **La ventana de cada ODC (D8)**:
  - «Cómo va» usa los mismos 5 momentos y colores que la línea de puntos de la lista (antes eran 7 pasos con
    abreviaturas que en el celular se encimaban), y abajo dice qué le falta.
  - Primero las líneas, luego los pagos y al final el PDF.
  - «Rechazar» ahora dice «Regresar para corregir», en ámbar, y pide «Qué hay que corregir».
  - «Cancelar ODC» va aparte, a la izquierda y discreto, y su ventana explica qué pasa: ya no se aprueba, no se manda
    ni se paga, y se queda en «Canceladas» con su historial. Un borrador que se puede mandar a la papelera ya no enseña
    también «Cancelar».
  - El paso que sigue va relleno («Mandar a aprobación», «Aprobar», «Mandar al proveedor»).
  - En el celular, esos botones van arriba y a todo lo ancho; cancelar y la papelera, abajo.
  - El recuadro morado solo sale cuando dice algo que no está arriba: que es para alguien del equipo, que nadie alcanza
    a aprobarla, o por qué tú no puedes.
  - El formulario de edición va en una columna en el celular.

## Factura y pagos dentro de la ODC, con el saldo (etapa 3, D1)

- En la ventana de cada ODC, el bloque «Factura y pagos» dice cuánto **se debe**, cuánto **se pagó** y cuánto
  **falta**, con una barra (verde oscuro lo pagado, dorado lo programado y para cuándo). Abajo va cada factura del
  proveedor (también la rechazada, en rojo, con el motivo que se anotó al revisarla) y cada pago (pagado, programado o
  cancelado, con su fecha y método).
- **Lo que se debe** es la factura neta de retenciones (sin contar las rechazadas); si todavía no hay factura, el total
  de la ODC. Hay facturas guardadas ya netas y otras con IVA antes de retenciones: si el desglose (subtotal, IVA,
  retenciones) cuadra con la segunda forma, se restan las retenciones.
- **«Pagada»** ahora quiere decir que lo pagado cubre lo que se debe (con hasta 5 % o un peso de diferencia por
  redondeos). Si se pagó menos y la diferencia coincide con una retención conocida (honorarios, RESICO con IVA
  retenido, flete o RESICO) que no se anotó en la factura, también cuenta como pagada y la ventana lo explica. Si no,
  la ODC queda **«Pago parcial»**: va en «Enviadas, pendientes de pago», con factura, y la línea dice «Se pagó una
  parte; falta $X».
- Revisado contra producción el 24-dic-2026: de las 841 ODC con algún pago hecho, 840 siguen «Pagada» (10 de ellas
  con una retención sin anotar en la factura) y solo una, pagada a la mitad, pasa a «Pago parcial».
- Antes la ventana bajaba **todos** los pagos del Hub, con cuentas de banco, a cualquier persona, y se quedaba con los
  de esa ODC. Ahora `getOdcFacturaYPagos` trae solo los de esa ODC, a quien puede verla (la misma regla que la lista,
  `comoVeLaOdc` en `lista.ts`), y sin cuentas de banco.
- Los anticipos son ODC aparte (`tipo_de_oc`), así que el pago de un anticipo no marca pagado el cierre. Ligar el
  anticipo con su cierre para que el cierre descuente lo ya pagado es D6.
- Regla pura en `src/lib/compras/saldoOdc.ts` (`netoDeFactura`, `saldoDeOdc`); la usan la lista
  (`computeEnrichedStatus` en `lista.ts`) y el endpoint. Pantalla: `components/purchases/OdcFacturaYPagos.tsx`.

## Duplicar y avisos a quien la creó (etapa 3, D5 y D4)

- **Duplicar (D5)**: «Duplicar» en la ventana de cada ODC (no lo ve quien solo consulta) abre una ODC nueva con lo mismo
  que la original: proveedor, proyecto, rubro, moneda, condiciones, tipo, a quién se factura, descripción y líneas. La
  fecha es la de hoy y las notas van vacías (cada orden lleva las suyas). Un aviso arriba del formulario dice de cuál
  se copió y pide revisar cantidades y montos. Se guarda con su propio número y su historial dice «Se hizo copiando la
  ODC …». Sirve, por ejemplo, para los incentivos de la siguiente ola.
- **Aviso a quien la creó (D4)**: cuando alguien aprueba la ODC, a quien la creó le llega al celular «ODC … aprobada»
  con quién la aprobó y que sigue mandarla al proveedor. Cuando se la regresan, «te la regresaron para corregir» con
  el comentario. Al tocarlo abre la ODC. No se avisa a uno mismo (cuando quien la creó la aprueba con «Guardar y
  aprobar»). El aviso a quien aprueba ya existía (`avisarQuienSigue`); los dos usan la misma etiqueta, así que el nuevo
  reemplaza al anterior en vez de apilarse. Función: `avisarAQuienLaCreo` en `src/serverUtils/compras/aprobacion.ts`.
- De paso: la fecha de una ODC nueva sale con la hora de México (antes, después de las 6 de la tarde salía la de mañana).

## Anticipos que se descuentan (etapa 3, D6)

- Cualquier ODC que no sea anticipo (un cierre o una normal) puede descontar uno o varios anticipos del mismo proveedor.
  Cada anticipo guarda en qué orden se descuenta (`purchase_orders.descuenta_en`) y se descuenta en una sola.
- En el formulario, «¿Qué anticipos descuenta esta orden?» muestra con casillas los anticipos del proveedor que no
  están cancelados, que la persona ve y que no se descuentan ya en otra orden. Primero salen los que ya descuenta,
  luego los del mismo proyecto. Para reconocer cada uno: número, monto, proyecto (código y nombre), concepto (su
  descripción o, si no tiene, sus líneas), fecha y si está pagado, pagado en parte o sin pagar. Con concepto, fecha y
  monto se distinguen 219 de los 220 casos de un proveedor con varios anticipos en el mismo proyecto (revisado el
  25-dic-2026). En un cierre la pregunta sale siempre; en una normal, solo si el proveedor tiene anticipos libres.
- Al marcarlos, el formulario dice cuánto se pagó de verdad de esos anticipos y cuánto suma el servicio con esta orden.
  Si a un anticipo le falta dinero por pagar, lo avisa: si ya no se va a pagar ahí, hay que sumarlo a la orden.
- En la ventana de la ODC, dentro de «Factura y pagos», la orden muestra «Descuenta N anticipos» con el estado de cada
  uno, su fecha y concepto, «Abrir» y «Todo junto» (se debe, pagado y falta). Un anticipo muestra «Este anticipo se descuenta en» y la orden.
- El servidor no deja descontar un anticipo de otro proveedor, cancelado, que ya se descuenta en otra orden, que no es
  anticipo o que la persona no ve; y una ODC de anticipo no descuenta otros. Si una orden se vuelve anticipo, suelta
  los suyos. «Duplicar» no copia los anticipos.
- Un anticipo queda libre otra vez si la orden donde se descontaba se cancela o se va a la papelera. Si esa orden
  regresa de la papelera y nadie lo usó, lo recupera. Por eso no hay llave foránea.
- Las ODC de antes no se ligaron solas: 252 cierres tienen dos o más anticipos posibles del mismo proveedor y proyecto
  y no se adivina cuáles son. Se ligan al editar la orden.
- Código: regla pura en `src/lib/compras/anticipo.ts`; servidor en `src/serverUtils/compras/anticipos.ts`; endpoint
  `getOdcAnticipos`; `savePurchaseOrder` (`anticipoIds`) y `getOdcFacturaYPagos` (`anticipos` y `descuentaEn`).

## El PDF y el botón de atrás en el celular (25-dic-2026)

Sergio: «no me muestra el pdf en el movil... y también medio se trabó» y «le doy "atras" en mi movil esperando que se
cierre y en realidad me lleva al dashboard».

- **El PDF** (`components/purchases/OdcPdf.tsx`): en la computadora se ve dentro de la ventana de la ODC, con «Abrir en
  otra pestaña». En el celular sale una tarjeta «Ver PDF» que lo abre en el visor del teléfono, con todas sus hojas (un
  PDF dentro de la página no se ve bien en el celular). Se usa la liga del PDF (2,409 ODC la tienen); las viejas que solo
  lo guardan en la base (949) lo bajan al tocar «Ver PDF». Si el teléfono bloquea la ventana nueva, se descarga.
- Antes: la vista previa se había borrado por error al meter «Factura y pagos» (9b9e38c, 24-dic); el botón «Bajar PDF»
  llevaba el PDF entero metido en la liga, que el iPhone no abre y podía trabar la pantalla; y cada vez que se abría una
  ODC se bajaba su PDF aunque no se viera. Ya no.
- Al rehacer el PDF, su liga lleva la hora, para que el teléfono no muestre el de antes.
- **Atrás** (`src/hooks/useAtrasCierra.ts`): al abrirse una ventana de la pantalla (la ODC, su formulario, filtros,
  papelera o una confirmación) se agrega un paso al historial; «atrás» la cierra y se queda en la lista. Si se cierra con
  la X, ese paso se quita, y el siguiente «atrás» sale de la pantalla como siempre. Pasar de la ODC a su formulario no
  toca el historial. Se puede usar en otras pantallas con ventanas: una llamada por pantalla, con «hay algo abierto» y
  «cerrar todo».

## Dónde vive

- Reglas puras: `src/lib/compras/topes.ts` (también las usa la pantalla). Candados de la etapa 1 (cancelar, borrar,
  pagar, correo): `src/lib/compras/odcReglas.ts`.
- Servidor: `src/serverUtils/compras/aprobacion.ts` (lee topes, gente, ligas de proveedores y tipo de cambio).
- Pasos: reglas puras en `src/lib/compras/pasos.ts` (en qué paso va, qué le falta, filtros, búsqueda, orden, totales,
  «Te toca»); quién ve qué y las fechas de cada paso, en `src/serverUtils/compras/lista.ts` (`cargarOdcVisibles`, la
  usan `getOdcPasos` y `getPurchaseOrders`, así que las dos dan las mismas ODC).
- Papelera: `src/serverUtils/compras/papelera.ts` (guardar, listar, contar y regresar, en transacción); endpoints
  `deletePurchaseOrder` (manda a la papelera), `getOdcPapelera`, `regresarOdcDePapelera`; pantalla
  `components/purchases/OdcPapelera.tsx`. Retirar de aprobación: `withdrawPurchaseOrder` y `motivoNoSePuedeRetirar`
  en `odcReglas.ts`.
- Endpoints: `getOdcPasos` (la pantalla: resumen, lista por partes, catálogos de filtros y una sola ODC por liga),
  `approvePurchaseOrder`, `rejectPurchaseOrder`, `submitPurchaseOrder`, `getPurchaseOrders` (la lista completa de
  antes, con `aprobacion`, `paraEquipo` y `miAprobacion`), `getTopesAprobacion`, `saveTopeAprobacion`, `updateUser`
  (excepción), `saveSupplier` y `getAdminData` («Es del equipo»).
- Pantallas: `PurchasesPage.tsx` (arma todo), y en `components/purchases/`: `OdcPasosVista.tsx` («Te toca» y los
  pasos), `OdcListaVista.tsx` (tarjetas y tabla), `OdcFiltros.tsx`, `OdcSeleccion.tsx` (varias a la vez),
  `excelOdc.ts`, `PODetailSheet.tsx`, `POFormSheet.tsx`; además `SuppliersPage.tsx` y
  `components/compras/TopesAprobacionTab.tsx`.
- La tabla vieja `approval_limits` sigue sirviendo solo para gastos (`approveExpense`).

## Base de datos

`server/scripts/add-odc-aprobaciones.ts` crea `topes_aprobacion`, `odc_papelera`, `users.tope_motivo` y
`suppliers.user_id`, y llena los topes que falten. No se ejecuta solo. Se corrió en producción el 24-dic-2026.

`server/scripts/add-odc-anticipo.ts` agrega `purchase_orders.descuenta_en` (uuid, sin llave foránea) y su índice. No se
ejecuta solo y va antes de subir el código que lo usa.

## Pruebas

- `server/scripts/test-odc-aprobaciones.ts`: reglas y endpoints de aprobación, contra PGlite, con tipo de cambio y avisos de mentira
  (también el aviso a quien la creó).
- `server/scripts/test-numeracion-odc.ts`: la numeración, y que una copia salga con su propio número y lo diga su historial.
- `server/scripts/test-odc-candados.ts`: candados de la etapa 1.
- `server/scripts/test-odc-pasos.ts`: los pasos, qué le falta, filtros, búsqueda, orden, totales, «Te toca», la lista
  por partes, que dé las mismas ODC que la lista de antes y el Excel.
- `server/scripts/test-odc-papelera.ts`: borrar manda a la papelera; regresar deja la ODC igual (id, líneas, historial
  y adjuntos); número ocupado; quién ve y regresa qué; lo que no se puede borrar; el conteo de la pantalla; retirar de
  aprobación.
- `server/scripts/test-odc-saldo.ts`: lo neto de una factura; pagada contra la factura, con retención sin anotar, a
  medias o sin factura; «Pago parcial» en los pasos y en la lista; el endpoint (factura rechazada con su motivo, sin
  cuentas de banco, y quien no ve la ODC no ve sus pagos).
- `server/scripts/test-odc-anticipo.ts`: qué anticipos se ofrecen, descontar uno o varios en un cierre o una normal, lo
  que no se deja, soltarlos, lo que se ve en «Factura y pagos», y que la papelera y las canceladas los liberen.

## Pendiente

- L1: ODC que solo vea cierta gente. El 24-dic-2026 Sergio decidió dejar la visibilidad como está por ahora.
- El mecanismo de pago de moderación va a cambiar (Sergio): cuando se decida, revisar el grupo «Moderación».
- Ligar las órdenes de antes con sus anticipos, si algún día se quiere ver el historial completo (hoy se liga a mano).
