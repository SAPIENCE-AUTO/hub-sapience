// Esquemas de salida de la nómina en «Mis pagos». Ver src/serverUtils/nomina/servicio.ts.
import { z } from 'zod';

const ConceptoSchema = z.object({ clave: z.string(), tipo: z.string(), concepto: z.string(), importe: z.number() });

export const ReciboSchema = z.object({
  id: z.string(),
  fechaPago: z.string(),
  periodoInicio: z.string(),
  periodoFin: z.string(),
  diasPagados: z.number().nullable(),
  tipoNomina: z.string(),
  empresa: z.string(),
  totalPercepciones: z.number(),
  totalDeducciones: z.number(),
  totalOtrosPagos: z.number(),
  neto: z.number(),
  moneda: z.string(),
  percepciones: z.array(ConceptoSchema),
  deducciones: z.array(ConceptoSchema),
  otrosPagos: z.array(ConceptoSchema),
  tienePdf: z.boolean(),
  tieneXml: z.boolean(),
});

export const ReciboDelEquipoSchema = ReciboSchema.extend({
  rfc: z.string(),
  personaId: z.string().nullable(),
  persona: z.string().nullable(),
  nombreRecibo: z.string(),
});
