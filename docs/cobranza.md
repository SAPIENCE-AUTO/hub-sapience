# Cobranza — facturas por deal

Guía viva del módulo **Cobranza** (`/admin/cobranza`, pestaña «Facturación» de cada deal y pestaña Cobranza de cada proyecto). Quién puede verlo: rol `Owner` o nivel de compra `Finanzas` (menú, pantalla y cada endpoint).

## El modelo

- **Una factura = un proceso de cobranza** (una fila de `collection_processes`). Antes era uno por proyecto; desde nov 2026 un deal puede tener todas las facturas que haga falta (EMPATHY PROGRAM 2026 factura cada mes).
- Cada factura **pertenece a un deal** (obligatorio al registrarla) y, opcional, se **etiqueta con un proyecto** de ese deal (vinculado o asignado: hay deals que se parten en varios proyectos). El proyecto nunca cuelga solo: si no tiene deal no se le registran facturas.
- Montos: `subtotal` = **sin IVA** (se compara contra el precio del deal, que es sin IVA); `collection_amount` = **con IVA**, lo que paga el cliente antes de retenciones (el banco transfiere el neto: ver Conciliación). Las facturas heredadas de Zite no traen `subtotal`: suman su monto a cobrar.
- Datos propios de la factura: folio, fecha, días de crédito, fecha de pago prevista y real, fase y estatus (el flujo de pasos sale de la razón social del cliente: `src/lib/clientes/fases.ts`), OC del cliente (`client_po`), folio fiscal UUID del CFDI (`cfdi_uuid`), empresa operadora (`billing_entity_id`), razón social (`client_entity_id`).
- **Cancelar** (`cancelled_at`) aparta la factura de todos los totales sin borrarla; queda en la bitácora y se puede reactivar. Las canceladas no salen en las listas salvo que se pidan (`includeCancelled`).

## Reglas que el servidor hace cumplir

- Folio fiscal: formato UUID (8-4-4-4-12), se guarda en mayúsculas y **no se repite nunca** (índice único parcial `collection_processes_cfdi_uuid_uniq`; las facturas sin folio fiscal no chocan entre sí).
- Folio de factura: no se repite entre las facturas **vigentes** de la misma empresa operadora (ataja el doble clic); el folio de una cancelada queda libre, y reactivarla falla si otra vigente ya lo usa.
- Una factura solo se etiqueta con un proyecto del mismo deal. La moneda es la del deal. Moneda distinta a la del deal: no suma (se avisa).
- La **fecha de pago** (`scheduled_payment_date`) se calcula sola (factura + días de crédito) al registrar, y al guardar solo si todavía no había fecha, si cambió la fecha de factura o los días de crédito, o si se manda vacía (`''`). Cualquier otro guardado deja la fecha como esté: así no se pisa una fecha puesta a mano ni una que vino de la carga del seguimiento comercial.
- «Pagada» y estatus «Pagado» van juntos (sella `paid_at`); reabrir devuelve a «Al día».

## Lógica de «por deal» (`src/lib/cobranza/porDeal.ts`, pura)

Por deal: facturado, cobrado, por cobrar (= facturado − cobrado), atrasado, **falta facturar** (= precio − facturado; menos de $1 es redondeo; sin precio no hay), «terminado» (tiene proyectos y todos `Finalizado`), barra de avance (cobrado verde / atrasado rojo / por cobrar azul / lo demás gris). No cuentan: canceladas, procesos en «Por iniciar» (aún no hay factura) ni facturas de otra moneda. Orden de urgencia: atrasado → terminado con falta → falta facturar → por cobrar → completo. «Cobranza arrancó en 2026»: el listado de deals (`getCobranzaDeals`) trae los ganados con `approval_date >= 2026-01-01` más cualquier deal que ya tenga una factura vigente (`APROBADOS_DESDE`).

## Pantallas

- **Pantalla general** (`src/pages/CobranzaPage.tsx`): interruptor **Por factura | Por deal**. *Por factura*: la tarjeta «Por cobrar, con IVA» (debajo, el total **sin IVA**, que es el que cuadra con «Por deal»; los tramos son filtros de la lista y lo atrasado se parte por antigüedad: 1 a 30, 31 a 60, 61 a 90 y más de 90 días) y la gráfica por mes van lado a lado en pantalla ancha (`xl`); en pantalla chica la gráfica baja después de la lista. La lista tiene dos pestañas, **Pendientes | Pagadas**: «Todas» son solo las pendientes (fichas por tramo; un grupo de antigüedad se aparta con una ficha que se quita con ✕) y «Pagadas» trae lo cobrado con la mediana de días de la factura al cobro. Va por urgencia y se reordena tocando los encabezados (cliente, vencimiento, monto: el primer toque ordena, el segundo invierte y el tercero vuelve a urgencia; por monto van primero los pesos y luego los dólares). Cada renglón dice el cliente primero y el deal después, y los días van dentro de la pastilla («20 días de atraso», «Vence en 5 días», «Pagada» con «tardó N días»); en celular el vencimiento baja debajo del cliente y la fase se esconde. Los montos de la lista y la gráfica son **con IVA**; los de «Por deal», **sin IVA**, y cada uno lo dice en su rótulo. No hay columna ni campo de responsable: siempre es la misma persona (el campo sigue en la base). *Por deal*: franja de montos sin IVA, tabla con barra de avance, fichas Todos / Falta facturar / Con atraso / Completos. La banda dorada avisa «deals terminados con facturación pendiente» (y los procesos heredados en «Por iniciar»). «Registrar factura» pide primero el deal.
- **Un solo estado:** lo que se ve de cada factura (lista, detalle y facturas del deal) sale de las fechas con `vencimientoParaLista` (`src/lib/cobranza/resumen.ts`). El campo `status` sigue en la base y sigue sincronizado con «Pagada» (ver las reglas de arriba), pero ya no se edita ni se muestra: antes el encabezado del detalle decía «Atrasado» y el menú «Estatus» «Al día» para la misma factura. «Atrasada» tampoco se ofrece ya como fase (solo se muestra si una factura vieja ya la traía).
- **Facturación del deal** (`components/cobranza/FacturasDelDeal.tsx`): precio contra facturado / cobrado / por cobrar / falta facturar, barra y lista de facturas; clic en una factura abre su detalle (`FacturaDetalle.tsx`: pasos con «siguiente paso» de un clic, razón social, montos, OC, folio fiscal, empresa operadora, proyecto, documentos, historial, cancelar, mover a otro deal). Se usa en la pestaña **Facturación** de `DealDetailSheet`, en la pestaña Cobranza del proyecto (toma su deal) y desde la pantalla general.
- **Registrar factura** (`RegistrarFacturaDialog.tsx`): el monto con IVA se calcula con 16 % mientras nadie lo toque.

## Endpoints (`src/api/`)

`getCobranzaDeals` (deals con precio y proyectos; `dealId` o `projectCode` para uno solo; `todos` para cualquier deal, sin importar fase ni fecha, que es la lista donde se elige a cuál pasar una factura), `getCollectionProcesses` (facturas; filtros `projectCode`, `dealId`, `includeCancelled`), `getCollectionProcessDetail`, `startCollectionProcess` (**registra una factura**), `saveCollectionProcess` (editar, avanzar de fase, cancelar; no cambia el deal), `moveCollectionProcessToDeal` (**pasa una factura a otro deal**: ver abajo), más los adjuntos y la bitácora de siempre. Lo que comparten (acceso, folios, UUID, proyectos del deal) está en `src/serverUtils/cobranza/facturas.ts`.

## Mover una factura a otro deal

Botón **«Mover a otro deal»** en el encabezado del detalle de la factura, junto al deal (solo Owner o nivel de compra Finanzas). Se elige el deal en una lista con buscador (todos los deals, los ganados primero) y, antes de confirmar, el diálogo dice qué cambia. El servidor (`moveCollectionProcessToDeal`) lo hace en UNA transacción: mueve la factura y deja en su bitácora «Movida de deal» con «De «A» a «B»» y los avisos. Qué cambia y qué se avisa es lógica pura que comparten el diálogo y el servidor: `src/lib/cobranza/moverDeDeal.ts` (`planearMovimiento`, `destinosPosibles`); el diálogo es `components/cobranza/MoverFacturaDialog.tsx`.

- **No cambia nunca:** montos (con y sin IVA), folio, folio fiscal, fechas, fase y estatus, moneda, empresa operadora, OC del cliente, días de crédito, documentos e historial.
- **Cambia siempre:** el deal y el precio de referencia de la factura (`quoted_amount`: el del deal nuevo; vacío si el deal está en otra moneda que la factura).
- **Sigue al deal, con aviso:** la etiqueta de proyecto (se queda solo si ese proyecto también es del deal nuevo, vinculado o asignado; si no, se quita) y el cliente (si el deal es de otro cliente, la factura pasa a ser de él) y con él la razón social (si era de otro cliente se quita, junto con los pasos que le tocaban). Si el deal no tiene cliente, la factura conserva el suyo.
- **Moneda distinta a la del deal:** se deja pasar, con aviso de que no suma en lo facturado de ese deal (como cualquier factura en otra moneda).
- **Dos personas a la vez:** el servidor solo escribe si la factura sigue en el deal que leyó; si otra persona la pasó un instante antes, avisa «La factura cambió de deal mientras se movía» y no pisa nada.
- Una factura cancelada también se puede pasar y sigue cancelada. Al mismo deal en el que ya está no se puede.

## Base de datos y despliegue

Las columnas `subtotal`, `client_po`, `cfdi_uuid`, `billing_entity_id`, `cancelled_at` y los índices están en `server/generate.py` (EXTRA_COLUMNS y el bloque de índices) → `schema.sql`. El `ALTER` real vive en `server/scripts/add-facturas-por-deal-columns.ts` (idempotente, no se ejecuta solo). **Orden obligatorio: correr el script ANTES de desplegar el código** (el modelo lista las columnas del esquema; sin ellas Cobranza entera truena). Ya se corrió en producción el 2026-12-04 (con el visto bueno de Sergio): las 5 columnas y los 2 índices existen allí, y los 20 procesos heredados de Zite siguen igual (todos «Por iniciar», sin factura).

## Carga del seguimiento comercial (hecha el 2026-12-05)

Las facturas del Excel «Seguimiento comercial» del 1 dic 2026, cruzadas con Alegra (solo lectura) y con el banco, se cargaron a producción **por tandas y con el visto bueno de Sergio** (lista de revisión → ensayo en copia → plan de solo lectura → producción → verificación contra lo aprobado). Quedaron 150 facturas con la marca de la carga en su bitácora, 16 razones sociales nuevas, y los 20 procesos heredados de Zite («Por iniciar», vacíos) se respaldaron y borraron.

- **Código:** `src/serverUtils/cobranza/carga.ts` (plan de solo lectura → aplicar razones sociales / facturas → respaldar y borrar heredados → verificar; cada pieza en UNA transacción; se puede correr dos veces: salta lo ya cargado por folio fiscal, por folio + empresa operadora o por la marca `[ref]` de la bitácora). CLI: `server/scripts/cargar-cobranza-seguimiento.ts` (sin `--aplicar` no escribe nada; para cargar hay que pasar `--grupos`). Ensayo en copia: `server/scripts/ensayar-carga-cobranza.ts` (PGlite + una foto de solo lectura de producción; `--sql-antes` corre en la copia el mismo SQL que después va a producción).
- **Las empresas operadoras vienen en el archivo, no en el código:** el archivo trae `operadoras` (la clave que usa cada factura → el RFC de la empresa) y el plan busca esa empresa en `billing_entities` por RFC (sin importar mayúsculas). Si el archivo no trae `operadoras`, o un RFC no existe en el Hub, el plan lo dice en claro y esas facturas no se cargan. Así no hay ningún RFC real escrito en el código que se versiona.
- **Grupos del archivo de carga:** `cobradas`, `por-cobrar`, `A1`, `deal-indicado` (facturas que no venían en el Excel y que Sergio mandó a un deal) e `historicas` (cobradas anteriores a la lista, cargadas en el deal que se les encontró). `espera`, `sin-deal`, `sin-monto` y `fuera` no se cargan.
- **Datos reales, NUNCA versionar:** el archivo de carga (folios, montos, clientes), los resultados de cada tanda y el respaldo de los 20 viejos viven en `~/Downloads/Carga de Cobranza (5 dic 2026)/`. Para **deshacer** lo que cargó (solo lo de esta carga; lo capturado desde la pantalla no se toca) ver el encabezado de `carga.ts`.
- **Deal de paso «TBC / PARA REVISAR»** (de un solo cliente, en pesos, Ganado, sin precio ni fecha de aprobación para no mover números de Comercial): guarda facturas ya cobradas cuyo deal todavía no se sabe. Cuando se sepa, cada factura se pasa a su deal con «Mover a otro deal» (detalle de la factura) y, ya vacío, el deal de paso se borra.

## Pruebas

`server/scripts/test-facturas-por-deal.ts` (lógica por deal, registrar/editar/cancelar, lista de deals, fecha de pago, ficha del cliente y el script de columnas), `test-cobranza.ts` (tramos, antigüedad del atraso, totales con y sin IVA, orden de la lista y de los encabezados, texto del vencimiento, días de factura a cobro, serie mensual, «Pagada»), `test-clientes.ts` (catálogo + razón social), `test-mover-factura-de-deal.ts` (qué cambia y qué se avisa al pasar una factura de deal, que lo demás quede intacto, la bitácora, la transacción, el choque entre dos personas, los permisos y la lista «todos») y `test-carga-cobranza.ts` (el cargador del seguimiento comercial con datos inventados: el plan solo lee, cada problema se dice en claro y deja la factura sin cargar, los grupos que sí se pueden cargar, todo en una sola transacción, volver a correr no duplica nada, verificar contra el plan, respaldar y borrar los procesos heredados vacíos, y que el SQL de «deshacer» del encabezado de `carga.ts` borre solo lo cargado). Todas con PGlite y el `schema.sql` real: `node server/node_modules/.bin/tsx server/scripts/<archivo>.ts`.

## Pendiente

- Facturar por API (Alegra u otro proveedor) y complemento de pago para PPD.
