import { z } from 'zod';
import { createEndpoint, ZiteError } from '../../server/compat';
import { IdiomaZ, idiomaOEspanol } from '../lib/prework/idioma';
import { textos } from '../lib/prework/textos';
import { MENSAJES, entrarConCodigo } from '../serverUtils/prework/codigo';

// Público: el correo y el código que llegó por correo. Si coinciden, entrega la sesión (token firmado, 30 días en ese celular).
// Un código mal tecleado no revela si el correo está invitado: contesta igual que uno vencido o inexistente. Lo que se le dice
// va en el `idioma` que mande la pantalla (español si no manda).
export default createEndpoint({
  authenticated: false,
  description: 'Entra al portal de participantes de Prework con el correo y el código de 6 dígitos',
  inputSchema: z.object({ email: z.string().trim().email().max(200), codigo: z.string().trim().min(6).max(7), idioma: IdiomaZ.optional() }),
  outputSchema: z.object({
    token: z.string(),
    participante: z.object({ id: z.string(), nombre: z.string(), email: z.string() }),
  }),
  execute: async ({ input }) => {
    const r = await entrarConCodigo(input.email, input.codigo);
    if (!r.ok) {
      const idioma = idiomaOEspanol(input.idioma);
      // ZiteError, no Error plano: server/index.ts convierte cualquier Error no-ZiteError en «Error interno».
      const quedan = r.motivo === 'invalido' && r.intentosRestantes !== undefined ? ` ${textos(idioma).teQuedanIntentos(r.intentosRestantes)}` : '';
      throw new ZiteError({ code: 'UNAUTHORIZED', message: MENSAJES[idioma][r.motivo] + quedan });
    }
    return { token: r.token, participante: r.participante };
  },
});
