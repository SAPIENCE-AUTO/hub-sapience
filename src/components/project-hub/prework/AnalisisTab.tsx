import { useEffect, useRef, useState } from 'react';
import { Sparkles, Square } from 'lucide-react';
import { analizarPreworkEstudio, getPreworkRespuestas } from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import type { AnalisisEstudio } from '@/lib/prework/panel';
import { Progreso } from '../../propuestas/PasoUi';
import { useLlamadaLarga } from '../../propuestas/useLlamadaLarga';
import { AnalisisDelEstudio } from './AnalisisDelEstudio';

/**
 * La sección «Análisis»: el análisis del estudio con IA. Corre en streaming (tarda minutos) con el avance, «Detener» y el
 * error en claro, y muestra la tarjeta con el resultado. Todavía no se guarda: al salir de la pestaña se pierde.
 */
export function AnalisisTab({ estudioId }: { estudioId: string }) {
  const [conteo, setConteo] = useState<{ entregas: number; personas: number } | null>(null);
  const [analisis, setAnalisis] = useState<AnalisisEstudio | null>(null);
  const [error, setError] = useState<string | null>(null);
  const llamada = useLlamadaLarga();
  const actual = useRef<{ cancelar: () => void } | null>(null);

  // Solo para decir cuánto se va a leer; la IA lee las entregas por su cuenta en el servidor.
  useEffect(() => {
    let vivo = true;
    setConteo(null);
    getPreworkRespuestas({ estudioId })
      .then((res) => {
        if (!vivo) return;
        const rs: { participanteId: string }[] = res.respuestas ?? [];
        setConteo({ entregas: rs.length, personas: new Set(rs.map((r) => r.participanteId)).size });
      })
      .catch(() => { if (vivo) setConteo({ entregas: 0, personas: 0 }); });
    return () => { vivo = false; };
  }, [estudioId]);

  // Si se cambia de pestaña a media corrida, se detiene: el resultado no se guarda y nadie lo vería.
  useEffect(() => () => actual.current?.cancelar(), []);

  // Igual que «Armar con IA»: el endpoint va reportando pasos; si lo detienen no es error y no se avisa nada.
  const analizarEstudio = async () => {
    setError(null);
    try {
      const l = analizarPreworkEstudio({ estudioId });
      actual.current = l;
      const res = (await llamada.correr(l)) as AnalisisEstudio;
      if (!res || typeof res.resumenGeneral !== 'string') throw new Error('La IA no devolvió el análisis. Vuelve a intentarlo.');
      setAnalisis(res);
    } catch (e) {
      if ((e as { code?: string }).code !== 'DETENIDO') setError((e as Error).message || 'No se pudo analizar el estudio.');
    } finally {
      actual.current = null;
    }
  };

  const sinEntregas = conteo !== null && conteo.entregas === 0;
  const textoConteo = conteo === null
    ? 'Contando las entregas…'
    : sinEntregas
      ? 'Todavía no hay entregas que analizar.'
      : `${conteo.entregas} ${conteo.entregas === 1 ? 'entrega' : 'entregas'} de ${conteo.personas} ${conteo.personas === 1 ? 'persona' : 'personas'}`;

  return (
    <div className="space-y-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">Análisis con IA</h3>
          <p className="text-xs text-muted-foreground">
            Lee todas las entregas, mira las fotos y resume por misión y por persona. Tarda unos minutos y todavía no se guarda: si cierras la pestaña, se pierde.
          </p>
          <p className="mt-1 text-xs text-muted-foreground">{textoConteo}</p>
        </div>
        {llamada.corriendo ? (
          <Button size="sm" variant="outline" onClick={() => actual.current?.cancelar()}>
            <Square className="mr-1.5 h-3.5 w-3.5" />Detener
          </Button>
        ) : (
          <Button size="sm" variant="outline" onClick={analizarEstudio} disabled={conteo === null || sinEntregas} title={sinEntregas ? 'No hay entregas que analizar' : undefined}>
            <Sparkles className="mr-1.5 h-4 w-4 text-[#F4C025]" />{analisis ? 'Volver a analizar' : 'Analizar el estudio con IA'}
          </Button>
        )}
      </div>

      {llamada.corriendo && <Progreso pasos={llamada.pasos} segundos={llamada.segundos} />}
      {error && !llamada.corriendo && (
        <p className="rounded-md border border-[#C0392B]/30 bg-[#C0392B]/5 px-3 py-2 text-sm text-[#C0392B]">{error}</p>
      )}
      {analisis && <AnalisisDelEstudio analisis={analisis} />}
    </div>
  );
}
