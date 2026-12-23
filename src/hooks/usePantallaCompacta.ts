import { useEffect, useState } from 'react';

// Una sola regla para «esto es un celular», compartida por la liga de «Compartir» (SharedViewPage), la tabla de
// Reclutamiento del equipo y el menú lateral del Hub (Layout). Ver «La tabla en el celular» en docs/prework.md.

/** Celular parado o de lado: menos de 768 px de ancho o menos de 500 de alto. */
export const CONSULTA_COMPACTA = '(max-width: 767px), (max-height: 500px)';
/** Celular parado: menos de 480 px de ancho. */
export const CONSULTA_ANGOSTA = '(max-width: 479px)';
/** Celular de lado: la pantalla es ancha (el Hub saca el menú lateral de la computadora) pero muy bajita. */
export const CONSULTA_DE_LADO = '(min-width: 768px) and (max-height: 500px)';

export function useConsulta(consulta: string): boolean {
  const [si, setSi] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(consulta).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const m = window.matchMedia(consulta);
    const cambio = () => setSi(m.matches);
    cambio();
    m.addEventListener('change', cambio);
    return () => m.removeEventListener('change', cambio);
  }, [consulta]);
  return si;
}

/** compacta: celular parado o de lado. angosta: celular parado. */
export function usePantallaCompacta(): { compacta: boolean; angosta: boolean } {
  return { compacta: useConsulta(CONSULTA_COMPACTA), angosta: useConsulta(CONSULTA_ANGOSTA) };
}
