// Dinámicas: cómo se nombra una copia («Grupo 1 (copia)», «Grupo 1 (copia 2)»…). Lo usan el servidor (al duplicar una actividad) y la pantalla (el nombre que se propone al
// duplicar una dinámica). Lógica pura: sin base de datos ni pantalla.

/** Para comparar nombres: sin acentos, mayúsculas ni espacios de más. */
const clave = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
/** El « (copia)» o « (copia 3)» del final: una copia de una copia no apila sufijos. */
const SUFIJO_DE_COPIA = /\s*\(copia(?:\s+\d+)?\)\s*$/i;

/**
 * El nombre de una copia: «X (copia)»; si ya hay uno igual, «X (copia 2)», «X (copia 3)»… Si el nombre ya traía el sufijo, se cambia en vez de sumar otro. No pasa de
 * `maximo` caracteres: lo que se recorta es el nombre, nunca el sufijo.
 */
export function nombreDeCopia(base: string, existentes: readonly string[], maximo: number): string {
  const texto = base.replace(/\s+/g, ' ').trim();
  const sinSufijo = texto.replace(SUFIJO_DE_COPIA, '').trim() || texto;
  const usados = new Set(existentes.map(clave));
  for (let n = 1; ; n++) {
    const sufijo = n === 1 ? ' (copia)' : ` (copia ${n})`;
    const cuerpo = sinSufijo.slice(0, Math.max(1, maximo - sufijo.length)).trim();
    const nombre = cuerpo ? `${cuerpo}${sufijo}` : sufijo.trim();
    if (!usados.has(clave(nombre)) || n > usados.size) return nombre;
  }
}

/**
 * El título de una actividad que se copia a una dinámica que ya tiene actividades con los títulos `existentes`. En la misma dinámica siempre es «X (copia)». Al copiarla a OTRA
 * dinámica conserva su título (así las dos se reconocen como «la misma» al comparar sesiones), salvo que ahí ya haya una con ese título: entonces también va «X (copia)».
 */
export function tituloDeActividadCopiada(titulo: string, existentes: readonly string[], aOtraDinamica: boolean, maximo: number): string {
  if (aOtraDinamica && !existentes.some((t) => clave(t) === clave(titulo))) return titulo;
  return nombreDeCopia(titulo, existentes, maximo);
}
