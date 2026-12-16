import { z } from 'zod';
import { createEndpoint, ZiteError } from '../../server/compat';
import { TOPE_FOTOS_EXPORTE, nombreDeArchivo, planDePowerPoint } from '../lib/prework/exportes';
import { fechaLargaMx } from '../lib/prework/panel';
import { cargarEstudioParaExportar, guardarExporte, pptxDePlan } from '../serverUtils/prework/exportes';

/**
 * El PowerPoint de un estudio (todas las entregas, o solo las que se pasan: lo filtrado en Material): la portada y, misión por
 * misión, las láminas de fotos (6 por lámina, con quién, día y su línea) y las de frases (lo transcrito, lo escrito y las escalas
 * con su porqué). Las fotos muy oscuras no van. Se guarda en el bucket privado y se devuelve una liga de descarga de 1 hora.
 */
export default createEndpoint({
  authenticated: true,
  streaming: true,
  description: 'Arma el PowerPoint con fotos y frases de un estudio de Prework y devuelve la liga para bajarlo',
  inputSchema: z.object({ estudioId: z.string(), respuestaIds: z.array(z.string().uuid()).max(2000).optional() }),
  outputSchema: z.object({
    url: z.string(), nombre: z.string(), laminas: z.number(), fotos: z.number(), frases: z.number(), oscurasOmitidas: z.number(), faltantes: z.number(), bytes: z.number(),
  }),
  execute: async ({ input, stream }) => {
    stream?.write({ paso: 'Leyendo las entregas…' });
    const e = await cargarEstudioParaExportar(input.estudioId, input.respuestaIds);
    const orden = [...e.misiones].sort((a, b) => a.dia - b.dia || a.orden - b.orden).map((m) => m.id);
    const plan = planDePowerPoint({ estudio: e.nombre, proyecto: e.proyecto, entregas: e.entregas, diaDe: e.diaDe, ordenMisiones: orden, fecha: fechaLargaMx(new Date().toISOString(), false) });
    if (plan.laminas.length <= 1) throw new ZiteError({ code: 'BAD_REQUEST', message: 'No hay fotos ni frases que poner en láminas con esos filtros.' });
    if (plan.fotos > TOPE_FOTOS_EXPORTE) throw new ZiteError({ code: 'BAD_REQUEST', message: `Son ${plan.fotos} fotos y el PowerPoint admite ${TOPE_FOTOS_EXPORTE}: filtra por misión, día o persona y baja por partes.` });
    stream?.write({ paso: `Preparando ${plan.fotos} foto${plan.fotos === 1 ? '' : 's'} y ${plan.laminas.length} láminas…` });
    const { pptx, fotos, faltantes } = await pptxDePlan(plan, (hechas) => { if (hechas % 10 === 0) stream?.write({ paso: `Preparando las fotos… ${hechas} de ${plan.fotos}` }); });
    stream?.write({ paso: 'Guardando el PowerPoint…' });
    const g = await guardarExporte(input.estudioId, nombreDeArchivo(e.nombre, 'powerpoint'), pptx, 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
    return { url: g.url, nombre: g.nombre, laminas: plan.laminas.length, fotos, frases: plan.frases, oscurasOmitidas: plan.oscurasOmitidas, faltantes, bytes: g.bytes };
  },
});
