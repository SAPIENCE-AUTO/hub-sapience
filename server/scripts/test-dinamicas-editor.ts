// Pruebas de la lógica del editor de actividades de «Dinámicas» (src/lib/dinamicas/editor.ts): el estado hecho de renglones, cómo se convierte a la configuración que
// entiende el servidor (con los ids de lo ya guardado), qué falta para guardar dicho en llano, la vista previa del celular y las operaciones de los renglones. Es lógica
// pura: sin base de datos ni pantalla. Todos los datos son inventados.
// uso: node server/node_modules/.bin/tsx server/scripts/test-dinamicas-editor.ts
import assert from 'node:assert/strict';
import {
  ESCALAS, SUGERIDOS, agregarSugerido, claveDe, conTexto, entradaDe, esEscalaComun, estadoDe, estadoInicial, filaNueva, insertarFila, maximoValido, moverFila, pendientes,
  ponerFila, problemaDeEscala, quitarFila, repetidasDe, topesPosibles, topValido, unirFrases, vistaDe, type EstadoEditor, type Fila,
} from '../../src/lib/dinamicas/editor';
import { LIMITES, type Config, type ConfigCalificar, type ConfigElegir, type ConfigOrdenar, type TipoActividad } from '../../src/lib/dinamicas/tipos';
import { normalizarConfig } from '../../src/lib/dinamicas/validar';

let n = 0;
let fallas = 0;
function prueba(nombre: string, fn: () => void) {
  n++;
  try {
    fn();
    console.log(`ok   ${nombre}`);
  } catch (e) {
    fallas++;
    console.log(`FALLA ${nombre}: ${process.env.VERBOSO ? (e as Error).message : (e as Error).message.split('\n')[0]}`);
  }
}

/** Igual que canonico() del servidor: así compara lo guardado contra lo nuevo para saber si una actividad con respuestas cambió. */
const canonico = (v: unknown): string =>
  JSON.stringify(v, (_k, val) => (val && typeof val === 'object' && !Array.isArray(val) ? Object.fromEntries(Object.entries(val as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))) : val));
const configOk = (tipo: TipoActividad, entrada: unknown): Config => {
  const r = normalizarConfig(tipo, entrada);
  if (r.ok === false) assert.fail(r.motivo);
  return (r as { ok: true; valor: Config }).valor;
};
const filas = (...textos: string[]): Fila[] => textos.map((label) => filaNueva({ label }));
const estado = (cambio: Partial<EstadoEditor> = {}): EstadoEditor => ({ ...estadoInicial(), ...cambio });
const calificarListo = (cambio: Partial<EstadoEditor> = {}): EstadoEditor => estado({
  titulo: 'Califica cada muestra', muestras: filas('Muestra A', 'Muestra B'),
  atributos: [filaNueva({ label: 'Dulzor', izq: 'Nada dulce', der: 'Muy dulce' }), filaNueva({ label: 'Aroma' })], ...cambio,
});

// ── estado inicial ───────────────────────────────────────────────────────────
prueba('una actividad nueva trae renglones en blanco (3 de opciones, 3 de muestras, 1 de atributo) y la escala de 0 a 10; las claves de pantalla no se repiten', () => {
  const e = estadoInicial();
  assert.deepEqual([e.opciones.length, e.muestras.length, e.atributos.length], [3, 3, 1]);
  assert.deepEqual([e.formato, e.escalaMin, e.escalaMax, e.multiple, e.maximo, e.top, e.titulo], ['deslizador', '0', '10', false, '', '', '']);
  const claves = [...e.opciones, ...e.muestras, ...e.atributos, ...estadoInicial().opciones].map((f) => f.clave);
  assert.equal(new Set(claves).size, claves.length);
  assert.ok([...e.opciones, ...e.muestras, ...e.atributos].every((f) => !f.id && !f.label && !f.izq && !f.der));
});

// ── qué falta para guardar ───────────────────────────────────────────────────
prueba('lo que falta se dice en frases llanas y en el orden de la pantalla, por tipo', () => {
  assert.deepEqual(pendientes('calificar', estadoInicial()), ['poner qué se les pregunta', 'agregar al menos una muestra', 'agregar al menos un atributo']);
  assert.deepEqual(pendientes('elegir', estadoInicial()), ['poner qué se les pregunta', 'agregar al menos 2 opciones']);
  assert.deepEqual(pendientes('ordenar', estadoInicial()), ['poner qué se les pregunta', 'agregar al menos 2 opciones']);
  assert.deepEqual(pendientes('elegir', estado({ titulo: '¿Cuál?', opciones: filas('Una') })), ['agregar una opción más']);
  assert.deepEqual(pendientes('calificar', estado({ titulo: 'x', muestras: filas('A'), atributos: filas('') })), ['agregar al menos un atributo']);
});
prueba('con todo lo necesario ya no falta nada, y es lo mismo que acepta el servidor', () => {
  assert.deepEqual(pendientes('calificar', calificarListo()), []);
  assert.deepEqual(pendientes('elegir', estado({ titulo: '¿Cuál?', opciones: filas('Uno', 'Dos') })), []);
  assert.deepEqual(pendientes('ordenar', estado({ titulo: 'Ordena', opciones: filas('Uno', 'Dos', 'Tres') })), []);
  for (const [tipo, e] of [['calificar', calificarListo()], ['elegir', estado({ titulo: 'x', opciones: filas('Uno', 'Dos') })], ['ordenar', estado({ titulo: 'x', opciones: filas('Uno', 'Dos') })]] as const) {
    assert.equal(normalizarConfig(tipo, entradaDe(tipo, e)).ok, true);
  }
});
prueba('los renglones en blanco y los espacios de más no cuentan', () => {
  const e = estado({ titulo: '   ', opciones: [filaNueva({ label: '  ' }), filaNueva({ label: ' Uno ' }), filaNueva({ label: '' }), filaNueva({ label: 'Dos   Tres' })] });
  assert.deepEqual(pendientes('elegir', e), ['poner qué se les pregunta']);
  assert.deepEqual(conTexto(e.opciones).map((f) => f.label), [' Uno ', 'Dos   Tres']);
  const r = configOk('elegir', entradaDe('elegir', { ...e, titulo: 'x' })) as ConfigElegir;
  assert.deepEqual(r.opciones.map((o) => o.label), ['Uno', 'Dos Tres']);
});
prueba('lo repetido (sin importar acentos, mayúsculas ni espacios) se marca y no deja guardar', () => {
  const e = calificarListo({ muestras: filas('Muestra A', 'MUESTRA  a') });
  assert.deepEqual(pendientes('calificar', e), ['quitar lo que está repetido']);
  // Lo mismo con los atributos (cada lista se revisa por separado: la misma palabra en una muestra y en un atributo no es repetida).
  assert.deepEqual(pendientes('calificar', calificarListo({ atributos: filas('Dulzor', 'dulzor') })), ['quitar lo que está repetido']);
  assert.deepEqual(pendientes('calificar', calificarListo({ muestras: filas('Dulzor', 'Aroma'), atributos: filas('Dulzor', 'Aroma') })), []);
  assert.deepEqual([...repetidasDe(filas('Café', 'cafe', 'Té', ''))], ['cafe']);
  assert.deepEqual([...repetidasDe(filas('Uno', 'Dos', '', ''))], []);
  assert.equal(claveDe('  CAFÉ  con   leche'), 'cafe con leche');
  assert.deepEqual(pendientes('elegir', estado({ titulo: 'x', opciones: filas('Árbol', 'arbol') })), ['quitar lo que está repetido']);
});
prueba('la escala del deslizador: vacía, igual, al revés o de más de 100 pasos se avisa; con estrellas no se revisa', () => {
  assert.equal(problemaDeEscala('0', '10'), null);
  assert.equal(problemaDeEscala('-3', '3'), null);
  assert.equal(problemaDeEscala('0', '100'), null);
  assert.equal(problemaDeEscala('', '10'), 'poner la escala con dos números enteros');
  assert.equal(problemaDeEscala('0', ''), 'poner la escala con dos números enteros');
  assert.equal(problemaDeEscala('-', '10'), 'poner la escala con dos números enteros');
  assert.equal(problemaDeEscala('1.5', '10'), 'poner la escala con dos números enteros');
  assert.equal(problemaDeEscala('5', '5'), 'poner en «Hasta» un número más grande que en «Desde»');
  assert.equal(problemaDeEscala('7', '2'), 'poner en «Hasta» un número más grande que en «Desde»');
  assert.equal(problemaDeEscala('0', '101'), 'usar una escala de máximo 100 pasos');
  assert.deepEqual(pendientes('calificar', calificarListo({ escalaMin: '5', escalaMax: '5' })), ['poner en «Hasta» un número más grande que en «Desde»']);
  assert.deepEqual(pendientes('calificar', calificarListo({ formato: 'estrellas', escalaMin: '', escalaMax: 'x' })), []);
  // Un campo vacío NO se toma por 0: el servidor también lo rechaza.
  assert.equal(normalizarConfig('calificar', entradaDe('calificar', calificarListo({ escalaMin: '' }))).ok, false);
  assert.equal((entradaDe('calificar', calificarListo({ escalaMin: '' })) as { min: unknown }).min, null);
});
prueba('si el servidor rechazaría algo que la pantalla no previó, su motivo se agrega y «Guardar» no se habilita', () => {
  const muchas = estado({ titulo: 'x', muestras: filas(...Array.from({ length: LIMITES.muestras + 1 }, (_, i) => `Muestra ${i + 1}`)), atributos: filas('Dulzor') });
  assert.deepEqual(pendientes('calificar', muchas), [`Máximo ${LIMITES.muestras} muestras`]);
  const largo = estado({ titulo: 'x'.repeat(LIMITES.titulo + 1), opciones: filas('Uno', 'Dos') });
  assert.deepEqual(pendientes('elegir', largo), [`El título pasa de ${LIMITES.titulo} caracteres`]);
  const texto = estado({ titulo: 'x', opciones: filas('a'.repeat(LIMITES.texto + 1), 'Dos') });
  assert.equal(pendientes('elegir', texto).length, 1);
});
prueba('unirFrases: una sola, dos con «y» y tres o más con comas', () => {
  assert.equal(unirFrases([]), '');
  assert.equal(unirFrases(['a']), 'a');
  assert.equal(unirFrases(['a', 'b']), 'a y b');
  assert.equal(unirFrases(['a', 'b', 'c']), 'a, b y c');
});

// ── conversión a lo que entiende el servidor ─────────────────────────────────
prueba('calificar: los extremos van en sus propias casillas (izq y der), sin símbolos; los que se dejan vacíos no se mandan', () => {
  const c = configOk('calificar', entradaDe('calificar', calificarListo())) as ConfigCalificar;
  assert.deepEqual(c.muestras, [{ id: 'm1', label: 'Muestra A' }, { id: 'm2', label: 'Muestra B' }]);
  assert.deepEqual(c.atributos, [{ id: 'a1', label: 'Dulzor', izq: 'Nada dulce', der: 'Muy dulce' }, { id: 'a2', label: 'Aroma' }]);
  assert.equal('izq' in c.atributos[1] || 'der' in c.atributos[1], false);
  assert.deepEqual([c.formato, c.min, c.max], ['deslizador', 0, 10]);
  // Un solo extremo también vale.
  const solo = configOk('calificar', entradaDe('calificar', calificarListo({ atributos: [filaNueva({ label: 'Dulzor', izq: '  Nada  ', der: '' })] }))) as ConfigCalificar;
  assert.deepEqual(solo.atributos, [{ id: 'a1', label: 'Dulzor', izq: 'Nada' }]);
});
prueba('estrellas: la escala va de 1 a 5 sin importar lo que haya en las casillas de la escala', () => {
  const c = configOk('calificar', entradaDe('calificar', calificarListo({ formato: 'estrellas', escalaMin: '0', escalaMax: '99' }))) as ConfigCalificar;
  assert.deepEqual([c.formato, c.min, c.max], ['estrellas', 1, 5]);
});
prueba('elegir: el tope solo se manda si pueden marcar varias; ordenar: «solo sus primeras» solo si cabe', () => {
  const base = { titulo: 'x', opciones: filas('Uno', 'Dos', 'Tres', 'Cuatro') };
  assert.deepEqual(configOk('elegir', entradaDe('elegir', estado({ ...base, multiple: false, maximo: '2' }))), { opciones: ['Uno', 'Dos', 'Tres', 'Cuatro'].map((label, i) => ({ id: `o${i + 1}`, label })), multiple: false });
  assert.equal((configOk('elegir', entradaDe('elegir', estado({ ...base, multiple: true, maximo: '2' }))) as ConfigElegir).max, 2);
  assert.equal((configOk('elegir', entradaDe('elegir', estado({ ...base, multiple: true, maximo: '' }))) as ConfigElegir).max, undefined);
  assert.equal((configOk('elegir', entradaDe('elegir', estado({ ...base, multiple: true, maximo: '4' }))) as ConfigElegir).max, undefined, 'tantas como opciones = sin tope');
  assert.equal((configOk('ordenar', entradaDe('ordenar', estado({ ...base, top: '3' }))) as ConfigOrdenar).top, 3);
  assert.equal((configOk('ordenar', entradaDe('ordenar', estado({ ...base, top: '' }))) as ConfigOrdenar).top, undefined);
  // Lo que se le manda al servidor: sin «varias» el tope no viaja, aunque la casilla lo tenga escrito de antes.
  assert.equal((entradaDe('elegir', estado({ ...base, multiple: false, maximo: '2' })) as { max?: number }).max, undefined, 'sin «varias» no se manda el tope');
  assert.equal((entradaDe('elegir', estado({ ...base, multiple: true, maximo: '2' })) as { max?: number }).max, 2);
  assert.equal((entradaDe('elegir', estado({ ...base, multiple: true, maximo: ' ' })) as { max?: number }).max, undefined, 'casilla en blanco = las que quieran');
});

// ── editar lo ya guardado ────────────────────────────────────────────────────
const GUARDADAS: Array<[string, TipoActividad, Config]> = [
  ['elegir una', 'elegir', { opciones: [{ id: 'o1', label: 'Uno' }, { id: 'o2', label: 'Dos' }], multiple: false }],
  ['elegir varias con tope', 'elegir', { opciones: [{ id: 'o1', label: 'Uno' }, { id: 'o2', label: 'Dos' }, { id: 'o3', label: 'Tres' }], multiple: true, max: 2 }],
  ['ordenar todas', 'ordenar', { opciones: [{ id: 'o1', label: 'Uno' }, { id: 'o2', label: 'Dos' }] }],
  ['ordenar las primeras', 'ordenar', { opciones: [{ id: 'o1', label: 'Uno' }, { id: 'o2', label: 'Dos' }, { id: 'o3', label: 'Tres' }], top: 2 }],
  ['calificar con extremos', 'calificar', { muestras: [{ id: 'm1', label: 'Muestra A' }, { id: 'm2', label: 'Muestra B' }], atributos: [{ id: 'a1', label: 'Dulzor', izq: 'Nada dulce', der: 'Muy dulce' }, { id: 'a2', label: 'Aroma' }], formato: 'deslizador', min: 0, max: 10 }],
  ['calificar con estrellas', 'calificar', { muestras: [{ id: 'm1', label: 'Muestra A' }], atributos: [{ id: 'a1', label: 'Gusto', izq: 'Poco' }], formato: 'estrellas', min: 1, max: 5 }],
  ['calificar con escala rara', 'calificar', { muestras: [{ id: 'm1', label: 'Muestra A' }], atributos: [{ id: 'a1', label: 'Gusto', der: 'Mucho' }], formato: 'deslizador', min: -3, max: 3 }],
  ['ids que no son 1, 2, 3', 'elegir', { opciones: [{ id: 'o2', label: 'Dos' }, { id: 'o7', label: 'Siete' }], multiple: false }],
];
prueba('al abrir una actividad guardada y guardarla sin tocar nada sale EXACTAMENTE la misma configuración (con los mismos ids): una con respuestas no se rechaza', () => {
  for (const [nombre, tipo, config] of GUARDADAS) {
    const e = estadoDe({ tipo, titulo: 'Título', config });
    assert.deepEqual(pendientes(tipo, e), [], nombre);
    const salida = configOk(tipo, entradaDe(tipo, e));
    assert.equal(canonico(salida), canonico(config), nombre);
  }
});
prueba('al abrir una actividad guardada, cada renglón trae su id y su texto (y los extremos en sus casillas)', () => {
  const [, , config] = GUARDADAS[4];
  const e = estadoDe({ tipo: 'calificar', titulo: 'Califica', config });
  assert.equal(e.titulo, 'Califica');
  assert.deepEqual(e.muestras.map((f) => [f.id, f.label]), [['m1', 'Muestra A'], ['m2', 'Muestra B']]);
  assert.deepEqual(e.atributos.map((f) => [f.id, f.label, f.izq, f.der]), [['a1', 'Dulzor', 'Nada dulce', 'Muy dulce'], ['a2', 'Aroma', '', '']]);
  assert.deepEqual([e.formato, e.escalaMin, e.escalaMax], ['deslizador', '0', '10']);
  const [, , elegir] = GUARDADAS[1];
  const ee = estadoDe({ tipo: 'elegir', titulo: 'x', config: elegir });
  assert.deepEqual([ee.multiple, ee.maximo], [true, '2']);
  const [, , ordenar] = GUARDADAS[3];
  assert.equal(estadoDe({ tipo: 'ordenar', titulo: 'x', config: ordenar }).top, '2');
});
prueba('cambiar una actividad sin respuestas: quitar un renglón conserva los demás ids; agregar uno nuevo renumera todo sin chocar', () => {
  const [, , config] = GUARDADAS[3];
  const e = estadoDe({ tipo: 'ordenar', titulo: 'x', config });
  const sinSegundo = { ...e, top: '', opciones: quitarFila(e.opciones, 1) };
  assert.deepEqual((configOk('ordenar', entradaDe('ordenar', sinSegundo)) as ConfigOrdenar).opciones, [{ id: 'o1', label: 'Uno' }, { id: 'o3', label: 'Tres' }]);
  const conNueva = { ...e, top: '', opciones: insertarFila(e.opciones, 1, filaNueva({ label: 'Nueva' })) };
  const ids = (configOk('ordenar', entradaDe('ordenar', conNueva)) as ConfigOrdenar).opciones.map((o) => o.id);
  assert.deepEqual(ids, ['o1', 'o2', 'o3', 'o4']);
});

// ── operaciones de los renglones ─────────────────────────────────────────────
prueba('mover un renglón lo sube o lo baja con su id y su texto; en las orillas no hace nada', () => {
  const lista = [filaNueva({ id: 'a1', label: 'Uno' }), filaNueva({ id: 'a2', label: 'Dos' }), filaNueva({ id: 'a3', label: 'Tres' })];
  const baja = moverFila(lista, 0, 1);
  assert.deepEqual(baja.map((f) => f.id), ['a2', 'a1', 'a3']);
  assert.deepEqual(moverFila(lista, 2, -1).map((f) => f.id), ['a1', 'a3', 'a2']);
  assert.equal(moverFila(lista, 0, -1), lista);
  assert.equal(moverFila(lista, 2, 1), lista);
  assert.equal(moverFila(lista, 5, 1), lista);
  assert.equal(moverFila(lista, 5, -1), lista, 'un lugar que no existe tampoco mueve nada');
  assert.equal(moverFila(lista, -1, 1), lista);
  assert.equal(moverFila([], 0, 1).length, 0);
  assert.deepEqual(lista.map((f) => f.id), ['a1', 'a2', 'a3'], 'no modifica la lista de origen');
  assert.equal(baja[1].clave, lista[0].clave, 'la clave de pantalla viaja con el renglón');
});
prueba('ponerFila cambia solo ese renglón; quitar e insertar no tocan los demás', () => {
  const lista = filas('Uno', 'Dos', 'Tres');
  const cambiada = ponerFila(lista, 1, { label: 'Doce', izq: 'bajo' });
  assert.deepEqual(cambiada.map((f) => f.label), ['Uno', 'Doce', 'Tres']);
  assert.equal(cambiada[1].izq, 'bajo');
  assert.equal(cambiada[0], lista[0]);
  assert.deepEqual(quitarFila(lista, 0).map((f) => f.label), ['Dos', 'Tres']);
  assert.deepEqual(insertarFila(lista, 3, filaNueva({ label: 'Cuatro' })).map((f) => f.label), ['Uno', 'Dos', 'Tres', 'Cuatro']);
  assert.deepEqual(insertarFila(lista, 0, filaNueva({ label: 'Cero' })).map((f) => f.label), ['Cero', 'Uno', 'Dos', 'Tres']);
});

// ── atributos sugeridos ──────────────────────────────────────────────────────
prueba('un atributo sugerido llena el primer renglón en blanco; si no hay, se agrega al final; si ya está o no cabe, no se agrega', () => {
  const dulzor = SUGERIDOS.find((s) => s.label === 'Dulzor')!;
  const inicial = estadoInicial().atributos;
  const a = agregarSugerido(inicial, dulzor, LIMITES.atributos);
  assert.equal(a.filas.length, 1);
  assert.deepEqual([a.filas[0].label, a.filas[0].izq, a.filas[0].der], ['Dulzor', 'Nada dulce', 'Muy dulce']);
  assert.equal(a.filas[0].clave, inicial[0].clave, 'ocupa el renglón en blanco, no deja un hueco arriba');
  assert.equal(a.clave, inicial[0].clave);
  const amargor = SUGERIDOS.find((s) => s.label === 'Amargor')!;
  const b = agregarSugerido(a.filas, amargor, LIMITES.atributos);
  assert.deepEqual(b.filas.map((f) => f.label), ['Dulzor', 'Amargor']);
  assert.equal(b.clave, b.filas[1].clave);
  // ya está (sin importar mayúsculas): no cambia nada
  const repetido = agregarSugerido([filaNueva({ label: 'DULZOR' })], dulzor, LIMITES.atributos);
  assert.equal(repetido.filas.length, 1);
  assert.equal(repetido.clave, undefined);
  // no cabe
  const llena = filas(...Array.from({ length: LIMITES.atributos }, (_, i) => `Atributo ${i + 1}`));
  assert.equal(agregarSugerido(llena, dulzor, LIMITES.atributos).filas, llena);
  // llena pero con un renglón en blanco: usa el blanco
  const conHueco = [...llena.slice(0, -1), filaNueva()];
  assert.equal(agregarSugerido(conHueco, dulzor, LIMITES.atributos).filas[LIMITES.atributos - 1].label, 'Dulzor');
  // un renglón a medias (solo escribieron un extremo) NO es un hueco: no se pisa; el sugerido va al renglón en blanco de abajo
  const aMedias = [filaNueva({ izq: 'Nada' }), filaNueva()];
  const c = agregarSugerido(aMedias, dulzor, LIMITES.atributos);
  assert.deepEqual([c.filas[0].label, c.filas[0].izq], ['', 'Nada']);
  assert.deepEqual([c.filas[1].label, c.filas[1].izq], ['Dulzor', 'Nada dulce']);
});
prueba('todos los atributos sugeridos son válidos: sin repetir, dentro de los límites y aceptados por el servidor', () => {
  assert.ok(SUGERIDOS.length >= 5);
  assert.equal(new Set(SUGERIDOS.map((s) => claveDe(s.label))).size, SUGERIDOS.length);
  for (const s of SUGERIDOS) {
    assert.ok(s.label.length <= LIMITES.texto && s.izq.length <= LIMITES.extremo && s.der.length <= LIMITES.extremo && s.izq && s.der, s.label);
    assert.ok(!/[|]/.test(`${s.label}${s.izq}${s.der}`), 'sin símbolos de separación');
  }
  const todos = estado({ titulo: 'x', muestras: filas('A'), atributos: SUGERIDOS.slice(0, LIMITES.atributos).map((s) => filaNueva({ ...s })) });
  assert.deepEqual(pendientes('calificar', todos), []);
});

// ── topes y escalas ──────────────────────────────────────────────────────────
prueba('el tope vale solo de 1 a una menos que las opciones; las opciones que se ofrecen son de 2 a una menos (más la que ya estuviera guardada)', () => {
  assert.equal(maximoValido('', 4), undefined);
  assert.equal(maximoValido('0', 4), undefined);
  assert.equal(maximoValido('x', 4), undefined);
  assert.equal(maximoValido('4', 4), undefined);
  assert.equal(maximoValido('9', 4), undefined);
  assert.equal(maximoValido('1.5', 4), undefined);
  assert.equal(maximoValido('1', 4), 1);
  assert.equal(maximoValido('3', 4), 3);
  assert.equal(topValido('2', 3), 2);
  assert.deepEqual(topesPosibles(5), [2, 3, 4]);
  assert.deepEqual(topesPosibles(3), [2]);
  assert.deepEqual(topesPosibles(2), []);
  assert.deepEqual(topesPosibles(0), []);
  assert.deepEqual(topesPosibles(5, 1), [1, 2, 3, 4]);
  assert.deepEqual(topesPosibles(5, 3), [2, 3, 4]);
});
prueba('las escalas comunes se reconocen y cualquier otra es «otra»', () => {
  assert.deepEqual(ESCALAS.map((s) => s.texto), ['0 a 10', '1 a 5', '1 a 7', '1 a 9']);
  for (const s of ESCALAS) assert.ok(esEscalaComun(String(s.min), String(s.max)));
  assert.equal(esEscalaComun('0', '20'), false);
  assert.equal(esEscalaComun('-3', '3'), false);
  assert.equal(esEscalaComun('', ''), false);
  assert.equal(esEscalaComun(' 1 ', '5'), true);
});

// ── vista previa del celular ─────────────────────────────────────────────────
prueba('la vista previa dibuja lo que ya hay aunque todavía no se pueda guardar', () => {
  const v = vistaDe('calificar', estado({ muestras: filas('Muestra A'), atributos: filas('') })) as ConfigCalificar;
  assert.deepEqual(v.muestras.map((m) => m.label), ['Muestra A']);
  assert.deepEqual(v.atributos, []);
  const vacia = vistaDe('elegir', estadoInicial()) as ConfigElegir;
  assert.deepEqual(vacia.opciones, []);
  const una = vistaDe('ordenar', estado({ opciones: filas('', 'Uno') })) as ConfigOrdenar;
  assert.deepEqual(una.opciones.map((o) => o.label), ['Uno']);
});
prueba('la vista previa usa los ids guardados y, para lo nuevo, ids de mentiras que no chocan entre sí', () => {
  const e = estado({ opciones: [filaNueva({ id: 'o5', label: 'Cinco' }), filaNueva({ label: 'Nueva' }), filaNueva({ label: '' }), filaNueva({ label: 'Otra' })] });
  const ids = (vistaDe('elegir', e) as ConfigElegir).opciones.map((o) => o.id);
  assert.deepEqual(ids, ['o5', 'v2', 'v3']);
  assert.equal(new Set(ids).size, ids.length);
});
prueba('la vista previa sigue las reglas del servidor: tope solo si cabe y solo con «varias»; escala rara se dibuja de 0 a 10; estrellas de 1 a 5; extremos de hasta 40 letras', () => {
  const base = estado({ opciones: filas('Uno', 'Dos', 'Tres') });
  assert.equal((vistaDe('elegir', { ...base, multiple: true, maximo: '2' }) as ConfigElegir).max, 2);
  assert.equal((vistaDe('elegir', { ...base, multiple: true, maximo: '3' }) as ConfigElegir).max, undefined);
  assert.equal((vistaDe('elegir', { ...base, multiple: false, maximo: '2' }) as ConfigElegir).max, undefined);
  assert.equal((vistaDe('ordenar', { ...base, top: '2' }) as ConfigOrdenar).top, 2);
  assert.equal((vistaDe('ordenar', { ...base, top: '3' }) as ConfigOrdenar).top, undefined);
  const rara = vistaDe('calificar', calificarListo({ escalaMin: '8', escalaMax: '2' })) as ConfigCalificar;
  assert.deepEqual([rara.min, rara.max], [0, 10]);
  const buena = vistaDe('calificar', calificarListo({ escalaMin: '1', escalaMax: '7' })) as ConfigCalificar;
  assert.deepEqual([buena.min, buena.max], [1, 7]);
  const estrellas = vistaDe('calificar', calificarListo({ formato: 'estrellas', escalaMin: '0', escalaMax: '99' })) as ConfigCalificar;
  assert.deepEqual([estrellas.formato, estrellas.min, estrellas.max], ['estrellas', 1, 5]);
  const largos = vistaDe('calificar', calificarListo({ atributos: [filaNueva({ label: 'Dulzor', izq: 'x'.repeat(60), der: ' ' })] })) as ConfigCalificar;
  assert.equal(largos.atributos[0].izq?.length, LIMITES.extremo);
  assert.equal('der' in largos.atributos[0], false);
});
prueba('lo que valida el servidor y lo que se ve en la vista previa coinciden cuando todo está completo', () => {
  for (const [tipo, e] of [
    ['calificar', calificarListo({ escalaMin: '1', escalaMax: '9' })],
    ['elegir', estado({ titulo: 'x', opciones: filas('Uno', 'Dos', 'Tres'), multiple: true, maximo: '2' })],
    ['ordenar', estado({ titulo: 'x', opciones: filas('Uno', 'Dos', 'Tres'), top: '2' })],
  ] as const) {
    const real = configOk(tipo, entradaDe(tipo, e));
    const vista = vistaDe(tipo, e);
    // Los ids de la vista son de mentiras (v1…) y los reales se numeran (o1…, m1…): se comparan sin ellos.
    const sinIds = (c: unknown): unknown => JSON.parse(JSON.stringify(c, (k, v) => (k === 'id' ? undefined : v)));
    assert.deepEqual(sinIds(vista), sinIds(real), tipo);
  }
});

console.log(fallas ? `\n${fallas} de ${n} pruebas fallaron` : `\nlas ${n} pruebas pasaron`);
process.exit(fallas ? 1 : 0);
