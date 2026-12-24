# Bolsas de dinero

Guía viva. Última actualización: 24 de diciembre de 2026.

## Para qué sirven

Hay clientes que aprueban y pagan una cantidad de dinero, y después aprueban proyectos que se van restando de ese dinero. Por ejemplo, Danone en 2026 o SCALE de Mondelez. Una **bolsa** junta todo eso en un solo lugar y dice cuánto entró, cuánto se ha usado y cuánto queda.

## Cómo funciona

- Una bolsa es un grupo de deals, como una carpeta. Cada deal de la bolsa tiene uno de dos papeles:
  - **La llena**: una compra del cliente. Lleva su ODC y su factura, y en Cobranza se sigue y se cobra como cualquier deal. Si el cliente compra dos veces (como SCALE), son dos compras, cada una con su factura.
  - **Se paga con ella**: un proyecto que sale del dinero de la bolsa. Lleva su precio y sus costos, pero no lleva factura propia.
- **Entró** es la suma de los precios de las compras. **Se ha usado** es la suma de los precios de los proyectos. **Queda** es la resta. Un deal en «Perdido» no cuenta.
- Un deal está a lo más en una bolsa. Todos los deals de una bolsa van en la misma moneda.
- Si un proyecto deja la bolsa en negativo, el Hub deja meterlo pero avisa: «A esta bolsa solo le quedan $X».
- Los montos salen del precio de cada deal: la bolsa no guarda ninguna cifra propia. Si cambia un precio, cambia lo que queda.

## Dónde se ve

- **Comercial, vista Tabla:** cada bolsa sale como una carpeta oscura con su nombre, el cliente, cuántos deals tiene, la barra de lo usado y «Queda $X». Al abrirla se ven las compras («La llenan», con sus facturas y si ya se cobraron) y los proyectos («Se pagan con ella»), y el botón «Nuevo proyecto con esta bolsa». Los deals de una bolsa solo salen dentro de su carpeta. Si escribes algo en el buscador, las carpetas que coinciden salen abiertas.
- **Comercial, vista Kanban:** no hay carpetas. Cada deal de una bolsa lleva una etiqueta con el nombre de la bolsa.
- **Comercial, vista Bolsas:** todas las bolsas con su saldo, de la que tiene más a la agotada. Ahí se cambia el nombre o se borra una bolsa. Al borrarla, sus deals no cambian: solo dejan de estar agrupados.
- **Botón «Nueva bolsa»** junto a «Nuevo Deal»: nombre, notas y las compras que la llenan (de los deals que no están en otra bolsa).
- **Ventana del deal, pestaña General, bloque «Bolsa»:** de qué bolsa es y con qué papel, con la tarjeta de la bolsa. Ahí se mete a una bolsa, se cambia de papel o se saca. Arriba, junto al cliente, sale la etiqueta de la bolsa.

## Lo que cambia en otras pantallas

- **Ventas se cuentan por compra:** cuenta como venta la compra que llena una bolsa, en su fecha de aprobación; los proyectos que se pagan con ella no suman, porque ese dinero ya se vendió en la compra. Así el mismo dinero no se suma dos veces y el tablero cuadra con lo facturado y con Cobranza. Se aplica en el Tablero comercial, el dashboard comercial anterior, Pilares (se reparte la compra entre pilares) y el análisis de deals con IA. Es una sola regla (`cuentaComoVenta` en `src/lib/bolsas.ts`). Sergio lo decidió el 24 de diciembre de 2026: «debe reflejar las compras... es un tablero comercial». La primera versión contaba los proyectos.
- **Cobranza:** un proyecto que se paga con una bolsa no sale en «falta facturar». Su pestaña de Facturación dice de qué bolsa se pagó. Las facturas de las compras no cambian.
- **Excel de deals:** dos columnas nuevas, «Bolsa» y «En la bolsa».
- Los análisis de costos van proyecto por proyecto, cada uno con el precio de su deal, y no cambian.

## Por dentro

- Tablas `bolsas` (nombre y notas) y `bolsa_deals` (qué deal está en qué bolsa y con qué papel). Están en `EXTRA_TABLES` de `server/generate.py`. A la tabla de deals no se le agregó ninguna columna.
- El CREATE real lo hace `server/scripts/add-bolsas-tables.ts`. **No se ejecuta solo.** Si las tablas faltan, los deals, Cobranza, Pilares y los tableros funcionan igual que antes, y las bolsas dicen que todavía no están activadas.
- Lógica compartida en `src/lib/bolsas.ts` (totales, regla de venta, carpetas). Todo el SQL en `src/serverUtils/bolsas/servicio.ts`. Endpoints `getBolsas`, `saveBolsa`, `setDealBolsa` y `deleteBolsa`. Pantallas en `src/components/commercial/bolsas/`.
- Pruebas: `server/scripts/test-bolsas.ts` (15, con datos inventados en una base en memoria).

## Pendiente

- Cargar las bolsas reales: ZUCKY (2024, de ahí salió ATENAS), Danone 2026 (CREATIVA, ESENCIALIDAD y PUREZA) y SCALE (dos compras).
- CREATIVA, ESENCIALIDAD y PUREZA tienen cada uno un proyecto con su nombre. Si son proyectos vacíos que se crearon al aprobar, conviene archivarlos para que no cuenten como ingreso en los análisis de costos de varios proyectos.
