// Cada día, a quien lidera un proyecto le llega un aviso al celular si mañana hay sesiones de su calendario sin moderador («Mis pagos»,
// moderaciones desde el calendario; docs/mis-pagos.md). Cada 10 minutos revisa si ya son las 10 de la mañana en México y, si ese día todavía
// no ha corrido, manda los avisos. Si el servidor se reinicia y vuelve a mandar, el celular muestra uno solo (la etiqueta es por día).
//
// Solo corre en Render (RENDER=true), igual que los recordatorios del Prework: en una computadora el .env apunta a la base de producción.
// MODERADORES_AVISOS=off lo apaga en Render; =on lo prende fuera de Render (solo para probar contra otra base).
import { horaEnMexico } from './preworkAvisosProgramados';
import { avisarSinModerador } from '../src/serverUtils/cuentas/calendario';

const CADA_MS = 10 * 60 * 1000;
const DESDE = 10;
const HASTA = 20;

export function avisosDeModeradorPrendidos(env: Record<string, string | undefined> = process.env): boolean {
  const v = env.MODERADORES_AVISOS?.trim().toLowerCase();
  if (v === 'off') return false;
  if (v === 'on') return true;
  return env.RENDER === 'true';
}

export function programarAvisosDeModerador(): void {
  if (!avisosDeModeradorPrendidos()) {
    console.log('[cuentas] avisos de sesiones sin moderador apagados aquí (solo corren en Render).');
    return;
  }
  let listoEl: string | null = null;
  let corriendo = false;
  const vuelta = async () => {
    const { fecha, hora } = horaEnMexico();
    if (corriendo || listoEl === fecha || hora < DESDE || hora >= HASTA) return;
    corriendo = true;
    try {
      const n = await avisarSinModerador();
      if (n) console.log(`[cuentas] ${fecha}: ${n} ${n === 1 ? 'aviso' : 'avisos'} de sesiones sin moderador`);
      listoEl = fecha;
    } catch (e) {
      console.error('[cuentas] avisos de sesiones sin moderador:', (e as Error).message);
    } finally {
      corriendo = false;
    }
  };
  setTimeout(() => void vuelta(), 90_000).unref();
  setInterval(() => void vuelta(), CADA_MS).unref();
  console.log(`[cuentas] avisos de sesiones sin moderador: cada día desde las ${DESDE}:00, hora de México.`);
}
