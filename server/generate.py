"""Genera schema.sql y schema-map.ts de UNA sola fuente para que no se desalineen."""
import json, re, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
EXPORT = ROOT / 'export-zite-schema.json'
d = json.load(open(EXPORT))
db = list(d['databases'].values())[0]['metadata']
tables, byid = db['tables'], {t['id']: t for t in db['tables']}
fid = {f['id']: (t, f) for t in tables for f in t['fields']}
RESERVED = {'user','order','group','default','check','references','table','column','end','all','limit','offset','role'}

# ── Decisiones tomadas sobre datos reales de Postgres, no derivables de este
# export: algunas listas de single_select que Zite fue acumulando solo no son
# enumeraciones de negocio, y dos sí les faltaban valores reales. Ver el
# historial de la migración para el detalle de cómo se encontraron.
CHECK_SKIP = {
    ('recruitment_rows', 'status'): [
        "status: sin CHECK a propósito. Zite lo registró como single_select con 92",
        "opciones, pero es texto casi libre que los reclutadores escriben en operación",
        "(typos, variantes, siglas de proyecto sueltas como '14', '56', 'QRO') — no es",
        "una enumeración real, es un log de lo que se ha escrito. No falló al cargar",
        "porque los valores existentes ya calzaban, pero el primer status nuevo que",
        "escriba un reclutador habría rebotado en producción sin explicación aparente.",
    ],
    ('board_columns', 'column_type'): [
        "column_type: sin CHECK a propósito. Zite lo registró como single_select, pero",
        "el campo mezcla tres conceptos que se fueron acumulando por separado: tipos",
        "de columna reales (Texto, Número, Select...), tipos de gráfica (chart1..chart5)",
        "y nombres de color de etiquetas de grupo (red-1..5, blue-1..5, etc). La lista de",
        "colores es la que sigue creciendo sola conforme se usan más tonos en operación",
        "(se vieron green-4, blue-4/5, purple-4, yellow-5 sin registrar) — no es una",
        "enumeración cerrada, es un log de lo que se ha usado. Un CHECK aquí persigue",
        "una lista que no para de crecer; validar el tipo de columna real, si hace",
        "falta, debe vivir en la capa de aplicación, no en la base.",
    ],
    ('purchase_orders', 'payment_terms'): [
        "payment_terms: sin CHECK a propósito. Zite lo registró como single_select con",
        "22 opciones, pero mezcla términos reales ('30 días', 'Contado') con basura de",
        "captura ('wrf', '334', 'greqt', '1') — nunca fue una enumeración validada.",
    ],
}
CHECK_EXTRA = {
    ('tasks', 'status'): ['Archivada'],
    ('projects', 'status'): ['Stand by'],
}

# Campos agregados a mano, no derivables del export de Zite: Tasks nunca tuvo
# borrado suave ahí (era DELETE real — confirmado, `tasks` no traía deletedAt
# en ningún campo del export). Se agrega tras el incidente BIBLIOTECA (28 ago
# 2026): borrar la columna de un grupo mandaba sus tareas a "Sin grupo" pero
# las tareas seguían enteras, sin ningún respaldo — recuperar la real
# ("WOMEN - GEN X", 16 tareas) requirió restaurarla directo en la base. Se
# decidió que borrar un grupo sí borre sus tareas, así que ahora necesitan la
# misma papelera de 10 días que ya tienen participantes y columnas. `deleted_at`
# usa timestamptz real (no 'text', a diferencia del resto de deleted_at
# heredados de Zite) porque este campo nace ya en Postgres, sin arrastrar el
# tipo legado. La migración sobre la tabla ya existente vive en
# server/scripts/add-tasks-soft-delete.ts (ALTER TABLE, no se ejecuta sola).
EXTRA_COLUMNS = {
    'Tasks': [('deletedAt', 'deleted_at', 'timestamptz', 'datetime'),
              ('deletedBy', 'deleted_by', 'text', 'text')],
    # Cobranza v2 (sep 2026): el arranque manual de un proceso ("Iniciar
    # proceso de cobranza") pide días de crédito del cliente para calcular la
    # fecha tentativa de pago (fecha de factura + días de crédito) — campo que
    # Zite nunca tuvo porque Collection Processes tampoco existía con este
    # alcance ahí. La migración sobre la tabla ya existente vive en
    # server/scripts/add-collection-credit-days.ts (ALTER TABLE, no se ejecuta sola).
    # Tabla Clients (sep 2026, ver más abajo EXTRA_TABLES): "cliente" vivía
    # como texto libre suelto en estas 5 tablas (Deals, Projects, CRMItems,
    # Invoices, CollectionProcesses) — mismo cliente escrito de formas
    # distintas en cada una, sin ID, sin poder homologar con la tabla
    # `clients` real que ya tiene Sharpli. `clientId` es un link normal más
    # (kind='link', igual que cualquier FK derivada de Zite) — el texto
    # `client` original se deja intacto en las 5 tablas para no romper nada
    # que ya lo lea; `clientId` es aditivo. La migración sobre las tablas ya
    # existentes vive en server/scripts/add-clients-table.ts (CREATE TABLE +
    # 5x ALTER TABLE, no se ejecuta sola) y el backfill de datos reales en
    # server/scripts/backfill-clients.ts.
    'Deals': [('clientId', 'client_id', 'uuid', 'link', dict(target='clients'))],
    'CRMItems': [('clientId', 'client_id', 'uuid', 'link', dict(target='clients'))],
    'Invoices': [('clientId', 'client_id', 'uuid', 'link', dict(target='clients'))],
    # Catálogo de clientes (nov 2026): el proceso apunta a la razón social a la
    # que se le factura (de ahí salen días de crédito, pasos e instrucciones de
    # cobro). `creditDays` del proceso sigue siendo suyo y editable: la razón
    # social solo lo sugiere al arrancar. La migración sobre la tabla ya
    # existente vive en server/scripts/add-clientes-ficha-tables.ts.
    # Facturas por deal (nov 2026): un proceso de cobranza deja de ser "uno por
    # proyecto" y pasa a ser UNA FACTURA colgada de un deal (el proyecto es una
    # etiqueta opcional: hay deals que se parten en varios proyectos). `subtotal`
    # es el monto sin IVA (lo que se compara contra el precio del deal);
    # `collectionAmount`, que ya existía, pasa a ser el total con IVA (lo que
    # paga el cliente, antes de retenciones). `cfdiUuid` es el folio fiscal del
    # CFDI y no se repite (índice único parcial más abajo). `billingEntityId` es
    # la empresa operadora que emitió la factura. `cancelledAt` aparta una
    # factura cancelada sin borrarla: no suma en ningún total. La migración
    # sobre la tabla ya existente vive en server/scripts/add-facturas-por-deal-columns.ts.
    'CollectionProcesses': [('creditDays', 'credit_days', 'integer', 'number'),
                             ('clientId', 'client_id', 'uuid', 'link', dict(target='clients')),
                             ('clientEntityId', 'client_entity_id', 'uuid', 'link', dict(target='client_entities')),
                             ('subtotal', 'subtotal', 'numeric(14,2)', 'number'),
                             ('clientPo', 'client_po', 'text', 'text'),
                             ('cfdiUuid', 'cfdi_uuid', 'text', 'text'),
                             ('billingEntityId', 'billing_entity_id', 'uuid', 'link', dict(target='billing_entities')),
                             ('cancelledAt', 'cancelled_at', 'timestamptz', 'datetime'),
                             # Factura en otra moneda que su deal: cuánto vale (sin IVA) en la moneda del deal, para que cuente contra su precio.
                             # ALTER real: server/scripts/add-cobranza-valor-en-deal.ts.
                             ('dealSubtotal', 'deal_subtotal', 'numeric(14,2)', 'number')],
    # Exportar Reclutamiento (sep 2026): alias de columna solo para el encabezado
    # del Excel/CSV exportado — el nombre real de la columna (columnName, lo que
    # se ve en el grid) no cambia. Separado de optionsJson a propósito: esa
    # columna tiene forma distinta según columnType (arreglo para Select/Status,
    # objeto para Fórmula/Botón), meterle una clave más ahí sería frágil. La
    # migración sobre la tabla ya existente vive en
    # server/scripts/add-board-column-export-label.ts (ALTER TABLE, no se ejecuta sola).
    'BoardColumns': [('exportLabel', 'export_label', 'text', 'text')],
    # Órdenes de compra, aprobaciones (dic 2026): el tope de cada quien sale de la tabla topes_aprobacion (área × nivel, ver
    # EXTRA_TABLES). `maxApprovalAmount` de Users, que ya existía, pasa a ser una EXCEPCIÓN personal y solo cuenta si trae su
    # motivo en `topeMotivo` (por ejemplo, alguien que aprueba en todas las áreas, o la cuenta de prueba en $0).
    # `userId` de Suppliers marca que ese proveedor es una persona del equipo: así quien recibe el dinero nunca aprueba su
    # propia ODC. El ALTER real vive en server/scripts/add-odc-aprobaciones.ts (no se ejecuta solo).
    'Users': [('topeMotivo', 'tope_motivo', 'text', 'text')],
    'Suppliers': [('userId', 'user_id', 'uuid', 'link', dict(target='users'))],
    # Anticipos que se descuentan (D6, dic 2026): cada ODC de anticipo dice en qué ODC se descuenta (un cierre o una
    # normal); una ODC puede descontar varios anticipos. Sin llave foránea a propósito: la papelera regresa una ODC tal
    # cual, y un anticipo cuya ODC ya no existe o está cancelada cuenta como libre. El ALTER real vive en
    # server/scripts/add-odc-anticipo.ts (no se ejecuta solo).
    'PurchaseOrders': [('descuentaEn', 'descuenta_en', 'uuid', 'text')],
    # Vínculo Proyecto↔Deal con permisos granulares (sep 2026): vincular un
    # proyecto a un deal (para ver su presupuesto por rubro) pasó a ser una
    # acción manual y exclusiva de Sergio (ver linkProjectDeal.ts) — al
    # vincular, elige explícitamente qué rubros de presupuesto quedan
    # visibles para ese proyecto (además del filtro normal por
    # cotizacionRubros del usuario, ver getProjectBudget.ts). JSON
    # stringified array de nombres de rubro, mismo criterio que ya usa
    # Boards.excelColumnsJson — null/vacío = sin configurar, se trata como
    # "todos visibles" (comportamiento de antes, sin regresión para
    # proyectos ya vinculados). La migración sobre la tabla ya existente
    # vive en server/scripts/add-projects-visible-budget-rubros.ts (ALTER
    # TABLE, no se ejecuta sola).
    # `clientId` (sep 2026): ver comentario grande junto a 'Deals' más arriba
    # en este mismo dict — tabla Clients nueva, homologada con Sharpli.
    # `dealAsignado` (oct 2026): el deal del que sale el Management de este
    # proyecto en Pagos de management, cuando no es el vinculado: un deal se
    # fragmenta en varios proyectos y cada uno se lleva una parte de lo
    # cotizado. Nulo = el proyecto sigue a `dealVinculado`. Es distinto de
    # `dealVinculado` a propósito: ese vínculo (uno a uno) alimenta
    # presupuesto, costos y cobranza del proyecto, y colgar varios proyectos
    # del mismo deal haría que cada uno heredara el presupuesto y el precio
    # completos. La migración sobre la tabla ya existente vive en
    # server/scripts/add-projects-deal-asignado.ts (ALTER TABLE, no se
    # ejecuta sola).
    'Projects': [('visibleBudgetRubros', 'visible_budget_rubros', 'text', 'text'),
                 ('clientId', 'client_id', 'uuid', 'link', dict(target='clients')),
                 ('dealAsignado', 'deal_asignado_id', 'uuid', 'link', dict(target='deals'))],
    # `rowOrder` (oct 2026): el lugar de cada evento dentro de su grupo en la
    # lista de eventos del proyecto, para poder reordenarlos arrastrando (igual
    # que Tasks.order y RecruitmentRows.rowOrder). CalendarEvents nunca tuvo un
    # orden propio: salían por createdAt. Nulo = sin acomodar a mano: va al
    # final de su grupo, en orden de creación (src/lib/ordenFilas.ts). La
    # migración sobre la tabla ya existente vive en
    # server/scripts/add-calendar-events-row-order.ts (ALTER TABLE, no se
    # ejecuta sola).
    'CalendarEvents': [('rowOrder', 'row_order', 'numeric', 'number')],
}

# Índice único agregado directamente en Supabase después de la carga inicial
# (migración `20260808172245_remote_schema.sql`), no derivable del export de
# Zite: Zite nunca impidió dos cell_values "vivas" para la misma posición
# (board_id, row_id, column_id), pero en producción se vieron duplicados reales
# ahí, así que se agregó esta unicidad parcial (excluye borrados) directo en la
# base. Se refleja aquí para que una carga desde cero (schema.sql) no quede sin
# ella, y CONFLICT_TARGETS le dice a model.ts cómo escribir CellValues como
# upsert real (INSERT ... ON CONFLICT ... DO UPDATE) en vez de INSERT liso —
# sin esto, cualquier escritura que choque con la posición viva revienta con
# "duplicate key value violates unique constraint cell_values_posicion_viva_uniq".
CONFLICT_TARGETS = {
    'CellValues': {'cols': ['board_id', 'row_id', 'column_id'], 'where': 'deleted_at is null'},
}

def snake(s):
    s = re.sub(r'[^A-Za-z0-9áéíóúñÁÉÍÓÚÑ]+', ' ', s).strip()
    s = re.sub(r'(?<=[a-z0-9])(?=[A-Z])', ' ', s)
    return '_'.join(w.lower() for w in s.translate(str.maketrans('áéíóúñÁÉÍÓÚÑ','aeiounAEIOUN')).split())
def camel(s):
    p = snake(s).split('_'); return p[0] + ''.join(w.capitalize() for w in p[1:])
def tbl(s):
    n = snake(s); return n if n.endswith('s') else n + 's'
def model(s): return re.sub(r'[^A-Za-z]', '', s)
def q(c): return f'"{c}"'

# ── relaciones ───────────────────────────────────────────────────────────
fks, m2m, inverse, seen = {}, {}, set(), set()
for t in tables:
    for f in t['fields']:
        if f['type'] != 'linked_record': continue
        tpl = f['template']; inv = tpl.get('inverseFieldId')
        key = tuple(sorted([f['id'], inv or f['id']]))
        if key in seen: continue
        seen.add(key)
        o = fid.get(inv)
        if tpl.get('isInverse') and o: owner, of = o; other = (t, f)
        else: owner, of = t, f; other = o if o else (None, None)
        if other[1]: inverse.add(other[1]['id'])
        tgt = byid.get(of['template']['tableId'])
        if not tgt: continue
        a = of['template'].get('allowMultiple', False)
        b = other[1]['template'].get('allowMultiple', False) if other[1] else False
        if a and b:
            m2m[of['id']] = dict(owner=owner, target=tgt, field=of, prop=camel(of['name']),
                join=f"{snake(owner['name'])}_{snake(of['name'])}",
                selfCol=(snake(owner['name'])[:-1] if owner['name'].endswith('s') else snake(owner['name'])) + '_id',
                otherCol=(snake(tgt['name'])[:-1] if tgt['name'].endswith('s') else snake(tgt['name'])) + '_id')
        else:
            fks.setdefault(owner['id'], {})[of['id']] = dict(prop=camel(of['name']), col=snake(of['name']) + '_id', target=tgt)

PG = {'single_line_text':'text','long_text':'text','rich_text':'text','email':'text','url':'text',
'phone_number':'text','single_select':'text','multiple_select':'text[]','number':'numeric',
'percent':'numeric(6,4)','currency':'numeric(14,2)','date':'date','datetime':'timestamptz',
'checkbox':'boolean','attachments':'jsonb','autonumber':'bigint','created_at':'timestamptz','updated_at':'timestamptz'}
KIND = {'single_line_text':'text','long_text':'text','rich_text':'text','email':'text','url':'text',
'phone_number':'text','single_select':'text','multiple_select':'array','number':'number','percent':'number',
'currency':'number','date':'date','datetime':'datetime','checkbox':'boolean','attachments':'json',
'autonumber':'number','created_at':'datetime','updated_at':'datetime'}

# ── construir la definición canónica de cada tabla ───────────────────────
canon = {}   # model -> {table, cols:[(prop,col,pgtype,kind,extra)], checks:[], fkcols:[]}
for t in tables:
    T, cols, checks, notes = tbl(t['name']), [], [], []
    used = set()
    def add(prop, col, pg, kind, extra=None):
        if col in used: return          # comparación EXACTA de nombre de columna
        used.add(col); cols.append(dict(prop=prop, col=col, pg=pg, kind=kind, extra=extra))
    add('id', 'id', 'uuid', 'text', 'pk')
    for f in sorted(t['fields'], key=lambda x: x.get('order', 0)):
        if f['type'] == 'linked_record':
            if f['id'] in inverse: continue
            k = fks.get(t['id'], {}).get(f['id'])
            if k: add(k['prop'], k['col'], 'uuid', 'link', dict(target=tbl(k['target']['name'])))
            continue
        col, ty = snake(f['name']), f['type']
        add(camel(f['name']), col, PG.get(ty, 'text'), KIND.get(ty, 'text'),
            'identity' if ty == 'autonumber' else ('now' if ty in ('created_at','updated_at') else None))
        opts = [o['label'] for o in (f.get('template') or {}).get('options', [])]
        if opts and ty == 'single_select':
            skip = CHECK_SKIP.get((T, col))
            if skip:
                notes.append("\n".join(f"-- {line}" for line in skip))
            else:
                allopts = opts + CHECK_EXTRA.get((T, col), [])
                v = ", ".join("'" + o.replace("'", "''") + "'" for o in allopts)
                checks.append(f"  constraint {T}_{col}_chk check ({q(col)} is null or {q(col)} in ({v}))")
        elif opts and ty == 'multiple_select':
            v = ", ".join("'" + o.replace("'", "''") + "'" for o in opts)
            checks.append(f"  constraint {T}_{col}_chk check ({q(col)} is null or {q(col)} <@ array[{v}]::text[])")
    for entry in EXTRA_COLUMNS.get(model(t['name']), []):
        # 4-tupla: columna escalar de siempre. 5-tupla: agrega `extra`, para
        # que una EXTRA_COLUMNS pueda ser un link real (ver `clientId` en
        # Deals/Projects/CRMItems/Invoices/CollectionProcesses más arriba) y
        # no solo texto/número/fecha como todas las anteriores.
        prop, col, pg, kind = entry[:4]
        add(prop, col, pg, kind, entry[4] if len(entry) > 4 else None)
    add('createdAt', 'created_at', 'timestamptz', 'datetime', 'now')
    add('updatedAt', 'updated_at', 'timestamptz', 'datetime', 'now')
    many = {mm['prop']: mm for mm in m2m.values() if mm['owner']['id'] == t['id']}
    canon[model(t['name'])] = dict(table=T, cols=cols, checks=checks, notes=notes, many=many, name=t['name'])

# ── tablas que no vienen del export de Zite ──────────────────────────────
# Clients (sep 2026): primera tabla que no sale de Zite — homologa el
# concepto de "cliente" que hoy vive disperso como texto libre en Deals,
# Projects, CRMItems, Invoices y CollectionProcesses (mismo cliente escrito
# distinto en cada tabla, sin ID) con la tabla `clients` real que ya tiene
# Sharpli. `sharpliClientId` guarda ese UUID cuando hay match — null si el
# cliente no existe en Sharpli o no se ha homologado todavía. Entra a `canon`
# igual que cualquier tabla de Zite para que el resto del pipeline (orden
# topológico, schema-map.ts, types.ts) no tenga que tratarla distinto; el
# CREATE TABLE real sobre la base ya existente vive en
# server/scripts/add-clients-table.ts (no se ejecuta solo), y el backfill de
# los ~60 nombres de cliente ya en uso hoy en server/scripts/backfill-clients.ts.
EXTRA_TABLES = {
    'Clients': dict(
        table='clients',
        cols=[
            dict(prop='id', col='id', pg='uuid', kind='text', extra='pk'),
            dict(prop='name', col='name', pg='text', kind='text', extra=None),
            dict(prop='sharpliClientId', col='sharpli_client_id', pg='uuid', kind='text', extra=None),
            dict(prop='createdAt', col='created_at', pg='timestamptz', kind='datetime', extra='now'),
            dict(prop='updatedAt', col='updated_at', pg='timestamptz', kind='datetime', extra='now'),
        ],
        checks=[],
        notes=[],
        many={},
        name='Clients',
    ),
    # Catálogo de clientes (nov 2026): `clients` sigue siendo solo el nombre y el
    # enlace con Sharpli (no se toca); lo de negocio vive en tablas aparte.
    # ClientEntities = razones sociales del cliente (a quién se le factura): trae
    # los datos que pide una factura en México (CFDI 4.0: RFC, código postal
    # fiscal, régimen fiscal, uso del CFDI, método y forma de pago, correos) y las
    # condiciones de cobro (días de crédito, si pide ODC, portal, GR/Migo o
    # proforma, instrucciones) — de las banderas sale qué pasos del proceso de
    # cobranza aplican a ese cliente. Régimen, uso y forma de pago guardan la
    # CLAVE del SAT ('601', 'G03', '03'), no la etiqueta; el texto lo pone la UI
    # (src/lib/clientes/catalogos.ts). Sin defaults de BD a propósito: null en una
    # bandera es «no», y `deactivatedAt` vacío es «activa». ClientContacts = a quién
    # se le manda o se le da seguimiento (entityId vacío = contacto del cliente
    # en general). El CREATE real y los índices viven en
    # server/scripts/add-clientes-ficha-tables.ts (no se ejecuta solo).
    'ClientEntities': dict(
        table='client_entities',
        cols=[
            dict(prop='id', col='id', pg='uuid', kind='text', extra='pk'),
            dict(prop='client', col='client_id', pg='uuid', kind='link', extra=dict(target='clients')),
            dict(prop='legalName', col='legal_name', pg='text', kind='text', extra=None),
            dict(prop='rfc', col='rfc', pg='text', kind='text', extra=None),
            dict(prop='taxRegime', col='tax_regime', pg='text', kind='text', extra=None),
            dict(prop='postalCode', col='postal_code', pg='text', kind='text', extra=None),
            dict(prop='cfdiUse', col='cfdi_use', pg='text', kind='text', extra=None),
            dict(prop='paymentMethod', col='payment_method', pg='text', kind='text', extra=None),
            dict(prop='paymentForm', col='payment_form', pg='text', kind='text', extra=None),
            dict(prop='billingEmails', col='billing_emails', pg='text', kind='text', extra=None),
            dict(prop='creditDays', col='credit_days', pg='integer', kind='number', extra=None),
            dict(prop='requiresPo', col='requires_po', pg='boolean', kind='boolean', extra=None),
            dict(prop='requiresPortal', col='requires_portal', pg='boolean', kind='boolean', extra=None),
            dict(prop='portalUrl', col='portal_url', pg='text', kind='text', extra=None),
            dict(prop='requiresGr', col='requires_gr', pg='boolean', kind='boolean', extra=None),
            dict(prop='requiresProforma', col='requires_proforma', pg='boolean', kind='boolean', extra=None),
            dict(prop='processNotes', col='process_notes', pg='text', kind='text', extra=None),
            dict(prop='deactivatedAt', col='deactivated_at', pg='timestamptz', kind='datetime', extra=None),
            dict(prop='createdAt', col='created_at', pg='timestamptz', kind='datetime', extra='now'),
            dict(prop='updatedAt', col='updated_at', pg='timestamptz', kind='datetime', extra='now'),
        ],
        checks=[
            "  constraint client_entities_payment_method_chk check (\"payment_method\" is null or \"payment_method\" in ('PUE', 'PPD'))",
            "  constraint client_entities_credit_days_chk check (\"credit_days\" is null or \"credit_days\" >= 0)",
        ],
        notes=[],
        many={},
        name='ClientEntities',
    ),
    'ClientContacts': dict(
        table='client_contacts',
        cols=[
            dict(prop='id', col='id', pg='uuid', kind='text', extra='pk'),
            dict(prop='client', col='client_id', pg='uuid', kind='link', extra=dict(target='clients')),
            dict(prop='entity', col='entity_id', pg='uuid', kind='link', extra=dict(target='client_entities')),
            dict(prop='name', col='name', pg='text', kind='text', extra=None),
            dict(prop='email', col='email', pg='text', kind='text', extra=None),
            dict(prop='phone', col='phone', pg='text', kind='text', extra=None),
            dict(prop='role', col='contact_role', pg='text', kind='text', extra=None),
            dict(prop='notes', col='notes', pg='text', kind='text', extra=None),
            dict(prop='createdAt', col='created_at', pg='timestamptz', kind='datetime', extra='now'),
            dict(prop='updatedAt', col='updated_at', pg='timestamptz', kind='datetime', extra='now'),
        ],
        checks=[
            "  constraint client_contacts_role_chk check (\"contact_role\" is null or \"contact_role\" in ('Recibe facturas', 'Libera pagos', 'Seguimiento', 'Otro'))",
        ],
        notes=[],
        many={},
        name='ClientContacts',
    ),
    # Minutas / notetaker (sep 2026): una fila por junta grabada por el bot de
    # Recall.ai (ver src/serverUtils/recallClient.ts). No hay ID de proyecto
    # ni de deal al crearse — el link es por nombre si hay match obvio
    # (mejor esfuerzo, nunca certero) o manual desde la UI; por eso project y
    # deal son nullable y NO se excluyen entre sí (una junta puede ligarse a
    # un deal antes de que exista el proyecto). recallBotId identifica la
    # junta del lado de Recall; muxAssetId/muxPlaybackId una vez que Mux
    # termina de procesar el video (server/webhooks/mux.ts); transcriptData
    # es el JSON crudo de AssemblyAI (utterances con speaker/tiempo);
    # summaryJson es la salida estructurada de OpenAI — acuerdos/action
    # items con checkbox, no el resumen de prosa que ya genera Sharpli.
    'MeetingRecordings': dict(
        table='meeting_recordings',
        cols=[
            dict(prop='id', col='id', pg='uuid', kind='text', extra='pk'),
            dict(prop='recallBotId', col='recall_bot_id', pg='text', kind='text', extra=None),
            # graphEventId identifica el evento real de Outlook (Microsoft
            # Graph) del que salió esta minuta — permite correlacionar con
            # certeza una fila de meeting_recordings con la junta exacta del
            # calendario en getMinutasOverview.ts, en vez de adivinar por
            # coincidencia de asunto/hora (que sí se usa como fallback para
            # filas viejas que no tienen este campo, de antes de que existiera).
            dict(prop='graphEventId', col='graph_event_id', pg='text', kind='text', extra=None),
            dict(prop='subject', col='subject', pg='text', kind='text', extra=None),
            dict(prop='ownerEmail', col='owner_email', pg='text', kind='text', extra=None),
            dict(prop='meetingStart', col='meeting_start', pg='timestamptz', kind='datetime', extra=None),
            dict(prop='meetingEnd', col='meeting_end', pg='timestamptz', kind='datetime', extra=None),
            dict(prop='status', col='status', pg='text', kind='text', extra=None),
            # meetingType decide qué prompt de OpenAI se usa al generar el
            # resumen (ver src/serverUtils/meetingSummaryPrompts.ts) — cada
            # tipo de junta necesita extraer cosas distintas (un kick off con
            # cliente no se resume igual que un follow up de proyecto). Se
            # elige/edita desde la UI de Minutas, no al crear el bot — a esa
            # hora casi nunca se sabe todavía con certeza.
            dict(prop='meetingType', col='meeting_type', pg='text', kind='text', extra=None),
            dict(prop='recallDownloadUrl', col='recall_download_url', pg='text', kind='text', extra=None),
            dict(prop='muxAssetId', col='mux_asset_id', pg='text', kind='text', extra=None),
            # muxUploadId solo existe para el flujo de subida manual (Mux
            # Direct Upload, ver createMuxUploadUrl.ts): se conoce ANTES de
            # que el asset exista, así que es la única forma de correlacionar
            # el webhook video.asset.ready con la fila correcta hasta que ese
            # mismo evento rellena muxAssetId. El notetaker (recall.ts) nunca
            # lo usa — ahí el asset se crea de una vez con createAssetFromUrl
            # y ya se conoce su id de inmediato.
            dict(prop='muxUploadId', col='mux_upload_id', pg='text', kind='text', extra=None),
            dict(prop='muxPlaybackId', col='mux_playback_id', pg='text', kind='text', extra=None),
            # assemblyTranscriptId identifica la transcripción del lado de
            # AssemblyAI — el webhook (src/api/assemblyaiWebhook.ts) solo
            # manda {transcript_id, status}, así que hace falta este campo
            # para encontrar la fila correcta, igual que ya hace Sharpli
            # (Streamings.transcriptId).
            dict(prop='assemblyTranscriptId', col='assembly_transcript_id', pg='text', kind='text', extra=None),
            dict(prop='transcript', col='transcript', pg='text', kind='text', extra=None),
            dict(prop='transcriptData', col='transcript_data', pg='jsonb', kind='json', extra=None),
            dict(prop='summaryJson', col='summary_json', pg='jsonb', kind='json', extra=None),
            dict(prop='project', col='project_id', pg='uuid', kind='link', extra=dict(target='projects')),
            dict(prop='deal', col='deal_id', pg='uuid', kind='link', extra=dict(target='deals')),
            dict(prop='createdAt', col='created_at', pg='timestamptz', kind='datetime', extra='now'),
            dict(prop='updatedAt', col='updated_at', pg='timestamptz', kind='datetime', extra='now'),
        ],
        checks=[
            "  constraint meeting_recordings_meeting_type_chk check (\"meeting_type\" is null or \"meeting_type\" in ("
            "'Kick off con cliente', 'Kick off interno', 'Brief', 'Alineación interna de análisis', 'Follow up de proyecto'))",
        ],
        notes=[],
        many={},
        name='MeetingRecordings',
    ),
    # Chat con IA sobre la transcripción de una minuta (sep 2026) — "también
    # está en sharpli ya implementado" (Sergio): puerto directo de
    # FloatingTranscriptChat.tsx/chatWithTranscription.ts de Sharpli. Una
    # fila por mensaje (no una fila por conversación con un JSON de mensajes
    # adentro) porque así lo modela el original (ChatMessages en
    # streamvault/schema.sql) — permite historial por minuta con un simple
    # `where meeting_recording_id = $1 order by created_at`, igual que
    # Sharpli. role es texto con CHECK en vez de un modelo de roles
    # separado, mismo criterio que Streamings/ChatMessages allá.
    'MeetingChatMessages': dict(
        table='meeting_chat_messages',
        cols=[
            dict(prop='id', col='id', pg='uuid', kind='text', extra='pk'),
            dict(prop='meetingRecording', col='meeting_recording_id', pg='uuid', kind='link', extra=dict(target='meeting_recordings')),
            dict(prop='role', col='role', pg='text', kind='text', extra=None),
            dict(prop='content', col='content', pg='text', kind='text', extra=None),
            dict(prop='createdAt', col='created_at', pg='timestamptz', kind='datetime', extra='now'),
        ],
        checks=[
            "  constraint meeting_chat_messages_role_chk check (\"role\" in ('user', 'assistant'))",
        ],
        notes=[],
        many={},
        name='MeetingChatMessages',
    ),

    # Tiempo de uso del Hub por persona (oct 2026) — "ver qué hace cada
    # usuario, cuánto tiempo" (Sergio). Una fila por (usuario, día, sección)
    # con los segundos acumulados, no una por latido: así la tabla crece con
    # usuarios x días x secciones y no con cada minuto conectado. Solo la
    # lee el panel de Actividad de Configuración (exclusivo de Sergio).
    'UserActivity': dict(
        table='user_activity',
        cols=[
            dict(prop='id', col='id', pg='uuid', kind='text', extra='pk'),
            dict(prop='user', col='user_id', pg='uuid', kind='link', extra=dict(target='users')),
            dict(prop='day', col='day', pg='date', kind='date', extra=None),
            dict(prop='section', col='section', pg='text', kind='text', extra=None),
            dict(prop='seconds', col='seconds', pg='numeric', kind='number', extra=None),
            dict(prop='updatedAt', col='updated_at', pg='timestamptz', kind='datetime', extra='now'),
        ],
        checks=[
            "  constraint user_activity_uniq unique (user_id, day, section)",
        ],
        notes=[],
        many={},
        name='UserActivity',
    ),

    # Generador de propuestas (oct 2026, SPEC_feature_propuestas_hub.md). Vive
    # dentro de cada Deal ("adentro de cada deal podría estar este feature",
    # Sergio); client se guarda además de deal para no depender de que el
    # deal siga ligado al mismo cliente. esqueleto/contenido son jsonb porque
    # son la salida de Claude y el formato del constructor, se leen y escriben
    # enteros — nunca se consultan por dentro. estado lleva CHECK para poder
    # retomar la propuesta desde cualquier paso.
    'Propuestas': dict(
        table='propuestas',
        cols=[
            dict(prop='id', col='id', pg='uuid', kind='text', extra='pk'),
            dict(prop='deal', col='deal_id', pg='uuid', kind='link', extra=dict(target='deals')),
            dict(prop='client', col='client_id', pg='uuid', kind='link', extra=dict(target='clients')),
            dict(prop='titulo', col='titulo', pg='text', kind='text', extra=None),
            dict(prop='estado', col='estado', pg='text', kind='text', extra=None),
            dict(prop='metodo', col='metodo', pg='text', kind='text', extra=None),
            dict(prop='briefTexto', col='brief_texto', pg='text', kind='text', extra=None),
            dict(prop='briefPath', col='brief_path', pg='text', kind='text', extra=None),
            dict(prop='notas', col='notas', pg='text', kind='text', extra=None),
            dict(prop='esqueleto', col='esqueleto', pg='jsonb', kind='json', extra=None),
            dict(prop='contenido', col='contenido', pg='jsonb', kind='json', extra=None),
            dict(prop='problemas', col='problemas', pg='jsonb', kind='json', extra=None),
            dict(prop='ajustesPaleta', col='ajustes_paleta', pg='jsonb', kind='json', extra=None),
            dict(prop='pptxPath', col='pptx_path', pg='text', kind='text', extra=None),
            dict(prop='version', col='version', pg='integer', kind='number', extra=None),
            dict(prop='createdBy', col='created_by', pg='uuid', kind='link', extra=dict(target='users')),
            dict(prop='createdAt', col='created_at', pg='timestamptz', kind='datetime', extra='now'),
            dict(prop='updatedAt', col='updated_at', pg='timestamptz', kind='datetime', extra='now'),
        ],
        checks=[
            "  constraint propuestas_estado_chk check (\"estado\" in ('borrador','esqueleto','esqueleto_aprobado','contenido','revisado','construida','error'))",
            "  constraint propuestas_metodo_chk check (\"metodo\" is null or \"metodo\" in ('cualitativo','cuantitativo','mixto'))",
        ],
        notes=[],
        many={},
        name='Propuestas',
    ),
    'PropuestaArchivos': dict(
        table='propuesta_archivos',
        cols=[
            dict(prop='id', col='id', pg='uuid', kind='text', extra='pk'),
            dict(prop='propuesta', col='propuesta_id', pg='uuid', kind='link', extra=dict(target='propuestas')),
            dict(prop='tipo', col='tipo', pg='text', kind='text', extra=None),
            dict(prop='slot', col='slot', pg='text', kind='text', extra=None),
            dict(prop='path', col='path', pg='text', kind='text', extra=None),
            dict(prop='createdAt', col='created_at', pg='timestamptz', kind='datetime', extra='now'),
        ],
        checks=[
            "  constraint propuesta_archivos_tipo_chk check (\"tipo\" in ('foto_portada','ilustracion','entregable','foto_fase'))",
        ],
        notes=[],
        many={},
        name='PropuestaArchivos',
    ),

    # Generador de guías de tópicos (paquetes/guias-topicos). El estado completo (datos del
    # proyecto, roadmap y guía escrita) va en jsonb porque es la salida de Claude y el formato del
    # Word: se lee y escribe entero, nunca se consulta por dentro. `version` sube con cada guardado
    # para que dos personas no se pisen (saveGuia). Borrado suave con deleted_at.
    'GuiasTopicos': dict(
        table='guias_topicos',
        cols=[
            dict(prop='id', col='id', pg='uuid', kind='text', extra='pk'),
            dict(prop='project', col='project_id', pg='uuid', kind='link', extra=dict(target='projects')),
            dict(prop='titulo', col='titulo', pg='text', kind='text', extra=None),
            dict(prop='estado', col='estado', pg='jsonb', kind='json', extra=None),
            dict(prop='version', col='version', pg='integer', kind='number', extra=None),
            dict(prop='createdBy', col='created_by_id', pg='uuid', kind='link', extra=dict(target='users')),
            dict(prop='createdAt', col='created_at', pg='timestamptz', kind='datetime', extra='now'),
            dict(prop='updatedAt', col='updated_at', pg='timestamptz', kind='datetime', extra='now'),
            dict(prop='deletedAt', col='deleted_at', pg='timestamptz', kind='datetime', extra=None),
        ],
        checks=[],
        notes=[],
        many={},
        name='GuiasTopicos',
    ),
    # NDA de participantes (nov 2026, ver docs/nda.md): cada vez que se manda el acuerdo a una
    # fila de Reclutamiento nace un NdaEnvios con su liga personal (token) y sigue estos estados:
    # enviado → abierto (entró a la liga) → firmado | rechazado. `nombre`/`correo` son los de la
    # fila al enviarlo; `nombre_firmado` es el que la persona confirmó al firmar (el PDF usa ese).
    # `sesion_*` es la sesión a la que se compromete la persona (el instante, el lugar y el texto ya armado que se
    # congela con el envío y sale arriba del acuerdo; nunca el nombre del proyecto). `firma_png` es la firma en base64 (sirve para rehacer el PDF si falló); el PDF firmado vive en
    # el bucket privado `nda` (pdf_path) y su huella (pdf_hash) se guarda al crearlo; `texto_hash`
    # es la huella del texto EXACTO que firmó. `recruitment_row_id` NO es FK a propósito: la
    # evidencia sobrevive aunque borren a la persona del tablero. NdaEventos es la bitácora: solo
    # se agrega, nunca se edita ni se borra (lo impone un trigger en add-nda-tables.ts). `n` es una secuencia
    # (identity) en las dos tablas: da el orden estricto de envíos y de eventos aunque dos lleguen en el mismo
    # instante (el último envío de una fila y la línea de tiempo se ordenan por `n`, no por la fecha).
    # El CREATE real, los índices, ese trigger y el bucket están en server/scripts/add-nda-tables.ts
    # (no se ejecuta solo).
    'NdaEnvios': dict(
        table='nda_envios',
        cols=[
            dict(prop='id', col='id', pg='uuid', kind='text', extra='pk'),
            dict(prop='n', col='n', pg='bigint', kind='number', extra='identity'),
            dict(prop='token', col='token', pg='text', kind='text', extra=None),
            dict(prop='recruitmentRowId', col='recruitment_row_id', pg='uuid', kind='text', extra=None),
            dict(prop='projectCode', col='project_code', pg='text', kind='text', extra=None),
            dict(prop='boardId', col='board_id', pg='text', kind='text', extra=None),
            dict(prop='nombre', col='nombre', pg='text', kind='text', extra=None),
            dict(prop='correo', col='correo', pg='text', kind='text', extra=None),
            dict(prop='estado', col='estado', pg='text', kind='text', extra=None),
            dict(prop='enviadoAt', col='enviado_at', pg='timestamptz', kind='datetime', extra=None),
            dict(prop='ultimoEnvioAt', col='ultimo_envio_at', pg='timestamptz', kind='datetime', extra=None),
            dict(prop='envios', col='envios', pg='integer', kind='number', extra=None),
            dict(prop='abiertoAt', col='abierto_at', pg='timestamptz', kind='datetime', extra=None),
            dict(prop='firmadoAt', col='firmado_at', pg='timestamptz', kind='datetime', extra=None),
            dict(prop='rechazadoAt', col='rechazado_at', pg='timestamptz', kind='datetime', extra=None),
            dict(prop='motivoRechazo', col='motivo_rechazo', pg='text', kind='text', extra=None),
            dict(prop='nombreFirmado', col='nombre_firmado', pg='text', kind='text', extra=None),
            dict(prop='textoVersion', col='texto_version', pg='text', kind='text', extra=None),
            dict(prop='textoHash', col='texto_hash', pg='text', kind='text', extra=None),
            dict(prop='firmaPng', col='firma_png', pg='text', kind='text', extra=None),
            dict(prop='pdfPath', col='pdf_path', pg='text', kind='text', extra=None),
            dict(prop='pdfHash', col='pdf_hash', pg='text', kind='text', extra=None),
            dict(prop='pdfAt', col='pdf_at', pg='timestamptz', kind='datetime', extra=None),
            dict(prop='ip', col='ip', pg='text', kind='text', extra=None),
            dict(prop='userAgent', col='user_agent', pg='text', kind='text', extra=None),
            dict(prop='enviadoPor', col='enviado_por', pg='text', kind='text', extra=None),
            dict(prop='sesionAt', col='sesion_at', pg='timestamptz', kind='datetime', extra=None),
            dict(prop='sesionLugar', col='sesion_lugar', pg='text', kind='text', extra=None),
            dict(prop='sesionTexto', col='sesion_texto', pg='text', kind='text', extra=None),
            dict(prop='createdAt', col='created_at', pg='timestamptz', kind='datetime', extra='now'),
            dict(prop='updatedAt', col='updated_at', pg='timestamptz', kind='datetime', extra='now'),
        ],
        checks=[
            "  constraint nda_envios_estado_chk check (\"estado\" in ('enviado', 'abierto', 'firmado', 'rechazado'))",
            "  constraint nda_envios_token_uniq unique (token)",
        ],
        notes=[],
        many={},
        name='NdaEnvios',
    ),
    'NdaEventos': dict(
        table='nda_eventos',
        cols=[
            dict(prop='id', col='id', pg='uuid', kind='text', extra='pk'),
            dict(prop='n', col='n', pg='bigint', kind='number', extra='identity'),
            dict(prop='envioId', col='envio_id', pg='uuid', kind='text', extra=None),
            dict(prop='tipo', col='tipo', pg='text', kind='text', extra=None),
            dict(prop='ip', col='ip', pg='text', kind='text', extra=None),
            dict(prop='userAgent', col='user_agent', pg='text', kind='text', extra=None),
            dict(prop='detalle', col='detalle', pg='text', kind='text', extra=None),
            dict(prop='actor', col='actor', pg='text', kind='text', extra=None),
            dict(prop='createdAt', col='created_at', pg='timestamptz', kind='datetime', extra='now'),
        ],
        checks=[
            "  constraint nda_eventos_tipo_chk check (\"tipo\" in ('enviado', 'reenviado', 'abierto', 'firmado', 'rechazado', 'copia_enviada', 'copia_fallida', 'pdf_creado', 'pdf_fallido', 'rebotado', 'copia_rebotada'))",
        ],
        notes=[],
        many={},
        append_only=True,
        name='NdaEventos',
    ),
    # Pilares (unidades de negocio) y reparto de cada deal entre ellos (nov 2026). Pilares = el catálogo corto y
    # editable de las líneas del negocio (Cualitativo, Cuantitativo, Digital, Estrategia…): se desactivan, no se
    # borran, para no perder el historial. DealPilares = por cada deal y pilar, cuánto del precio (`price`) y cuánto
    # del costo (`cost`) le toca, en la moneda del deal; los porcentajes NO se guardan, salen de dividir esos montos.
    # `cost` es opcional: vacío = «sin costo capturado» (los reportes usarán el costo registrado del deal). Un pilar
    # solo aparece una vez por deal. El CREATE real y los 4 pilares iniciales viven en
    # server/scripts/add-pilares-tables.ts (no se ejecuta solo).
    'Pilares': dict(
        table='pilares',
        cols=[
            dict(prop='id', col='id', pg='uuid', kind='text', extra='pk'),
            dict(prop='name', col='name', pg='text', kind='text', extra=None),
            dict(prop='color', col='color', pg='text', kind='text', extra=None),
            dict(prop='sortOrder', col='sort_order', pg='integer', kind='number', extra=None),
            dict(prop='deactivatedAt', col='deactivated_at', pg='timestamptz', kind='datetime', extra=None),
            dict(prop='createdAt', col='created_at', pg='timestamptz', kind='datetime', extra='now'),
            dict(prop='updatedAt', col='updated_at', pg='timestamptz', kind='datetime', extra='now'),
        ],
        checks=[
            "  constraint pilares_name_chk check (\"name\" is not null and trim(\"name\") <> '')",
            "  constraint pilares_color_chk check (\"color\" is null or \"color\" ~ '^#[0-9A-Fa-f]{6}$')",
        ],
        notes=[],
        many={},
        name='Pilares',
    ),
    'DealPilares': dict(
        table='deal_pilares',
        cols=[
            dict(prop='id', col='id', pg='uuid', kind='text', extra='pk'),
            dict(prop='deal', col='deal_id', pg='uuid', kind='link', extra=dict(target='deals', notnull=True, ondelete='cascade')),
            dict(prop='pilar', col='pilar_id', pg='uuid', kind='link', extra=dict(target='pilares', notnull=True, ondelete='restrict')),
            dict(prop='price', col='price', pg='numeric(14,2)', kind='number', extra=None),
            dict(prop='cost', col='cost', pg='numeric(14,2)', kind='number', extra=None),
            dict(prop='createdAt', col='created_at', pg='timestamptz', kind='datetime', extra='now'),
            dict(prop='updatedAt', col='updated_at', pg='timestamptz', kind='datetime', extra='now'),
        ],
        checks=[
            "  constraint deal_pilares_price_chk check (\"price\" is null or \"price\" >= 0)",
            "  constraint deal_pilares_cost_chk check (\"cost\" is null or \"cost\" >= 0)",
        ],
        notes=[],
        many={},
        name='DealPilares',
    ),
    # Bolsas de dinero (dic 2026): un cliente aprueba y paga una cantidad (una o varias compras, cada una un deal con su ODC y su factura) y
    # luego se le cargan proyectos que no llevan factura propia (Danone, SCALE de Mondelez). Bolsas = el grupo con nombre; BolsaDeals = qué deal
    # está en qué bolsa y con qué papel: 'llena' (una compra del cliente: lleva las facturas) o 'usa' (un proyecto que se paga con ella). Un deal
    # está a lo más en una bolsa. A los deals no se les agrega ninguna columna: si estas tablas faltan, todo lo demás sigue funcionando. Los
    # montos salen del precio de cada deal; aquí no se guarda ninguno. El CREATE real vive en server/scripts/add-bolsas-tables.ts (no se ejecuta solo).
    'Bolsas': dict(
        table='bolsas',
        cols=[
            dict(prop='id', col='id', pg='uuid', kind='text', extra='pk'),
            dict(prop='nombre', col='nombre', pg='text', kind='text', extra=None),
            dict(prop='notas', col='notas', pg='text', kind='text', extra=None),
            dict(prop='createdBy', col='created_by', pg='text', kind='text', extra=None),
            dict(prop='createdAt', col='created_at', pg='timestamptz', kind='datetime', extra='now'),
            dict(prop='updatedAt', col='updated_at', pg='timestamptz', kind='datetime', extra='now'),
        ],
        checks=[
            "  constraint bolsas_nombre_chk check (\"nombre\" is not null and trim(\"nombre\") <> '')",
        ],
        notes=[],
        many={},
        name='Bolsas',
    ),
    'BolsaDeals': dict(
        table='bolsa_deals',
        cols=[
            dict(prop='id', col='id', pg='uuid', kind='text', extra='pk'),
            dict(prop='bolsa', col='bolsa_id', pg='uuid', kind='link', extra=dict(target='bolsas', notnull=True, ondelete='cascade')),
            dict(prop='deal', col='deal_id', pg='uuid', kind='link', extra=dict(target='deals', notnull=True, ondelete='cascade')),
            dict(prop='rol', col='rol', pg='text', kind='text', extra=None),
            dict(prop='createdAt', col='created_at', pg='timestamptz', kind='datetime', extra='now'),
            dict(prop='updatedAt', col='updated_at', pg='timestamptz', kind='datetime', extra='now'),
        ],
        checks=[
            "  constraint bolsa_deals_rol_chk check (\"rol\" in ('llena', 'usa'))",
        ],
        notes=[],
        many={},
        name='BolsaDeals',
    ),
    # Topes de aprobación de ODC por área y nivel (dic 2026): una fila por área × rol del usuario (Owner, Socio, Head, Líder,
    # Coordinador, Analista). `monto` null = sin límite; 0 = no aprueba (crea y manda a aprobación). Reemplaza a la vieja
    # approval_limits de Zite, que buscaba un nivel («Aprobador») que su propia tabla no tenía y nunca se aplicó. Se edita en
    # Configuración. El CREATE real y los montos de arranque viven en server/scripts/add-odc-aprobaciones.ts.
    'TopesAprobacion': dict(
        table='topes_aprobacion',
        cols=[
            dict(prop='id', col='id', pg='uuid', kind='text', extra='pk'),
            dict(prop='area', col='area', pg='text', kind='text', extra=None),
            dict(prop='rol', col='rol', pg='text', kind='text', extra=None),
            dict(prop='monto', col='monto', pg='numeric(14,2)', kind='number', extra=None),
            dict(prop='updatedBy', col='updated_by', pg='text', kind='text', extra=None),
            dict(prop='createdAt', col='created_at', pg='timestamptz', kind='datetime', extra='now'),
            dict(prop='updatedAt', col='updated_at', pg='timestamptz', kind='datetime', extra='now'),
        ],
        checks=[
            "  constraint topes_aprobacion_area_chk check (\"area\" in ('Reclutamiento e Incentivos', 'Logística', 'Moderaciones', 'Management', 'Otros'))",
            "  constraint topes_aprobacion_rol_chk check (\"rol\" in ('Owner', 'Socio', 'Head', 'Líder', 'Coordinador', 'Analista'))",
            "  constraint topes_aprobacion_monto_chk check (\"monto\" is null or \"monto\" >= 0)",
        ],
        notes=[],
        many={},
        name='TopesAprobacion',
    ),
    # Papelera de ODC (dic 2026): borrar una ODC guarda aquí una copia completa (la ODC y sus líneas) antes de quitarla, y desde
    # aquí se puede regresar con el mismo id y número. Solo se borran ODC sin factura, sin pago y nunca mandadas (ver
    # src/lib/compras/odcReglas.ts), así que nada más apunta a ellas. Sin enlace a purchase_orders a propósito: la ODC ya no está.
    # El CREATE real vive en server/scripts/add-odc-aprobaciones.ts.
    'OdcPapelera': dict(
        table='odc_papelera',
        cols=[
            dict(prop='id', col='id', pg='uuid', kind='text', extra='pk'),
            dict(prop='poId', col='po_id', pg='uuid', kind='text', extra=None),
            dict(prop='poNumber', col='po_number', pg='text', kind='text', extra=None),
            dict(prop='datos', col='datos', pg='jsonb', kind='json', extra=None),
            dict(prop='lineas', col='lineas', pg='jsonb', kind='json', extra=None),
            dict(prop='borradaPor', col='borrada_por', pg='text', kind='text', extra=None),
            dict(prop='borradaEn', col='borrada_en', pg='timestamptz', kind='datetime', extra='now'),
            dict(prop='restauradaEn', col='restaurada_en', pg='timestamptz', kind='datetime', extra=None),
            dict(prop='createdAt', col='created_at', pg='timestamptz', kind='datetime', extra='now'),
            dict(prop='updatedAt', col='updated_at', pg='timestamptz', kind='datetime', extra='now'),
        ],
        checks=[
            "  constraint odc_papelera_datos_chk check (\"datos\" is not null)",
        ],
        notes=[],
        many={},
        name='OdcPapelera',
    ),
}
canon.update(EXTRA_TABLES)

# ── orden topológico ────────────────────────────────────────────────────
order, left = [], list(canon.items())
while left:
    prog = False
    done = {v['table'] for _, v in order}
    for item in list(left):
        deps = {c['extra']['target'] for c in item[1]['cols'] if c['kind'] == 'link'} - {item[1]['table']}
        if deps <= done: order.append(item); left.remove(item); prog = True
    if not prog: order += left; break

# ── emitir SQL ──────────────────────────────────────────────────────────
S = ["""-- ============================================================================
--  Hub Sapience — esquema Postgres  (base "Operations Hub", 41 tablas)
--  GENERADO por generate.py desde el export de Zite. No editar a mano:
--  este archivo y compat/schema-map.ts salen de la misma fuente a propósito,
--  para que el DDL y el mapeo de la capa de compatibilidad no se desalineen.
--
--  Decisiones:
--   · PK uuid con gen_random_uuid() (nativo desde PG 13, no requiere pgcrypto).
--   · single_select → text + CHECK, no enum: alterar un CHECK es trivial,
--     alterar un enum no, y estas opciones cambian en operación.
--   · currency → numeric(14,2) uniforme. En Zite varias tenían decimalPlaces 0,
--     pero era formato de despliegue; truncar centavos en finanzas es un bug.
--   · linked_record: la FK vive SOLO en el lado que define la relación.
--     Los lados inversos autogenerados por Zite no producen columna.
--   · Índices derivados de los filtros reales de los 207 endpoints.
-- ============================================================================

create or replace function set_updated_at() returns trigger as $$
begin new.updated_at = now(); return new; end;
$$ language plpgsql;
"""]
for mname, c in order:
    S.append(f"\n-- ─── {c['name']} " + "─" * max(1, 58 - len(c['name'])))
    lines = []
    for col in c['cols']:
        name = q(col['col']) if col['col'] in RESERVED else col['col']
        if col['extra'] == 'pk': lines.append(f"  {name:<29} uuid primary key default gen_random_uuid()")
        elif col['extra'] == 'identity': lines.append(f"  {name:<29} bigint generated by default as identity")
        elif col['extra'] == 'now': lines.append(f"  {name:<29} timestamptz not null default now()")
        elif col['kind'] == 'link':
            # Por omisión un enlace es opcional y se suelta al borrar el destino; las tablas extra pueden pedir `notnull` y `ondelete` ('cascade' | 'restrict').
            nn = ' not null' if col['extra'].get('notnull') else ''
            od = col['extra'].get('ondelete', 'set null')
            lines.append(f"  {name:<29} uuid{nn} references {col['extra']['target']}(id) on delete {od}")
        else: lines.append(f"  {name:<29} {col['pg']}")
    S.append(f"create table {c['table']} (")
    S.append(",\n".join(lines + c['checks']))
    S.append(");")
    # Una bitácora que solo se agrega (append_only, p. ej. nda_eventos) no tiene updated_at ni se edita: sin ese trigger.
    if not c.get('append_only'):
        S.append(f"create trigger {c['table']}_set_updated before update on {c['table']} for each row execute function set_updated_at();")
    for note in c['notes']:
        S.append(note)

S.append("\n\n-- ═══ Relaciones N-N ═══════════════════════════════════════════")
S.append("-- Los tres roles de equipo de un proyecto. En Zite eran los campos")
S.append('-- Users."Projects (1)(2)(3)", nombres autogenerados sin significado.')
for mm in m2m.values():
    S.append(f"\n-- {mm['owner']['name']}.{mm['field']['name']} ↔ {mm['target']['name']}")
    S.append(f"create table {mm['join']} (")
    S.append(f"  {mm['selfCol']:<29} uuid not null references {tbl(mm['owner']['name'])}(id) on delete cascade,")
    S.append(f"  {mm['otherCol']:<29} uuid not null references {tbl(mm['target']['name'])}(id) on delete cascade,")
    S.append(f"  {'created_at':<29} timestamptz not null default now(),")
    S.append(f"  primary key ({mm['selfCol']}, {mm['otherCol']})")
    S.append(");")

S.append("""

-- ═══ Índices ══════════════════════════════════════════════════════
-- Derivados de los filtros que ejecutan los 207 endpoints, no de suposiciones.
-- board_columns.board_id se filtra en 102 lugares; cell_values.board_id en 56.

create index on board_columns (board_id);
create index on board_columns (column_type);
create index on cell_values (board_id);
create index on cell_values (row_id);
create index on cell_values (board_id, row_id, column_id);
-- Buscar las celdas de UNA columna sin saber el tablero (deleteBoardColumn.ts al borrar una columna, duplicateGroup.ts al
-- duplicar un grupo, limpiezas por columna): el índice de arriba solo sirve si se conoce board_id (es su primera parte), así que
-- Postgres recorría ENTERO ese índice de 1.2 GB: de 20 a 90 s y de 0.4 a 1.2 GB leídos del disco por búsqueda. Fueron ~190 GB en
-- 4 meses, el mayor gasto vivo del «Disk IO Budget» de Supabase (aviso del 2026-12-08). Se crea en producción con
-- server/scripts/add-cell-values-column-id-index.ts (create index concurrently: no bloquea escrituras).
create index on cell_values (column_id);
-- getDashboardData.ts filtra "¿en qué celdas está asignado este usuario?"
-- (text_value = user.id) para calcular tareas/eventos asignados por columna
-- dinámica. Sin índice en text_value, Postgres hacía Parallel Seq Scan sobre
-- las ~2.8M filas de cell_values buscando 0-pocas coincidencias — confirmado
-- con EXPLAIN ANALYZE: 8.8s de Seq Scan, ~90% del tiempo total del dashboard.
create index on cell_values (text_value);
-- Unicidad parcial real de producción (ver comentario de CONFLICT_TARGETS arriba
-- en este archivo) — no proviene del export de Zite, se agregó directo en
-- Supabase tras encontrar celdas duplicadas vivas para la misma posición.
create unique index cell_values_posicion_viva_uniq on cell_values (board_id, row_id, column_id) where deleted_at is null;
create index on boards (project_code);
create index on boards (board_name);
create index on boards (board_type);
create index on recruitment_rows (project_code);
create index on recruitment_rows (phone);
create index on recruitment_rows (email);
-- No viene del export de Zite (ahí tampoco existía, Zite nunca lo impidió):
-- se agregó tras encontrar 4 pares de proyectos duplicados con el mismo
-- project_code, creados por 3 rutas distintas (diálogo manual, botón "Crear
-- Proyecto" del deal, aprobación automática en approveDeal.ts) sin que
-- ninguna verificara si el código ya existía. case-insensitive y con trim
-- porque los duplicados reales diferían solo en mayúsculas ("Pacífico Day"
-- vs "Pacifico day"). Parcial (excluye código vacío/NULL) para no bloquear
-- los pocos proyectos sin código todavía.
create unique index projects_project_code_uniq on projects (lower(trim(project_code))) where project_code is not null and trim(project_code) <> '';
create index on projects (project_code);
create index on tasks (project_code);
create index on calendar_events (project_code);
create index on purchase_orders (project_code);
create index on purchase_orders (status);
create index on expenses (status);
create index on payments (status);
create index on supplier_invoices (status);
-- getMessages filtra por channel y ordena/pagina por sent_at (asc en la carga
-- inicial, desc al pedir mensajes anteriores) — sin este índice, ambas
-- consultas hacían Seq Scan (confirmado con EXPLAIN). La tabla es chica hoy
-- (1,743 filas), pero es el mismo patrón que ya costó caro en cell_values.
create index on messages (channel, sent_at);
-- Parcial, no un unique index simple: Zite representa "sin token" como "" (no
-- NULL), y a diferencia de NULL, Postgres exige que los strings vacíos sean
-- únicos entre sí. Con un índice simple, la primera fila sin token bloquea a
-- las demás (se vio en vivo: 250 de 462 Shared Views rechazadas por esto).
create unique index shared_views_token_uniq on shared_views (token) where token is not null and token <> '';
create unique index on users (lower(email));
-- clients es tabla nueva (no viene de Zite, ver comentario en EXTRA_TABLES
-- más arriba) — case-insensitive y con trim por el mismo motivo que
-- projects_project_code_uniq: el backfill de clients junta nombres que hoy
-- solo difieren en mayúsculas/espacios ("Landor" vs "LANDOR").
create unique index clients_name_uniq on clients (lower(trim(name)));
-- razones sociales y contactos del catálogo de clientes (nov 2026): un RFC no
-- se repite dentro del mismo cliente (el mismo RFC sí puede colgar de dos
-- clientes distintos, p.ej. un grupo que paga por varias marcas).
create unique index client_entities_client_rfc_uniq on client_entities (client_id, upper(rfc)) where rfc is not null and rfc <> '';
create index on client_entities (client_id);
create index on client_contacts (client_id);
-- pilares: un nombre no se repite (sin importar mayúsculas ni espacios de los lados) y un pilar aparece una sola vez por deal.
create unique index pilares_name_uniq on pilares (lower(trim(name)));
create unique index deal_pilares_deal_pilar_uniq on deal_pilares (deal_id, pilar_id);
create index on deal_pilares (pilar_id);
-- bolsas: un nombre no se repite (sin importar mayúsculas ni espacios de los lados) y un deal está a lo más en una bolsa.
create unique index bolsas_nombre_uniq on bolsas (lower(trim(nombre)));
create unique index bolsa_deals_deal_uniq on bolsa_deals (deal_id);
create index on bolsa_deals (bolsa_id);
-- topes de aprobación: una fila por área y nivel. Papelera de ODC: se busca por ODC. Proveedor ligado a una persona del equipo.
create unique index topes_aprobacion_area_rol_uniq on topes_aprobacion (area, rol);
create index on odc_papelera (po_id);
create index on suppliers (user_id);
create index on collection_processes (client_entity_id);
-- facturas por deal (nov 2026): se listan por deal, y un folio fiscal (UUID del
-- CFDI) identifica UNA sola factura — parcial, para que las que aún no lo tienen
-- capturado no choquen entre sí.
create index on collection_processes (deal_id);
create unique index collection_processes_cfdi_uuid_uniq on collection_processes (lower(cfdi_uuid)) where cfdi_uuid is not null and cfdi_uuid <> '';
-- meeting_recordings tampoco viene de Zite — único por bot de Recall para
-- poder hacer upsert (crear la fila al mandar el bot, actualizarla según
-- avanza vía server/webhooks/recall.ts) sin duplicar la junta.
create unique index meeting_recordings_recall_bot_id_uniq on meeting_recordings (recall_bot_id);
create index on meeting_recordings (project_id);
create index on meeting_recordings (deal_id);

-- El código filtra participantes con `contains`, que en Postgres es
-- ILIKE '%…%' y no aprovecha un btree. Requiere trigram.
create extension if not exists pg_trgm;
create index on recruitment_rows using gin (participant_name gin_trgm_ops);

-- REVISAR: project_code se usa como llave de negocio en 6 tablas pero es text
-- suelto, sin FK a projects. Decidir si se normaliza a project_id (recomendado)
-- o se deja denormalizado con FK a projects(project_code) unique.""")
(ROOT / 'schema.sql').write_text("\n".join(S), encoding='utf-8')

# ── emitir schema-map.ts ────────────────────────────────────────────────
M = ["// GENERADO por generate.py. No editar a mano.",
"// Sale de la MISMA fuente que schema.sql, así que columnas y mapeo no se desalinean.", "",
"export type FieldKind = 'text'|'number'|'boolean'|'date'|'datetime'|'json'|'array'|'link'|'linkMany';", "",
"export interface FieldDef { col: string; kind: FieldKind; target?: string; join?: string; selfCol?: string; otherCol?: string }",
"export interface ConflictTarget { cols: string[]; where?: string }",
"export interface TableDef { table: string; fields: Record<string, FieldDef>; conflictTarget?: ConflictTarget }", "",
"export const SCHEMA: Record<string, TableDef> = {"]
for mname, c in canon.items():
    M.append(f"  {mname}: {{")
    M.append(f"    table: '{c['table']}',")
    if mname in CONFLICT_TARGETS:
        ct = CONFLICT_TARGETS[mname]
        cols_lit = ", ".join(f"'{col}'" for col in ct['cols'])
        where_lit = f", where: '{ct['where']}'" if ct.get('where') else ''
        M.append(f"    conflictTarget: {{ cols: [{cols_lit}]{where_lit} }},")
    M.append("    fields: {")
    fl = []
    for col in c['cols']:
        if col['kind'] == 'link':
            fl.append(f"      {col['prop']}: {{ col: '{col['col']}', kind: 'link', target: '{col['extra']['target']}' }}")
        else:
            fl.append(f"      {col['prop']}: {{ col: '{col['col']}', kind: '{col['kind']}' }}")
    for prop, mm in c['many'].items():
        fl.append(f"      {prop}: {{ col: '{prop}', kind: 'linkMany', join: '{mm['join']}', selfCol: '{mm['selfCol']}', otherCol: '{mm['otherCol']}' }}")
    M.append(",\n".join(fl))
    M.append("    },")
    M.append("  },")
M.append("};")
M.append("")
M.append("export const MODEL_NAMES = Object.keys(SCHEMA) as (keyof typeof SCHEMA)[];")
(ROOT / 'server' / 'compat' / 'schema-map.ts').write_text("\n".join(M), encoding='utf-8')

# ── emitir types.ts ─────────────────────────────────────────────────────
TS = {'text':'string','number':'number','boolean':'boolean','date':'string','datetime':'string','json':'any','array':'string[]','link':'string[]','linkMany':'string[]'}
Y = ["// GENERADO por generate.py. Equivalente a los *RecordType del SDK de Zite.",
"// Los campos link se exponen como string[] (arreglo de IDs), igual que en Zite.", ""]
for mname, c in canon.items():
    Y.append(f"export interface {mname}RecordType {{")
    for col in c['cols']:
        Y.append(f"  {col['prop']}{'' if col['prop'] == 'id' else '?'}: {TS[col['kind']]};")
    for prop in c['many']:
        Y.append(f"  {prop}?: string[];")
    Y.append("}"); Y.append("")
(ROOT / 'server' / 'compat' / 'types.ts').write_text("\n".join(Y), encoding='utf-8')

print(f"✅ generado de una sola fuente")
print(f"   schema.sql · schema-map.ts · types.ts")
print(f"   {len(canon)} tablas · {sum(len(v) for v in fks.values())} FKs · {len(m2m)} puentes")
