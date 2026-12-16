// Las piezas que comparten las pantallas del portal del participante (docs/prework.md): el marco con la franja teal, el mensaje
// centrado y las clases de los botones, para que las tres páginas se vean iguales en el celular. También el idioma que se
// guarda en el celular (PREWORK_IDIOMA_KEY) y cómo se pone en el documento (<html lang> y el título).
import { useEffect, type ReactNode } from 'react';
import { idiomaOEspanol, type Idioma } from '@/lib/prework/idioma';
import { PREWORK_IDIOMA_KEY } from '@/lib/prework/portal';

/** El idioma guardado en este celular (español si no hay nada). */
export const leerIdiomaGuardado = (): Idioma => idiomaOEspanol(localStorage.getItem(PREWORK_IDIOMA_KEY));
export const guardarIdioma = (idioma: Idioma) => localStorage.setItem(PREWORK_IDIOMA_KEY, idioma);

/** Pone el idioma y el título en el documento mientras la pantalla está abierta, y deja el idioma de antes al salir. */
export function useDocumentoDelPortal(idioma: Idioma, titulo: string) {
  useEffect(() => {
    const antes = document.documentElement.lang;
    document.documentElement.lang = idioma;
    document.title = titulo;
    return () => { document.documentElement.lang = antes; };
  }, [idioma, titulo]);
}

export const LOGO_URL = 'https://qmqtjfhifzxvnhiyifyh.supabase.co/storage/v1/object/public/publico/logo%20sapience%20blanco%2015%20ene%2026.png';

export const BOTON_PRIMARIO = 'flex w-full items-center justify-center gap-2 rounded-xl bg-[#F4C025] px-5 py-3.5 text-[16px] font-bold text-[#0A303D] transition-colors hover:enabled:bg-[#E5B41C] disabled:opacity-50';
export const BOTON_SECUNDARIO = 'flex w-full items-center justify-center gap-2 rounded-xl border-[1.5px] border-[#0F3D4D] bg-white px-5 py-3.5 text-[16px] font-semibold text-[#0F3D4D] transition-colors hover:enabled:bg-[#F2F7F8] disabled:opacity-50';
export const BOTON_SUAVE = 'flex w-full items-center justify-center gap-2 rounded-xl border-[1.5px] border-dashed border-[#B7C7CC] bg-white px-4 py-4 text-[15px] font-medium text-[#0F3D4D] transition-colors hover:enabled:border-[#0F3D4D] disabled:opacity-50';
export const CAMPO = 'w-full rounded-xl border-[1.5px] border-[#D5DFE3] bg-white px-4 py-3.5 text-[16px] text-[#0F3D4D] outline-none placeholder:text-[#9AA8B0] focus:border-[#0F3D4D]';
export const ENLACE = 'text-[14px] font-medium text-[#0F3D4D] underline underline-offset-2';

/** La franja teal de arriba con el logo y, abajo, el contenido sobre el fondo claro. */
export function Marco({ arriba, accion, children }: { arriba?: ReactNode; accion?: ReactNode; children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-[#F2F7F8] text-[#0F3D4D]">
      <div className="bg-[#0F3D4D] px-5 pb-5 pt-6 text-white">
        <div className="mx-auto flex w-full max-w-md items-center justify-between">
          <img src={LOGO_URL} alt="Sapience" className="h-6 w-auto" />
          {accion}
        </div>
        {arriba && <div className="mx-auto w-full max-w-md">{arriba}</div>}
      </div>
      <div className="mx-auto w-full max-w-md px-5 pb-12 pt-5">{children}</div>
    </div>
  );
}

/** Un aviso centrado a media pantalla (cargando, no disponible, gracias). `compacto` cuando arriba ya hay algo (los mensajes del equipo). */
export function Mensaje({ titulo, children, accion, compacto }: { titulo?: string; children?: ReactNode; accion?: ReactNode; compacto?: boolean }) {
  return (
    <div className={`flex flex-col items-center gap-3 px-2 text-center ${compacto ? 'py-5' : 'py-14'}`}>
      {titulo && <p className="text-[20px] font-bold text-[#0F3D4D]">{titulo}</p>}
      {children && <div className="text-[15px] leading-relaxed text-[#5B687B]">{children}</div>}
      {accion && <div className="mt-3 w-full">{accion}</div>}
    </div>
  );
}

/** El texto de error de un paso o de un formulario. */
export function TextoError({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return <p role="alert" className="mt-2 text-[14px] font-medium text-[#D32222]">{children}</p>;
}

/** Pastilla chica de estado. */
export function Pastilla({ tono, children }: { tono: 'nueva' | 'diario' | 'lista' | 'proxima' | 'info'; children: ReactNode }) {
  const clase = {
    nueva: 'bg-[#F4C025] text-[#0A303D]',
    diario: 'bg-[#1795D3] text-white',
    lista: 'bg-[#257E55] text-white',
    proxima: 'bg-[#E4EAEE] text-[#5B687B]',
    info: 'bg-[#0F3D4D] text-white',
  }[tono];
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${clase}`}>{children}</span>;
}
