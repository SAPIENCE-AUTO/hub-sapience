import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { textoDeArchivo } from '../serverUtils/guias/archivo';

// Lee el brief que se sube en «Armar con IA» del Prework (Word .docx, .txt o .md) y devuelve el texto, para revisarlo en pantalla
// antes de pedirle el plan a la IA (generatePreworkPlan). Mismo lector que las guías de tópicos, sin su candado.
export default createEndpoint({
  authenticated: true,
  description: 'Lee el brief (Word, .txt o .md) para armar el plan de un Prework con IA y devuelve su texto',
  inputSchema: z.object({ nombre: z.string().trim().min(1).max(300), base64: z.string().min(1).max(14_500_000) }),
  outputSchema: z.object({ texto: z.string() }),
  execute: async ({ input }) => ({ texto: await textoDeArchivo(input.nombre, Buffer.from(input.base64, 'base64')) }),
});
