import { ALERTA, EXITO, GRIS, INFO, PELIGRO } from '@/lib/toolColors';
import type { Tramo } from '@/lib/cobranza/resumen';
import type { TonoPastilla } from '@/components/clientes/Pastilla';

// Cómo se ve cada tramo de cobro en la pantalla general de Cobranza; el color es lenguaje y es el mismo en la barra, la lista y la gráfica (colores del moodboard).
export const TRAMO_UI: Record<Tramo, { texto: string; color: string; tono: TonoPastilla }> = {
  atrasado: { texto: 'Atrasado', color: PELIGRO, tono: 'peligro' },
  semana: { texto: 'Esta semana', color: ALERTA, tono: 'alerta' },
  por_vencer: { texto: 'Por vencer', color: INFO, tono: 'info' },
  sin_fecha: { texto: 'Sin fecha', color: GRIS, tono: 'gris' },
  por_iniciar: { texto: 'Por iniciar', color: GRIS, tono: 'gris' },
  cobrado: { texto: 'Pagado', color: EXITO, tono: 'exito' },
};

export type FiltroLista = 'todos' | Tramo;

/** Fecha corta para la lista: «12 oct». Según el navegador, el mes corto sale como «12-oct» o «12 oct.»: se deja siempre «12 oct». */
export function fechaCorta(iso?: string): string {
  if (!iso) return '';
  return new Date(iso.split('T')[0] + 'T12:00:00').toLocaleDateString('es-MX', { day: '2-digit', month: 'short' }).replace(/[.-]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** «$7.2 M MXN» / «USD 36 mil»: para los resúmenes cortos. */
export function montoCorto(currency: string, texto: string): string {
  return currency === 'USD' ? `USD ${texto.replace(/^-?\$/, '')}` : `${texto} ${currency}`;
}
