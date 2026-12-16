import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { IdiomaZ } from '../lib/prework/idioma';
import { MENSAJES, pedirCodigo } from '../serverUtils/prework/codigo';

// Público (la persona todavía no tiene sesión): escribe su correo en la liga general y le llega un código de 6 dígitos.
// Solo recibe código quien está invitado a un estudio activo; a quien no, se le dice en claro (ver docs/prework.md).
// El correo sale en el idioma del estudio; lo que se contesta a la pantalla va en el `idioma` que mande (si no manda, en el
// del estudio; «este correo no está en ningún estudio», que no tiene estudio, en el de la pantalla o español).
export default createEndpoint({
  authenticated: false,
  description: 'Manda por correo el código de 6 dígitos para entrar al portal de participantes de Prework',
  inputSchema: z.object({ email: z.string().trim().email().max(200), idioma: IdiomaZ.optional() }),
  outputSchema: z.object({
    enviado: z.boolean(),
    /** Si no se mandó: por qué, en palabras para la pantalla. */
    mensaje: z.string().optional(),
    motivo: z.enum(['no_invitado', 'espera', 'falla_envio']).optional(),
    esperaSegundos: z.number().optional(),
  }),
  execute: async ({ input }) => {
    const r = await pedirCodigo(input.email);
    if (r.enviado) return { enviado: true };
    const idioma = input.idioma ?? (r.motivo === 'no_invitado' ? 'es' : r.idioma);
    return { enviado: false, motivo: r.motivo, mensaje: MENSAJES[idioma][r.motivo], ...(r.motivo === 'espera' ? { esperaSegundos: r.esperaSegundos } : {}) };
  },
});
