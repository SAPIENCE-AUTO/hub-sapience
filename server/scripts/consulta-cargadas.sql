select c.id, c.invoice_number, c.cfdi_uuid, c.currency, c.subtotal::float8 as subtotal, c.collection_amount::float8 as collection_amount, c.client_po,
       (c.invoice_created_at at time zone 'UTC')::date::text as invoice_date, c.phase, c.status, c.paid_at::text as paid_at, c.scheduled_payment_date::text as scheduled,
       c.credit_days, c.notes, c.client, d.deal_name, d.client as deal_client, ce.legal_name as razon_social, be.rfc as operadora_rfc, a.comments as marca,
       (c.cancelled_at is not null) as cancelada
from collection_processes c
join collection_audit_log a on a.collection_process_id = c.id and a.user_name = 'Carga del seguimiento comercial (1 dic 2026)' and a.action = 'Creado'
left join deals d on d.id = c.deal_id
left join client_entities ce on ce.id = c.client_entity_id
left join billing_entities be on be.id = c.billing_entity_id
order by c.created_at, c.invoice_number
