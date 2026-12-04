// Pruebas de lo que se agregó a «Dinámicas» de Tools: duplicar actividades y dinámicas (sin respuestas), ver lo que contestó cada persona y agrupar los resultados
// (todos juntos, por persona, por sesión o por muestra). Primero la lógica pura (nombres de copia, respuesta en palabras, qué opciones de agrupar hay, qué actividades de
// otras dinámicas son «la misma», las tablas de comparación) y luego los endpoints de punta a punta contra una base en memoria (PGlite) con las tablas de
// add-dinamicas-tables.ts. Todos los datos son inventados.
// uso: node server/node_modules/.bin/tsx server/scripts/test-dinamicas-copias.ts
process.env.STRICT_OUTPUT = 'true'; // que cualquier salida que no calce con su esquema truene aquí, no en producción
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pool } from '../compat';
import { ZiteError } from '../compat/errors';
import { nombreDeCopia, tituloDeActividadCopiada } from '../../src/lib/dinamicas/copiar';
import { promedioDe, verRespuesta } from '../../src/lib/dinamicas/respuestas';
import { agrupacionValida, opcionesDeAgrupar } from '../../src/lib/dinamicas/agrupar';
import { compararGrupos, compararMuestras } from '../../src/lib/dinamicas/comparar';
import { baseDeCodigo } from '../../src/lib/dinamicas/codigo';
import { resumir, type ResumenCalificar } from '../../src/lib/dinamicas/resumen';
import { normalizarConfig } from '../../src/lib/dinamicas/validar';
import type { ConfigCalificar, ConfigElegir, ConfigOrdenar } from '../../src/lib/dinamicas/tipos';
import createDinamica from '../../src/api/createDinamica';
import duplicateDinamica from '../../src/api/duplicateDinamica';
import duplicateDinamicaActividad from '../../src/api/duplicateDinamicaActividad';
import getDinamicaDetalle from '../../src/api/getDinamicaDetalle';
import getDinamicaRespuestas from '../../src/api/getDinamicaRespuestas';
import getDinamicaRespuestasDePersona from '../../src/api/getDinamicaRespuestasDePersona';
import getDinamicaResultados from '../../src/api/getDinamicaResultados';
import getDinamicaResultadosPorSesion from '../../src/api/getDinamicaResultadosPorSesion';
import joinDinamica from '../../src/api/joinDinamica';
import saveDinamicaActividad from '../../src/api/saveDinamicaActividad';
import setDinamicaActividadEstado from '../../src/api/setDinamicaActividadEstado';
import submitDinamicaRespuesta from '../../src/api/submitDinamicaRespuesta';

let n = 0;
let fallas = 0;
async function prueba(nombre: string, fn: () => void | Promise<void>) {
  n++;
  try {
    await fn();
    console.log(`ok   ${nombre}`);
  } catch (e) {
    fallas++;
    console.log(`FALLA ${nombre}: ${process.env.VERBOSO ? (e as Error).message : (e as Error).message.split('\n')[0]}`);
  }
}
const configOk = <T>(tipo: Parameters<typeof normalizarConfig>[0], entrada: unknown): T => {
  const r = normalizarConfig(tipo, entrada);
  if (r.ok === false) assert.fail(r.motivo);
  return (r as unknown as { valor: T }).valor;
};

const cElegir = configOk<ConfigElegir>('elegir', { opciones: ['Mango', 'Piña', 'Fresa'], multiple: true });
const cOrdenar = configOk<ConfigOrdenar>('ordenar', { opciones: ['A', 'B', 'C', 'D'] });
const cOrdenarTop = configOk<ConfigOrdenar>('ordenar', { opciones: ['A', 'B', 'C', 'D'], top: 2 });
const cCalificar = configOk<ConfigCalificar>('calificar', { muestras: ['Muestra A', 'Muestra B'], atributos: [{ label: 'Dulzor' }, { label: 'Amargor' }], min: 0, max: 10 });
const cUnaMuestra = configOk<ConfigCalificar>('calificar', { muestras: ['Única'], atributos: [{ label: 'Sabor' }], min: 1, max: 5, formato: 'estrellas' });

// ── nombre de la copia ───────────────────────────────────────────────────────
await prueba('el nombre de una copia es «X (copia)»; si ya existe, «X (copia 2)», «X (copia 3)»…', () => {
  assert.equal(nombreDeCopia('Grupo 1', [], 120), 'Grupo 1 (copia)');
  assert.equal(nombreDeCopia('Grupo 1', ['Grupo 1', 'Grupo 1 (copia)'], 120), 'Grupo 1 (copia 2)');
  assert.equal(nombreDeCopia('Grupo 1', ['Grupo 1 (copia)', 'Grupo 1 (copia 2)'], 120), 'Grupo 1 (copia 3)');
  assert.equal(nombreDeCopia('Grupo 1', ['Grupo 1 (copia 2)'], 120), 'Grupo 1 (copia)', 'se rellena el hueco más bajo');
});
await prueba('copiar una copia no apila sufijos: «X (copia)» da «X (copia 2)», no «X (copia) (copia)»', () => {
  assert.equal(nombreDeCopia('Grupo 1 (copia)', ['Grupo 1', 'Grupo 1 (copia)'], 120), 'Grupo 1 (copia 2)');
  assert.equal(nombreDeCopia('Grupo 1 (copia 2)', ['Grupo 1', 'Grupo 1 (copia)', 'Grupo 1 (copia 2)'], 120), 'Grupo 1 (copia 3)');
  assert.equal(nombreDeCopia('Grupo 1 (Copia 7)', [], 120), 'Grupo 1 (copia)');
});
await prueba('al buscar si el nombre ya existe no importan los acentos, las mayúsculas ni los espacios de más; el nombre se limpia', () => {
  assert.equal(nombreDeCopia('Sesión  de Café', ['SESION DE CAFE (COPIA)'], 120), 'Sesión de Café (copia 2)');
  assert.equal(nombreDeCopia('   Grupo   1  ', [], 120), 'Grupo 1 (copia)');
});
await prueba('el nombre no pasa del máximo: se recorta el nombre, nunca el sufijo', () => {
  const largo = 'x'.repeat(120);
  const a = nombreDeCopia(largo, [], 120);
  assert.equal(a.length, 120);
  assert.ok(a.endsWith(' (copia)'));
  const b = nombreDeCopia(largo, [a], 120);
  assert.equal(b.length, 120);
  assert.ok(b.endsWith(' (copia 2)'));
  assert.notEqual(a, b);
  assert.equal(nombreDeCopia('', [], 120), '(copia)', 'sin nombre no truena');
  assert.equal(nombreDeCopia('Grupo', [], 5), 'G (copia)', 'con un máximo menor que el sufijo queda una letra del nombre: el sufijo nunca se recorta');
});
await prueba('si todos los nombres posibles estuvieran usados, igual termina (no se cicla)', () => {
  const usados = Array.from({ length: 30 }, (_, i) => (i === 0 ? 'Grupo (copia)' : `Grupo (copia ${i + 1})`));
  assert.equal(nombreDeCopia('Grupo', usados, 120), 'Grupo (copia 31)');
});

await prueba('el título de una actividad copiada: en la misma dinámica siempre «(copia)»; a otra dinámica conserva el título, salvo que ahí ya haya uno igual', () => {
  assert.equal(tituloDeActividadCopiada('Califica', ['Califica'], false, 200), 'Califica (copia)');
  assert.equal(tituloDeActividadCopiada('Califica', ['Otra'], true, 200), 'Califica');
  assert.equal(tituloDeActividadCopiada('Califica', [], true, 200), 'Califica');
  assert.equal(tituloDeActividadCopiada('Califica', ['CALÍFICA '], true, 200), 'Califica (copia)', 'sin importar acentos, mayúsculas ni espacios');
  assert.equal(tituloDeActividadCopiada('Califica', ['Califica', 'Califica (copia)'], true, 200), 'Califica (copia 2)');
  assert.equal(tituloDeActividadCopiada('Califica (copia)', ['Califica', 'Califica (copia)'], false, 200), 'Califica (copia 2)');
});

// ── lo que contestó una persona, en palabras ─────────────────────────────────
await prueba('elegir: las opciones que marcó la persona, con su texto y en el orden en que las marcó', () => {
  assert.deepEqual(verRespuesta('elegir', cElegir, ['o3', 'o1']), { tipo: 'elegir', elegidas: ['Fresa', 'Mango'] });
  assert.deepEqual(verRespuesta('elegir', cElegir, ['o2']), { tipo: 'elegir', elegidas: ['Piña'] });
});
await prueba('lo que apunta a una opción que ya no existe se ignora; si no queda nada o no calza con el tipo, no hay nada que mostrar', () => {
  assert.deepEqual(verRespuesta('elegir', cElegir, ['o9', 'o2']), { tipo: 'elegir', elegidas: ['Piña'] });
  assert.equal(verRespuesta('elegir', cElegir, ['o9']), null);
  assert.equal(verRespuesta('elegir', cElegir, []), null);
  assert.equal(verRespuesta('elegir', cElegir, { m1: { a1: 1 } } as any), null, 'una respuesta de calificar no es de elegir');
  assert.equal(verRespuesta('elegir', cElegir, undefined), null);
  assert.equal(verRespuesta('elegir', cElegir, null), null);
});
await prueba('ordenar: las opciones en el orden que les dio la persona; con «top» solo las primeras (igual que los resultados)', () => {
  assert.deepEqual(verRespuesta('ordenar', cOrdenar, ['o3', 'o1', 'o4', 'o2']), { tipo: 'ordenar', orden: ['C', 'A', 'D', 'B'] });
  assert.deepEqual(verRespuesta('ordenar', cOrdenarTop, ['o3', 'o1', 'o4']), { tipo: 'ordenar', orden: ['C', 'A'] });
  assert.deepEqual(verRespuesta('ordenar', cOrdenarTop, ['o9', 'o1']), { tipo: 'ordenar', orden: ['A'] }, 'el id raro ocupa su lugar, como en los resultados');
  assert.equal(verRespuesta('ordenar', cOrdenar, 'o1' as any), null);
});
await prueba('calificar: cada muestra con el número de cada atributo; lo que está fuera de la escala o falta queda vacío; si no hay ninguno, no hay nada que mostrar', () => {
  const v = verRespuesta('calificar', cCalificar, { m1: { a1: 7, a2: 2 }, m2: { a1: 10, a2: 0 } });
  assert.deepEqual(v, {
    tipo: 'calificar',
    muestras: [
      { id: 'm1', label: 'Muestra A', valores: [{ id: 'a1', label: 'Dulzor', valor: 7 }, { id: 'a2', label: 'Amargor', valor: 2 }] },
      { id: 'm2', label: 'Muestra B', valores: [{ id: 'a1', label: 'Dulzor', valor: 10 }, { id: 'a2', label: 'Amargor', valor: 0 }] },
    ],
  });
  const parcial = verRespuesta('calificar', cCalificar, { m1: { a1: 11, a2: 2 }, m2: { a1: 3 } }) as any;
  assert.deepEqual(parcial.muestras.map((m: any) => m.valores.map((x: any) => x.valor)), [[null, 2], [3, null]]);
  assert.equal(verRespuesta('calificar', cCalificar, { m1: { a1: 11 } }), null, 'todo fuera de la escala');
  assert.equal(verRespuesta('calificar', cCalificar, { m1: { a1: -1 } }), null, 'por debajo de la escala también');
  assert.deepEqual((verRespuesta('calificar', cCalificar, { m1: { a1: -1, a2: 2 } }) as any).muestras[0].valores.map((x: any) => x.valor), [null, 2]);
  assert.equal(verRespuesta('calificar', cUnaMuestra, { m1: { a1: 0 } }), null, 'el cero queda fuera de una escala que empieza en 1');
  assert.equal(verRespuesta('calificar', cCalificar, {}), null);
  assert.equal(verRespuesta('calificar', cCalificar, ['m1'] as any), null);
  assert.equal(verRespuesta('calificar', cCalificar, { m1: { a1: Number.NaN } } as any), null);
  assert.equal(verRespuesta('calificar', cCalificar, { m1: { a1: '7' } } as any), null);
});
await prueba('promedio: sin contar los vacíos, con dos decimales, y vacío si no hay ningún número', () => {
  assert.equal(promedioDe([7, 8]), 7.5);
  assert.equal(promedioDe([1, 1, 2]), 1.33);
  assert.equal(promedioDe([null, 4, null]), 4);
  assert.equal(promedioDe([0, 0]), 0, 'un cero cuenta');
  assert.equal(promedioDe([null, null]), null);
  assert.equal(promedioDe([]), null);
});

// ── agrupar por ──────────────────────────────────────────────────────────────
await prueba('«Todos juntos» y «Persona» siempre están; «Sesión» solo se puede elegir si otra dinámica del proyecto tiene la misma actividad, y si no dice por qué', () => {
  const sin = opcionesDeAgrupar({ tipo: 'elegir', muestras: 0, hermanas: 0 });
  assert.deepEqual(sin.map((o) => o.valor), ['todos', 'persona', 'sesion']);
  assert.equal(sin[0].motivoSinUso, undefined);
  assert.equal(sin[1].motivoSinUso, undefined);
  assert.match(sin[2].motivoSinUso ?? '', /Ninguna otra dinámica/);
  const con = opcionesDeAgrupar({ tipo: 'elegir', muestras: 0, hermanas: 2 });
  assert.equal(con[2].motivoSinUso, undefined);
});
await prueba('«Muestra» solo existe en calificar con dos o más muestras', () => {
  const valores = (o: Parameters<typeof opcionesDeAgrupar>[0]) => opcionesDeAgrupar(o).map((x) => x.valor);
  assert.deepEqual(valores({ tipo: 'calificar', muestras: 3, hermanas: 0 }), ['todos', 'persona', 'sesion', 'muestra']);
  assert.deepEqual(valores({ tipo: 'calificar', muestras: 1, hermanas: 0 }), ['todos', 'persona', 'sesion']);
  assert.deepEqual(valores({ tipo: 'elegir', muestras: 3, hermanas: 0 }), ['todos', 'persona', 'sesion']);
  assert.deepEqual(valores({ tipo: 'ordenar', muestras: 5, hermanas: 0 }), ['todos', 'persona', 'sesion']);
});
await prueba('lo elegido solo vale si se puede usar con esta actividad; si no, vuelve a «todos»', () => {
  const sinHermanas = opcionesDeAgrupar({ tipo: 'elegir', muestras: 0, hermanas: 0 });
  assert.equal(agrupacionValida('persona', sinHermanas), 'persona');
  assert.equal(agrupacionValida('sesion', sinHermanas), 'todos', 'la sesión está pero no se puede usar');
  assert.equal(agrupacionValida('muestra', sinHermanas), 'todos', 'la muestra no existe en elegir');
  assert.equal(agrupacionValida('todos', sinHermanas), 'todos');
  const conHermanas = opcionesDeAgrupar({ tipo: 'calificar', muestras: 2, hermanas: 1 });
  assert.equal(agrupacionValida('sesion', conHermanas), 'sesion');
  assert.equal(agrupacionValida('muestra', conHermanas), 'muestra');
});
// ── tablas de comparación ────────────────────────────────────────────────────
const g1 = resumir('elegir', cElegir, [['o1'], ['o1', 'o2'], ['o2']]); // Mango 2, Piña 2, Fresa 0 (3 personas)
const g2 = resumir('elegir', cElegir, [['o3'], ['o3'], ['o1'], ['o3']]); // Mango 1, Piña 0, Fresa 3 (4 personas)
const gTotal = resumir('elegir', cElegir, [['o1'], ['o1', 'o2'], ['o2'], ['o3'], ['o3'], ['o1'], ['o3']]); // 7 personas
await prueba('elegir por sesión: porcentaje y votos por columna, el total al final, y se destaca la más elegida de cada columna (todas las empatadas)', () => {
  const t = compararGrupos([{ label: 'Grupo 1', resumen: g1 }, { label: 'Grupo 2', resumen: g2 }, { label: 'Total', resumen: gTotal }])!;
  assert.deepEqual(t.encabezados, ['Grupo 1', 'Grupo 2', 'Total']);
  assert.deepEqual(t.totales, [3, 4, 7]);
  assert.equal(t.secciones.length, 1);
  assert.equal(t.secciones[0].titulo, undefined);
  const f = t.secciones[0].filas;
  assert.deepEqual(f.map((x) => x.titulo), ['Mango', 'Piña', 'Fresa']);
  assert.deepEqual(f[0].celdas.map((c) => c.texto), ['66.7% (2)', '25% (1)', '42.9% (3)']);
  assert.deepEqual(f[2].celdas.map((c) => c.texto), ['0% (0)', '75% (3)', '42.9% (3)']);
  // Grupo 1: Mango y Piña empatan con 2; Grupo 2: Fresa; Total: Mango y Fresa empatan con 3
  assert.deepEqual(f.map((x) => x.celdas.map((c) => !!c.destacada)), [[true, false, true], [true, false, false], [false, true, true]]);
  assert.deepEqual(f[0].celdas.map((c) => c.n), [2, 1, 3]);
});
await prueba('un grupo sin respuestas no destaca nada y se ve con «–», no con «0%» (elegir); el grupo con respuestas sí muestra sus ceros', () => {
  const vacio = resumir('elegir', cElegir, []);
  const t = compararGrupos([{ label: 'Grupo 3', resumen: vacio }, { label: 'Total', resumen: g1 }])!;
  assert.deepEqual(t.totales, [0, 3]);
  assert.deepEqual(t.secciones[0].filas.map((f) => [f.celdas[0].texto, !!f.celdas[0].destacada]), [['–', false], ['–', false], ['–', false]]);
  assert.deepEqual(t.secciones[0].filas.map((f) => f.celdas[1].texto), ['66.7% (2)', '66.7% (2)', '0% (0)'], 'en el grupo que sí contestó, una opción sin votos sigue siendo 0%');
});
const o1 = resumir('ordenar', cOrdenar, [['o1', 'o2', 'o3', 'o4'], ['o2', 'o1', 'o3', 'o4']]); // A 1.5, B 1.5, C 3, D 4
const o2 = resumir('ordenar', cOrdenar, [['o3', 'o1', 'o2', 'o4']]); // C 1, A 2, B 3, D 4
const oTotal = resumir('ordenar', cOrdenar, [['o1', 'o2', 'o3', 'o4'], ['o2', 'o1', 'o3', 'o4'], ['o3', 'o1', 'o2', 'o4']]); // A 1.67, B 2, C 2.33, D 4
await prueba('ordenar por sesión: lugar promedio por columna, los renglones en el orden del total y se destaca el mejor lugar de cada columna', () => {
  const t = compararGrupos([{ label: 'Grupo 1', resumen: o1 }, { label: 'Grupo 2', resumen: o2 }, { label: 'Total', resumen: oTotal }])!;
  const total = oTotal.tipo === 'ordenar' ? oTotal.opciones.map((o) => o.label) : [];
  assert.deepEqual(t.secciones[0].filas.map((f) => f.titulo), total, 'el orden de los renglones es el del último grupo');
  const por = (titulo: string) => t.secciones[0].filas.find((f) => f.titulo === titulo)!.celdas;
  assert.deepEqual(total, ['A', 'B', 'C', 'D'], 'el total las pone A (1.67), B (2), C (2.33), D (4)');
  assert.deepEqual(por('A').map((c) => c.texto), ['1.5', '2', '1.67']);
  assert.deepEqual(por('C').map((c) => c.texto), ['3', '1', '2.33']);
  assert.deepEqual(por('A').map((c) => c.n), [2, 1, 3]);
  // mejor lugar: Grupo 1 empatan A y B (1.5); Grupo 2, C (1); Total, A (1.67)
  assert.deepEqual(['A', 'B', 'C', 'D'].map((x) => por(x).map((c) => !!c.destacada)), [[true, false, true], [true, false, false], [false, true, false], [false, false, false]]);
});
await prueba('los renglones siguen el orden del último grupo (el total) aunque el primero los ordene distinto, y las columnas el de los grupos que se pasan', () => {
  const t = compararGrupos([{ label: 'Grupo 2', resumen: o2 }, { label: 'Grupo 1', resumen: o1 }, { label: 'Total', resumen: oTotal }])!;
  assert.deepEqual(t.encabezados, ['Grupo 2', 'Grupo 1', 'Total']);
  assert.deepEqual(t.secciones[0].filas.map((f) => f.titulo), ['A', 'B', 'C', 'D'], 'el Grupo 2 pone primero a C, pero manda el total');
  assert.deepEqual(t.secciones[0].filas.find((f) => f.titulo === 'C')!.celdas.map((c) => c.texto), ['1', '3', '2.33']);
});
await prueba('ordenar con «top»: lo que nadie ordenó queda en «–» y no se destaca; si nadie ordenó nada en el grupo, no hay destacadas', () => {
  const a = resumir('ordenar', cOrdenarTop, [['o3', 'o1'], ['o3', 'o2']]);
  const vacio = resumir('ordenar', cOrdenarTop, []);
  const t = compararGrupos([{ label: 'Grupo 1', resumen: a }, { label: 'Grupo 2', resumen: vacio }, { label: 'Total', resumen: a }])!;
  const d = t.secciones[0].filas.find((f) => f.titulo === 'D')!;
  assert.deepEqual(d.celdas.map((c) => [c.texto, !!c.destacada]), [['–', false], ['–', false], ['–', false]]);
  const c = t.secciones[0].filas.find((f) => f.titulo === 'C')!;
  assert.deepEqual(c.celdas.map((x) => [x.texto, !!x.destacada]), [['1', true], ['–', false], ['1', true]]);
});
const k1 = resumir('calificar', cCalificar, [{ m1: { a1: 8, a2: 2 }, m2: { a1: 4, a2: 6 } }, { m1: { a1: 6, a2: 2 }, m2: { a1: 4, a2: 8 } }]);
const k2 = resumir('calificar', cCalificar, [{ m1: { a1: 2, a2: 4 }, m2: { a1: 9, a2: 9 } }]);
const kTotal = resumir('calificar', cCalificar, [{ m1: { a1: 8, a2: 2 }, m2: { a1: 4, a2: 6 } }, { m1: { a1: 6, a2: 2 }, m2: { a1: 4, a2: 8 } }, { m1: { a1: 2, a2: 4 }, m2: { a1: 9, a2: 9 } }]);
await prueba('calificar por sesión: una sección por muestra con sus atributos, el promedio por columna y cuántas personas; no se destaca nada', () => {
  const t = compararGrupos([{ label: 'Grupo 1', resumen: k1 }, { label: 'Grupo 2', resumen: k2 }, { label: 'Total', resumen: kTotal }])!;
  assert.deepEqual(t.secciones.map((s) => s.titulo), ['Muestra A', 'Muestra B']);
  assert.deepEqual(t.secciones[0].filas.map((f) => f.titulo), ['Dulzor', 'Amargor']);
  assert.deepEqual(t.secciones[0].filas[0].celdas.map((c) => c.texto), ['7', '2', '5.33']);
  assert.deepEqual(t.secciones[0].filas[0].celdas.map((c) => c.n), [2, 1, 3]);
  assert.deepEqual(t.secciones[1].filas[1].celdas.map((c) => c.texto), ['7', '9', '7.67']);
  assert.ok(t.secciones.every((s) => s.filas.every((f) => f.celdas.every((c) => !c.destacada))));
  assert.equal(new Set(t.secciones.flatMap((s) => s.filas.map((f) => f.id))).size, 4, 'los renglones tienen ids distintos aunque los atributos se llamen igual en cada muestra');
});
await prueba('calificar con una sola muestra: una sección sin título; sin respuestas en un grupo, «–»', () => {
  const a = resumir('calificar', cUnaMuestra, [{ m1: { a1: 4 } }, { m1: { a1: 5 } }]);
  const vacio = resumir('calificar', cUnaMuestra, []);
  const t = compararGrupos([{ label: 'Grupo 1', resumen: a }, { label: 'Grupo 2', resumen: vacio }])!;
  assert.equal(t.secciones.length, 1);
  assert.equal(t.secciones[0].titulo, undefined);
  assert.deepEqual(t.secciones[0].filas[0].celdas.map((c) => c.texto), ['4.5', '–']);
});
await prueba('comparar mezclando tipos o sin grupos no da tabla', () => {
  assert.equal(compararGrupos([]), null);
  assert.equal(compararGrupos([{ label: 'A', resumen: g1 }, { label: 'B', resumen: o1 }]), null);
});
await prueba('comparar muestras: un renglón por atributo y una columna por muestra, con el promedio y cuántas personas; con una sola muestra no hay tabla', () => {
  const t = compararMuestras(k1 as ResumenCalificar)!;
  assert.deepEqual(t.encabezados, ['Muestra A', 'Muestra B']);
  assert.deepEqual(t.totales, [2, 2], 'cuántas personas calificaron cada muestra');
  assert.deepEqual(t.secciones[0].filas.map((f) => f.titulo), ['Dulzor', 'Amargor']);
  assert.deepEqual(t.secciones[0].filas[0].celdas.map((c) => [c.texto, c.n]), [['7', 2], ['4', 2]]);
  assert.deepEqual(t.secciones[0].filas[1].celdas.map((c) => [c.texto, c.n]), [['2', 2], ['7', 2]]);
  assert.equal(compararMuestras(resumir('calificar', cUnaMuestra, [{ m1: { a1: 3 } }]) as ResumenCalificar), null);
  const sin = compararMuestras(resumir('calificar', cCalificar, []) as ResumenCalificar)!;
  assert.deepEqual(sin.secciones[0].filas[0].celdas.map((c) => c.texto), ['–', '–']);
  const desiguales = compararMuestras(resumir('calificar', cCalificar, [{ m1: { a1: 5, a2: 6 }, m2: { a1: 7 } }, { m1: { a1: 3 }, m2: { a1: 4, a2: 2 } }]) as ResumenCalificar)!;
  assert.deepEqual(desiguales.totales, [2, 2], 'si alguien dejó un atributo sin calificar, la muestra cuenta a quienes calificaron algo (el atributo que más tiene)');
});


// ── endpoints contra una base en memoria ─────────────────────────────────────
const pg = await PGlite.create();
(pool as any).query = async (sql: string, params?: unknown[]) => {
  const r = await pg.query(sql, params as any);
  return { ...r, rowCount: r.affectedRows ?? r.rows.length };
};
// Las dos tablas a las que apuntan las llaves, mínimas; las de Dinámicas, con el SQL del propio script (no una copia que se pueda desviar).
await pg.exec(`create table users (id uuid primary key default gen_random_uuid()); create table projects (id uuid primary key default gen_random_uuid());`);
const script = fs.readFileSync(new URL('./add-dinamicas-tables.ts', import.meta.url), 'utf8');
const ddl = script.match(/pool\.query\(`([\s\S]*?)`\)/)?.[1];
assert.ok(ddl, 'no se encontró el SQL en add-dinamicas-tables.ts');
await pg.exec(ddl);

const idDe = async (sql: string) => (await pg.query<{ id: string }>(sql)).rows[0].id;
const usuarioId = await idDe(`insert into users default values returning id`);
const proyectoA = await idDe(`insert into projects default values returning id`);
const proyectoB = await idDe(`insert into projects default values returning id`);
const proyectoC = await idDe(`insert into projects default values returning id`); // el de las pruebas «por sesión»: ningún otro grupo suyo comparte actividades
const facilitador = { user: { id: usuarioId, email: 'facilitadora@ejemplo.test' } };
const sinSesion = { user: null };
const publico = { user: null };
const NADA = '00000000-0000-4000-8000-000000000000';
const rechazadoCon = (codigo: string) => (e: unknown) => e instanceof ZiteError && e.code === codigo;

const crear = (nombre: string, extra: Record<string, unknown> = {}): Promise<any> => createDinamica.run({ nombre, ...extra }, facilitador);
const actividad = (sesionId: string, tipo: string, titulo: string, config: unknown, id?: string): Promise<any> => saveDinamicaActividad.run({ sesionId, tipo, titulo, config, id }, facilitador);
const detalle = (id: string): Promise<any> => getDinamicaDetalle.run({ id }, facilitador);
const entrar = async (codigo: string, alias: string): Promise<string> => ((await joinDinamica.run({ codigo, alias, deviceToken: `aparato-${alias}-${codigo}-0000` }, publico)) as any).participanteId;
const abrir = (id: string) => setDinamicaActividadEstado.run({ id, estado: 'abierta' }, facilitador);
const contestar = async (participanteId: string, actividadId: string, valor: unknown) => {
  const r = (await submitDinamicaRespuesta.run({ participanteId, actividadId, valor }, publico)) as any;
  assert.equal(r.ok, true, r.motivo);
};
const duplicarActividad = (id: string, sesionId?: string): Promise<any> => duplicateDinamicaActividad.run({ id, sesionId }, facilitador);
const duplicarDinamica = (id: string, nombre?: string): Promise<any> => duplicateDinamica.run({ id, nombre }, facilitador);
const filas = async (tabla: string) => Number((await pg.query<{ n: number }>(`select count(*)::int as n from ${tabla}`)).rows[0].n);
const resultados = (actividadId: string): Promise<any> => getDinamicaResultados.run({ actividadId }, facilitador);
const resultadosPorSesion = (actividadId: string): Promise<any> => getDinamicaResultadosPorSesion.run({ actividadId }, facilitador);

const MARCAS = { opciones: ['Mango', 'Piña', 'Fresa'], multiple: false };
const MARCAS_DOS = { opciones: ['Mango', 'Piña'], multiple: false };
const SENSORIAL = { muestras: ['Muestra A', 'Muestra B'], atributos: [{ label: 'Dulzor', izq: 'Nada dulce', der: 'Muy dulce' }, { label: 'Amargor' }], formato: 'deslizador', min: 0, max: 10 };

// ── duplicar una actividad ───────────────────────────────────────────────────
const norte = await crear('Sesión Norte', { cliente: 'Cliente Uno', proyectoId: proyectoA });
const nCalificar = await actividad(norte.id, 'calificar', 'Califica cada muestra', SENSORIAL);
await actividad(norte.id, 'ordenar', 'Ordena tus preferidas', { opciones: ['Muestra A', 'Muestra B', 'Muestra C'] });
const nElegir = await actividad(norte.id, 'elegir', '¿Cuál comprarías?', MARCAS);
const nAna = await entrar(norte.codigo, 'Ana');
const nBeto = await entrar(norte.codigo, 'Beto');
await abrir(nCalificar.id);
await contestar(nAna, nCalificar.id, { m1: { a1: 8, a2: 2 }, m2: { a1: 4, a2: 6 } });
await contestar(nBeto, nCalificar.id, { m1: { a1: 6, a2: 3 }, m2: { a1: 5, a2: 7 } });

await prueba('duplicar una actividad en su dinámica: la copia va justo después, sin abrir, sin respuestas y con la misma configuración; la original no se toca', async () => {
  const antes = await filas('dinamicas_respuestas');
  const copia = await duplicarActividad(nCalificar.id);
  assert.deepEqual([copia.titulo, copia.orden, copia.sesionId], ['Califica cada muestra (copia)', 2, norte.id]);
  const d = await detalle(norte.id);
  assert.deepEqual(d.actividades.map((a: any) => [a.orden, a.titulo, a.estado, a.respuestas]), [
    [1, 'Califica cada muestra', 'abierta', 2],
    [2, 'Califica cada muestra (copia)', 'pendiente', 0],
    [3, 'Ordena tus preferidas', 'pendiente', 0],
    [4, '¿Cuál comprarías?', 'pendiente', 0],
  ]);
  assert.equal(d.actividades[1].tipo, 'calificar');
  assert.deepEqual(d.actividades[1].config, d.actividades[0].config, 'mismos ids de muestras y atributos');
  assert.equal(await filas('dinamicas_respuestas'), antes, 'no se copió ninguna respuesta');
  assert.equal(((await resultados(nCalificar.id)) as any).resumen.total, 2, 'la original conserva sus respuestas');
});
await prueba('copiar la copia da «(copia 2)» y también va justo después; copiar la última va al final; el orden queda sin huecos ni repetidos', async () => {
  const antes = await detalle(norte.id);
  const otra = await duplicarActividad(antes.actividades[1].id);
  assert.deepEqual([otra.titulo, otra.orden], ['Califica cada muestra (copia 2)', 3]);
  const ultima = await duplicarActividad(antes.actividades[3].id);
  assert.deepEqual([ultima.titulo, ultima.orden], ['¿Cuál comprarías? (copia)', 6]);
  const d = await detalle(norte.id);
  assert.deepEqual(d.actividades.map((a: any) => a.orden), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(d.actividades.map((a: any) => a.titulo), [
    'Califica cada muestra', 'Califica cada muestra (copia)', 'Califica cada muestra (copia 2)', 'Ordena tus preferidas', '¿Cuál comprarías?', '¿Cuál comprarías? (copia)',
  ]);
});
await prueba('la copia es independiente: como no tiene respuestas se le pueden cambiar las opciones, y la original no cambia', async () => {
  const antes = await detalle(norte.id);
  const copia = antes.actividades[1];
  await actividad(norte.id, 'calificar', copia.titulo, { ...copia.config, atributos: [...copia.config.atributos, { label: 'Aroma' }] }, copia.id);
  const d = await detalle(norte.id);
  assert.equal(d.actividades[1].config.atributos.length, 3);
  assert.equal(d.actividades[0].config.atributos.length, 2);
  await assert.rejects(
    () => actividad(norte.id, 'calificar', 'Califica cada muestra', { ...d.actividades[0].config, atributos: [...d.actividades[0].config.atributos, { label: 'Aroma' }] }, d.actividades[0].id),
    (e: unknown) => e instanceof ZiteError && /ya tiene respuestas/.test(e.message),
  );
});
const sur = await crear('Sesión Sur', { proyectoId: proyectoA });
await prueba('duplicar una actividad a otra dinámica: va al final y conserva su título; la segunda vez ya hay una igual y va «(copia)»', async () => {
  const uno = await duplicarActividad(nElegir.id, sur.id);
  assert.deepEqual([uno.titulo, uno.orden, uno.sesionId], ['¿Cuál comprarías?', 1, sur.id]);
  const dos = await duplicarActividad(nElegir.id, sur.id);
  assert.deepEqual([dos.titulo, dos.orden], ['¿Cuál comprarías? (copia)', 2]);
  const d = await detalle(sur.id);
  assert.deepEqual(d.actividades.map((a: any) => [a.orden, a.titulo, a.estado, a.respuestas]), [[1, '¿Cuál comprarías?', 'pendiente', 0], [2, '¿Cuál comprarías? (copia)', 'pendiente', 0]]);
  const origen = (await detalle(norte.id)).actividades.find((a: any) => a.id === nElegir.id);
  assert.deepEqual(d.actividades[0].config, origen.config);
  assert.equal(origen.orden, 5, 'la original sigue donde estaba');
});
await prueba('duplicar una actividad que no existe o a una dinámica que no existe da 404 y no crea nada; sin sesión no se puede; un id inválido se rechaza', async () => {
  const antes = await filas('dinamicas_actividades');
  await assert.rejects(() => duplicarActividad(NADA), rechazadoCon('NOT_FOUND'));
  await assert.rejects(() => duplicarActividad(nElegir.id, NADA), rechazadoCon('NOT_FOUND'));
  await assert.rejects(() => duplicateDinamicaActividad.run({ id: nElegir.id }, sinSesion), rechazadoCon('UNAUTHORIZED'));
  await assert.rejects(() => duplicateDinamicaActividad.run({ id: 'no-es-uuid' }, facilitador));
  assert.equal(await filas('dinamicas_actividades'), antes);
});

// ── duplicar una dinámica ────────────────────────────────────────────────────
await prueba('duplicar una dinámica: mismas actividades y orden, todas sin abrir y sin respuestas, sin personas, en borrador, con código nuevo y el mismo cliente y proyecto; la original no se toca', async () => {
  const origen = await detalle(norte.id);
  const personasAntes = await filas('dinamicas_participantes');
  const respuestasAntes = await filas('dinamicas_respuestas');
  const c = await duplicarDinamica(norte.id);
  assert.equal(c.nombre, 'Sesión Norte (copia)');
  assert.match(c.codigo, /^SESION-NORTE-COPIA-[A-Z0-9]{4}$/);
  assert.notEqual(c.codigo, norte.codigo);
  assert.equal(c.actividades, origen.actividades.length);
  const d = await detalle(c.id);
  assert.deepEqual([d.nombre, d.cliente, d.estado, d.participantes, d.codigo], ['Sesión Norte (copia)', 'Cliente Uno', 'borrador', 0, c.codigo]);
  assert.deepEqual(d.actividades.map((a: any) => [a.orden, a.tipo, a.titulo, a.estado, a.respuestas]), origen.actividades.map((a: any) => [a.orden, a.tipo, a.titulo, 'pendiente', 0]));
  assert.deepEqual(d.actividades.map((a: any) => a.config), origen.actividades.map((a: any) => a.config));
  const fila = (await pg.query<{ proyecto_id: string; created_by: string }>(`select proyecto_id, created_by from dinamicas_sesiones where id = $1`, [c.id])).rows[0];
  assert.equal(fila.proyecto_id, proyectoA);
  assert.equal(fila.created_by, usuarioId);
  assert.equal(await filas('dinamicas_participantes'), personasAntes, 'no se copió a nadie');
  assert.equal(await filas('dinamicas_respuestas'), respuestasAntes, 'no se copió ninguna respuesta');
  const intacta = await detalle(norte.id);
  assert.deepEqual([intacta.participantes, intacta.estado, intacta.actividades.map((a: any) => [a.estado, a.respuestas])], [origen.participantes, origen.estado, origen.actividades.map((a: any) => [a.estado, a.respuestas])]);
});
await prueba('duplicar con nombre propio lo usa limpio; sin nombre, la siguiente copia es «(copia 2)» (entre las de su proyecto); una dinámica sin actividades también se copia', async () => {
  const propio = await duplicarDinamica(norte.id, '  Sesión Centro ');
  assert.equal(propio.nombre, 'Sesión Centro');
  const otra = await duplicarDinamica(norte.id);
  assert.equal(otra.nombre, 'Sesión Norte (copia 2)');
  const vacia = await crear('Sin actividades', { proyectoId: proyectoB });
  const cv = await duplicarDinamica(vacia.id);
  assert.deepEqual([cv.nombre, cv.actividades], ['Sin actividades (copia)', 0]);
  const otroProyecto = await crear('Sesión Norte', { proyectoId: proyectoB });
  assert.equal((await duplicarDinamica(otroProyecto.id)).nombre, 'Sesión Norte (copia)', 'los nombres de otro proyecto no cuentan');
  const suelta = await crear('Sesión suelta');
  assert.equal((await duplicarDinamica(suelta.id)).nombre, 'Sesión suelta (copia)');
  assert.equal((await duplicarDinamica(suelta.id)).nombre, 'Sesión suelta (copia 2)', 'sin proyecto también cuentan las otras que no tienen proyecto');
});
await prueba('duplicar una dinámica que no existe da 404 y no crea nada; sin sesión no se puede; los códigos nunca se repiten', async () => {
  const antes = await filas('dinamicas_sesiones');
  await assert.rejects(() => duplicarDinamica(NADA), rechazadoCon('NOT_FOUND'));
  await assert.rejects(() => duplicateDinamica.run({ id: norte.id }, sinSesion), rechazadoCon('UNAUTHORIZED'));
  await assert.rejects(() => duplicateDinamica.run({ id: norte.id, nombre: '   ' }, facilitador));
  assert.equal(await filas('dinamicas_sesiones'), antes);
  const codigos = (await pg.query<{ codigo: string }>(`select codigo from dinamicas_sesiones`)).rows.map((r) => r.codigo);
  assert.equal(new Set(codigos).size, codigos.length);
});
await prueba('si el código que sale al azar ya lo tiene otra dinámica, la copia toma otro en vez de tronar', async () => {
  const origen = await crear('Origen del choque');
  // El primer «azar» (0.5) da el sufijo IXXX y el segundo (0.25), 9XXX: se le pone el código con IXXX a otra dinámica a propósito.
  await pg.query(`insert into dinamicas_sesiones (codigo, nombre, created_by) values ($1, 'Ya tiene ese código', $2)`, [`${baseDeCodigo('Choque')}-IXXX`, usuarioId]);
  const real = Math.random;
  const azar = [0.5, 0.25];
  let llamadas = 0;
  Math.random = () => azar[Math.min(llamadas++, azar.length - 1)];
  let copia: any;
  try { copia = await duplicarDinamica(origen.id, 'Choque'); } finally { Math.random = real; }
  assert.equal(copia.codigo, `${baseDeCodigo('Choque')}-9XXX`, 'el primer código estaba ocupado: toma el segundo');
  assert.ok(llamadas >= 2, 'sí se volvió a sortear');
  assert.equal(Number((await pg.query<{ n: number }>(`select count(*)::int as n from dinamicas_sesiones where codigo = $1`, [copia.codigo])).rows[0].n), 1);
});

// ── respuestas por persona ───────────────────────────────────────────────────
const resp = await crear('Respuestas por persona');
const rElegir = await actividad(resp.id, 'elegir', '¿Cuáles te gustan?', { opciones: ['Mango', 'Piña', 'Fresa'], multiple: true });
const rOrdenar = await actividad(resp.id, 'ordenar', 'Ordena tus favoritas', { opciones: ['A', 'B', 'C'] });
const rCalificar = await actividad(resp.id, 'calificar', 'Califica cada muestra', SENSORIAL);
const pAna = await entrar(resp.codigo, 'Ana');
const pBeto = await entrar(resp.codigo, 'Beto');
const pCarla = await entrar(resp.codigo, 'Carla');
await abrir(rElegir.id);
await contestar(pAna, rElegir.id, ['o1', 'o3']);
await contestar(pBeto, rElegir.id, ['o2']);
await abrir(rOrdenar.id);
await contestar(pAna, rOrdenar.id, ['o2', 'o1', 'o3']);
await abrir(rCalificar.id);
await contestar(pAna, rCalificar.id, { m1: { a1: 8, a2: 2 }, m2: { a1: 4, a2: 6 } });
await contestar(pBeto, rCalificar.id, { m1: { a1: 6, a2: 3 }, m2: { a1: 5, a2: 7 } });
const respuestasDe = (actividadId: string): Promise<any> => getDinamicaRespuestas.run({ actividadId }, facilitador);

await prueba('respuestas de una actividad: una fila por persona de la dinámica, en el orden en que entraron, con su respuesta o sin ella si todavía no contesta', async () => {
  const r = await respuestasDe(rElegir.id);
  assert.equal(r.found, true);
  assert.deepEqual([r.actividad.titulo, r.actividad.tipo, r.actividad.orden, r.actividad.config.opciones.length], ['¿Cuáles te gustan?', 'elegir', 1, 3]);
  assert.deepEqual(r.personas.map((p: any) => [p.alias, p.contesto]), [['Ana', true], ['Beto', true], ['Carla', false]]);
  assert.deepEqual(r.personas[0].valor, ['o1', 'o3']);
  assert.equal(r.personas[2].valor, undefined);
  assert.equal(r.personas[2].contestoEn, undefined);
  assert.match(r.personas[0].contestoEn, /^\d{4}-\d\d-\d\dT/);
  assert.match(r.personas[0].entro, /^\d{4}-\d\d-\d\dT/);
});
await prueba('con la configuración que viaja en la misma respuesta, cada valor se lee en palabras', async () => {
  const r = await respuestasDe(rElegir.id);
  const vistas = r.personas.map((p: any) => verRespuesta(r.actividad.tipo, r.actividad.config, p.valor));
  assert.deepEqual(vistas, [{ tipo: 'elegir', elegidas: ['Mango', 'Fresa'] }, { tipo: 'elegir', elegidas: ['Piña'] }, null]);
  const o = await respuestasDe(rOrdenar.id);
  assert.deepEqual(o.personas.map((p: any) => verRespuesta(o.actividad.tipo, o.actividad.config, p.valor)), [{ tipo: 'ordenar', orden: ['B', 'A', 'C'] }, null, null]);
});
await prueba('solo salen las personas de esa dinámica, y lo que se cambia o se contesta después se ve en la siguiente consulta', async () => {
  const otra = await crear('Otra gente');
  await entrar(otra.codigo, 'Zoe');
  assert.deepEqual((await respuestasDe(rElegir.id)).personas.map((p: any) => p.alias), ['Ana', 'Beto', 'Carla'], 'Zoe es de otra dinámica');
  await abrir(rElegir.id);
  await contestar(pCarla, rElegir.id, ['o2']);
  await contestar(pAna, rElegir.id, ['o3']);
  const r = await respuestasDe(rElegir.id);
  assert.deepEqual(r.personas.map((p: any) => [p.alias, p.valor]), [['Ana', ['o3']], ['Beto', ['o2']], ['Carla', ['o2']]]);
  assert.ok(r.personas.every((p: any) => p.contesto));
  assert.equal((await respuestasDe(rElegir.id)).personas.length, 3);
});
await prueba('las personas salen en el orden en que entraron, no en orden alfabético', async () => {
  const d = await crear('Orden de entrada');
  const act = await actividad(d.id, 'elegir', '¿Cuál?', MARCAS);
  for (const alias of ['Zoe', 'Mario', 'Ana']) await entrar(d.codigo, alias);
  // La hora de entrada se fija a mano: la base en memoria puede dar la misma milésima a dos personas y el orden dependería del azar.
  await pg.query(
    `update dinamicas_participantes set created_at = case alias when 'Zoe' then timestamptz '2026-01-01 10:00:00+00' when 'Mario' then timestamptz '2026-01-01 10:01:00+00' else timestamptz '2026-01-01 10:02:00+00' end where sesion_id = $1`,
    [d.id],
  );
  assert.deepEqual((await respuestasDe(act.id)).personas.map((p: any) => p.alias), ['Zoe', 'Mario', 'Ana']);
});
await prueba('respuestas de una actividad que no existe: found false; sin sesión no se puede; un id inválido se rechaza', async () => {
  assert.deepEqual(await getDinamicaRespuestas.run({ actividadId: NADA }, facilitador), { found: false });
  await assert.rejects(() => getDinamicaRespuestas.run({ actividadId: rElegir.id }, sinSesion), rechazadoCon('UNAUTHORIZED'));
  await assert.rejects(() => getDinamicaRespuestas.run({ actividadId: 'no-es-uuid' }, facilitador));
});
await prueba('todo lo que contestó una persona: sus respuestas en el orden de las actividades, con las que no contestó sin valor', async () => {
  const r = (await getDinamicaRespuestasDePersona.run({ participanteId: pAna }, facilitador)) as any;
  assert.equal(r.found, true);
  assert.deepEqual([r.persona.alias, r.persona.dinamica], ['Ana', 'Respuestas por persona']);
  assert.deepEqual(r.actividades.map((a: any) => [a.orden, a.titulo, a.valor !== undefined]), [[1, '¿Cuáles te gustan?', true], [2, 'Ordena tus favoritas', true], [3, 'Califica cada muestra', true]]);
  const vistas = r.actividades.map((a: any) => verRespuesta(a.tipo, a.config, a.valor));
  assert.deepEqual(vistas[0], { tipo: 'elegir', elegidas: ['Fresa'] }, 'lo último que contestó');
  assert.deepEqual(vistas[1], { tipo: 'ordenar', orden: ['B', 'A', 'C'] });
  assert.deepEqual(vistas[2].muestras[0].valores[0], { id: 'a1', label: 'Dulzor', valor: 8 });
  const c = (await getDinamicaRespuestasDePersona.run({ participanteId: pCarla }, facilitador)) as any;
  assert.deepEqual(c.actividades.map((a: any) => a.valor !== undefined), [true, false, false], 'Carla solo contestó la primera');
});
await prueba('todo lo de una persona: una que no existe da found false; sin sesión no se puede; un id inválido se rechaza', async () => {
  assert.deepEqual(await getDinamicaRespuestasDePersona.run({ participanteId: NADA }, facilitador), { found: false });
  await assert.rejects(() => getDinamicaRespuestasDePersona.run({ participanteId: pAna }, sinSesion), rechazadoCon('UNAUTHORIZED'));
  await assert.rejects(() => getDinamicaRespuestasDePersona.run({ participanteId: 'no-es-uuid' }, facilitador));
});

// ── resultados por sesión ────────────────────────────────────────────────────
const gUno = await crear('Grupo Uno', { proyectoId: proyectoC });
const uElegir = await actividad(gUno.id, 'elegir', 'Marca preferida', MARCAS);
const uCalificar = await actividad(gUno.id, 'calificar', 'Califica cada muestra', SENSORIAL);
const gDos = await duplicarDinamica(gUno.id, 'Grupo Dos');
const [dElegir, dCalificar] = (await detalle(gDos.id)).actividades;
const gTres = await crear('Grupo Tres', { proyectoId: proyectoC }); // misma pregunta con OTRAS opciones: no es «la misma»
const tElegir = await actividad(gTres.id, 'elegir', 'Marca preferida', MARCAS_DOS);
const gOtro = await crear('Grupo Otro Proyecto', { proyectoId: proyectoB }); // igual, pero de otro proyecto (el B, donde nadie más tiene actividades iguales)
const oElegir = await duplicarActividad(uElegir.id, gOtro.id);
const gSin = await crear('Grupo Sin Proyecto'); // igual, pero sin proyecto
const sElegir = await duplicarActividad(uElegir.id, gSin.id);
await pg.query(`update dinamicas_sesiones set created_at = now() - interval '3 days' where id = $1`, [gUno.id]);
await pg.query(`update dinamicas_sesiones set created_at = now() - interval '2 days' where id = $1`, [gDos.id]);

await abrir(uElegir.id); await abrir(dElegir.id); await abrir(tElegir.id); await abrir(oElegir.id); await abrir(sElegir.id);
for (const [alias, voto] of [['Ana', 'o1'], ['Beto', 'o1'], ['Carla', 'o2']]) await contestar(await entrar(gUno.codigo, alias), uElegir.id, [voto]);
for (const [alias, voto] of [['Dani', 'o3'], ['Eva', 'o3'], ['Fer', 'o1'], ['Gus', 'o3']]) await contestar(await entrar(gDos.codigo, alias), dElegir.id, [voto]);
await contestar(await entrar(gTres.codigo, 'Hugo'), tElegir.id, ['o1']);
for (const alias of ['Iris', 'Jaime']) await contestar(await entrar(gOtro.codigo, alias), oElegir.id, ['o1']);
await contestar(await entrar(gSin.codigo, 'Kiko'), sElegir.id, ['o2']);
await abrir(uCalificar.id);
await contestar(await entrar(gUno.codigo, 'Ana'), uCalificar.id, { m1: { a1: 8, a2: 2 }, m2: { a1: 4, a2: 6 } });
await contestar(await entrar(gUno.codigo, 'Beto'), uCalificar.id, { m1: { a1: 6, a2: 2 }, m2: { a1: 4, a2: 8 } });
await abrir(dCalificar.id);
await contestar(await entrar(gDos.codigo, 'Dani'), dCalificar.id, { m1: { a1: 2, a2: 4 }, m2: { a1: 9, a2: 9 } });

await prueba('el detalle dice en cuántas otras dinámicas del mismo proyecto está «la misma» actividad: no cuentan otras opciones, otro proyecto ni la que no tiene proyecto', async () => {
  const uno = await detalle(gUno.id);
  assert.deepEqual(uno.actividades.map((a: any) => [a.titulo, a.hermanas]), [['Marca preferida', 1], ['Califica cada muestra', 1]]);
  assert.deepEqual((await detalle(gDos.id)).actividades.map((a: any) => a.hermanas), [1, 1]);
  assert.deepEqual((await detalle(gTres.id)).actividades.map((a: any) => a.hermanas), [0]);
  assert.deepEqual((await detalle(gOtro.id)).actividades.map((a: any) => a.hermanas), [0]);
  assert.deepEqual((await detalle(gSin.id)).actividades.map((a: any) => a.hermanas), [0]);
});
await prueba('por sesión: una columna por dinámica del proyecto (la más vieja primero) con sus resultados, y el total de todas juntas', async () => {
  const r = await resultadosPorSesion(uElegir.id);
  assert.equal(r.found, true);
  assert.deepEqual([r.actividad.titulo, r.actividad.tipo], ['Marca preferida', 'elegir']);
  assert.deepEqual(r.grupos.map((g: any) => [g.nombre, g.actual, g.resumen.total]), [['Grupo Uno', true, 3], ['Grupo Dos', false, 4]]);
  assert.deepEqual(r.grupos.map((g: any) => g.resumen.opciones.map((o: any) => o.votos)), [[2, 1, 0], [1, 0, 3]]);
  assert.deepEqual(r.grupos.map((g: any) => g.codigo), [gUno.codigo, gDos.codigo]);
  assert.deepEqual(r.grupos.map((g: any) => g.actividadId), [uElegir.id, dElegir.id]);
  assert.equal(r.total.total, 7, 'no se cuelan las respuestas de las otras opciones, del otro proyecto ni de la que no tiene proyecto');
  assert.deepEqual(r.total.opciones.map((o: any) => [o.votos, o.pct]), [[3, 42.9], [1, 14.3], [3, 42.9]]);
  const desdeDos = await resultadosPorSesion(dElegir.id);
  assert.deepEqual(desdeDos.grupos.map((g: any) => [g.nombre, g.actual]), [['Grupo Uno', false], ['Grupo Dos', true]]);
  assert.equal(desdeDos.total.total, 7);
});
await prueba('por sesión: el orden de las columnas es el de creación de las dinámicas, no el de captura', async () => {
  await pg.query(`update dinamicas_sesiones set created_at = now() - interval '1 day' where id = $1`, [gUno.id]);
  assert.deepEqual((await resultadosPorSesion(uElegir.id)).grupos.map((g: any) => g.nombre), ['Grupo Dos', 'Grupo Uno']);
  await pg.query(`update dinamicas_sesiones set created_at = now() - interval '3 days' where id = $1`, [gUno.id]);
  assert.deepEqual((await resultadosPorSesion(uElegir.id)).grupos.map((g: any) => g.nombre), ['Grupo Uno', 'Grupo Dos']);
});
await prueba('por sesión en calificar: el total junta las respuestas (no promedia los promedios) y la tabla de comparación sale de esos mismos datos', async () => {
  const r = await resultadosPorSesion(uCalificar.id);
  const dulzorA = (x: any) => x.muestras[0].atributos[0];
  assert.deepEqual(r.grupos.map((g: any) => [dulzorA(g.resumen).promedio, dulzorA(g.resumen).n]), [[7, 2], [2, 1]]);
  assert.deepEqual([dulzorA(r.total).promedio, dulzorA(r.total).n], [5.33, 3], '8, 6 y 2 juntos dan 5.33; el promedio de 7 y 2 daría 4.5');
  const tabla = compararGrupos([...r.grupos.map((g: any) => ({ label: g.nombre, resumen: g.resumen })), { label: 'Total', resumen: r.total }])!;
  assert.deepEqual(tabla.encabezados, ['Grupo Uno', 'Grupo Dos', 'Total']);
  assert.deepEqual(tabla.secciones[0].filas[0].celdas.map((c) => c.texto), ['7', '2', '5.33']);
  const e = await resultadosPorSesion(uElegir.id);
  const tablaElegir = compararGrupos([...e.grupos.map((g: any) => ({ label: g.nombre, resumen: g.resumen })), { label: 'Total', resumen: e.total }])!;
  assert.deepEqual(tablaElegir.secciones[0].filas[0].celdas.map((c) => c.texto), ['66.7% (2)', '25% (1)', '42.9% (3)']);
});
await prueba('una dinámica sin proyecto o sin nadie con quien compararse sale sola, con su propio total', async () => {
  const r = await resultadosPorSesion(sElegir.id);
  assert.deepEqual(r.grupos.map((g: any) => [g.nombre, g.actual]), [['Grupo Sin Proyecto', true]]);
  assert.equal(r.total.total, 1);
  const t = await resultadosPorSesion(tElegir.id);
  assert.deepEqual(t.grupos.map((g: any) => g.nombre), ['Grupo Tres']);
});
await prueba('«la misma» actividad exige el mismo título (sin importar mayúsculas): con otro título aunque tenga las mismas opciones no se junta; si se cambia el título, deja de juntarse', async () => {
  const gCinco = await crear('Grupo Cinco', { proyectoId: proyectoC });
  const otra = await actividad(gCinco.id, 'elegir', 'Pregunta distinta', MARCAS); // mismas opciones, otro título
  const igual = await actividad(gCinco.id, 'elegir', 'marca PREFERIDA', MARCAS); // mismo título con otras mayúsculas
  await abrir(igual.id);
  await contestar(await entrar(gCinco.codigo, 'Lalo'), igual.id, ['o2']);
  const r = await resultadosPorSesion(uElegir.id);
  assert.deepEqual(r.grupos.map((g: any) => g.nombre), ['Grupo Uno', 'Grupo Dos', 'Grupo Cinco']);
  assert.equal(r.grupos[2].actividadId, igual.id);
  assert.equal(r.total.total, 8);
  assert.equal((await detalle(gUno.id)).actividades[0].hermanas, 2);
  const desdeLaOtra = await resultadosPorSesion(otra.id);
  assert.deepEqual(desdeLaOtra.grupos.map((g: any) => g.nombre), ['Grupo Cinco'], 'ninguna otra dinámica tiene una con ese título');
  assert.equal((await detalle(gCinco.id)).actividades[0].hermanas, 0);
  // cambiar solo el título se puede aunque ya tenga respuestas; deja de ser «la misma»
  await actividad(gCinco.id, 'elegir', 'Un nombre cualquiera', MARCAS, igual.id);
  assert.deepEqual((await resultadosPorSesion(uElegir.id)).grupos.map((g: any) => g.nombre), ['Grupo Uno', 'Grupo Dos']);
  assert.equal((await detalle(gUno.id)).actividades[0].hermanas, 1);
});
await prueba('si una dinámica tiene varias con el mismo título y las mismas opciones, entra la de menor orden, y cuenta una sola vez', async () => {
  const gSiete = await crear('Grupo Siete', { proyectoId: proyectoC });
  const primera = await actividad(gSiete.id, 'calificar', 'Califica cada muestra', SENSORIAL);
  const segunda = await actividad(gSiete.id, 'calificar', 'Califica cada muestra', SENSORIAL);
  const r = await resultadosPorSesion(uCalificar.id);
  assert.equal(r.grupos.filter((g: any) => g.nombre === 'Grupo Siete').length, 1);
  assert.equal(r.grupos.find((g: any) => g.nombre === 'Grupo Siete').actividadId, primera.id);
  assert.equal((await detalle(gUno.id)).actividades[1].hermanas, 2, 'Dos y Siete');
  void segunda;
});
await prueba('si se cambian las opciones de una copia (sin respuestas) deja de ser «la misma»: baja el conteo del detalle y sale de la comparación', async () => {
  const gSeis = await crear('Grupo Seis', { proyectoId: proyectoC });
  const copia = await duplicarActividad(uCalificar.id, gSeis.id);
  assert.equal((await detalle(gUno.id)).actividades[1].hermanas, 3, 'Dos, Siete y Seis');
  assert.ok((await resultadosPorSesion(uCalificar.id)).grupos.some((g: any) => g.nombre === 'Grupo Seis'));
  const config = (await detalle(gSeis.id)).actividades[0].config;
  await actividad(gSeis.id, 'calificar', copia.titulo, { ...config, atributos: [...config.atributos, { label: 'Aroma' }] }, copia.id);
  assert.equal((await detalle(gUno.id)).actividades[1].hermanas, 2);
  assert.ok(!(await resultadosPorSesion(uCalificar.id)).grupos.some((g: any) => g.nombre === 'Grupo Seis'));
});
await prueba('«la misma» actividad exige también el mismo tipo: una de otro tipo con el mismo título y la misma configuración no se junta ni se cuenta', async () => {
  const gOcho = await crear('Grupo Ocho', { proyectoId: proyectoC });
  const antes = (await detalle(gUno.id)).actividades[0].hermanas;
  // Se copia la configuración tal cual pero como «ordenar» (las dos llevan «opciones»). Desde la pantalla no se puede armar así: por eso va directo a la base.
  await pg.query(
    `insert into dinamicas_actividades (sesion_id, orden, tipo, titulo, config) select $1, 1, 'ordenar', titulo, config from dinamicas_actividades where id = $2`,
    [gOcho.id, uElegir.id],
  );
  assert.ok(!(await resultadosPorSesion(uElegir.id)).grupos.some((g: any) => g.nombre === 'Grupo Ocho'), 'no sale como columna');
  assert.equal((await detalle(gUno.id)).actividades[0].hermanas, antes, 'no cuenta como «la misma»');
  assert.equal((await detalle(gOcho.id)).actividades[0].hermanas, 0, 'ni desde su lado');
});
await prueba('por sesión: una actividad que no existe da found false; sin sesión no se puede; un id inválido se rechaza', async () => {
  assert.deepEqual(await getDinamicaResultadosPorSesion.run({ actividadId: NADA }, facilitador), { found: false });
  await assert.rejects(() => getDinamicaResultadosPorSesion.run({ actividadId: uElegir.id }, sinSesion), rechazadoCon('UNAUTHORIZED'));
  await assert.rejects(() => getDinamicaResultadosPorSesion.run({ actividadId: 'no-es-uuid' }, facilitador));
});

console.log(`\n${n - fallas} de ${n} pruebas pasaron${fallas ? `, ${fallas} fallaron` : ''}.`);
process.exit(fallas ? 1 : 0);
