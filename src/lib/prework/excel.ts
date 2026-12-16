// El Excel del Material (menú «Bajar» → «Excel de las entregas»): una fila por entrega y paso con la persona, su perfil, el día, la
// misión y lo que contestó; una hoja de personas con su situación y una de misiones. Se arma en el navegador con exceljs (el
// mismo de los Filtros); armarLibroPrework no toca el DOM para poder probarlo en Node.
import {
  archivosDelPaso, armarSeguimiento, ETIQUETA_SITUACION, fechaCorta, fechaLargaMx, hoyMexico, lineaDeRespuesta, respuestaDelPaso,
  type Entrega, type MisionPanel, type ParticipanteSeguimiento, type Perfil,
} from './panel';
import { resumenDePasos } from './tipos';

export interface DatosExcelPrework {
  estudio: string;
  proyecto?: string;
  entregas: Entrega[];
  misiones: MisionPanel[];
  personas: ParticipanteSeguimiento[];
  perfiles: Perfil[];
  hoy?: string;
}

export interface FilaEntregaExcel {
  persona: string; correo: string; genero: string; edad: string; nse: string; region: string; inspirador: string;
  dia: number; mision: string; paso: string; tipo: string; respuesta: string; fotos: number; archivos: string; entrego: string;
}

const NOMBRE_TIPO: Record<string, string> = { foto: 'Foto', voz: 'Nota de voz', video: 'Video', texto: 'Texto', escala: 'Escala', opciones: 'Opciones', ordenar: 'Ordenar' };

/** Una fila por paso contestado de cada entrega, por persona, día y misión. */
export function filasDeEntregas(d: DatosExcelPrework): FilaEntregaExcel[] {
  const diaDe = (misionId: string) => d.misiones.find((m) => m.id === misionId)?.dia ?? 1;
  const perfil = new Map(d.perfiles.map((p) => [p.participanteId, p]));
  const estrella = new Set(d.personas.filter((p) => p.inspirador).map((p) => p.participanteId));
  const filas: FilaEntregaExcel[] = [];
  const ordenadas = [...d.entregas].sort((a, b) => a.participanteNombre.localeCompare(b.participanteNombre, 'es') || diaDe(a.misionId) - diaDe(b.misionId) || (a.entregadaAt ?? '').localeCompare(b.entregadaAt ?? ''));
  for (const e of ordenadas) {
    const p = perfil.get(e.participanteId);
    for (const paso of e.pasos ?? []) {
      const r = respuestaDelPaso(e, paso.id);
      if (!r) continue;
      const archivos = archivosDelPaso(e, paso.id);
      filas.push({
        persona: e.participanteNombre, correo: e.participanteEmail, genero: p?.genero ?? '', edad: p?.edad ?? '', nse: p?.nse ?? '', region: p?.region ?? '',
        inspirador: estrella.has(e.participanteId) ? 'Sí' : '',
        dia: diaDe(e.misionId), mision: e.misionTitulo, paso: paso.titulo, tipo: NOMBRE_TIPO[paso.tipo] ?? paso.tipo,
        respuesta: lineaDeRespuesta(paso, r, archivos),
        fotos: 'fotos' in r ? r.fotos.length : 0,
        archivos: archivos.map((a) => a.ruta).join('\n'),
        entrego: fechaLargaMx(e.entregadaAt),
      });
    }
  }
  return filas;
}

const TEAL = 'FF0F3D4C';

function hojaConTabla(ws: any, titulo: string, subtitulo: string, columnas: { titulo: string; ancho: number }[], filas: (string | number)[][]) {
  ws.mergeCells(1, 1, 1, columnas.length);
  ws.getCell(1, 1).value = titulo;
  ws.getCell(1, 1).font = { bold: true, size: 14, color: { argb: TEAL } };
  ws.getRow(1).height = 24;
  ws.mergeCells(2, 1, 2, columnas.length);
  ws.getCell(2, 1).value = subtitulo;
  ws.getCell(2, 1).font = { size: 10, color: { argb: 'FF6B7280' } };
  const ENCABEZADO = 4;
  columnas.forEach((c, i) => {
    const celda = ws.getCell(ENCABEZADO, i + 1);
    celda.value = c.titulo;
    celda.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    celda.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TEAL } };
    celda.alignment = { vertical: 'middle', wrapText: true };
    ws.getColumn(i + 1).width = c.ancho;
  });
  ws.getRow(ENCABEZADO).height = 22;
  ws.views = [{ state: 'frozen', xSplit: 1, ySplit: ENCABEZADO }];
  const borde = { style: 'hair' as const, color: { argb: 'FFE5E7EB' } };
  filas.forEach((fila, r) => {
    fila.forEach((v, i) => {
      const celda = ws.getCell(ENCABEZADO + 1 + r, i + 1);
      celda.value = v === '' ? null : v;
      celda.border = { top: borde, bottom: borde, left: borde, right: borde };
      celda.alignment = { vertical: 'top', wrapText: typeof v === 'string' && (v.length > 40 || v.includes('\n')) };
    });
  });
}

/** El libro completo: Entregas, Personas y Misiones. ExcelJS se inyecta (en el navegador se importa aparte; en Node, la prueba lo pasa). */
export function armarLibroPrework(ExcelJS: any, d: DatosExcelPrework): any {
  const hoy = d.hoy ?? hoyMexico();
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Hub Sapience';
  wb.created = new Date();
  const contexto = `${d.proyecto ? `${d.proyecto} · ` : ''}Prework «${d.estudio}» · ${fechaLargaMx(new Date().toISOString(), false)}`;

  const filas = filasDeEntregas(d);
  hojaConTabla(wb.addWorksheet('Entregas'), 'Entregas del prework', `${contexto} · ${d.entregas.length} entrega${d.entregas.length === 1 ? '' : 's'}, una fila por paso contestado`,
    [
      { titulo: 'Persona', ancho: 22 }, { titulo: 'Correo', ancho: 26 }, { titulo: 'Género', ancho: 10 }, { titulo: 'Edad', ancho: 10 }, { titulo: 'NSE', ancho: 7 }, { titulo: 'Región', ancho: 12 },
      { titulo: 'Inspirador', ancho: 10 }, { titulo: 'Día', ancho: 6 }, { titulo: 'Misión', ancho: 28 }, { titulo: 'Paso', ancho: 34 }, { titulo: 'Tipo', ancho: 12 },
      { titulo: 'Respuesta', ancho: 60 }, { titulo: 'Fotos', ancho: 7 }, { titulo: 'Archivos', ancho: 30 }, { titulo: 'Entregó', ancho: 24 },
    ],
    filas.map((f) => [f.persona, f.correo, f.genero, f.edad, f.nse, f.region, f.inspirador, f.dia, f.mision, f.paso, f.tipo, f.respuesta, f.fotos, f.archivos, f.entrego]));

  const seguimiento = armarSeguimiento(d.personas, d.misiones, d.entregas.map((e) => ({ participanteId: e.participanteId, misionId: e.misionId })), hoy);
  const perfil = new Map(d.perfiles.map((p) => [p.participanteId, p]));
  hojaConTabla(wb.addWorksheet('Personas'), 'Personas', `${contexto} · ${seguimiento.resumen.personas} persona${seguimiento.resumen.personas === 1 ? '' : 's'}`,
    [
      { titulo: 'Nombre', ancho: 22 }, { titulo: 'Correo', ancho: 26 }, { titulo: 'Género', ancho: 10 }, { titulo: 'Edad', ancho: 10 }, { titulo: 'NSE', ancho: 7 }, { titulo: 'Región', ancho: 12 },
      { titulo: 'Situación', ancho: 12 }, { titulo: 'Entregadas', ancho: 11 }, { titulo: 'Abiertas', ancho: 9 }, { titulo: 'Entró el', ancho: 12 }, { titulo: 'Última actividad', ancho: 24 },
      { titulo: 'Inspirador', ancho: 10 }, { titulo: 'Estado', ancho: 12 },
    ],
    seguimiento.filas.map((f) => {
      const p = perfil.get(f.participanteId);
      return [f.nombre, f.email, p?.genero ?? '', p?.edad ?? '', p?.nse ?? '', p?.region ?? '', ETIQUETA_SITUACION[f.situacion], f.entregadas, f.abiertas, f.fechaInicio ? fechaCorta(f.fechaInicio) : '', fechaLargaMx(f.ultimaActividad), f.inspirador ? 'Sí' : '', f.estadoParticipacion];
    }));

  const misiones = [...d.misiones].sort((a, b) => a.dia - b.dia || a.orden - b.orden);
  hojaConTabla(wb.addWorksheet('Misiones'), 'Misiones', `${contexto} · ${misiones.length} misi${misiones.length === 1 ? 'ón' : 'ones'}`,
    [{ titulo: 'Día', ancho: 6 }, { titulo: 'Misión', ancho: 32 }, { titulo: 'Estado', ancho: 11 }, { titulo: 'Pasos', ancho: 40 }, { titulo: 'Entregas', ancho: 9 }, { titulo: 'Personas', ancho: 9 }],
    misiones.map((m) => [m.dia, m.titulo, m.estado, m.pasos.length ? resumenDePasos(m.pasos) : '', m.entregas, m.personas]));

  return wb;
}

/** Arma el Excel en el navegador y lo descarga. */
export async function descargarExcelPrework(d: DatosExcelPrework, nombre: string): Promise<{ filas: number }> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = armarLibroPrework(ExcelJS, d);
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return { filas: filasDeEntregas(d).length };
}
