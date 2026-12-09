// Numeración de las órdenes de compra: «PREFIJO-NNNNN» (RI-03696, LG-03039…). Cada tipo de ODC tiene su prefijo y la serie
// del Hub empieza en 03001. La serie NO tiene tope: después de RI-99999 sigue RI-100000 (el número simplemente crece).
//
// El siguiente número es el mayor de la serie más uno. Cuentan los números del mismo prefijo que:
//  - tienen 5 dígitos o más (los de 4, como MD-0374, son de la numeración vieja de Zite);
//  - son de 03001 para arriba (más abajo hay migrados y repetidos, como MD-00375, que no son de esta serie);
//  - y, si son migrados de Zite, no quedaron muy por encima de la serie (RI-36527…RI-36545, 8 órdenes, no cuentan). Los que
//    crea el Hub cuentan sea cual sea su tamaño: ahí no hay límite.
//
// Cómo falló la versión anterior de savePurchaseOrder: buscaba los números que empezaban con «PREFIJO-03» y tomaba el mayor.
//  - Reclutamiento: al llegar a RI-03999 el siguiente era RI-04000, que ya no empieza con «RI-03», así que nunca lo veía y
//    daba RI-04000 otra vez, y otra (desde el 8-dic-2026 a las 16:14).
//  - Moderaciones: MD-0374 (de 4 dígitos, migrado) sí empieza con «MD-03», así que sumaba 1 y lo escribía de 5 dígitos
//    (MD-00375), que ya no empieza con «MD-03»: desde la primera ODC de Moderaciones del Hub, el 5-may-2026, todas salieron
//    con el mismo número.
//  - Y leía solo las primeras 4,000 ODC de toda la tabla (dos páginas de 2,000), otro tope que llegaría a los 4,000 registros.
const PRIMER_NUMERO = 3001;
/** Los migrados de Zite que pasan de aquí (RI-36527…RI-36545) están fuera de la serie. Los números del Hub no tienen tope. */
const MAYOR_NUMERO_MIGRADO = 9999;

export interface NumeroExistente {
  poNumber: string;
  /** «Migrada» (viene de Zite) o «Sistema» (la creó el Hub). */
  origen?: string | null;
}

/** Forma del número en SQL para un prefijo: 5 dígitos (con ceros a la izquierda) o 6 y más sin cero inicial, como los escribe el Hub. */
export function patronSqlNumeroOdc(prefix: string): string {
  return `^${prefix}-([0-9]{5}|[1-9][0-9]{5,})$`;
}

/** Siguiente número libre del prefijo, dados los números de ODC que ya existen (de cualquier prefijo o formato). */
export function siguienteNumeroOdc(prefix: string, existentes: readonly NumeroExistente[]): string {
  const patron = new RegExp(`^${prefix}-([0-9]{5}|[1-9][0-9]{5,})$`);
  let mayor = PRIMER_NUMERO - 1;
  for (const e of existentes) {
    const m = patron.exec(e.poNumber);
    if (!m) continue;
    const valor = Number(m[1]);
    if (!Number.isSafeInteger(valor) || valor < PRIMER_NUMERO) continue;
    if (e.origen === 'Migrada' && valor > MAYOR_NUMERO_MIGRADO) continue;
    if (valor > mayor) mayor = valor;
  }
  return `${prefix}-${String(mayor + 1).padStart(5, '0')}`;
}
