import { z } from 'zod';
import { createEndpoint } from '../../server/compat';
import { exigirAccesoCobranza } from '../serverUtils/cobranza/facturas';
import { accionesDe, estadoDeAlegra } from '../serverUtils/cobranza/alegra/sincronizar';

// Cobranza con Alegra: si está conectada, cuándo se leyó por última vez y qué trajo, y las facturas de Alegra «Para revisar». Ver docs/cobranza.md, «Alegra».
const Resumen = z.object({
  nuevas: z.number(), cobradas: z.number(), anuladas: z.number(), completadas: z.number(), revisar: z.number(), delGrupo: z.number(), errores: z.number(),
});

const Candidato = z.object({
  dealId: z.string(),
  nombre: z.string(),
  cliente: z.string().nullable(),
  fase: z.string().nullable(),
  /** Lo que le falta por facturar, sin IVA. */
  falta: z.number(),
  sinPrecio: z.boolean(),
  /** Por qué sale: nombre (viene en la descripción), oc (misma OC que otra factura del deal), monto (le falta justo eso), cabe (le alcanza). */
  pistas: z.array(z.string()),
});

const Pendiente = z.object({
  alegraId: z.string(),
  folio: z.string(),
  motivo: z.string(),
  /** La frase que explica por qué está aquí. */
  detalle: z.string(),
  fecha: z.string(),
  clienteNombre: z.string(),
  subtotal: z.number(),
  total: z.number(),
  moneda: z.string(),
  tipoDeCambio: z.number().nullable().optional(),
  descripcion: z.string(),
  oc: z.string().nullable(),
  candidatos: z.array(Candidato),
  clienteConocido: z.boolean(),
  /** La factura de Cobranza de la que se habla (anulada o cerrada en Alegra). */
  procesoId: z.string().nullable(),
  /** Ya pagada en Alegra: la fecha del pago. */
  fechaCobro: z.string().nullable(),
  /** Lo que se puede hacer: asignar (a un deal), ignorar (no va en Cobranza), cancelar (aquí), dejar (como está). */
  acciones: z.array(z.string()),
});

export default createEndpoint({
  authenticated: true,
  description: 'Cobranza: estado de la lectura del Alegra de AGC (si está conectada, la última lectura y qué trajo) y las facturas de Alegra por revisar',
  inputSchema: z.object({}),
  outputSchema: z.object({
    /** Si están las llaves de Alegra en el servidor. */
    conectado: z.boolean(),
    /** Falta correr server/scripts/add-cobranza-alegra.ts. */
    faltaTabla: z.boolean(),
    /** Hay una lectura en curso. */
    corriendo: z.boolean(),
    ultima: z.object({
      inicio: z.string(),
      fin: z.string(),
      origen: z.string(),
      quien: z.string().nullable(),
      resumen: Resumen.nullable(),
      texto: z.string().nullable(),
      error: z.string().nullable(),
    }).nullable(),
    /** Cuándo terminó la última lectura que salió bien. */
    ultimaBuena: z.string().nullable(),
    pendientes: z.array(Pendiente),
  }),
  execute: async ({ context }) => {
    exigirAccesoCobranza(context, 'No tienes permisos para ver Cobranza');
    const e = await estadoDeAlegra();
    return { ...e, pendientes: e.pendientes.map(p => ({ ...p, acciones: accionesDe(p.motivo, !!p.procesoId) })) };
  },
});
