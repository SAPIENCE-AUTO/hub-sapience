import { textoDePalabras } from '@/lib/prework/portal';
import { textos } from '@/lib/prework/textos';
import { CAMPO } from '../portal/comun';
import { Bloque, type PropsCaptura } from './comun';

/** Paso de texto: corto (un par de líneas) o largo, con contador de palabras si hay mínimo. */
export function Texto({ paso, valor, onChange, error, idioma }: PropsCaptura<'texto'>) {
  const t = textos(idioma);
  const texto = valor && 'texto' in valor && !('fotos' in valor) ? valor.texto : '';
  const minimo = paso.config.minPalabras;
  return (
    <Bloque paso={paso} error={error} idioma={idioma}>
      <textarea
        value={texto}
        onChange={(e) => onChange(e.target.value ? { texto: e.target.value } : undefined)}
        placeholder={paso.config.largo === 'corto' ? t.escribeAqui : t.cuentanosConTusPalabras}
        rows={paso.config.largo === 'corto' ? 2 : 6}
        className={CAMPO}
      />
      {minimo > 0 && <p className="mt-1 text-[12px] text-[#8B93A1]">{textoDePalabras(texto, minimo, idioma)}</p>}
    </Bloque>
  );
}
