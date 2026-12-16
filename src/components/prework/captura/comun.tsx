// Lo que comparten los siete componentes de captura (uno por tipo de paso del catálogo, src/lib/prework/tipos.ts): el rótulo
// de la pregunta y la forma de los props. Cada componente guarda su propia respuesta (RespuestaPaso) con onChange.
import type { ReactNode } from 'react';
import type { Idioma } from '@/lib/prework/idioma';
import { textos } from '@/lib/prework/textos';
import type { Paso, PasoDe, RespuestaPaso, TipoPaso } from '@/lib/prework/tipos';
import { TextoError } from '../portal/comun';

export interface PropsCaptura<T extends TipoPaso> {
  paso: PasoDe<T>;
  valor: RespuestaPaso | undefined;
  onChange: (v: RespuestaPaso | undefined) => void;
  error?: string;
  /** La sesión del participante: con ella se suben los archivos a su carpeta. */
  token: string;
  /** El idioma del estudio: todo lo que se lee sale de textos(idioma). */
  idioma: Idioma;
}

/**
 * Lo que se le dice cuando no se pudo subir un archivo: lo que dijo el servidor si lo dijo (server/upload.ts solo habla español:
 * «El archivo pesa más de 50 MB…»), y si no dijo nada, fue un error de red, o el estudio corre en otro idioma, el texto general.
 */
export function mensajeDeSubida(e: unknown, general: string, idioma: Idioma): string {
  const m = (e as Error | null)?.message;
  if (!m || m.startsWith('Falló la subida') || idioma !== 'es') return general;
  return m;
}

/** La pregunta, su ayuda y si es obligatoria, arriba del control. */
export function Rotulo({ paso, idioma, children }: { paso: Paso; idioma: Idioma; children?: ReactNode }) {
  return (
    <div className="mb-3">
      <p className="text-[18px] font-bold leading-snug text-[#0F3D4D]">
        {paso.titulo}
        {!paso.obligatorio && <span className="ml-2 align-middle text-[12px] font-medium text-[#8B93A1]">{textos(idioma).opcional}</span>}
      </p>
      {paso.ayuda && <p className="mt-1 text-[14px] text-[#5B687B]">{paso.ayuda}</p>}
      {children}
    </div>
  );
}

/** El control completo: rótulo, lo que capture cada tipo y su error. */
export function Bloque({ paso, error, idioma, children }: { paso: Paso; error?: string; idioma: Idioma; children: ReactNode }) {
  return (
    <div>
      <Rotulo paso={paso} idioma={idioma} />
      {children}
      <TextoError>{error}</TextoError>
    </div>
  );
}
