import { z } from 'zod';
import { createEndpoint, ZiteError, Users } from '../../server/compat';

export default createEndpoint({
  authenticated: true,
  description: 'Update permission fields for a user. Requires Administrar access in at least one section.',
  inputSchema: z.object({
    id: z.string(),
    firstName: z.string().optional(),
    lastName: z.string().optional(),
    role: z.string().optional(),
    departamento: z.string().optional(),
    accessComercial: z.string().optional(),
    accessOperacion: z.string().optional(),
    accessAdmin: z.string().optional(),
    accessFinanzas: z.string().optional(),
    accessOtros: z.string().optional(),
    purchaseLevel: z.string().optional(),
    costCenters: z.array(z.string()).optional(),
    /** null = quitar la excepción personal. */
    maxApprovalAmount: z.number().nullable().optional(),
    /** Motivo de la excepción personal de tope (A2). Sin motivo, manda la tabla de topes. '' lo quita. */
    topeMotivo: z.string().max(200).optional(),
    visiblePages: z.array(z.string()).optional(),
    dashboardWidgets: z.array(z.string()).optional(),
    hiddenFromChat: z.boolean().optional(),
    cotizacionRubros: z.array(z.string()).optional(),
  }),
  outputSchema: z.object({ success: z.boolean() }),
  execute: async ({ input, context }) => {
    const u = context.user!;
    const isAdmin = u.role === 'Owner' || u.role === 'Socio' ||
      u.accessComercial === 'Administrar' ||
      u.accessOperacion === 'Administrar' ||
      u.accessAdmin === 'Administrar' ||
      u.accessFinanzas === 'Administrar' ||
      u.accessOtros === 'Administrar';

    if (!isAdmin) throw new ZiteError({ code: 'FORBIDDEN', message: 'No tienes permisos para editar usuarios' });

    // Los <Select> del front inicializan estos campos en '' cuando el usuario
    // no tiene valor guardado (p.ej. departamento nunca asignado) — sus CHECK
    // constraints en Postgres solo permiten null o un valor de la lista, no
    // '' (ver users_departamento_chk y similares en schema.sql). '' truena
    // el guardado con un error de constraint que el front solo ve como
    // "Error al guardar" genérico. Tratarlo como "sin cambio" es lo correcto:
    // no hay una opción real de "vaciar" estos selects en la UI.
    const orUndef = (v?: string) => (v === '' ? undefined : v);

    // La excepción personal de tope cambia cuánto dinero aprueba alguien: solo la pone o la quita un Owner o un Socio.
    let tocaExcepcion = input.topeMotivo !== undefined || input.maxApprovalAmount === null;
    if (!tocaExcepcion && input.maxApprovalAmount !== undefined) {
      const antes = await Users.findOne({ id: input.id, fields: ['maxApprovalAmount', 'topeMotivo'] as never }) as unknown as { maxApprovalAmount?: number | null; topeMotivo?: string | null } | null;
      tocaExcepcion = !!antes?.topeMotivo?.trim() && Number(antes.maxApprovalAmount ?? NaN) !== input.maxApprovalAmount;
    }
    if (tocaExcepcion && u.role !== 'Owner' && u.role !== 'Socio') {
      throw new ZiteError({ code: 'FORBIDDEN', message: 'La excepción personal de tope la cambia un Owner o un Socio.' });
    }

    await Users.update({
      id: input.id,
      record: {
        firstName: input.firstName,
        lastName: input.lastName,
        role: orUndef(input.role),
        departamento: orUndef(input.departamento),
        accessComercial: orUndef(input.accessComercial),
        accessOperacion: orUndef(input.accessOperacion),
        accessAdmin: orUndef(input.accessAdmin),
        accessFinanzas: orUndef(input.accessFinanzas),
        accessOtros: orUndef(input.accessOtros),
        purchaseLevel: orUndef(input.purchaseLevel),
        costCenters: input.costCenters,
        maxApprovalAmount: input.maxApprovalAmount,
        ...(input.topeMotivo !== undefined ? { topeMotivo: input.topeMotivo.trim() || null } : {}),
        visiblePages: input.visiblePages,
        dashboardWidgets: input.dashboardWidgets,
        hiddenFromChat: input.hiddenFromChat,
        cotizacionRubros: input.cotizacionRubros as any,
      },
    });

    return { success: true };
  },
});
