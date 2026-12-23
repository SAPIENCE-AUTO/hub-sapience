// Entrar al Hub con el código de 6 dígitos que llega por correo (docs/app-instalable.md). Lógica sin React, para
// probarla sola: limpiar lo que la persona escribe o pega y traducir los errores de Supabase a algo que se entienda.

/** Solo los dígitos de lo que se escribió o se pegó («123 456», «123-456»). */
export function limpiarCodigo(texto: string): string {
  return texto.replace(/\D/g, '');
}

/** El código está completo (Supabase manda 6 dígitos; se aceptan hasta 10 por si algún día se cambia). */
export function codigoCompleto(texto: string): boolean {
  const n = limpiarCodigo(texto).length;
  return n >= 6 && n <= 10;
}

/** El aviso en español llano cuando no se pudo mandar el código. */
export function mensajeAlPedirCodigo(err: { message?: string; status?: number }): string {
  const texto = err.message ?? '';
  if (err.status === 429 || /after \d+ seconds|rate limit|too many/i.test(texto)) {
    return 'Espera un minuto antes de pedir otro código.';
  }
  if (/signups? not allowed|user not found|not found/i.test(texto)) {
    return 'Ese correo no tiene acceso al Hub. Pide que te den de alta.';
  }
  return 'No pudimos mandar el código. Intenta de nuevo en un momento.';
}

/** Cuánto dura el código. Lo manda Supabase (Authentication → Sign In / Providers → Email → «Email OTP Expiration»,
 *  en segundos: 300); aquí solo se usa para decirlo en pantalla, y docs/correo-de-acceso.html dice lo mismo. */
export const MINUTOS_DEL_CODIGO = 5;

export const MENSAJE_CODIGO_EQUIVOCADO = 'Ese código no sirve o ya venció. Revisa que sea el del correo más reciente o pide otro.';
