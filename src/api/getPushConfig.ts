import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { obtenerConfiguracionAvisos } from '../../server/avisos/push';

// La llave pública para que el aparato se suscriba a los avisos (docs/avisos.md). La primera vez el Hub crea sus llaves y
// las guarda; responde null solo si falta la tabla, y entonces la pantalla no ofrece activar avisos. La llave pública no
// es secreta (así funciona Web Push); la privada nunca sale del servidor.
export default createEndpoint({
  authenticated: true,
  description: 'Llave pública para activar los avisos del Hub en este aparato (null si los avisos no están configurados)',
  inputSchema: z.object({}),
  outputSchema: z.object({ llavePublica: z.string().nullable() }),
  execute: async () => ({ llavePublica: (await obtenerConfiguracionAvisos())?.publica ?? null }),
});
