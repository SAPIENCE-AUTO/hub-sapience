// Franja arriba del calendario de un proyecto (dic 2026): cuántas sesiones no tienen moderador, de las que ya pasaron (último mes) y de los
// próximos 7 días. De ese dato salen las moderaciones de «Mis pagos» (docs/mis-pagos.md), así que solo la ve quien ya puede abrir «Mis pagos».
// Las Canceladas, Caídas o Reprogramadas no cuentan.
import { useMemo } from 'react';
import { useAuth } from 'zite-auth-sdk';
import { UserPlus } from 'lucide-react';
import { INICIO_CUENTAS, puedeEntrarACuentas } from '@/lib/cuentas/reglas';
import { TEXTO_PLAZO, diaEnMexico, reglaDelDia, sinPago } from '@/lib/cuentas/calendario';

const DIA = 24 * 3600_000;

export function AvisoSinModerador({ eventos, conColumna, moderadorDe, estadoDe }: {
  eventos: { id: string; eventDate?: string | null }[];
  conColumna: boolean;
  moderadorDe: (id: string) => string | undefined;
  estadoDe: (id: string) => string | undefined;
}) {
  const { user } = useAuth();
  const puede = puedeEntrarACuentas((user as { email?: string } | null)?.email);
  const { pasadas, proximas } = useMemo(() => {
    const r = { pasadas: 0, proximas: 0 };
    if (!puede || !conColumna) return r;
    const ahora = Date.now();
    const desde = Math.max(new Date(`${INICIO_CUENTAS}T00:00:00-06:00`).getTime(), ahora - 30 * DIA);
    for (const ev of eventos) {
      if (!ev.eventDate || ev.id.startsWith('temp-')) continue;
      const t = new Date(ev.eventDate).getTime();
      if (Number.isNaN(t) || t < desde || t > ahora + 7 * DIA) continue;
      if (moderadorDe(ev.id)?.trim() || sinPago(estadoDe(ev.id))) continue;
      if (t <= ahora) r.pasadas++; else r.proximas++;
    }
    return r;
  }, [eventos, conColumna, moderadorDe, estadoDe, puede]);
  const total = pasadas + proximas;
  if (total === 0) return null;
  const hoy = diaEnMexico(new Date(Date.now()));
  const partes = [proximas ? `${proximas} de los próximos 7 días` : '', pasadas ? `${pasadas} que ya ${pasadas === 1 ? 'pasó' : 'pasaron'}` : ''].filter(Boolean);
  return (
    <div className="mx-4 my-2 flex items-start gap-2.5 rounded-xl border border-[#DC7A09]/40 bg-[#DC7A09]/[0.07] px-3 py-2">
      <UserPlus className="w-4 h-4 mt-0.5 shrink-0 text-[#DC7A09]" />
      <p className="text-xs leading-snug">
        <b className="text-[#DC7A09]">{total} {total === 1 ? 'sesión' : 'sesiones'} sin moderador</b> ({partes.join(' y ')}). Ponlo en la columna
        «Moderador» {TEXTO_PLAZO[reglaDelDia(hoy < INICIO_CUENTAS ? INICIO_CUENTAS : hoy)]}; si se pone después, el pago espera visto bueno.
      </p>
    </div>
  );
}
