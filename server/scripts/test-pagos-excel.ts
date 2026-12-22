// Pruebas de lo que suman las cifras de arriba y del Excel de Pagos de management (src/lib/pagosManagement/exportar.ts, totalesDePersonas en reparto.ts y
// src/components/pagosManagement/excel.ts): los renglones de cada hoja salen con las mismas cuentas que la pantalla, y el Excel real (exceljs) trae
// sus hojas, encabezados, formatos y totales con fórmulas que suman justo los renglones de la tabla. Todos los datos son inventados.
// uso: node server/node_modules/.bin/tsx server/scripts/test-pagos-excel.ts
//      GUARDAR_EN=<carpeta> … además deja los tres Excel de ejemplo en esa carpeta, para abrirlos y verlos.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { armarLibroPagos, posiciones, type DatosExcelPagos } from '../../src/components/pagosManagement/excel';
import {
  filasDeDeals, filasDeProyectos, filasDeProyectosPorDeal, filasDeReparto, monedasDe, monedasDePersonas, nombreDelExcel, textoDeFiltros,
} from '../../src/lib/pagosManagement/exportar';
import { SIN_FECHA, TODOS, claveDePersona } from '../../src/lib/pagosManagement/filtros';
import {
  acumuladoPorPersona, resumenDeDeal, totalesDeDeals, totalesDePersonas, totalesPorMoneda,
  type DealManagement, type Moneda, type PersonaReparto, type ProyectoManagement, type RubroPresupuesto,
} from '../../src/lib/pagosManagement/reparto';

let n = 0;
let fallas = 0;
async function prueba(nombre: string, fn: () => void | Promise<void>) {
  n++;
  try {
    await fn();
    console.log(`ok   ${nombre}`);
  } catch (e) {
    fallas++;
    const { actual, expected } = e as { actual?: unknown; expected?: unknown };
    const detalle = actual !== undefined || expected !== undefined ? ` (salió ${JSON.stringify(actual)}, se esperaba ${JSON.stringify(expected)})` : '';
    console.log(`FALLA ${nombre}: ${process.env.VERBOSO ? (e as Error).stack : (e as Error).message.split('\n')[0]}${detalle}`);
  }
}

// ── Datos inventados ─────────────────────────────────────────────────────────
const persona = (nombre: string, porcentaje: number, externo = false): PersonaReparto => (
  { userId: externo ? null : `u-${nombre.split(' ')[0].toLowerCase()}`, nombre, externo, porcentaje }
);
const proyecto = (codigo: string, o: {
  monto: number | null; moneda?: Moneda; personas?: PersonaReparto[]; cliente?: string; deal?: string; dealId?: string; inicio?: string; eliminado?: boolean; rubros?: RubroPresupuesto[];
}): ProyectoManagement => ({
  repartoId: `r-${codigo}`, projectId: o.eliminado ? null : `p-${codigo}`, codigo, nombre: `Estudio ${codigo}`, cliente: o.cliente ?? 'Marca Ejemplo', inicio: o.inicio,
  dealNombre: o.deal, rubrosDeal: {}, monedaDeal: o.moneda ?? 'MXN', rubros: o.rubros ?? [{ rubro: 'Management', monto: o.monto }], moneda: o.moneda ?? 'MXN',
  personas: o.personas ?? [], eliminado: !!o.eliminado, dealId: o.dealId ?? null,
});

const ANA = 'Ana Ejemplo';
const BETO = 'Beto Ejemplo';
const CARLA = 'Carla Externa';
const PROYECTOS: ProyectoManagement[] = [
  // Dos rubros: 20,000 de Management y 5,000 de Moderación; mitad y mitad.
  proyecto('EJ-001', { monto: null, rubros: [{ rubro: 'Management', monto: 20_000 }, { rubro: 'Moderación', monto: 5_000 }], personas: [persona(ANA, 50), persona(BETO, 50)], deal: 'Deal Uno', dealId: 'd-1', inicio: '2026-03-10' }),
  // Falta repartir 40 %.
  proyecto('EJ-002', { monto: 10_000, personas: [persona(ANA, 60)], deal: 'Deal Dos', inicio: '2026-05-02', cliente: 'Café Ejemplar' }),
  // Se pasa: 120 % de 5,000.
  proyecto('EJ-003', { monto: 5_000, personas: [persona(BETO, 70), persona(CARLA, 50, true)], deal: 'Deal Tres', dealId: 'd-2', inicio: '2026-06-15' }),
  // En dólares.
  proyecto('EJ-004', { monto: 2_000, moneda: 'USD', personas: [persona(CARLA, 100, true)], deal: 'Deal Cuatro', dealId: 'd-3', inicio: '2026-07-01' }),
  // Sin monto, sin deal y sin nadie.
  proyecto('EJ-005', { monto: null, inicio: '2026-08-20' }),
  // Proyecto eliminado después de repartir.
  proyecto('EJ-006', { monto: 3_000, personas: [persona(ANA, 100)], deal: 'Deal Seis', inicio: '2026-02-01', eliminado: true }),
  // Tercios: 33.333334 + 33.333333 + 33.333333 = 100.
  proyecto('EJ-007', { monto: 1_000, personas: [persona(ANA, 33.333334), persona(BETO, 33.333333), persona(CARLA, 33.333333, true)], deal: 'Deal Siete', inicio: '2026-09-09' }),
];
const porCodigo = (codigo: string) => filasDeProyectos(PROYECTOS).find((f) => f.codigo === codigo)!;

const DEALS: DealManagement[] = [
  { dealId: 'd-1', nombre: 'Deal Uno', cliente: 'Marca Ejemplo', moneda: 'MXN', cotizado: 30_000, unidades: [{ precio: 2_000, cantidad: 15 }], inicio: '2026-03-01' },
  { dealId: 'd-2', nombre: 'Deal Tres', cliente: 'Marca Ejemplo', moneda: 'MXN', cotizado: 4_000, unidades: [], inicio: '2026-06-01' },
  { dealId: 'd-3', nombre: 'Deal Cuatro', cliente: 'Marca Ejemplo', moneda: 'USD', cotizado: 2_000, unidades: [{ precio: 1_000, cantidad: 2 }], inicio: '2026-06-20' },
];
const RESUMENES = DEALS.map((d) => resumenDeDeal(d, PROYECTOS, []));
const AHORA = new Date('2026-12-21T20:05:00Z'); // 14:05 en la Ciudad de México

const sumaPor = <F,>(filas: F[], moneda: (f: F) => Moneda, valor: (f: F) => number, m: Moneda) =>
  Math.round(filas.filter((f) => moneda(f) === m).reduce((s, f) => s + valor(f), 0) * 100) / 100;

// ── Renglones ────────────────────────────────────────────────────────────────
await prueba('cada proyecto sale con su presupuesto, lo repartido, lo que falta, el porcentaje y el estado, con las cuentas de la pantalla', () => {
  const uno = porCodigo('EJ-001');
  assert.equal(uno.presupuesto, 25_000);
  assert.equal(uno.repartido, 25_000);
  assert.equal(uno.porRepartir, 0);
  assert.equal(uno.porcentaje, 1);
  assert.equal(uno.estado, 'completo');
  assert.equal(uno.rubros, 'Management + Moderación');
  assert.deepEqual(uno.personas.map((x) => [x.nombre, x.porcentaje, x.monto]), [[ANA, 50, 12_500], [BETO, 50, 12_500]]);

  const dos = porCodigo('EJ-002');
  assert.deepEqual([dos.presupuesto, dos.repartido, dos.porRepartir, dos.porcentaje, dos.estado], [10_000, 6_000, 4_000, 0.6, 'incompleto']);
  const tres = porCodigo('EJ-003');
  assert.deepEqual([tres.presupuesto, tres.repartido, tres.porRepartir, tres.porcentaje, tres.estado], [5_000, 6_000, 0, 1.2, 'excedido'], 'lo de más no se resta de lo que falta');
  const cinco = porCodigo('EJ-005');
  assert.deepEqual([cinco.presupuesto, cinco.repartido, cinco.porRepartir, cinco.estado, cinco.deal], [0, 0, 0, 'sinRepartir', undefined]);
  assert.equal(porCodigo('EJ-006').eliminado, true);
  const siete = porCodigo('EJ-007');
  assert.deepEqual([siete.repartido, siete.porRepartir, siete.porcentaje, siete.estado], [1_000, 0, 1, 'completo']);
  assert.equal(Math.round(siete.personas.reduce((s, x) => s + x.monto, 0) * 100) / 100, 1_000, 'los tercios suman el presupuesto exacto');
});

await prueba('los renglones de proyectos suman lo mismo que las cifras de arriba, por moneda', () => {
  const filas = filasDeProyectos(PROYECTOS);
  const t = totalesPorMoneda(PROYECTOS);
  for (const m of ['MXN', 'USD'] as Moneda[]) {
    assert.equal(sumaPor(filas, (f) => f.moneda, (f) => f.presupuesto, m), t.presupuestado[m], `presupuestado ${m}`);
    assert.equal(sumaPor(filas, (f) => f.moneda, (f) => f.repartido, m), t.repartido[m], `repartido ${m}`);
    assert.equal(sumaPor(filas, (f) => f.moneda, (f) => f.porRepartir, m), t.porRepartir[m], `por repartir ${m}`);
  }
  assert.deepEqual(monedasDe(filas), ['MXN', 'USD']);
  assert.deepEqual(monedasDe([]), ['MXN']);
});

await prueba('el reparto por persona: un renglón por persona y proyecto, por persona y del más reciente al más viejo, y solo la elegida si hay filtro', () => {
  const todos = filasDeReparto(PROYECTOS);
  assert.equal(todos.length, 10);
  assert.deepEqual(todos.map((f) => `${f.persona.split(' ')[0]} ${f.codigo}`), [
    'Ana EJ-007', 'Ana EJ-002', 'Ana EJ-001', 'Ana EJ-006',
    'Beto EJ-007', 'Beto EJ-003', 'Beto EJ-001',
    'Carla EJ-007', 'Carla EJ-004', 'Carla EJ-003',
  ]);
  const dos = todos.find((f) => f.codigo === 'EJ-002')!;
  assert.deepEqual([dos.porcentaje, dos.monto, dos.moneda, dos.cliente, dos.deal], [0.6, 6_000, 'MXN', 'Café Ejemplar', 'Deal Dos']);

  const soloAna = filasDeReparto(PROYECTOS, new Set(['u-ana']));
  assert.deepEqual(soloAna.map((f) => f.codigo), ['EJ-007', 'EJ-002', 'EJ-001', 'EJ-006']);
  const claveCarla = claveDePersona({ userId: null, nombre: CARLA });
  const soloCarla = filasDeReparto(PROYECTOS, new Set([claveCarla]));
  assert.deepEqual(soloCarla.map((f) => f.codigo), ['EJ-007', 'EJ-004', 'EJ-003']);
  // Lo que le toca a cada una en el reparto es lo mismo que su acumulado (la cuarta cifra de arriba).
  const acumulados = acumuladoPorPersona(PROYECTOS);
  for (const [clave, filas] of [['u-ana', soloAna], [claveCarla, soloCarla]] as const) {
    const a = acumulados.find((x) => x.clave === clave)!;
    for (const m of ['MXN', 'USD'] as Moneda[]) assert.equal(sumaPor(filas, (f) => f.moneda, (f) => f.monto, m), a.porMoneda[m], `${clave} ${m}`);
  }
});

await prueba('los deals salen con lo cotizado, lo repartido y lo que falta (sin restar lo de más), y sus proyectos con lo que se lleva cada uno', () => {
  const filas = filasDeDeals(RESUMENES);
  const [uno, tres, cuatro] = filas;
  assert.deepEqual([uno.cotizado, uno.repartido, uno.porAsignar, uno.estado, uno.proyectos], [30_000, 20_000, 10_000, 'parcial', ['EJ-001']]);
  assert.ok(Math.abs(uno.porcentaje - 2 / 3) < 1e-9);
  assert.deepEqual([tres.cotizado, tres.repartido, tres.porAsignar, tres.estado], [4_000, 5_000, 0, 'excedido']);
  assert.deepEqual([cuatro.moneda, cuatro.repartido, cuatro.porAsignar, cuatro.estado, cuatro.porcentaje], ['USD', 2_000, 0, 'completo', 1]);
  const t = totalesDeDeals(RESUMENES);
  for (const m of ['MXN', 'USD'] as Moneda[]) {
    assert.equal(sumaPor(filas, (f) => f.moneda, (f) => f.cotizado, m), t.cotizado[m]);
    assert.equal(sumaPor(filas, (f) => f.moneda, (f) => f.repartido, m), t.asignado[m]);
    assert.equal(sumaPor(filas, (f) => f.moneda, (f) => f.porAsignar, m), t.porAsignar[m]);
  }
  assert.deepEqual(filasDeProyectosPorDeal(RESUMENES).map((f) => [f.deal, f.codigo, f.monto, f.moneda, f.estado]), [
    ['Deal Uno', 'EJ-001', 20_000, 'MXN', 'completo'],
    ['Deal Tres', 'EJ-003', 5_000, 'MXN', 'excedido'],
    ['Deal Cuatro', 'EJ-004', 2_000, 'USD', 'completo'],
  ]);
});

await prueba('las cifras de la vista Personas: el acumulado de las que se ven, separado entre equipo y externas', () => {
  const acumulados = acumuladoPorPersona(PROYECTOS);
  const t = totalesDePersonas(acumulados);
  const repartido = totalesPorMoneda(PROYECTOS).repartido;
  assert.deepEqual(t.acumulado, repartido, 'sin filtros, el acumulado de todas es lo repartido');
  for (const m of ['MXN', 'USD', 'EUR'] as Moneda[]) assert.equal(Math.round((t.equipo[m] + t.externas[m]) * 100) / 100, t.acumulado[m]);
  assert.equal(t.externas.USD, 2_000);
  assert.equal(t.equipo.USD, 0);
  const soloAna = totalesDePersonas(acumulados.filter((a) => a.clave === 'u-ana'));
  // 12,500 + 6,000 + 3,000 y, de los tercios de 1,000, el centavo que sobra va a quien tiene la fracción más grande (ella: 33.333334 %).
  assert.deepEqual([soloAna.acumulado.MXN, soloAna.equipo.MXN, soloAna.externas.MXN], [21_833.34, 21_833.34, 0]);
  assert.deepEqual(monedasDePersonas(acumulados), ['MXN', 'USD']);
  assert.deepEqual(monedasDePersonas([]), ['MXN']);
});

await prueba('la línea de filtros del Excel dice el periodo o el año y solo lo que está puesto; el archivo se llama con la vista y la fecha', () => {
  assert.equal(textoDeFiltros({ periodo: '12m', anio: TODOS }), 'Periodo: últimos 12 meses');
  assert.equal(textoDeFiltros({ periodo: 'todo', anio: '2025', cliente: 'Marca Ejemplo', persona: ANA, estado: 'Completo', soloSinDeal: true, busqueda: '  estudio   uno ' }),
    'Año: 2025 · Cliente: Marca Ejemplo · Persona: Ana Ejemplo · Reparto: Completo · Solo proyectos sin deal · Búsqueda: «estudio uno»');
  assert.equal(textoDeFiltros({ periodo: 'anio', anio: SIN_FECHA, estadoDeal: 'Por asignar', busqueda: '   ' }), 'Año: sin fecha · Estado: Por asignar');
  assert.equal(textoDeFiltros({ periodo: '6m', anio: TODOS }), 'Periodo: últimos 6 meses');
  assert.equal(nombreDelExcel('proyectos', '2026-12-21'), 'Pagos de management - Proyectos - 2026-12-21.xlsx');
  assert.equal(nombreDelExcel('deals', '2026-12-21'), 'Pagos de management - Deals - 2026-12-21.xlsx');
});

// ── El Excel de verdad ───────────────────────────────────────────────────────
const ExcelJS = (await import('exceljs')).default;

/** Escribe el libro y lo vuelve a leer, como lo abriría Excel. */
async function idaYVuelta(d: DatosExcelPagos, nombre: string): Promise<any> {
  const wb = armarLibroPagos(ExcelJS, d);
  const buf = await wb.xlsx.writeBuffer();
  if (process.env.GUARDAR_EN) await wb.xlsx.writeFile(join(process.env.GUARDAR_EN, nombre));
  const leido = new ExcelJS.Workbook();
  await leido.xlsx.load(buf);
  return leido;
}

/** Hace la cuenta de una fórmula SUM o SUMIFS con las celdas de la hoja, sin creerle al resultado guardado. */
function evaluar(ws: any, formula: string): { valor: number; desde: number; hasta: number } {
  const suma = formula.match(/^SUM\(([A-Z]+)(\d+):\1(\d+)\)$/);
  const sumaSi = formula.match(/^SUMIFS\(([A-Z]+)(\d+):\1(\d+),([A-Z]+)(\d+):\4(\d+),"([^"]*)"\)$/);
  assert.ok(suma || sumaSi, `fórmula que no se esperaba: ${formula}`);
  const [col, desde, hasta] = suma ? [suma[1], Number(suma[2]), Number(suma[3])] : [sumaSi![1], Number(sumaSi![2]), Number(sumaSi![3])];
  if (sumaSi) assert.deepEqual([Number(sumaSi[5]), Number(sumaSi[6])], [desde, hasta], 'el criterio cubre los mismos renglones que lo que suma');
  let valor = 0;
  for (let r = desde; r <= hasta; r++) {
    if (sumaSi && String(ws.getCell(`${sumaSi[4]}${r}`).value ?? '') !== sumaSi[7]) continue;
    valor += Number(ws.getCell(`${col}${r}`).value ?? 0);
  }
  return { valor: Math.round(valor * 100) / 100, desde, hasta };
}

/** Revisa los totales de arriba de una hoja: cada fórmula suma justo los renglones de la tabla y su resultado guardado es el correcto. */
function revisarTotales(ws: any, pos: ReturnType<typeof posiciones>, columnas: number): Map<string, number> {
  const vistos = new Map<string, number>();
  for (let fila = pos.primerTotal; fila < pos.encabezado - 1; fila++) {
    const etiqueta = String(ws.getCell(fila, 1).value);
    for (let c = 2; c <= columnas; c++) {
      // Se lee el modelo de la celda y no `.value`: al leer, exceljs tira de `.value` un resultado guardado que vale cero (su copia omite lo
      // «falso»), aunque el archivo sí lo trae (<v>0</v>) y Excel lo muestra.
      const v = ws.getCell(fila, c).model as { formula?: string; result?: number };
      if (!v?.formula) continue;
      const { valor, desde, hasta } = evaluar(ws, v.formula);
      assert.deepEqual([desde, hasta], [pos.primerDato, pos.ultimoDato], `${etiqueta}: la fórmula cubre la tabla entera`);
      assert.equal(v.result, valor, `${etiqueta} ${ws.getCell(pos.encabezado, c).value}: resultado guardado = cuenta de la hoja`);
      vistos.set(`${etiqueta} | ${ws.getCell(pos.encabezado, c).value}`, valor);
    }
  }
  return vistos;
}

await prueba('Excel de Proyectos: dos hojas, título, fecha y filtros, totales por moneda que dan las cifras de la pantalla, encabezado, formatos, filtro y paneles fijos', async () => {
  const visibles = PROYECTOS;
  const wb = await idaYVuelta({
    vista: 'proyectos', filtros: textoDeFiltros({ periodo: '12m', anio: TODOS }), total: 9, proyectos: visibles, ahora: AHORA,
  }, 'Pagos de management - Proyectos.xlsx');
  assert.deepEqual(wb.worksheets.map((w: any) => w.name), ['Proyectos', 'Reparto por persona']);
  const ws = wb.getWorksheet('Proyectos');
  assert.equal(ws.getCell('A1').value, 'Pagos de management · Proyectos');
  assert.equal(ws.getCell('A2').value, 'Exportado el 21 de diciembre de 2026 a las 14:05 · 7 de 9 proyectos');
  assert.equal(ws.getCell('A3').value, 'Periodo: últimos 12 meses');
  const pos = posiciones(2, 2, 7);
  assert.deepEqual([pos.encabezado, pos.primerDato, pos.ultimoDato], [8, 9, 15]);
  assert.deepEqual(ws.getRow(pos.encabezado).values.slice(1), ['Código', 'Proyecto', 'Cliente', 'Deal', 'Inicio', 'Rubros', 'Moneda', 'Presupuesto', 'Repartido', 'Por repartir', '% repartido', 'Reparto', 'Personas']);
  assert.deepEqual([ws.getCell(pos.primerTotal, 1).value, ws.getCell(pos.primerTotal + 1, 1).value], ['Total en pesos', 'Total en dólares']);

  const totales = revisarTotales(ws, pos, 13);
  const t = totalesPorMoneda(visibles);
  assert.equal(totales.get('Total en pesos | Presupuesto'), t.presupuestado.MXN);
  assert.equal(totales.get('Total en pesos | Repartido'), t.repartido.MXN);
  assert.equal(totales.get('Total en pesos | Por repartir'), t.porRepartir.MXN);
  assert.equal(totales.get('Total en dólares | Presupuesto'), t.presupuestado.USD);
  assert.equal(ws.getCell(pos.primerTotal, 8).numFmt, '"$"#,##0.00;-"$"#,##0.00;"–"');
  assert.equal(ws.getCell(pos.primerTotal + 1, 8).numFmt, '"USD "#,##0.00;-"USD "#,##0.00;"–"');

  // El renglón de EJ-002 (segundo de la lista): números de verdad, con su formato.
  const r = pos.primerDato + 1;
  assert.equal(ws.getCell(r, 1).value, 'EJ-002');
  assert.equal(ws.getCell(r, 8).value, 10_000);
  assert.equal(ws.getCell(r, 10).value, 4_000);
  assert.equal(ws.getCell(r, 11).value, 0.6);
  assert.equal(ws.getCell(r, 11).numFmt, '0.0%');
  assert.equal(ws.getCell(r, 12).value, 'Incompleto');
  assert.equal(ws.getCell(r, 13).value, 'Ana Ejemplo 60 %');
  const inicio = ws.getCell(r, 5).value as Date;
  assert.ok(inicio instanceof Date, 'la fecha es fecha, no texto');
  assert.equal(inicio.toISOString().slice(0, 10), '2026-05-02');
  assert.equal(ws.getCell(r, 5).numFmt, 'dd/mm/yyyy');
  // EJ-004 en dólares lleva su formato; EJ-005 dice «Sin deal»; EJ-006 avisa que se eliminó.
  assert.equal(ws.getCell(pos.primerDato + 3, 8).numFmt, '"USD "#,##0.00;-"USD "#,##0.00;"–"');
  assert.equal(ws.getCell(pos.primerDato + 4, 4).value, 'Sin deal');
  assert.equal(ws.getCell(pos.primerDato + 5, 2).value, 'Estudio EJ-006 (proyecto eliminado)');
  assert.equal(ws.getCell(pos.primerDato + 2, 13).value, 'Beto Ejemplo 70 %, Carla Externa 50 % (externa)');

  assert.equal(ws.autoFilter, 'A8:M15');
  // Fijos el título, los totales y los encabezados; ninguna columna (Excel cortaría el título en la línea fija).
  assert.deepEqual([ws.views[0].state, ws.views[0].xSplit || 0, ws.views[0].ySplit], ['frozen', 0, 8]);
  // Los encabezados que no son de texto van al centro (el botón del filtro está a la derecha); los montos, a la derecha.
  assert.equal(ws.getCell(pos.encabezado, 2).alignment.horizontal, 'left');
  assert.equal(ws.getCell(pos.encabezado, 8).alignment.horizontal, 'center');
  assert.equal(ws.getCell(pos.primerDato, 8).alignment.horizontal, 'right');
  assert.equal(ws.getCell(pos.primerDato, 7).alignment.horizontal, 'center', 'la moneda, al centro');
  assert.equal(ws.getCell(pos.encabezado, 1).font.name, 'Arial');
  assert.equal(ws.getCell(pos.primerDato, 1).font.name, 'Arial');

  const reparto = wb.getWorksheet('Reparto por persona');
  assert.equal(reparto.getCell('A2').value, 'Exportado el 21 de diciembre de 2026 a las 14:05 · Lo que le toca a cada persona en los 7 proyectos exportados');
  const posR = posiciones(2, 2, 10);
  assert.deepEqual(reparto.getRow(posR.encabezado).values.slice(1), ['Persona', 'Tipo', 'Código', 'Proyecto', 'Cliente', 'Deal', 'Inicio', 'Moneda', '%', 'Le toca']);
  const totalesR = revisarTotales(reparto, posR, 10);
  assert.equal(totalesR.get('Total en pesos | Le toca'), t.repartido.MXN, 'lo que le toca a todas = lo repartido');
});

await prueba('Excel de Proyectos con una persona elegida: el reparto trae solo lo suyo y su total es la cuarta cifra de arriba', async () => {
  const visibles = PROYECTOS.filter((p) => p.personas.some((x) => x.userId === 'u-beto'));
  const wb = await idaYVuelta({
    vista: 'proyectos', filtros: textoDeFiltros({ periodo: '12m', anio: TODOS, persona: BETO }), total: 7, proyectos: visibles, persona: { clave: 'u-beto', nombre: BETO }, ahora: AHORA,
  }, 'Pagos de management - Proyectos (Beto).xlsx');
  const ws = wb.getWorksheet('Proyectos');
  assert.equal(ws.getCell('A2').value, 'Exportado el 21 de diciembre de 2026 a las 14:05 · 3 de 7 proyectos');
  assert.equal(ws.getCell('A3').value, 'Periodo: últimos 12 meses · Persona: Beto Ejemplo');
  const reparto = wb.getWorksheet('Reparto por persona');
  assert.equal(reparto.getCell('A2').value, 'Exportado el 21 de diciembre de 2026 a las 14:05 · Lo que le toca a Beto Ejemplo en los 3 proyectos exportados');
  const pos = posiciones(2, 1, 3);
  const nombres = [pos.primerDato, pos.primerDato + 1, pos.ultimoDato].map((r) => reparto.getCell(r, 1).value);
  assert.deepEqual(nombres, [BETO, BETO, BETO]);
  const totales = revisarTotales(reparto, pos, 10);
  const cuarta = acumuladoPorPersona(visibles).find((a) => a.clave === 'u-beto')!.porMoneda.MXN;
  assert.equal(totales.get('Total en pesos | Le toca'), cuarta);
});

await prueba('Excel de Deals: lo cotizado, lo repartido y lo que falta por moneda dan las cifras de la pantalla; la segunda hoja lista los proyectos de cada deal', async () => {
  const wb = await idaYVuelta({
    vista: 'deals', filtros: textoDeFiltros({ periodo: 'todo', anio: TODOS, estadoDeal: 'Por asignar' }), total: 3, deals: RESUMENES, ahora: AHORA,
  }, 'Pagos de management - Deals.xlsx');
  assert.deepEqual(wb.worksheets.map((w: any) => w.name), ['Deals', 'Proyectos por deal']);
  const ws = wb.getWorksheet('Deals');
  assert.equal(ws.getCell('A2').value, 'Exportado el 21 de diciembre de 2026 a las 14:05 · 3 deals');
  const pos = posiciones(2, 2, 3);
  assert.deepEqual(ws.getRow(pos.encabezado).values.slice(1), ['Deal', 'Cliente', 'Aprobado', 'Moneda', 'Cotizado', 'Cómo se cotizó', 'Repartido en proyectos', 'Por asignar', '% repartido', 'Estado', 'Proyectos']);
  const totales = revisarTotales(ws, pos, 11);
  const t = totalesDeDeals(RESUMENES);
  assert.equal(totales.get('Total en pesos | Cotizado'), t.cotizado.MXN);
  assert.equal(totales.get('Total en pesos | Repartido en proyectos'), t.asignado.MXN);
  assert.equal(totales.get('Total en pesos | Por asignar'), t.porAsignar.MXN);
  assert.equal(totales.get('Total en dólares | Cotizado'), t.cotizado.USD);
  assert.equal(ws.getCell(pos.primerDato, 6).value, '15 × $2,000');
  assert.equal(ws.getCell(pos.primerDato + 1, 10).value, 'Se pasa');
  const proyectos = wb.getWorksheet('Proyectos por deal');
  const posP = posiciones(2, 2, 3);
  assert.deepEqual(proyectos.getRow(posP.encabezado).values.slice(1), ['Deal', 'Cliente', 'Código', 'Inicio', 'Moneda', 'Se lleva', 'Reparto']);
  revisarTotales(proyectos, posP, 7);
});

await prueba('Excel de Personas: una columna por moneda, totales de todas, del equipo y de las externas iguales a las cifras de la pantalla, y el detalle solo de las que se ven', async () => {
  const visibles = acumuladoPorPersona(PROYECTOS).filter((a) => a.nombre !== BETO);
  const wb = await idaYVuelta({
    vista: 'personas', filtros: textoDeFiltros({ periodo: '12m', anio: TODOS, busqueda: 'a' }), total: 3, personas: visibles, proyectos: PROYECTOS, ahora: AHORA,
  }, 'Pagos de management - Personas.xlsx');
  assert.deepEqual(wb.worksheets.map((w: any) => w.name), ['Personas', 'Reparto por persona']);
  const ws = wb.getWorksheet('Personas');
  assert.equal(ws.getCell('A2').value, 'Exportado el 21 de diciembre de 2026 a las 14:05 · 2 de 3 personas');
  const pos = posiciones(2, 3, 2);
  assert.deepEqual(ws.getRow(pos.encabezado).values.slice(1), ['Persona', 'Tipo', 'Proyectos', 'Acumulado MXN', 'Acumulado USD']);
  const totales = revisarTotales(ws, pos, 5);
  const t = totalesDePersonas(visibles);
  assert.equal(totales.get('Total | Acumulado MXN'), t.acumulado.MXN);
  assert.equal(totales.get('Equipo | Acumulado MXN'), t.equipo.MXN);
  assert.equal(totales.get('Externas | Acumulado MXN'), t.externas.MXN);
  assert.equal(totales.get('Externas | Acumulado USD'), t.externas.USD);
  const reparto = wb.getWorksheet('Reparto por persona');
  const filas = filasDeReparto(PROYECTOS, new Set(visibles.map((a) => a.clave)));
  const posR = posiciones(2, 2, filas.length);
  const nombres = new Set<string>();
  for (let r = posR.primerDato; r <= posR.ultimoDato; r++) nombres.add(String(reparto.getCell(r, 1).value));
  assert.deepEqual([...nombres], [ANA, CARLA], 'Beto no se ve, así que no está en el detalle');
  revisarTotales(reparto, posR, 10);
});

await prueba('Excel sin nada que mostrar: dice que no hay y no lleva totales ni filtro', async () => {
  const wb = await idaYVuelta({ vista: 'proyectos', filtros: 'Periodo: todo', total: 5, proyectos: [], ahora: AHORA }, 'vacio.xlsx');
  const ws = wb.getWorksheet('Proyectos');
  const pos = posiciones(2, 0, 0);
  assert.equal(ws.getCell(pos.primerDato, 1).value, 'No hay proyectos con estos filtros.');
  assert.equal(ws.getCell(pos.primerTotal, 2).value, null);
  assert.ok(!ws.autoFilter, 'sin renglones no hay filtro');
});

console.log(fallas ? `\n${fallas} de ${n} pruebas fallaron` : `\nlas ${n} pruebas pasaron`);
process.exit(fallas ? 1 : 0);
