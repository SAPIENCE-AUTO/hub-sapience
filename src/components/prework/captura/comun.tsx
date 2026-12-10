// Lo que comparten los siete componentes de captura (uno por tipo de paso del catálogo, src/lib/prework/tipos.ts): el rótulo
// de la pregunta y la forma de los props. Cada componente guarda su propia respuesta (RespuestaPaso) con onChange.
import type { ReactNode } from 'react';
import type { Paso, PasoDe, RespuestaPaso, TipoPaso } from '@/lib/prework/tipos';
import { TextoError } from '../portal/comun';

export interface PropsCaptura<T extends TipoPaso> {
  paso: PasoDe<T>;
  valor: RespuestaPaso | undefined;
  onChange: (v: RespuestaPaso | undefined) => void;
  error?: string;
  /** La sesión del participante: con ella se suben los archivos a su carpeta. */
  token: string;
}

/** La pregunta, su ayuda y si es obligatoria, arriba del control. */
export function Rotulo({ paso, children }: { paso: Paso; children?: ReactNode }) {
  return (
    <div className="mb-3">
      <p className="text-[18px] font-bold leading-snug text-[#0F3D4D]">
        {paso.titulo}
        {!paso.obligatorio && <span className="ml-2 align-middle text-[12px] font-medium text-[#8B93A1]">Opcional</span>}
      </p>
      {paso.ayuda && <p className="mt-1 text-[14px] text-[#5B687B]">{paso.ayuda}</p>}
      {children}
    </div>
  );
}

/** El control completo: rótulo, lo que capture cada tipo y su error. */
export function Bloque({ paso, error, children }: { paso: Paso; error?: string; children: ReactNode }) {
  return (
    <div>
      <Rotulo paso={paso} />
      {children}
      <TextoError>{error}</TextoError>
    </div>
  );
}
