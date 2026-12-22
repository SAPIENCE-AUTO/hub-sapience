// Los movimientos que puede anotar la bitácora de Cobranza (collection_audit_log). La base solo acepta estos (regla collection_audit_log_action_chk):
// si el código escribe uno que no está aquí, la base lo rechaza y la operación entera falla. Por eso las pruebas crean la tabla con esta misma lista
// (server/scripts/test-*.ts) y el script que la pone en la base (server/scripts/add-cobranza-alegra.ts) la toma de aquí.
// Antes del 21-dic-2026 la base solo aceptaba los ocho primeros: cancelar, reactivar y «Mover a otro deal» fallaban en producción.
export const ACCIONES_BITACORA = [
  'Creado',
  'Fase actualizada',
  'Estatus actualizado',
  'Fecha programada',
  'Marcado como pagado',
  'Editado',
  'Adjunto agregado',
  'Adjunto eliminado',
  'Cancelada',
  'Reactivada',
  'Movida de deal',
] as const;

export type AccionBitacora = (typeof ACCIONES_BITACORA)[number];

/** La regla CHECK de la bitácora, tal como va en la base. */
export function reglaDeAccionesSql(): string {
  return `check (action in (${ACCIONES_BITACORA.map((a) => `'${a.replace(/'/g, "''")}'`).join(', ')}))`;
}
