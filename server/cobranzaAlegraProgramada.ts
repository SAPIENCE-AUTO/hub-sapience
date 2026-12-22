// Cada mañana, el servidor del Hub lee el Alegra de AGC y pone al día Cobranza: facturas nuevas en su deal, cobros con su fecha, anuladas y lo que hay que
// revisar (src/serverUtils/cobranza/alegra/sincronizar.ts; docs/cobranza.md, «Alegra»). Cada 10 minutos revisa si ya son las 7 de la mañana en México y, si
// ese día todavía no ha corrido bien, lee Alegra. Si el servidor se reinicia, la base dice si ya se leyó ese día; si Alegra falla, se reintenta en la
// siguiente vuelta, hasta 3 veces al día. En Alegra solo se lee.
//
// Solo corre en Render (RENDER=true): en una computadora el .env apunta a la base de producción. COBRANZA_ALEGRA_AUTOMATICA=off la apaga en Render; =on la
// prende fuera de Render (solo para probar contra otra base). Sin las llaves ALEGRA_EMAIL y ALEGRA_TOKEN no hace nada y lo dice una vez al día en el registro.
import { pool } from './compat';
import { hayLlavesDeAlegra } from '../src/serverUtils/cobranza/alegra/cliente';
import { faltaTablaDeAlegra, hoyEnMexico, sincronizarConAlegra } from '../src/serverUtils/cobranza/alegra/sincronizar';

const CADA_MS = 10 * 60 * 1000;
export const HORA_ALEGRA = 7;
export const HORA_LIMITE_ALEGRA = 21;
const INTENTOS_AL_DIA = 3;

/** La hora (0–23) en México. */
export function horaDeMexico(ahora = new Date()): number {
  const h = Number(ahora.toLocaleString('en-US', { timeZone: 'America/Mexico_City', hour: 'numeric', hour12: false }));
  return h === 24 ? 0 : h;
}

/** Prendida en Render; COBRANZA_ALEGRA_AUTOMATICA=off o =on la fuerzan. */
export function lecturaAutomaticaPrendida(env: Record<string, string | undefined> = process.env): boolean {
  const v = env.COBRANZA_ALEGRA_AUTOMATICA?.trim().toLowerCase();
  if (v === 'off') return false;
  if (v === 'on') return true;
  return env.RENDER === 'true';
}

/** Si hoy (en México) ya hubo una lectura automática que salió bien. */
async function yaSeLeyoHoy(fecha: string): Promise<boolean> {
  const { rows } = await pool.query(
    `select 1 from cobranza_alegra_corridas
     where origen = 'automatica' and fin is not null and error is null and (inicio at time zone 'America/Mexico_City')::date = $1::date limit 1`,
    [fecha],
  );
  return rows.length > 0;
}

export interface EstadoDelDia { fecha: string | null; intentos: number; listo: boolean }

/** Una vuelta: lee Alegra si toca. Devuelve cómo quedó el día. */
export async function vueltaDeAlegra(ahora = new Date(), dia: EstadoDelDia = { fecha: null, intentos: 0, listo: false }): Promise<EstadoDelDia> {
  const fecha = hoyEnMexico(ahora);
  const hoy: EstadoDelDia = dia.fecha === fecha ? dia : { fecha, intentos: 0, listo: false };
  const hora = horaDeMexico(ahora);
  if (hoy.listo || hora < HORA_ALEGRA || hora >= HORA_LIMITE_ALEGRA) return hoy;
  if (!hayLlavesDeAlegra()) {
    console.log('[cobranza] la lectura de Alegra de cada mañana no corre: faltan ALEGRA_EMAIL y ALEGRA_TOKEN en las variables del servidor.');
    return { ...hoy, listo: true };
  }
  try {
    if (await yaSeLeyoHoy(fecha)) return { ...hoy, listo: true };
    const r = await sincronizarConAlegra({ origen: 'automatica' });
    if (r.ocupado) return hoy;
    console.log(`[cobranza] Alegra, lectura del ${fecha}: ${r.texto}.`);
    return { ...hoy, listo: true };
  } catch (e) {
    const m = (e as Error).message ?? '';
    if (faltaTablaDeAlegra(e) || m.startsWith('Falta preparar la base')) {
      console.error('[cobranza] la lectura de Alegra no corre: falta preparar la base (server/scripts/add-cobranza-alegra.ts).');
      return { ...hoy, listo: true };
    }
    const intentos = hoy.intentos + 1;
    console.error(`[cobranza] Alegra, lectura del ${fecha} (intento ${intentos} de ${INTENTOS_AL_DIA}):`, m);
    return { ...hoy, intentos, listo: intentos >= INTENTOS_AL_DIA };
  }
}

export function programarLecturaDeAlegra(): void {
  if (!lecturaAutomaticaPrendida()) {
    console.log('[cobranza] lectura de Alegra de cada mañana apagada aquí (solo corre en Render).');
    return;
  }
  let dia: EstadoDelDia = { fecha: null, intentos: 0, listo: false };
  let corriendo = false;
  const vuelta = async () => {
    if (corriendo) return;
    corriendo = true;
    try { dia = await vueltaDeAlegra(new Date(), dia); } finally { corriendo = false; }
  };
  setTimeout(() => void vuelta(), 90_000).unref();
  setInterval(() => void vuelta(), CADA_MS).unref();
  console.log(`[cobranza] lectura de Alegra: cada mañana desde las ${HORA_ALEGRA}:00, hora de México.`);
}
