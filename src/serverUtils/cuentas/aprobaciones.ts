// «Por aprobar» de «Pagos del equipo» (dic 2026): todo lo que espera visto bueno de Ricardo, Luis o Sergio, en una sola lista.
//   - Moderaciones del calendario con el moderador puesto tarde: el precio ya está fijo (el del nivel al pasar la sesión).
//   - Moderaciones que quien lidera mandó a mano: llegan con el precio del nivel ya puesto (en «Otro», sin precio) y se puede cambiar al aprobar.
//   - Pagos que quien lidera mandó (Producción, Extra, Bono, Otro): llegan sin monto y se pone al aprobar.
// Nadie aprueba lo suyo. A quien le toca el pago le llega un aviso. Ver docs/mis-pagos.md.
import { pool, ZiteError } from '../../../server/compat';
import { INICIO_CUENTAS, cuantasDe, redondear } from '../../lib/cuentas/reglas';
import { limiteParaModerador } from '../../lib/cuentas/calendario';
import { NOMBRE, avisarAlDueno, pesos, type Consulta } from './servicio';

export interface PorAprobar {
  id: string;
  origen: 'moderacion' | 'pago';
  /** «tarde»: del calendario, con el moderador puesto fuera de plazo; «aprobacion»: lo mandó quien lidera. */
  motivo: 'tarde' | 'aprobacion';
  userId: string;
  persona: string;
  codigo?: string;
  proyecto?: string;
  /** «2 sesiones de grupo», «Producción». */
  titulo: string;
  tipo: string;
  cantidad: number;
  /** Precio de cada una (moderaciones); null si falta. En los pagos, null. */
  precio: number | null;
  /** Lo que se pagaría hoy: precio por cantidad; null si falta ponerlo. */
  monto: number | null;
  /** Si el precio ya no se puede cambiar (las del calendario). */
  fijo: boolean;
  fecha: string;
  nota?: string;
  mandadoPor?: string;
  // Solo las del calendario:
  nombre?: string;
  inicio?: string;
  limite?: string;
  puestoAt?: string;
}

const fechaDe = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

/** Lo que espera visto bueno, lo más viejo primero. */
export async function porAprobar(db: Consulta = pool): Promise<PorAprobar[]> {
  const mods = (await db.query(
    `select m.id, m.user_id, coalesce(${NOMBRE('u')}, u.email) as persona, m.project_codigo, p.full_name as proyecto, m.nota, m.tipo, m.precio,
            m.cantidad, m.fecha, m.event_id, e.event_date, ma.asignado_at, ${NOMBRE('ru')} as mandado_por
       from moderaciones m
       join users u on u.id = m.user_id
       left join projects p on p.id = m.project_id
       left join calendar_events e on e.id::text = m.event_id
       left join moderador_asignaciones ma on ma.event_id = m.event_id and ma.user_id = m.user_id
       left join users ru on ru.id = m.registrada_por
      where m.estado = 'Por validar'
      order by m.fecha, m.created_at limit 500`,
  )).rows.map((f): PorAprobar => {
    const delCalendario = !!f.event_id;
    const precio = f.precio == null ? null : Number(f.precio);
    const cantidad = Number(f.cantidad);
    const base: PorAprobar = {
      id: f.id, origen: 'moderacion', motivo: delCalendario ? 'tarde' : 'aprobacion', userId: f.user_id, persona: f.persona ?? '',
      codigo: f.project_codigo, ...(f.proyecto ? { proyecto: f.proyecto } : {}), titulo: cuantasDe(f.tipo, cantidad), tipo: f.tipo, cantidad, precio,
      monto: precio == null ? null : redondear(precio * cantidad), fijo: delCalendario, fecha: fechaDe(f.fecha),
      ...(f.mandado_por && !delCalendario ? { mandadoPor: f.mandado_por } : {}),
    };
    if (!delCalendario) return { ...base, ...(f.nota ? { nota: f.nota } : {}) };
    const inicio = f.event_date ? new Date(f.event_date) : new Date(`${INICIO_CUENTAS}T12:00:00Z`);
    return {
      ...base, ...(f.nota ? { nombre: f.nota } : {}), inicio: inicio.toISOString(), limite: limiteParaModerador(inicio).toISOString(),
      ...(f.asignado_at ? { puestoAt: new Date(f.asignado_at).toISOString() } : {}),
    };
  });
  const pagos = (await db.query(
    `select g.id, g.user_id, coalesce(${NOMBRE('u')}, u.email) as persona, g.project_codigo, p.full_name as proyecto, g.tipo, g.fecha, g.nota,
            ${NOMBRE('ru')} as mandado_por
       from cuentas_pagos g
       join users u on u.id = g.user_id
       left join projects p on p.id = g.project_id
       left join users ru on ru.id = g.registrado_por
      where g.estado = 'Por aprobar'
      order by g.fecha, g.created_at limit 500`,
  )).rows.map((f): PorAprobar => ({
    id: f.id, origen: 'pago', motivo: 'aprobacion', userId: f.user_id, persona: f.persona ?? '',
    ...(f.project_codigo ? { codigo: f.project_codigo } : {}), ...(f.proyecto ? { proyecto: f.proyecto } : {}),
    titulo: f.tipo, tipo: f.tipo, cantidad: 1, precio: null, monto: null, fijo: false, fecha: fechaDe(f.fecha),
    ...(f.nota ? { nota: f.nota } : {}), ...(f.mandado_por ? { mandadoPor: f.mandado_por } : {}),
  }));
  return [...mods, ...pagos].sort((a, b) => a.fecha.localeCompare(b.fecha));
}

/** Lo malo de un precio o monto que se pone al aprobar; null si está bien. */
export function errorDeImporte(n: number | null | undefined, que: 'precio' | 'monto'): string | null {
  if (n == null || !Number.isFinite(n) || n <= 0) return que === 'precio' ? 'Pon cuánto vale cada una.' : 'Pon el monto.';
  if (redondear(n) !== n) return `El ${que} lleva como máximo dos decimales.`;
  if (n > 1_000_000) return `El ${que} es demasiado alto.`;
  return null;
}

export interface Resolucion {
  origen: 'moderacion' | 'pago';
  id: string;
  aprobar: boolean;
  /** Moderaciones mandadas a mano: el precio de cada una (si no viene, se queda el sugerido). */
  precio?: number | null;
  /** Pagos: el monto, obligatorio para aprobar. */
  monto?: number | null;
}

const ES_TUYO = 'Esto es tuyo: lo aprueba alguien más de Ricardo, Luis o Sergio.';
const YA_NO = 'Esto ya no está en espera: alguien más lo resolvió o lo cambiaron.';

/** Aprueba (cuenta) o no (no se paga) algo que espera visto bueno. A quien le toca el pago le llega un aviso. */
export async function resolverPorAprobar(quien: { id: string }, r: Resolucion, db: Consulta = pool): Promise<void> {
  if (r.origen === 'moderacion') return resolverModeracion(quien, r, db);
  return resolverPago(quien, r, db);
}

async function resolverModeracion(quien: { id: string }, r: Resolucion, db: Consulta) {
  const actual = (await db.query(`select user_id, event_id, precio, estado, tipo from moderaciones where id = $1`, [r.id])).rows[0];
  if (!actual || actual.estado !== 'Por validar') throw new ZiteError({ code: 'NOT_FOUND', message: YA_NO });
  if (actual.user_id === quien.id) throw new ZiteError({ code: 'FORBIDDEN', message: ES_TUYO });
  const delCalendario = !!actual.event_id;
  // Las del calendario conservan el precio de su nivel; las mandadas a mano pueden cambiarlo.
  const precio = delCalendario || r.precio == null ? (actual.precio == null ? null : Number(actual.precio)) : r.precio;
  if (r.aprobar) {
    const error = errorDeImporte(precio, 'precio');
    if (error) throw new ZiteError({ code: 'BAD_REQUEST', message: error });
  }
  const hecho = await db.query(
    `update moderaciones set estado = $2, validada_por = $3, validada_at = now(), precio = $4, updated_at = now()
      where id = $1 and estado = 'Por validar' and user_id <> $3
      returning user_id, project_codigo, tipo, cantidad, precio, event_id`,
    [r.id, r.aprobar ? 'Validada' : 'Rechazada', quien.id, precio],
  );
  const m = hecho.rows[0];
  if (!m) throw new ZiteError({ code: 'NOT_FOUND', message: YA_NO });
  const que = `${cuantasDe(m.tipo, Number(m.cantidad))} de ${m.project_codigo}`;
  const porque = m.event_id ? 'el moderador se puso tarde y no se va a pagar' : 'no se aprobó';
  void avisarAlDueno(db, m.user_id,
    r.aprobar ? 'Moderación aprobada' : 'Moderación sin pago',
    r.aprobar ? `${que}, ${pesos(redondear(Number(m.precio) * Number(m.cantidad)))}. Ya cuenta en tu cuenta.` : `${que}: ${porque}.`,
    `moderacion-${r.id}`);
}

async function resolverPago(quien: { id: string }, r: Resolucion, db: Consulta) {
  const actual = (await db.query(`select user_id, estado from cuentas_pagos where id = $1`, [r.id])).rows[0];
  if (!actual || actual.estado !== 'Por aprobar') throw new ZiteError({ code: 'NOT_FOUND', message: YA_NO });
  if (actual.user_id === quien.id) throw new ZiteError({ code: 'FORBIDDEN', message: ES_TUYO });
  if (r.aprobar) {
    const error = errorDeImporte(r.monto, 'monto');
    if (error) throw new ZiteError({ code: 'BAD_REQUEST', message: error });
  }
  const hecho = await db.query(
    `update cuentas_pagos set estado = $2, monto = $3, resuelto_por = $4, resuelto_at = now(), updated_at = now()
      where id = $1 and estado = 'Por aprobar' and user_id <> $4
      returning user_id, tipo, project_codigo, monto`,
    [r.id, r.aprobar ? 'Aprobado' : 'Rechazado', r.aprobar ? r.monto : null, quien.id],
  );
  const g = hecho.rows[0];
  if (!g) throw new ZiteError({ code: 'NOT_FOUND', message: YA_NO });
  const de = g.project_codigo ? ` de ${g.project_codigo}` : '';
  void avisarAlDueno(db, g.user_id,
    r.aprobar ? `${g.tipo} aprobado` : `${g.tipo} sin pago`,
    r.aprobar ? `${g.tipo}${de}, ${pesos(Number(g.monto))}. Ya cuenta en tu cuenta.` : `${g.tipo}${de}: no se aprobó.`,
    `pago-${r.id}`);
}

