// Dinámicas: el código público de una sesión (lo que va en el link que se comparte, /d/CODIGO). Sin acentos ni signos, en mayúsculas y con unas letras al azar al
// final para que dos sesiones con el mismo nombre no choquen. Mismo criterio que Ejes.

/** La parte del código que sale del nombre: sin acentos, mayúsculas, guiones entre palabras, hasta 20 caracteres. «DINAMICA» si no queda nada. */
export function baseDeCodigo(nombre: string): string {
  const base = nombre
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 20)
    .replace(/-+$/g, '');
  return base || 'DINAMICA';
}

/** Cuatro letras o números al azar, en mayúsculas. */
export const sufijoAlAzar = (): string => Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, 'X');

export const armarCodigo = (nombre: string, sufijo: string = sufijoAlAzar()): string => `${baseDeCodigo(nombre)}-${sufijo}`;
