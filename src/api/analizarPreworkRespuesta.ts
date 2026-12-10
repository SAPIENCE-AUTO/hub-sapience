import { z } from 'zod';
import OpenAI from 'openai';
import { createEndpoint, ZiteError, pool } from '../../server/compat';
import { filaAMision, type FilaMision } from '../serverUtils/prework/misiones';
import { textoDeRespuesta, tieneTextoParaAnalizar } from '../serverUtils/prework/texto';

const analisisSchema = z.object({
  resumen: z.string(),
  sentimiento: z.enum(['positivo', 'neutral', 'negativo']),
  tagsSugeridos: z.array(z.string()),
});

/**
 * Análisis IA de una sola entrega (resumen + sentimiento + tags sugeridos) a partir de su texto completo: cada paso con su
 * respuesta y la transcripción de las notas de voz. Las fotos no se leen todavía (ver docs/prework.md, lo que sigue).
 */
export default createEndpoint({
  authenticated: true,
  description: 'Genera resumen/sentimiento/tags sugeridos de una entrega de Prework con IA',
  inputSchema: z.object({ respuestaId: z.string() }),
  outputSchema: analisisSchema,
  execute: async ({ input }) => {
    const { rows } = await pool.query<{ contenido: unknown; archivos: unknown; mision: FilaMision }>(
      `select r.contenido, r.archivos, row_to_json(m) as mision
       from prework_respuestas r join prework_misiones m on m.id = r.mision_id
       where r.id = $1`,
      [input.respuestaId],
    );
    const respuesta = rows[0];
    if (!respuesta) throw new ZiteError({ code: 'NOT_FOUND', message: 'Respuesta no encontrada' });
    const mision = filaAMision(respuesta.mision);
    const fila = { contenido: respuesta.contenido, archivos: respuesta.archivos, pasos: mision.pasos };
    if (!tieneTextoParaAnalizar(fila)) {
      throw new ZiteError({ code: 'BAD_REQUEST', message: 'No hay texto para analizar: transcribe primero la nota de voz o el video, o es una entrega solo de fotos' });
    }
    if (!process.env.ZITE_OPENAI_ACCESS_TOKEN) throw new ZiteError({ code: 'BAD_REQUEST', message: 'No está configurada la IA en el servidor (falta la llave de OpenAI).' });
    const texto = textoDeRespuesta(fila);

    const client = new OpenAI({ apiKey: process.env.ZITE_OPENAI_ACCESS_TOKEN });
    const completion = await client.chat.completions.create({
      model: 'gpt-4o',
      messages: [
        { role: 'system', content: 'Eres un analista de investigación de mercados cualitativa. Responde ÚNICAMENTE con JSON válido, sin markdown.' },
        {
          role: 'user',
          content: `Misión: "${mision.titulo}"${mision.instruccion ? ` — ${mision.instruccion}` : ''}\n\n`
            + `Respuesta del participante (pregunta: respuesta):\n${texto}\n\n`
            + `Devuelve JSON: { "resumen": "una o dos líneas", "sentimiento": "positivo"|"neutral"|"negativo", "tagsSugeridos": ["hasta 4 palabras/frases cortas"] }`,
        },
      ],
      response_format: { type: 'json_object' },
      temperature: 0.2,
    });

    const parsed = analisisSchema.parse(JSON.parse(completion.choices[0].message.content ?? '{}'));

    await pool.query(
      `update prework_respuestas set analisis_ai = $1, estado = 'revisada', updated_at = now() where id = $2`,
      [JSON.stringify(parsed), input.respuestaId],
    );

    return parsed;
  },
});
