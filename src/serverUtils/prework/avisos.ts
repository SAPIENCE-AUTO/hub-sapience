// El envío de los recordatorios del Prework (docs/prework.md, «Recordatorios automáticos»). La regla de quién recibe qué está en
// src/lib/prework/avisos.ts; aquí se cargan los datos, se aparta el día en prework_avisos y se manda el correo. Lo llama cada
// mañana el servidor (server/preworkAvisosProgramados.ts) y, a mano o en simulacro, server/scripts/send-prework-reminders.ts.
// Seguimiento usa estadoDeAvisosDelEstudio para mostrar cuántos avisos lleva cada persona y «Dejó de contestar».
import { pool } from '../../../server/compat';
import {
  decidirAviso, estadoDeAvisos,
  type AvisoEnviado, type EstadoDeAvisos, type MisionDeAviso, type PersonaDeAviso, type TipoAviso,
} from '../../lib/prework/avisos';
import { idiomaOEspanol, type Idioma } from '../../lib/prework/idioma';
import { correoDeAviso, depsCorreo, remitentePrework, urlDelPortal } from './correo';

/** Una persona en un estudio, con todo lo que necesita la regla. */
export interface PersonaCargada {
  estudioId: string;
  estudioNombre: string;
  idioma: Idioma;
  participanteId: string;
  nombre: string;
  email: string;
  persona: PersonaDeAviso;
  misiones: MisionDeAviso[];
}

const fechaMexico = (d: unknown) => new Date(String(d)).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
const iso = (d: unknown) => new Date(String(d)).toISOString();

/** Si falta la tabla (server/scripts/add-prework-v7.ts no se ha corrido). */
export function faltaTablaDeAvisos(e: unknown): boolean {
  const err = e as { code?: string; message?: string };
  return err?.code === '42P01' || (/prework_avisos/.test(err?.message ?? '') && /does not exist|no existe/.test(err?.message ?? ''));
}

/** Los avisos que sí salieron, por estudio y persona. Sin la tabla: ninguno, y `falta` lo dice. */
async function leerAvisos(estudios: string[]): Promise<{ filas: Map<string, AvisoEnviado[]>; falta: boolean }> {
  const filas = new Map<string, AvisoEnviado[]>();
  try {
    const { rows } = await pool.query<{ estudio_id: string; participante_id: string; fecha: string; tipo: TipoAviso; enviado_at: string }>(
      `select prework_estudio_id as estudio_id, prework_participante_id as participante_id, fecha, tipo, enviado_at
         from prework_avisos
        where enviado_at is not null and prework_estudio_id = any($1::uuid[])`,
      [estudios],
    );
    for (const r of rows) {
      const k = `${r.estudio_id}|${r.participante_id}`;
      if (!filas.has(k)) filas.set(k, []);
      filas.get(k)!.push({ fecha: String(r.fecha).slice(0, 10), tipo: r.tipo, enviadoAt: iso(r.enviado_at) });
    }
    return { filas, falta: false };
  } catch (e) {
    if (faltaTablaDeAvisos(e)) return { filas, falta: true };
    throw e;
  }
}

/**
 * Cada persona de los estudios prendidos (o de uno solo, aunque esté apagado, para Seguimiento) con sus misiones publicadas, sus
 * entregas y los avisos que ya le llegaron. Solo lectura.
 */
export async function cargarParaAvisos(o: { estudioId?: string } = {}): Promise<{ personas: PersonaCargada[]; faltaTabla: boolean }> {
  const { rows: asignaciones } = await pool.query<{
    estudio_id: string; estudio_nombre: string; idioma: string | null; activo: boolean;
    participante_id: string; nombre: string; email: string; incluido: boolean; estado_participacion: string;
    fecha_inicio: string | null; invitado_at: string | null;
  }>(
    `select a.prework_estudio_id as estudio_id, e.nombre as estudio_nombre, e.idioma, e.activo,
            a.prework_participante_id as participante_id, p.nombre, p.email, a.incluido, a.estado_participacion,
            a.fecha_inicio, a.invitado_at
       from prework_asignaciones a
       join prework_estudios e on e.id = a.prework_estudio_id
       join prework_participantes p on p.id = a.prework_participante_id
      where ${o.estudioId ? 'e.id = $1' : 'e.activo = true'}`,
    o.estudioId ? [o.estudioId] : [],
  );
  if (asignaciones.length === 0) return { personas: [], faltaTabla: false };
  const estudios = [...new Set(asignaciones.map((a) => a.estudio_id))];

  const { rows: misiones } = await pool.query<{
    id: string; estudio_id: string; titulo: string; orden: number | null; modo_programacion: string; fecha_lanzamiento: string | null; dia_relativo: number | null;
  }>(
    `select id, prework_estudio_id as estudio_id, titulo, orden, modo_programacion, fecha_lanzamiento, dia_relativo
       from prework_misiones
      where estado = 'publicada' and prework_estudio_id = any($1::uuid[])`,
    [estudios],
  );
  const misionesPor = new Map<string, MisionDeAviso[]>();
  for (const m of misiones) {
    if (!misionesPor.has(m.estudio_id)) misionesPor.set(m.estudio_id, []);
    misionesPor.get(m.estudio_id)!.push({
      id: m.id, titulo: m.titulo, orden: m.orden,
      modoProgramacion: m.modo_programacion === 'relativo_inicio' ? 'relativo_inicio' : 'fecha_fija',
      fechaLanzamiento: m.fecha_lanzamiento ? String(m.fecha_lanzamiento).slice(0, 10) : null,
      diaRelativo: m.dia_relativo,
    });
  }

  const { rows: entregas } = await pool.query<{ estudio_id: string; participante_id: string; mision_id: string; at: string }>(
    `select prework_estudio_id as estudio_id, prework_participante_id as participante_id, mision_id, coalesce(entregada_at, created_at) as at
       from prework_respuestas
      where prework_estudio_id = any($1::uuid[])`,
    [estudios],
  );
  const entregasPor = new Map<string, { misionId: string; at: string }[]>();
  for (const e of entregas) {
    const k = `${e.estudio_id}|${e.participante_id}`;
    if (!entregasPor.has(k)) entregasPor.set(k, []);
    entregasPor.get(k)!.push({ misionId: e.mision_id, at: iso(e.at) });
  }

  const avisos = await leerAvisos(estudios);
  const personas = asignaciones.map((a): PersonaCargada => {
    const k = `${a.estudio_id}|${a.participante_id}`;
    return {
      estudioId: a.estudio_id,
      estudioNombre: a.estudio_nombre,
      idioma: idiomaOEspanol(a.idioma),
      participanteId: a.participante_id,
      nombre: a.nombre,
      email: a.email,
      misiones: misionesPor.get(a.estudio_id) ?? [],
      persona: {
        estudioActivo: a.activo,
        incluido: a.incluido,
        estadoParticipacion: a.estado_participacion,
        fechaInicio: a.fecha_inicio ? String(a.fecha_inicio).slice(0, 10) : null,
        invitadoEl: a.invitado_at ? fechaMexico(a.invitado_at) : null,
        entregas: entregasPor.get(k) ?? [],
        avisos: avisos.filas.get(k) ?? [],
      },
    };
  });
  return { personas, faltaTabla: avisos.falta };
}

export interface DecisionDelDia {
  estudioId: string;
  estudio: string;
  participanteId: string;
  nombre: string;
  email: string;
  tipo: TipoAviso | null;
  motivo: string;
  misiones: string[];
  /** Qué pasó con el correo: salió, no salió (Outlook), otro lo mandó primero, o solo se simuló / no tocaba. */
  resultado: 'enviado' | 'fallo' | 'ya_apartado' | 'simulado' | 'nada';
}

export interface ResultadoDelDia {
  hoy: string;
  enviados: number;
  fallidos: number;
  decisiones: DecisionDelDia[];
}

/**
 * Los avisos de un día. Con `simular` no escribe ni manda nada: solo dice qué saldría (y funciona aunque falte la tabla).
 * Sin simular, cada correo se aparta antes en prework_avisos (la llave única estudio + persona + día hace que solo uno lo
 * mande aunque corra dos veces); si Outlook no lo acepta, la fila se borra, no cuenta para el tope y la siguiente vuelta lo
 * vuelve a intentar.
 */
export async function enviarAvisosDelDia(o: { hoy: string; simular?: boolean }): Promise<ResultadoDelDia> {
  const { personas, faltaTabla } = await cargarParaAvisos();
  if (faltaTabla && !o.simular) {
    throw new Error('Falta la tabla prework_avisos: corre server/scripts/add-prework-v7.ts antes de mandar recordatorios.');
  }
  const r: ResultadoDelDia = { hoy: o.hoy, enviados: 0, fallidos: 0, decisiones: [] };
  for (const x of personas) {
    const d = decidirAviso(x.persona, x.misiones, o.hoy);
    const lista = d.tipo === 'te_falta' ? [...d.pendientes, ...d.abreHoy] : d.abreHoy;
    const decision: DecisionDelDia = {
      estudioId: x.estudioId, estudio: x.estudioNombre, participanteId: x.participanteId, nombre: x.nombre, email: x.email,
      tipo: d.tipo, motivo: d.motivo, misiones: lista.map((m) => m.titulo), resultado: d.tipo ? (o.simular ? 'simulado' : 'enviado') : 'nada',
    };
    r.decisiones.push(decision);
    if (!d.tipo || o.simular) continue;

    const apartado = await pool.query<{ id: string }>(
      `insert into prework_avisos (prework_estudio_id, prework_participante_id, fecha, tipo, misiones)
       values ($1, $2, $3, $4, $5::jsonb)
       on conflict (prework_estudio_id, prework_participante_id, fecha) do nothing
       returning id`,
      [x.estudioId, x.participanteId, o.hoy, d.tipo, JSON.stringify(lista.map((m) => ({ id: m.id, titulo: m.titulo })))],
    );
    if (apartado.rows.length === 0) { decision.resultado = 'ya_apartado'; continue; }
    const id = apartado.rows[0].id;
    try {
      const { asunto, html } = correoDeAviso({
        tipo: d.tipo, nombre: x.nombre, estudioNombre: x.estudioNombre,
        pendientes: d.pendientes.map((m) => m.titulo), abreHoy: d.abreHoy.map((m) => m.titulo),
        url: urlDelPortal(x.idioma), idioma: x.idioma,
      });
      await depsCorreo.enviar({ desde: remitentePrework(), para: x.email, asunto, html });
      await pool.query(`update prework_avisos set enviado_at = now() where id = $1`, [id]);
      r.enviados++;
    } catch (e) {
      await pool.query(`delete from prework_avisos where id = $1`, [id]).catch(() => {});
      r.fallidos++;
      decision.resultado = 'fallo';
      // Sin el correo de la persona en el registro: basta el id para encontrarla.
      console.error(`[prework] no salió el aviso «${d.tipo}» de la persona ${x.participanteId} (estudio ${x.estudioId}): ${(e as Error).message}`);
    }
  }
  return r;
}

/** Para Seguimiento: cómo van los avisos de cada persona del estudio (vacío si falta la tabla). */
export async function estadoDeAvisosDelEstudio(estudioId: string, hoy: string): Promise<Map<string, EstadoDeAvisos>> {
  const { personas } = await cargarParaAvisos({ estudioId });
  return new Map(personas.map((x) => [x.participanteId, estadoDeAvisos(x.persona, x.misiones, hoy)]));
}
