// Cada mañana, el servidor del Hub manda los recordatorios del Prework (docs/prework.md, «Recordatorios automáticos»; la regla
// en src/lib/prework/avisos.ts y el envío en src/serverUtils/prework/avisos.ts). Cada 10 minutos revisa si ya son las 9 de la
// mañana en México y, si ese día todavía no ha corrido, manda los avisos. Que a nadie le lleguen dos el mismo día lo garantiza la
// base (una fila por estudio, persona y día), así que no importa si el servidor se reinicia a media mañana o si hay dos
// corriendo: el segundo no encuentra nada que mandar. Si Outlook no acepta algún correo, la siguiente vuelta lo vuelve a
// intentar; de las 8 de la noche en adelante ya no sale nada ese día.
//
// Solo corre en Render (RENDER=true): en una computadora el .env apunta a la base de producción y de ahí no debe salir ningún
// correo a participantes. PREWORK_AVISOS_AUTOMATICOS=off lo apaga en Render; =on lo prende fuera de Render (solo para probar
// contra otra base).
import { HORA_DE_ENVIO, HORA_LIMITE } from '../src/lib/prework/avisos';
import { enviarAvisosDelDia, faltaTablaDeAvisos } from '../src/serverUtils/prework/avisos';

const CADA_MS = 10 * 60 * 1000;

/** La fecha (YYYY-MM-DD) y la hora (0–23) en México. */
export function horaEnMexico(ahora = new Date()): { fecha: string; hora: number } {
  const fecha = ahora.toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
  const hora = Number(ahora.toLocaleString('en-US', { timeZone: 'America/Mexico_City', hour: 'numeric', hour12: false }));
  return { fecha, hora: hora === 24 ? 0 : hora };
}

/** Si a esa hora de México ya (y todavía) toca mandar. */
export const tocaMandar = (hora: number) => hora >= HORA_DE_ENVIO && hora < HORA_LIMITE;

/** Prendido en Render; PREWORK_AVISOS_AUTOMATICOS=off o =on lo fuerzan. */
export function avisosAutomaticosPrendidos(env: Record<string, string | undefined> = process.env): boolean {
  const v = env.PREWORK_AVISOS_AUTOMATICOS?.trim().toLowerCase();
  if (v === 'off') return false;
  if (v === 'on') return true;
  return env.RENDER === 'true';
}

/** Una vuelta: manda los avisos del día si toca. Devuelve el día que quedó listo (o null si hay que volver a intentar). */
export async function vueltaDeAvisos(ahora = new Date(), listoEl: string | null = null): Promise<string | null> {
  const { fecha, hora } = horaEnMexico(ahora);
  if (listoEl === fecha || !tocaMandar(hora)) return listoEl;
  try {
    const r = await enviarAvisosDelDia({ hoy: fecha });
    if (r.enviados || r.fallidos) {
      console.log(`[prework] recordatorios del ${fecha}: ${r.enviados} enviados${r.fallidos ? `, ${r.fallidos} no salieron (se vuelven a intentar)` : ''}`);
    }
    return r.fallidos ? listoEl : fecha;
  } catch (e) {
    if (faltaTablaDeAvisos(e) || (e as Error).message.startsWith('Falta la tabla prework_avisos')) {
      // Sin la tabla no hay cómo llevar la cuenta: no se manda nada y se avisa una vez al día.
      console.error('[prework] recordatorios apagados: falta la tabla prework_avisos (corre server/scripts/add-prework-v7.ts).');
      return fecha;
    }
    console.error('[prework] recordatorios:', (e as Error).message);
    return listoEl;
  }
}

export function programarAvisosDePrework(): void {
  if (!avisosAutomaticosPrendidos()) {
    console.log('[prework] recordatorios automáticos apagados aquí (solo corren en Render).');
    return;
  }
  let listoEl: string | null = null;
  let corriendo = false;
  const vuelta = async () => {
    if (corriendo) return;
    corriendo = true;
    try { listoEl = await vueltaDeAvisos(new Date(), listoEl); } finally { corriendo = false; }
  };
  setTimeout(() => void vuelta(), 60_000).unref();
  setInterval(() => void vuelta(), CADA_MS).unref();
  console.log(`[prework] recordatorios automáticos: cada mañana desde las ${HORA_DE_ENVIO}:00, hora de México.`);
}
