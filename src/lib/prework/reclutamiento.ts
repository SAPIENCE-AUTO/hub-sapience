// La columna «Prework» de la tabla de Reclutamiento (22-dic-2026). Sergio: «cuando se lance un prework, en el tablero de
// reclutamiento donde estén los participantes podríamos agregar una columna o columnas de seguimiento? Para que coordinadores de
// reclutamiento puedan saber cómo van», y «que quede claro que hay que dar click para ver el detalle».
//
// Lógica pura, sin base ni React, para probarla en Node: qué fila de Reclutamiento es cada persona del prework, qué dice su
// pastilla, el resumen de cada grupo y las frases del detalle. Cuenta exactamente lo mismo que la pestaña Seguimiento
// (armarSeguimiento) y los recordatorios (estadoDeAvisos), para que el coordinador y el equipo de Prework hablen igual.
// Solo lleva el avance: nunca fotos, notas de voz ni respuestas de la persona.
import { armarSeguimiento, fechaCorta, type EstadoDia, type EstadoMision, type Situacion } from './panel';
import type { EstadoDeAvisos } from './avisos';

/** La pastilla: la situación de Seguimiento, más «Dejó de contestar» cuando ya no se le mandan recordatorios. */
export type ClavePastilla = Situacion | 'dejo';

export interface DiaDeFila {
  dia: number;
  estado: EstadoDia;
  abiertas: number;
  entregadas: number;
  /** Los títulos de las misiones abiertas que todavía no entrega. */
  pendientes: string[];
  /** El día (AAAA-MM-DD) en que se abrió, o se abre, la primera misión de ese día para esta persona. */
  abreEl?: string;
}

export type MotivoFuera = 'excluida' | 'pausada' | 'abandono';

export interface PreworkDeFila {
  rowId: string;
  estudioId: string;
  situacion: Situacion;
  dejoDeContestar: boolean;
  motivoFuera?: MotivoFuera;
  /** Misiones entregadas de las que ya se le abrieron. */
  entregadas: number;
  abiertas: number;
  fechaInicio?: string;
  ultimaEntregaAt?: string;
  dias: DiaDeFila[];
  avisos?: { enviados: number; ultimoFecha?: string; sinRespuesta: number };
}

export interface EstudioEnReclutamiento {
  id: string;
  nombre: string;
  /** En cuántos días corre lo publicado. */
  dias: number;
}

export interface PreworkDeReclutamiento {
  estudios: EstudioEnReclutamiento[];
  filas: PreworkDeFila[];
}

export interface DatosDeReclutamiento {
  estudios: { id: string; nombre: string; activo: boolean }[];
  /** Las misiones de esos estudios, con su número de día ya calculado (numeroDeDia). */
  misiones: {
    id: string; estudioId: string; titulo: string; dia: number; estado: EstadoMision;
    modoProgramacion: 'fecha_fija' | 'relativo_inicio'; fechaLanzamiento?: string; diaRelativo?: number;
  }[];
  asignaciones: {
    estudioId: string; participanteId: string; recruitmentRowId?: string | null; email: string;
    incluido: boolean; estadoParticipacion: string; fechaInicio?: string;
  }[];
  entregas: { estudioId: string; participanteId: string; misionId: string; at?: string }[];
  /** Las filas vivas de Reclutamiento del proyecto. */
  filas: { id: string; email?: string | null }[];
  /** Por estudio, el estado de los recordatorios de cada persona (puede faltar si no se pudieron leer). */
  avisos: Map<string, Map<string, EstadoDeAvisos>>;
  hoy: string;
}

export const normalizarCorreo = (c?: string | null) => (c ?? '').trim().toLowerCase();

/**
 * Qué fila de Reclutamiento es cada persona de un prework. Primero la fila con la que se invitó desde un grupo de
 * Reclutamiento (si sigue viva en el proyecto); a quien se agregó a mano, o cuya fila ya no está, se le busca por correo.
 * Una fila es de una sola persona por prework: la ligada por la invitación gana a la que coincide solo por correo.
 */
export function ligarPersonasAFilas(
  personas: { participanteId: string; recruitmentRowId?: string | null; email: string }[],
  filas: { id: string; email?: string | null }[],
): Map<string, string[]> {
  const vivas = new Set(filas.map((f) => f.id));
  const porCorreo = new Map<string, string[]>();
  for (const f of filas) {
    const c = normalizarCorreo(f.email);
    if (!c) continue;
    const lista = porCorreo.get(c);
    if (lista) lista.push(f.id);
    else porCorreo.set(c, [f.id]);
  }
  const tomadas = new Set<string>();
  const resultado = new Map<string, string[]>();
  for (const p of personas) {
    if (p.recruitmentRowId && vivas.has(p.recruitmentRowId) && !tomadas.has(p.recruitmentRowId)) {
      tomadas.add(p.recruitmentRowId);
      resultado.set(p.participanteId, [p.recruitmentRowId]);
    }
  }
  for (const p of personas) {
    if (resultado.has(p.participanteId)) continue;
    const suyas = (porCorreo.get(normalizarCorreo(p.email)) ?? []).filter((id) => !tomadas.has(id));
    if (!suyas.length) continue;
    suyas.forEach((id) => tomadas.add(id));
    resultado.set(p.participanteId, suyas);
  }
  return resultado;
}

const motivoFuera = (incluido: boolean, estado: string): MotivoFuera | undefined =>
  !incluido ? 'excluida' : estado === 'pausado' ? 'pausada' : estado === 'abandono' ? 'abandono' : undefined;

/**
 * Lo que necesita la tabla de Reclutamiento: los preworks del proyecto que ya se lanzaron (activos y con al menos una misión
 * publicada) y tienen a alguien en la tabla, y por cada fila ligada, cómo va. Las cuentas salen de armarSeguimiento.
 */
export function armarPreworkDeReclutamiento(d: DatosDeReclutamiento): PreworkDeReclutamiento {
  const estudios: EstudioEnReclutamiento[] = [];
  const filas: PreworkDeFila[] = [];
  for (const e of d.estudios) {
    if (!e.activo) continue;
    const misiones = d.misiones.filter((m) => m.estudioId === e.id);
    if (!misiones.some((m) => m.estado === 'publicada')) continue;
    const gente = d.asignaciones.filter((a) => a.estudioId === e.id);
    if (!gente.length) continue;
    const entregas = d.entregas.filter((x) => x.estudioId === e.id);
    const seguimiento = armarSeguimiento(
      gente.map((a) => ({
        participanteId: a.participanteId, nombre: '', email: a.email, incluido: a.incluido,
        estadoParticipacion: a.estadoParticipacion, ...(a.fechaInicio ? { fechaInicio: a.fechaInicio } : {}),
      })),
      misiones.map((m) => ({
        id: m.id, titulo: m.titulo, dia: m.dia, estado: m.estado, modoProgramacion: m.modoProgramacion,
        ...(m.fechaLanzamiento ? { fechaLanzamiento: m.fechaLanzamiento } : {}), ...(m.diaRelativo != null ? { diaRelativo: m.diaRelativo } : {}),
      })),
      entregas.map((x) => ({ participanteId: x.participanteId, misionId: x.misionId })),
      d.hoy,
    );
    const ultima = new Map<string, string>();
    for (const x of entregas) {
      if (!x.at) continue;
      const antes = ultima.get(x.participanteId);
      if (!antes || x.at > antes) ultima.set(x.participanteId, x.at);
    }
    const filasDe = ligarPersonasAFilas(gente, d.filas);
    const porPersona = new Map(gente.map((a) => [a.participanteId, a]));
    const avisos = d.avisos.get(e.id);
    let alguna = false;
    for (const s of seguimiento.filas) {
      const ids = filasDe.get(s.participanteId);
      if (!ids?.length) continue;
      const a = porPersona.get(s.participanteId)!;
      const av = avisos?.get(s.participanteId);
      const fuera = motivoFuera(a.incluido, a.estadoParticipacion);
      for (const rowId of ids) {
        alguna = true;
        filas.push({
          rowId,
          estudioId: e.id,
          situacion: s.situacion,
          // Solo si le falta algo: quien ya va al día o quedó fuera no «dejó de contestar».
          dejoDeContestar: !!av?.dejoDeContestar && (s.situacion === 'atrasada' || s.situacion === 'sin_entrar'),
          ...(fuera ? { motivoFuera: fuera } : {}),
          entregadas: s.entregadas,
          abiertas: s.abiertas,
          ...(s.fechaInicio ? { fechaInicio: s.fechaInicio } : {}),
          ...(ultima.has(s.participanteId) ? { ultimaEntregaAt: ultima.get(s.participanteId)! } : {}),
          dias: s.dias.map((x) => ({
            dia: x.dia, estado: x.estado, abiertas: x.abiertas, entregadas: x.entregadas,
            pendientes: x.pendientes.map((p) => p.titulo), ...(x.abreEl ? { abreEl: x.abreEl } : {}),
          })),
          ...(av ? { avisos: { enviados: av.enviados, sinRespuesta: av.sinRespuesta, ...(av.ultimoFecha ? { ultimoFecha: av.ultimoFecha } : {}) } } : {}),
        });
      }
    }
    if (alguna) estudios.push({ id: e.id, nombre: e.nombre, dias: seguimiento.dias.length });
  }
  return { estudios, filas };
}

// ── Lo que se lee en la tabla ──────────────────────────────────────────────────────────────────────────────────────────

export const TEXTO_PASTILLA: Record<ClavePastilla, string> = {
  al_dia: 'Al día',
  atrasada: 'Atrasada',
  dejo: 'Dejó de contestar',
  sin_entrar: 'No ha entrado',
  fuera: 'Fuera',
};

export const clavePastilla = (f: Pick<PreworkDeFila, 'situacion' | 'dejoDeContestar'>): ClavePastilla =>
  f.dejoDeContestar ? 'dejo' : f.situacion;

/** «2/3»: cuántas misiones entregó de las que ya se le abrieron. Solo al día o atrasada, y si ya se le abrió alguna. */
export function cuentaDePastilla(f: PreworkDeFila): string | undefined {
  const c = clavePastilla(f);
  return (c === 'al_dia' || c === 'atrasada') && f.abiertas > 0 ? `${f.entregadas}/${f.abiertas}` : undefined;
}

/** Lo que dice al pasar el cursor por la pastilla (siempre termina diciendo que se toca para ver el detalle). */
export function ayudaDePastilla(f: PreworkDeFila): string {
  const c = clavePastilla(f);
  const de = f.abiertas > 0 ? `Entregó ${f.entregadas} de ${f.abiertas} ${f.abiertas === 1 ? 'misión abierta' : 'misiones abiertas'}. ` : '';
  const base: Record<ClavePastilla, string> = {
    al_dia: de || 'Todavía no se le abre ninguna misión. ',
    atrasada: `${de}Le falta algo de un día que ya pasó. `,
    dejo: 'Le llegaron los recordatorios y no contestó; ya no se le mandan más. ',
    sin_entrar: 'Todavía no entra al prework. ',
    fuera: 'No cuenta en este prework. ',
  };
  return `${base[c]}Toca para ver el detalle.`;
}

// ── Un punto por día ──────────────────────────────────────────────────────────────────────────────────────────────────
// Sergio (22-dic-2026): la pastilla sola «no la veo suficiente»; los reclutadores tienen que ver de un vistazo cómo va cada
// persona, así que cada día lleva su punto. Cada punto cambia de forma, no solo de color (en el equipo hay una persona
// daltónica): palomita, medio lleno (oro a tiempo, rojo si ya pasó el día), signo de admiración, anillo, punto chico y anillo
// punteado.

export type ClavePunto = 'entrego' | 'parcial' | 'parcial_atrasado' | 'atrasado' | 'abierto' | 'futuro' | 'sin_entrar';

/**
 * El punto de un día. Lo que falta de un día que ya pasó va en rojo («atrasado», o «parcial_atrasado» si entregó una parte),
 * salvo que la persona esté fuera (no cuenta).
 */
export function clavePunto(d: DiaDeFila, hoy: string, situacion?: Situacion): ClavePunto {
  const yaPaso = !!d.abreEl && d.abreEl < hoy && situacion !== 'fuera';
  if (d.estado === 'pendiente') return yaPaso ? 'atrasado' : 'abierto';
  if (d.estado === 'parcial') return yaPaso ? 'parcial_atrasado' : 'parcial';
  return d.estado === 'entrego' || d.estado === 'futuro' ? d.estado : 'sin_entrar';
}

export const TEXTO_PUNTO: Record<ClavePunto, string> = {
  entrego: 'Entregó todo',
  parcial: 'Entregó una parte',
  parcial_atrasado: 'Entregó una parte y ya pasó el día',
  atrasado: 'Atrasado: ya pasó y no ha entregado',
  abierto: 'Abierto, todavía a tiempo',
  futuro: 'Todavía no se abre',
  sin_entrar: 'Se abre cuando entre',
};

/** La leyenda, en el orden en que se lee un prework. */
export const LEYENDA_PUNTOS: ClavePunto[] = ['entrego', 'parcial', 'abierto', 'atrasado', 'parcial_atrasado', 'futuro', 'sin_entrar'];

/** Lo que se lee al pasar el cursor por un punto: «Día 2, atrasado: ya pasó y no ha entregado». */
export const tituloDePunto = (d: DiaDeFila, hoy: string, situacion?: Situacion) => {
  const t = TEXTO_PUNTO[clavePunto(d, hoy, situacion)];
  return `Día ${d.dia}, ${t.charAt(0).toLowerCase()}${t.slice(1)}`;
};

/** Para la vista que se comparte por liga: lo mismo sin el nombre de cada misión (el plan del estudio no sale de Sapience). */
export const sinNombresDeMisiones = (f: PreworkDeFila): PreworkDeFila => ({ ...f, dias: f.dias.map((d) => ({ ...d, pendientes: [] })) });

/** «Prework: 7 al día, 2 atrasadas, 1 sin entrar», para el encabezado de un grupo. null si nadie del grupo está en el prework. */
export function resumenDeGrupo(filas: PreworkDeFila[]): string | null {
  if (!filas.length) return null;
  const n: Record<ClavePastilla, number> = { al_dia: 0, atrasada: 0, dejo: 0, sin_entrar: 0, fuera: 0 };
  for (const f of filas) n[clavePastilla(f)]++;
  const partes = [
    n.al_dia ? `${n.al_dia} al día` : '',
    n.atrasada ? `${n.atrasada} ${n.atrasada === 1 ? 'atrasada' : 'atrasadas'}` : '',
    n.dejo ? `${n.dejo} ${n.dejo === 1 ? 'dejó' : 'dejaron'} de contestar` : '',
    n.sin_entrar ? `${n.sin_entrar} sin entrar` : '',
    n.fuera ? `${n.fuera} fuera` : '',
  ].filter(Boolean);
  return partes.join(', ');
}

const listaDeDias = (dias: number[]) =>
  dias.length === 1 ? `del día ${dias[0]}` : `de los días ${dias.slice(0, -1).join(', ')} y ${dias[dias.length - 1]}`;

/** La frase de arriba del detalle: cómo va, en una línea, con lo que le falta si va atrasada. */
export function fraseDeFila(f: PreworkDeFila, hoy: string): string {
  const c = clavePastilla(f);
  if (c === 'fuera') {
    if (f.motivoFuera === 'pausada') return 'Su prework está en pausa: no cuenta en el avance.';
    if (f.motivoFuera === 'abandono') return 'Se marcó que abandonó el prework: no cuenta en el avance.';
    return 'La quitaron de este prework: no cuenta en el avance.';
  }
  if (c === 'sin_entrar') return 'Todavía no entra al prework con su correo.';
  const atrasados = f.dias.filter((x) => (x.estado === 'pendiente' || x.estado === 'parcial') && x.abreEl && x.abreEl < hoy).map((x) => x.dia);
  if (c === 'dejo') {
    const n = f.avisos?.sinRespuesta ?? 0;
    const avisos = n > 0 ? `Le llegaron ${n} ${n === 1 ? 'recordatorio' : 'recordatorios'} sin respuesta y ya no se le mandan más` : 'Ya no se le mandan recordatorios';
    return atrasados.length ? `${avisos}. Le falta lo ${listaDeDias(atrasados)}.` : `${avisos}.`;
  }
  if (c === 'atrasada') return `Va atrasada: le falta lo ${listaDeDias(atrasados)}.`;
  const deHoy = f.dias.filter((x) => (x.estado === 'pendiente' || x.estado === 'parcial') && x.abreEl === hoy).map((x) => x.dia);
  if (deHoy.length) return `Va al día. Hoy se le abrió lo ${listaDeDias(deHoy)} y todavía no lo entrega.`;
  if (f.abiertas === 0) return 'Va al día: todavía no se le abre ninguna misión.';
  return `Va al día: entregó ${f.entregadas} de ${f.abiertas} ${f.abiertas === 1 ? 'misión abierta' : 'misiones abiertas'}.`;
}

/** «se abrió el 18 dic», «se abre el 24 dic» o «se abre cuando entre», según la fecha del día de esa persona. */
export function cuandoAbre(d: DiaDeFila, hoy: string): string {
  if (!d.abreEl) return d.estado === 'sin_entrar' ? 'se abre cuando entre' : '';
  if (d.abreEl === hoy) return 'se abrió hoy';
  return d.abreEl < hoy ? `se abrió el ${fechaCorta(d.abreEl)}` : `se abre el ${fechaCorta(d.abreEl)}`;
}

/** El título de la columna: «Prework» si el proyecto tiene uno solo; si tiene varios, el nombre de cada uno. */
export const tituloDeColumna = (e: EstudioEnReclutamiento, cuantos: number) => (cuantos > 1 ? `Prework: ${e.nombre}` : 'Prework');

/** La liga a la pestaña Seguimiento de ese prework dentro del proyecto (Tools → Prework). */
export const ligaASeguimiento = (projectCode: string, estudioId: string) =>
  `/operacion/proyectos/${encodeURIComponent(projectCode)}?tab=tools&tool=prework&estudio=${encodeURIComponent(estudioId)}&seccion=seguimiento`;
