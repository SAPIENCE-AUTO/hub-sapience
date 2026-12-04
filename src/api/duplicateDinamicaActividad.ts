import { z } from 'zod';
import { createEndpoint, pool, ZiteError } from '../../server/compat';
import { tituloDeActividadCopiada } from '../lib/dinamicas/copiar';
import { LIMITES } from '../lib/dinamicas/tipos';
import { actividadPorId } from '../serverUtils/dinamicas/datos';

/**
 * Copia una actividad SIN respuestas: la copia queda «sin abrir», con la misma configuración (mismas opciones, muestras y atributos, con los mismos ids). En la misma dinámica va
 * justo después de la original y se llama «X (copia)»; en otra dinámica va al final y conserva el título, salvo que ahí ya haya una con ese título.
 */
export default createEndpoint({
  authenticated: true,
  description: 'Duplica una actividad (sin respuestas) en la misma dinámica o en otra',
  inputSchema: z.object({ id: z.string().uuid(), sesionId: z.string().uuid().optional() }),
  outputSchema: z.object({ id: z.string(), sesionId: z.string(), orden: z.number(), titulo: z.string() }),
  execute: async ({ input }) => {
    const origen = await actividadPorId(input.id);
    if (!origen) throw new ZiteError({ code: 'NOT_FOUND', message: 'La actividad no existe.' });
    const destino = input.sesionId ?? origen.sesion_id;
    const mismaDinamica = destino === origen.sesion_id;
    if (!mismaDinamica) {
      const existe = (await pool.query(`select 1 from dinamicas_sesiones where id = $1`, [destino])).rows[0];
      if (!existe) throw new ZiteError({ code: 'NOT_FOUND', message: 'La dinámica donde se quiere copiar no existe.' });
    }
    const existentes = (await pool.query(`select titulo from dinamicas_actividades where sesion_id = $1`, [destino])).rows.map((r) => r.titulo as string);
    const titulo = tituloDeActividadCopiada(origen.titulo, existentes, !mismaDinamica, LIMITES.titulo);

    // Un solo enunciado: en la misma dinámica se recorren las que venían después y se mete la copia, todo junto (o nada). La copia no lleva estado ni respuestas.
    const r = mismaDinamica
      ? await pool.query(
          `with origen as (select sesion_id, orden, tipo, config from dinamicas_actividades where id = $1),
                desplazadas as (
                  update dinamicas_actividades set orden = orden + 1
                   where sesion_id = (select sesion_id from origen) and orden > (select orden from origen) returning id
                )
           insert into dinamicas_actividades (sesion_id, orden, tipo, titulo, config)
           select sesion_id, orden + 1, tipo, $2::text, config from origen
           returning id, sesion_id, orden, titulo`,
          [input.id, titulo],
        )
      : await pool.query(
          `insert into dinamicas_actividades (sesion_id, orden, tipo, titulo, config)
           select $2::uuid, (select coalesce(max(orden), 0) + 1 from dinamicas_actividades where sesion_id = $2::uuid), tipo, $3::text, config
             from dinamicas_actividades where id = $1
           returning id, sesion_id, orden, titulo`,
          [input.id, destino, titulo],
        );
    const copia = r.rows[0];
    if (!copia) throw new ZiteError({ code: 'NOT_FOUND', message: 'La actividad ya no existe.' });
    return { id: copia.id as string, sesionId: copia.sesion_id as string, orden: Number(copia.orden), titulo: copia.titulo as string };
  },
});
