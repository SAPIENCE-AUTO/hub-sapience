// El idioma en que corre un estudio de Prework (16-dic-2026): a veces los participantes son de otros países. Lo que ve el
// participante (portal, correos, misiones de plantilla y lo que escribe la IA) sale en este idioma; el panel del equipo sigue
// en español. Se guarda en prework_estudios.idioma (server/scripts/add-prework-v6.ts).
import { z } from 'zod';

export const IDIOMAS = ['es', 'en', 'pt'] as const;
export const IdiomaZ = z.enum(IDIOMAS);
export type Idioma = z.infer<typeof IdiomaZ>;

/** Cómo se llama cada idioma en el panel del equipo (en español). */
export const NOMBRE_IDIOMA: Record<Idioma, string> = { es: 'Español', en: 'Inglés', pt: 'Portugués' };

/** Cómo se llama cada idioma para la IA (qué le pedimos que escriba). */
export const IDIOMA_PARA_IA: Record<Idioma, string> = {
  es: 'español mexicano coloquial',
  en: 'inglés natural y cálido (English), de tú',
  pt: 'portugués de Brasil (português brasileiro), con «você»',
};

export const esIdioma = (v: unknown): v is Idioma => typeof v === 'string' && (IDIOMAS as readonly string[]).includes(v);

/** El idioma que vale: lo que llegue si es uno de los tres; si no, español. */
export const idiomaOEspanol = (v: unknown): Idioma => (esIdioma(v) ? v : 'es');
