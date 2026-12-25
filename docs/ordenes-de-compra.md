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

## La lista de aprobadas

«Por enviar a proveedor» solo junta las ODC aprobadas que de verdad hay que mandar. Las que nunca se mandan van en
grupos cerrados aparte (nada se borra; siguen contando en los costos por proyecto):

- **Para alguien del equipo**: se le paga a alguien de la casa.
- **Moderación**: se paga de otra forma (decisión de Sergio, 24-dic-2026).
- **Traídas de Monday** (`origen = 'Migrada'`): historial que se manejó allá. El 24-dic-2026 eran 321, sin contar moderación.

## Dónde vive

- Reglas puras: `src/lib/compras/topes.ts` (también las usa la pantalla). Candados de la etapa 1 (cancelar, borrar,
  pagar, correo): `src/lib/compras/odcReglas.ts`.
- Servidor: `src/serverUtils/compras/aprobacion.ts` (lee topes, gente, ligas de proveedores y tipo de cambio).
- Endpoints: `approvePurchaseOrder`, `rejectPurchaseOrder`, `submitPurchaseOrder`, `getPurchaseOrders`
  (`aprobacion`, `paraEquipo`, `miAprobacion`), `getTopesAprobacion`, `saveTopeAprobacion`, `updateUser`
  (excepción), `saveSupplier` y `getAdminData` («Es del equipo»).
- Pantallas: `PurchasesPage.tsx`, `PODetailSheet.tsx`, `POFormSheet.tsx`, `SuppliersPage.tsx`,
  `components/compras/TopesAprobacionTab.tsx`.
- La tabla vieja `approval_limits` sigue sirviendo solo para gastos (`approveExpense`).

## Base de datos

`server/scripts/add-odc-aprobaciones.ts` crea `topes_aprobacion`, `odc_papelera`, `users.tope_motivo` y
`suppliers.user_id`, y llena los topes que falten. No se ejecuta solo. Se corrió en producción el 24-dic-2026.

## Pruebas

- `server/scripts/test-odc-aprobaciones.ts`: reglas y endpoints de aprobación, contra PGlite, con tipo de cambio y avisos de mentira.
- `server/scripts/test-odc-candados.ts`: candados de la etapa 1.

## Pendiente

- L1: ODC que solo vea cierta gente. El 24-dic-2026 Sergio decidió dejar la visibilidad como está por ahora.
- El mecanismo de pago de moderación va a cambiar (Sergio): cuando se decida, revisar el grupo «Moderación».
- Papelera de ODC borradas (E8: la tabla ya existe, faltan endpoints y pantalla).
- Etapa 2 (L2 a L11) y etapa 3 (D1, D4 a D8).
