// Lectura de la cuenta de Alegra de AGC, donde se timbran sus facturas. SOLO lee (GET): nunca crea, cambia ni cancela nada en Alegra.
// Las llaves van en las variables ALEGRA_EMAIL y ALEGRA_TOKEN (en Render); nunca se escriben en registros, mensajes ni respuestas.
// Alegra permite 150 consultas por minuto: entre una y otra se espera un poco y, si contesta 429, se espera lo que pide y se reintenta.

export type MotivoAlegra = 'sin_llaves' | 'llaves' | 'limite' | 'red' | 'respuesta';

export class AlegraError extends Error {
  constructor(message: string, public motivo: MotivoAlegra) {
    super(message);
    this.name = 'AlegraError';
  }
}

export interface ClienteAlegra {
  /** Todas las facturas de venta (sin sus pagos). */
  facturas(): Promise<Record<string, any>[]>;
  /** Una factura con sus pagos (`payments`). */
  factura(id: string): Promise<Record<string, any>>;
  /** La empresa de la cuenta (nombre y RFC). */
  empresa(): Promise<{ nombre: string; rfc: string | null }>;
}

const BASE = 'https://api.alegra.com/api/v1';
const POR_PAGINA = 30;
const MAX_PAGINAS = 400;
const ESPERA_ENTRE_CONSULTAS_MS = 450;
const LIMITE_POR_CONSULTA_MS = 20_000;

/** Cómo se espera entre consultas y reintentos (las pruebas lo cambian para no esperar de verdad). */
export const espera = { esperar: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)) };

/** Si están las dos llaves de Alegra. */
export function hayLlavesDeAlegra(env: Record<string, string | undefined> = process.env): boolean {
  return !!env.ALEGRA_EMAIL?.trim() && !!env.ALEGRA_TOKEN?.trim();
}

export const TEXTO_SIN_LLAVES = 'Falta conectar la facturación de AGC: las llaves ALEGRA_EMAIL y ALEGRA_TOKEN van en las variables del servidor en Render.';

export function crearClienteAlegra(op: {
  email?: string;
  token?: string;
  fetch?: typeof fetch;
  esperar?: (ms: number) => Promise<void>;
  base?: string;
} = {}): ClienteAlegra {
  const email = (op.email ?? process.env.ALEGRA_EMAIL ?? '').trim();
  const token = (op.token ?? process.env.ALEGRA_TOKEN ?? '').trim();
  if (!email || !token) throw new AlegraError(TEXTO_SIN_LLAVES, 'sin_llaves');
  const auth = 'Basic ' + Buffer.from(`${email}:${token}`).toString('base64');
  const hacerFetch = op.fetch ?? fetch;
  const esperar = op.esperar ?? ((ms: number) => espera.esperar(ms));
  const base = op.base ?? BASE;
  let ultima = 0;

  async function get(ruta: string): Promise<any> {
    for (let intento = 1; ; intento++) {
      // Un respiro entre consultas, para no topar con el límite de Alegra.
      const falta = ultima + ESPERA_ENTRE_CONSULTAS_MS - Date.now();
      if (falta > 0) await esperar(falta);
      ultima = Date.now();
      const control = new AbortController();
      const reloj = setTimeout(() => control.abort(), LIMITE_POR_CONSULTA_MS);
      let r: Response;
      try {
        r = await hacerFetch(base + ruta, { headers: { Authorization: auth, Accept: 'application/json' }, signal: control.signal });
      } catch {
        clearTimeout(reloj);
        if (intento < 3) { await esperar(2000 * intento); continue; }
        throw new AlegraError('El sistema de facturación de AGC no respondió. Vuelve a intentarlo en un rato.', 'red');
      }
      clearTimeout(reloj);
      if (r.status === 429) {
        if (intento >= 5) throw new AlegraError('El sistema de facturación de AGC pidió esperar (demasiadas consultas seguidas). Vuelve a intentarlo en un minuto.', 'limite');
        const seg = Number(r.headers.get('x-rate-limit-reset'));
        await esperar((Number.isFinite(seg) && seg > 0 ? Math.min(seg, 60) : 10) * 1000);
        continue;
      }
      if (r.status === 401 || r.status === 403) {
        throw new AlegraError('El sistema de facturación de AGC no aceptó las llaves: revisa ALEGRA_EMAIL y ALEGRA_TOKEN en Render.', 'llaves');
      }
      if (r.status >= 500) {
        if (intento < 3) { await esperar(2000 * intento); continue; }
        throw new AlegraError(`El sistema de facturación de AGC no está respondiendo bien (error ${r.status}). Vuelve a intentarlo en un rato.`, 'red');
      }
      if (!r.ok) throw new AlegraError(`El sistema de facturación de AGC contestó con un error (${r.status}).`, 'respuesta');
      try {
        return await r.json();
      } catch {
        throw new AlegraError('El sistema de facturación de AGC mandó una respuesta que no se pudo leer.', 'respuesta');
      }
    }
  }

  return {
    async facturas() {
      const todas: Record<string, any>[] = [];
      for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
        const r = await get(`/invoices?start=${pagina * POR_PAGINA}&limit=${POR_PAGINA}&metadata=true&order_field=id&order_direction=ASC`);
        const datos: Record<string, any>[] = Array.isArray(r) ? r : Array.isArray(r?.data) ? r.data : [];
        todas.push(...datos);
        const total = Number(r?.metadata?.total);
        if (datos.length < POR_PAGINA || (Number.isFinite(total) && todas.length >= total)) return todas;
      }
      throw new AlegraError('El sistema de facturación de AGC tiene más facturas de las que se pueden leer de una vez.', 'respuesta');
    },
    async factura(id: string) {
      return get(`/invoices/${encodeURIComponent(id)}`);
    },
    async empresa() {
      const r = await get('/company');
      const rfc = String(r?.identification ?? '').trim().toUpperCase() || null;
      return { nombre: String(r?.name ?? '').trim(), rfc };
    },
  };
}
