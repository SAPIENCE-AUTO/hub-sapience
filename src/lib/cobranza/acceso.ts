// Quién entra a Cobranza (y al catálogo de Clientes, que Cobranza lee): Owner, nivel de compra Finanzas o las personas de esta lista.
// La lista existe para dar Cobranza a alguien sin cambiarle el nivel de compra (Finanzas también aprueba compras y gastos).
// Sergio, 23-dic-2026: «que ricardo romero pueda ver el módulo de cobranza». El candado real está en el servidor
// (exigirAccesoCobranza y exigirAccesoClientes); el menú y las pantallas usan esta misma función.
export const COBRANZA_TAMBIEN_PARA: readonly string[] = ['ricardo.romero@sapience.com.mx'];

export function puedeVerCobranza(user?: { role?: string | null; purchaseLevel?: string | null; email?: string | null } | null): boolean {
  if (!user) return false;
  if (user.role === 'Owner' || user.purchaseLevel === 'Finanzas') return true;
  const correo = (user.email ?? '').trim().toLowerCase();
  return !!correo && COBRANZA_TAMBIEN_PARA.includes(correo);
}
