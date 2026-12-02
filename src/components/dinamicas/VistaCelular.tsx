import { useEffect, useState } from 'react';
import { Smartphone } from 'lucide-react';
import { CampoCalificar, CampoElegir, CampoOrdenar } from './Campos';
import type { Config, ConfigCalificar, ConfigElegir, ConfigOrdenar, TipoActividad, ValorCalificar } from '@/lib/dinamicas/tipos';

/**
 * Cómo se ve la actividad en el celular de quien participa, mientras se arma: son los mismos campos que usa la gente, sobre el mismo fondo, y se pueden tocar para
 * probarlos (lo que se toque aquí no se guarda). Se dibuja con lo que ya está escrito, aunque todavía falte lo demás.
 */
export function VistaCelular({ tipo, titulo, config }: { tipo: TipoActividad; titulo: string; config: Config }) {
  const [lista, setLista] = useState<string[]>([]);
  const [calificacion, setCalificacion] = useState<ValorCalificar>({});
  // Al cambiar lo que se arma, lo que se había tocado en la prueba ya no corresponde: se limpia.
  const huella = `${tipo}:${JSON.stringify(config)}`;
  useEffect(() => { setLista([]); setCalificacion({}); }, [huella]);
  const poner = (muestra: string, atributo: string, n: number) => setCalificacion((previa) => ({ ...previa, [muestra]: { ...previa[muestra], [atributo]: n } }));

  // Calificar necesita las dos listas para dibujarse: mientras falte una, se dice cuál.
  const muestras = tipo === 'calificar' ? (config as ConfigCalificar).muestras.length : 0;
  const atributos = tipo === 'calificar' ? (config as ConfigCalificar).atributos.length : 0;
  const hayAlgo = tipo === 'calificar' ? muestras > 0 && atributos > 0 : (config as ConfigElegir).opciones.length > 0;
  const vacio = tipo !== 'calificar'
    ? 'Aquí aparecerán las opciones que agregues.'
    : muestras > 0 ? 'Agrega un atributo para ver cómo se califica cada muestra.'
    : atributos > 0 ? 'Agrega una muestra para ver cómo se califican los atributos.'
    : 'Aquí aparecerán las muestras y los atributos que agregues.';

  return (
    <div>
      <p className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.1em] text-muted-foreground"><Smartphone className="h-3.5 w-3.5" aria-hidden /> Así lo verán en su celular</p>
      <div className="flex max-h-[min(68vh,640px)] flex-col overflow-y-auto rounded-[28px] bg-[#0F3D4D] px-4 py-5 text-white">
        <h4 className="mb-4 text-[19px] font-bold leading-snug">{titulo.trim() || <span className="font-semibold text-white/45">Aquí va lo que les preguntas</span>}</h4>
        {hayAlgo ? (
          <>
            {tipo === 'elegir' && <CampoElegir config={config as ConfigElegir} valor={lista} onChange={setLista} />}
            {tipo === 'ordenar' && <CampoOrdenar config={config as ConfigOrdenar} valor={lista} onChange={setLista} />}
            {tipo === 'calificar' && <CampoCalificar config={config as ConfigCalificar} valor={calificacion} onPoner={poner} />}
            <div aria-hidden className="mt-5 rounded-[10px] bg-[#027495] px-5 py-3 text-center text-[15px] font-semibold opacity-60">Enviar respuesta</div>
          </>
        ) : (
          <p className="rounded-xl border border-dashed border-white/25 px-4 py-6 text-center text-[14px] text-[#8FB6C0]">{vacio}</p>
        )}
      </div>
      <p className="mt-2 text-[12px] text-muted-foreground">Prueba tocando: lo que toques aquí no se guarda.</p>
    </div>
  );
}
