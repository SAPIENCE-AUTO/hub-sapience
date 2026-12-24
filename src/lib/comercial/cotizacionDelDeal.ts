// Filtro «Cotización» del CRM de Comercial: encontrar los deals (sobre todo los ganados) que no tienen cotización o que tienen
// pero ninguna marcada «Incluida». En el segundo caso el costo cotizado del deal queda en cero y el presupuesto del proyecto no
// recibe partidas. Sergio lo pidió el 23-dic-2026: «cómo podría en comercial ver todos aquellos deals aprobados que no tengan
// cotización?». Los conteos los manda getDeals (`cotizaciones`, `cotizacionesIncluidas`).

export type FiltroCotizacion = '' | 'sin' | 'ninguna_incluida';

export const OPCIONES_FILTRO_COTIZACION: { valor: Exclude<FiltroCotizacion, ''>; texto: string }[] = [
  { valor: 'sin', texto: 'Sin cotización' },
  { valor: 'ninguna_incluida', texto: 'Ninguna incluida' },
];

export interface ConteoDeCotizaciones {
  cotizaciones?: number;
  cotizacionesIncluidas?: number;
}

/** true si el deal entra con ese filtro. Si el servidor no mandó los conteos, el filtro no excluye nada (no se adivina). */
export function pasaFiltroCotizacion(d: ConteoDeCotizaciones, filtro: FiltroCotizacion): boolean {
  if (!filtro) return true;
  if (d.cotizaciones === undefined) return true;
  if (filtro === 'sin') return d.cotizaciones === 0;
  return d.cotizaciones > 0 && (d.cotizacionesIncluidas ?? 0) === 0;
}
