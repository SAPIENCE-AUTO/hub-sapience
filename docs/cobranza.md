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

- **Pantalla general** (`src/pages/CobranzaPage.tsx`): interruptor **Por factura | Por deal**. *Por factura*: franja «Por cobrar» por tramos, lista ordenada por urgencia, gráfica por mes. *Por deal*: franja de montos sin IVA, tabla con barra de avance, fichas Todos / Falta facturar / Con atraso / Completos. La banda dorada avisa «deals terminados con facturación pendiente» (y los procesos heredados en «Por iniciar»). «Registrar factura» pide primero el deal.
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

## Pruebas

`server/scripts/test-facturas-por-deal.ts` (lógica por deal, registrar/editar/cancelar, lista de deals, fecha de pago, ficha del cliente y el script de columnas), `test-cobranza.ts` (tramos, orden, serie mensual, «Pagada»), `test-clientes.ts` (catálogo + razón social) y `test-mover-factura-de-deal.ts` (qué cambia y qué se avisa al pasar una factura de deal, que lo demás quede intacto, la bitácora, la transacción, el choque entre dos personas, los permisos y la lista «todos»). Todas con PGlite y el `schema.sql` real: `node server/node_modules/.bin/tsx server/scripts/<archivo>.ts`.

## Pendiente

- Cargar el seguimiento comercial (Excel): una fila del Excel = una factura; «Proyecto» del Excel → deal. Lista de revisión primero; completar los 20 procesos heredados en vez de duplicarlos.
- Facturar por API (Alegra u otro proveedor) y complemento de pago para PPD.
