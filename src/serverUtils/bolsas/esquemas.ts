import { z } from 'zod';

// Formas de entrada y salida de los endpoints de Bolsas (src/api/*Bolsa*.ts). La lógica vive en ./servicio.ts y src/lib/bolsas.ts.

export const Uuid = z.string().uuid('Identificador no válido');

export const MiembroOut = z.object({
  dealId: z.string(),
  nombre: z.string().nullable(),
  cliente: z.string().nullable(),
  fase: z.string().nullable(),
  precio: z.number().nullable(),
  moneda: z.string(),
  rol: z.enum(['llena', 'usa']),
  facturas: z.array(z.object({ folio: z.string().nullable(), cobrada: z.boolean() })),
});

export const BolsaOut = z.object({
  id: z.string(),
  nombre: z.string(),
  notas: z.string().nullable(),
  moneda: z.string().nullable(),
  cliente: z.string().nullable(),
  miembros: z.array(MiembroOut),
  entro: z.number(),
  usado: z.number(),
  queda: z.number(),
  porcentajeUsado: z.number(),
  sobregirada: z.boolean(),
});
