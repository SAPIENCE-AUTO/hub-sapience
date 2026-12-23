import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { proyectosDelInicio } from '../serverUtils/inicio/proyectos';

// Las tarjetas del home del Hub (docs/inicio.md): los proyectos en curso de quien entra, el último que abrió primero.
// Solo los suyos: donde está en el equipo o que abrió en los últimos 30 días (también para Owner y Socios).
export default createEndpoint({
  authenticated: true,
  description: 'Proyectos en curso de la persona para el home, el último que abrió primero',
  inputSchema: z.object({}),
  outputSchema: z.object({
    proyectos: z.array(z.object({
      id: z.string(),
      projectCode: z.string(),
      fullName: z.string().optional(),
      client: z.string().optional(),
      miPapel: z.enum(['Líder', 'Analista', 'Moderador', 'Asistente']).optional(),
      ultimaVisita: z.string().optional(),
      proximaSesion: z.string().optional(),
      proximaSesionNombre: z.string().optional(),
    })),
  }),
  execute: async ({ context }) => ({ proyectos: await proyectosDelInicio(context.user!.id) }),
});
