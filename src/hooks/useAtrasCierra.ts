import { useEffect, useRef } from 'react';

// «Atrás» cierra la ventana abierta en vez de salir de la pantalla (dic 2026). Sergio: «abro una odc y luego le doy
// "atras" en mi movil esperando que se cierre y en realidad me lleva al dashboard».
//
// Al abrirse una ventana se agrega un paso al historial del navegador (con la misma dirección); el botón de atrás del
// celular (o del navegador) quita ese paso y la ventana se cierra. Si la ventana se cierra con su X o su botón, se quita
// ese paso, para que el siguiente «atrás» sí salga de la pantalla como siempre.
//
// Se usa UNA vez por pantalla, con «hay algo abierto» y «cerrar todo»: pasar de una ventana a otra (de la ODC a su
// formulario) no toca el historial. Si al cerrar ya se cambió de pantalla (un liga del menú), no se toca nada.

/** Mientras el navegador regresa un paso (es asíncrono), la siguiente ventana espera para poner el suyo. */
let atrasEnCurso: Promise<void> | null = null;

function quitarPaso(): void {
  atrasEnCurso = new Promise((listo) => {
    const fin = () => {
      window.removeEventListener('popstate', fin);
      clearTimeout(reloj);
      atrasEnCurso = null;
      listo();
    };
    const reloj = setTimeout(fin, 600);
    window.addEventListener('popstate', fin);
  });
  window.history.back();
}

export function useAtrasCierra(abierto: boolean, cerrar: () => void): void {
  const cerrarRef = useRef(cerrar);
  cerrarRef.current = cerrar;

  useEffect(() => {
    if (!abierto) return;
    const ruta = window.location.pathname;
    let pasoPuesto = false;
    let vigente = true;
    const alIrAtras = () => {
      if (!pasoPuesto) return;
      pasoPuesto = false;
      cerrarRef.current();
    };
    const ponerPaso = () => {
      if (!vigente) return;
      window.history.pushState({ ...(window.history.state ?? {}), hubVentana: true }, '');
      pasoPuesto = true;
      window.addEventListener('popstate', alIrAtras);
    };
    if (atrasEnCurso) void atrasEnCurso.then(ponerPaso);
    else ponerPaso();

    return () => {
      vigente = false;
      window.removeEventListener('popstate', alIrAtras);
      // Se cerró con su X (seguimos en la misma pantalla): quitar el paso que se puso al abrir.
      if (pasoPuesto && window.location.pathname === ruta) quitarPaso();
    };
  }, [abierto]);
}
