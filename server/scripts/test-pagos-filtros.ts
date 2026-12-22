// Pruebas de los filtros de Pagos de management por año, cliente y persona (src/lib/pagosManagement/filtros.ts): cómo se juntan las formas de escribir un cliente, los
// años que hay, el recorte por año o periodo y cliente, las personas y cómo se dice lo que se está viendo. Es lógica pura: sin base de datos ni pantalla. Todos los datos
// son inventados.
// uso: node server/node_modules/.bin/tsx server/scripts/test-pagos-filtros.ts
import assert from 'node:assert/strict';
import {
  SIN_CLIENTE, SIN_FECHA, TODOS, aniosDe, claveDeCliente, claveDePersona, clientesDe, conPersona, deCliente, descripcionDelAlcance, enAlcance, enAnio, haySinCliente, mensajeSinResultados, personasDe, textoDeLoQueSuman,
} from '../../src/lib/pagosManagement/filtros';
import { acumuladoPorPersona, type PersonaReparto, type ProyectoManagement } from '../../src/lib/pagosManagement/reparto';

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

let contador = 0;
const persona = (nombre: string, extra: Partial<PersonaReparto> = {}): PersonaReparto => ({ userId: `u-${nombre.toLowerCase().replace(/\s+/g, '-')}`, nombre, externo: false, porcentaje: 100, ...extra });
const proyecto = (cliente: string | undefined, inicio: string | undefined, personas: PersonaReparto[] = []): ProyectoManagement => ({
  repartoId: null, projectId: `p-${++contador}`, codigo: `EJ-${String(contador).padStart(3, '0')}`, cliente, inicio, rubrosDeal: {}, monedaDeal: 'MXN',
  rubros: [{ rubro: 'Management', monto: 1000 }], moneda: 'MXN', personas, eliminado: false,
});
const codigos = (xs: Array<{ codigo: string }>): string[] => xs.map((x) => x.codigo);
const HOY = '2026-12-02';

// ── cliente ──────────────────────────────────────────────────────────────────
prueba('la llave de un cliente junta las formas de escribirlo (mayúsculas, acentos y espacios) y lo que no trae cliente sale como «sin cliente»', () => {
  assert.equal(claveDeCliente('Marca Ejemplo'), claveDeCliente('  MARCA   ejemplo '));
  assert.equal(claveDeCliente('Cafetería Prueba'), claveDeCliente('CAFETERIA PRUEBA'));
  assert.notEqual(claveDeCliente('Marca Ejemplo'), claveDeCliente('Marca Ejemplo Dos'));
  for (const vacio of [undefined, '', '   ']) assert.equal(claveDeCliente(vacio), SIN_CLIENTE);
  assert.notEqual(claveDeCliente('Marca Ejemplo'), SIN_CLIENTE);
});
prueba('los clientes salen uno por llave, con la forma más repetida, ordenados sin importar acentos ni mayúsculas, y sin los que no traen cliente', () => {
  const fuentes = [
    { cliente: 'Marca Ejemplo' }, { cliente: 'MARCA EJEMPLO' }, { cliente: 'Marca Ejemplo' },
    { cliente: 'Cafetería Prueba' }, { cliente: 'Cafeteria Prueba' }, { cliente: 'Cafetería Prueba' },
    { cliente: 'Álamo Demo' }, { cliente: 'zeta ficticia' }, { cliente: undefined }, { cliente: '  ' }, {},
  ];
  const r = clientesDe(fuentes);
  // «Cafetería Prueba» gana aunque en orden alfabético «Cafeteria Prueba» va primero: lo que cuenta es cuántas veces está escrita, no el orden.
  assert.deepEqual(r.map((c) => c.nombre), ['Álamo Demo', 'Cafetería Prueba', 'Marca Ejemplo', 'zeta ficticia']);
  assert.equal(new Set(r.map((c) => c.clave)).size, r.length);
  assert.equal(r.find((c) => c.nombre === 'Marca Ejemplo')?.clave, claveDeCliente('MARCA EJEMPLO'));
  assert.deepEqual(clientesDe([]), []);
});
prueba('si dos formas empatan se ve la primera en orden alfabético, siempre la misma sin importar el orden en que lleguen', () => {
  const a = clientesDe([{ cliente: 'Cafetería Prueba' }, { cliente: 'Cafeteria Prueba' }]);
  const b = clientesDe([{ cliente: 'Cafeteria Prueba' }, { cliente: 'Cafetería Prueba' }]);
  assert.equal(a.length, 1);
  assert.equal(b.length, 1);
  assert.equal(a[0].nombre, 'Cafeteria Prueba');
  assert.equal(b[0].nombre, 'Cafeteria Prueba');
  assert.equal(clientesDe([{ cliente: 'MARCA EJEMPLO' }, { cliente: 'Marca Ejemplo' }])[0].nombre, clientesDe([{ cliente: 'Marca Ejemplo' }, { cliente: 'MARCA EJEMPLO' }])[0].nombre);
});
prueba('«sin cliente» solo se ofrece si de verdad hay algo sin cliente', () => {
  assert.equal(haySinCliente([{ cliente: 'Marca Ejemplo' }, { cliente: 'Otra Marca' }]), false);
  assert.equal(haySinCliente([{ cliente: 'Marca Ejemplo' }, { cliente: '  ' }]), true);
  assert.equal(haySinCliente([{}]), true);
  assert.equal(haySinCliente([]), false);
});
prueba('deCliente deja lo del cliente elegido (cualquier forma de escribirlo), lo que no trae cliente con «sin cliente», y todo sin filtro; no cambia el orden', () => {
  const a = proyecto('Marca Ejemplo', '2025-03-01');
  const b = proyecto('MARCA EJEMPLO', '2025-04-01');
  const c = proyecto('Otra Marca', '2025-05-01');
  const d = proyecto(undefined, '2025-06-01');
  const e = proyecto('  ', '2025-07-01');
  const lista = [a, b, c, d, e];
  assert.deepEqual(codigos(deCliente(lista, claveDeCliente('marca ejemplo'))), codigos([a, b]));
  assert.deepEqual(codigos(deCliente(lista, claveDeCliente('Otra Marca'))), codigos([c]));
  assert.deepEqual(codigos(deCliente(lista, SIN_CLIENTE)), codigos([d, e]));
  assert.equal(deCliente(lista, TODOS), lista);
  assert.deepEqual(deCliente(lista, claveDeCliente('No existe')), []);
});

// ── año ──────────────────────────────────────────────────────────────────────
prueba('los años que hay salen del más reciente al más viejo, sin repetir, y avisa si algo no trae fecha (o trae una que no se entiende)', () => {
  const r = aniosDe([{ inicio: '2024-05-01' }, { inicio: '2026-01-15' }, { inicio: '2024-12-31' }, { inicio: '2025-07-07' }]);
  assert.deepEqual(r.anios, ['2026', '2025', '2024']);
  assert.equal(r.haySinFecha, false);
  assert.equal(aniosDe([{ inicio: '2025-01-01' }, {}]).haySinFecha, true);
  assert.equal(aniosDe([{ inicio: '2025-01-01' }, { inicio: '' }]).haySinFecha, true);
  const rara = aniosDe([{ inicio: 'pronto' }, { inicio: '25-01-01' }, { inicio: '2023-02-02' }]);
  assert.deepEqual(rara.anios, ['2023']);
  assert.equal(rara.haySinFecha, true);
  // Solo vale AAAA-MM-DD (o con hora) o el año solo: una fecha pegada («20250101») no se adivina.
  const pegada = aniosDe([{ inicio: '20250101' }, { inicio: '2024' }, { inicio: '2022-06-01T10:30:00Z' }]);
  assert.deepEqual(pegada.anios, ['2024', '2022']);
  assert.equal(pegada.haySinFecha, true);
  assert.deepEqual(aniosDe([]), { anios: [], haySinFecha: false });
});
prueba('enAnio deja lo que empezó en ese año (de enero a diciembre), lo que no trae fecha con «sin fecha», y todo sin filtro', () => {
  const x = proyecto('A', '2024-12-31');
  const y = proyecto('A', '2025-01-01');
  const z = proyecto('A', '2025-12-31');
  const w = proyecto('A', '2026-01-01');
  const s = proyecto('A', undefined);
  const lista = [x, y, z, w, s];
  assert.deepEqual(codigos(enAnio(lista, '2025')), codigos([y, z]));
  assert.deepEqual(codigos(enAnio(lista, '2024')), codigos([x]));
  assert.deepEqual(codigos(enAnio(lista, SIN_FECHA)), codigos([s]));
  assert.deepEqual(enAnio(lista, '1999'), []);
  assert.equal(enAnio(lista, TODOS), lista);
});

// ── alcance ──────────────────────────────────────────────────────────────────
const MUESTRA = [
  proyecto('Marca Ejemplo', '2023-09-10'), proyecto('Marca Ejemplo', '2024-03-05'), proyecto('Otra Marca', '2024-11-20'), proyecto('Marca Ejemplo', '2025-02-14'),
  proyecto('Otra Marca', '2025-12-15'), proyecto('Marca Ejemplo', '2026-05-30'), proyecto('Otra Marca', '2026-11-20'), proyecto(undefined, '2026-08-01'), proyecto('Marca Ejemplo', undefined),
];
const [P23, P24a, P24b, P25a, P25b, P26a, P26b, P26sc, Psf] = MUESTRA;
const alcance = (a: Partial<{ periodo: '6m' | '12m' | 'anio' | 'todo'; anio: string; cliente: string }> = {}) => enAlcance(MUESTRA, { periodo: 'todo', anio: TODOS, cliente: TODOS, hoy: HOY, ...a });
prueba('sin año ni cliente cuenta el periodo igual que antes', () => {
  assert.deepEqual(codigos(alcance({ periodo: 'todo' })), codigos(MUESTRA));
  // Hoy es 2 de diciembre de 2026: 12 meses atrás es el 2 de diciembre de 2025; 6 meses, el 2 de junio de 2026 (el de 30 de mayo ya no entra); «este año», desde el 1 de enero.
  assert.deepEqual(codigos(alcance({ periodo: '12m' })), codigos([P25b, P26a, P26b, P26sc]));
  assert.deepEqual(codigos(alcance({ periodo: '6m' })), codigos([P26b, P26sc]));
  assert.deepEqual(codigos(alcance({ periodo: 'anio' })), codigos([P26a, P26b, P26sc]));
});
prueba('un año elegido manda sobre el periodo: aunque el periodo sea de 6 meses salen los de ese año', () => {
  assert.deepEqual(codigos(alcance({ periodo: '6m', anio: '2024' })), codigos([P24a, P24b]));
  assert.deepEqual(codigos(alcance({ periodo: '12m', anio: '2025' })), codigos([P25a, P25b]));
  assert.deepEqual(codigos(alcance({ periodo: 'todo', anio: '2023' })), codigos([P23]));
  assert.deepEqual(codigos(alcance({ periodo: '12m', anio: SIN_FECHA })), codigos([Psf]));
});
prueba('el cliente se junta con el año (o con el periodo): salen solo los que cumplen las dos cosas', () => {
  const marca = claveDeCliente('marca ejemplo');
  assert.deepEqual(codigos(alcance({ cliente: marca })), codigos([P23, P24a, P25a, P26a, Psf]));
  assert.deepEqual(codigos(alcance({ cliente: marca, anio: '2024' })), codigos([P24a]));
  assert.deepEqual(codigos(alcance({ cliente: marca, periodo: '12m' })), codigos([P26a]));
  assert.deepEqual(codigos(alcance({ cliente: claveDeCliente('Otra Marca'), anio: '2025' })), codigos([P25b]));
  assert.deepEqual(codigos(alcance({ cliente: SIN_CLIENTE })), codigos([P26sc]));
  assert.deepEqual(codigos(alcance({ cliente: SIN_CLIENTE, anio: '2024' })), []);
  assert.deepEqual(codigos(alcance({ cliente: marca, anio: SIN_FECHA })), codigos([Psf]));
});
prueba('el alcance no cambia la lista de origen y funciona igual con renglones que no son proyectos (los deals se arman así)', () => {
  const antes = codigos(MUESTRA);
  alcance({ cliente: claveDeCliente('Otra Marca'), anio: '2026' });
  assert.deepEqual(codigos(MUESTRA), antes);
  const deals = [{ id: 'd1', inicio: '2025-04-04', cliente: 'Marca Ejemplo' }, { id: 'd2', inicio: '2025-05-05', cliente: 'Otra Marca' }, { id: 'd3', inicio: '2026-01-01', cliente: 'Marca Ejemplo' }];
  const r = enAlcance(deals, { periodo: 'todo', anio: '2025', cliente: claveDeCliente('marca EJEMPLO'), hoy: HOY });
  assert.deepEqual(r.map((d) => d.id), ['d1']);
});

// ── persona ──────────────────────────────────────────────────────────────────
prueba('la llave de una persona es la misma que usa el acumulado por persona (internas por usuario, externas por nombre sin acentos ni mayúsculas)', () => {
  const ana = persona('Ana Ejemplo');
  const externa = persona('Xóchitl Demo', { userId: null, externo: true });
  const externaOtraVez = persona('XOCHITL  demo', { userId: null, externo: true });
  const proyectos = [proyecto('A', '2025-01-01', [ana, externa]), proyecto('B', '2025-02-02', [externaOtraVez])];
  const claves = acumuladoPorPersona(proyectos).map((a) => a.clave).sort();
  assert.deepEqual(claves, [claveDePersona(ana), claveDePersona(externa)].sort());
  assert.equal(claveDePersona(externa), claveDePersona(externaOtraVez));
  assert.notEqual(claveDePersona(ana), claveDePersona(externa));
});
prueba('las personas salen una por llave, ordenadas por nombre, con su marca de externa; sin repartos no hay ninguna', () => {
  const ana = persona('Ana Ejemplo');
  const beto = persona('Beto Prueba');
  const externa = persona('Carla Demo', { userId: null, externo: true });
  const lista = personasDe([proyecto('A', '2025-01-01', [beto, ana]), proyecto('B', '2025-02-02', [ana, externa]), proyecto('C', '2025-03-03')]);
  assert.deepEqual(lista.map((p) => [p.nombre, p.externo]), [['Ana Ejemplo', false], ['Beto Prueba', false], ['Carla Demo', true]]);
  assert.deepEqual(personasDe([proyecto('A', '2025-01-01')]), []);
  assert.deepEqual(personasDe([]), []);
  // Una externa escrita de dos formas es una sola persona, y se ve como se escribió primero.
  const dosFormas = personasDe([
    proyecto('A', '2025-01-01', [persona('Xóchitl Demo', { userId: null, externo: true })]),
    proyecto('B', '2025-02-02', [persona('XOCHITL  demo', { userId: null, externo: true })]),
  ]);
  assert.deepEqual(dosFormas.map((p) => p.nombre), ['Xóchitl Demo']);
});
prueba('conPersona: sin filtro cualquiera; con persona solo los proyectos donde participa (sin importar cómo se escriba una externa)', () => {
  const ana = persona('Ana Ejemplo');
  const externa = persona('Carla Demo', { userId: null, externo: true });
  const pa = proyecto('A', '2025-01-01', [ana]);
  const pb = proyecto('B', '2025-02-02', [externa]);
  const pc = proyecto('C', '2025-03-03');
  assert.deepEqual([pa, pb, pc].map((p) => conPersona(p, TODOS)), [true, true, true]);
  assert.deepEqual([pa, pb, pc].map((p) => conPersona(p, claveDePersona(ana))), [true, false, false]);
  assert.deepEqual([pa, pb, pc].map((p) => conPersona(p, claveDePersona(persona('CARLA   demo', { userId: null, externo: true })))), [false, true, false]);
});

// ── cómo se dice ─────────────────────────────────────────────────────────────
prueba('sin año ni cliente la línea queda como siempre', () => {
  assert.equal(descripcionDelAlcance({ vista: 'proyectos', cantidad: 141, anio: TODOS, cliente: TODOS }), '141 proyectos en este periodo');
  assert.equal(descripcionDelAlcance({ vista: 'personas', cantidad: 1, anio: TODOS, cliente: TODOS }), '1 proyecto en este periodo');
  assert.equal(descripcionDelAlcance({ vista: 'deals', cantidad: 44, anio: TODOS, cliente: TODOS }), '44 deals con management cotizado en este periodo');
  assert.equal(descripcionDelAlcance({ vista: 'deals', cantidad: 1, anio: TODOS, cliente: TODOS }), '1 deal con management cotizado en este periodo');
});
prueba('con año, cliente o las dos cosas, la línea lo dice (en singular y en plural)', () => {
  assert.equal(descripcionDelAlcance({ vista: 'proyectos', cantidad: 131, anio: '2025', cliente: TODOS }), '131 proyectos que empezaron en 2025');
  assert.equal(descripcionDelAlcance({ vista: 'proyectos', cantidad: 1, anio: '2023', cliente: TODOS }), '1 proyecto que empezó en 2023');
  assert.equal(descripcionDelAlcance({ vista: 'proyectos', cantidad: 38, anio: TODOS, cliente: 'x', nombreCliente: 'Marca Ejemplo' }), '38 proyectos de Marca Ejemplo en este periodo');
  assert.equal(descripcionDelAlcance({ vista: 'proyectos', cantidad: 12, anio: '2025', cliente: 'x', nombreCliente: 'Marca Ejemplo' }), '12 proyectos de Marca Ejemplo que empezaron en 2025');
  assert.equal(descripcionDelAlcance({ vista: 'deals', cantidad: 37, anio: '2024', cliente: TODOS }), '37 deals con management cotizado aprobados en 2024');
  assert.equal(descripcionDelAlcance({ vista: 'deals', cantidad: 1, anio: '2024', cliente: 'x', nombreCliente: 'Marca Ejemplo' }), '1 deal de Marca Ejemplo con management cotizado aprobado en 2024');
});
prueba('la línea también dice «sin cliente» y «sin fecha», y no truena si falta el nombre del cliente', () => {
  assert.equal(descripcionDelAlcance({ vista: 'proyectos', cantidad: 15, anio: TODOS, cliente: SIN_CLIENTE }), '15 proyectos sin cliente en este periodo');
  assert.equal(descripcionDelAlcance({ vista: 'proyectos', cantidad: 22, anio: SIN_FECHA, cliente: TODOS }), '22 proyectos sin fecha de inicio');
  assert.equal(descripcionDelAlcance({ vista: 'proyectos', cantidad: 3, anio: SIN_FECHA, cliente: SIN_CLIENTE }), '3 proyectos sin cliente sin fecha de inicio');
  assert.equal(descripcionDelAlcance({ vista: 'deals', cantidad: 3, anio: SIN_FECHA, cliente: TODOS }), '3 deals con management cotizado sin fecha de aprobación');
  assert.equal(descripcionDelAlcance({ vista: 'proyectos', cantidad: 2, anio: TODOS, cliente: 'x' }), '2 proyectos de este cliente en este periodo');
});

prueba('cuando no hay nada, el mensaje dice qué no hay y qué probar (ampliar el periodo, o cambiar el año o el cliente)', () => {
  assert.equal(mensajeSinResultados({ vista: 'proyectos', anio: TODOS, cliente: TODOS }), 'No hay proyectos en este periodo. Prueba con «Todo».');
  assert.equal(mensajeSinResultados({ vista: 'deals', anio: TODOS, cliente: TODOS }), 'No hay deals con management cotizado en este periodo. Prueba con «Todo».');
  assert.equal(mensajeSinResultados({ vista: 'personas', anio: TODOS, cliente: TODOS }), 'Todavía no hay nadie con reparto en este periodo.');
  assert.equal(mensajeSinResultados({ vista: 'proyectos', anio: '2024', cliente: TODOS }), 'No hay proyectos en 2024. Prueba con otro año.');
  assert.equal(mensajeSinResultados({ vista: 'proyectos', anio: TODOS, cliente: 'x' }), 'No hay proyectos de ese cliente en este periodo. Prueba con otro cliente.');
  assert.equal(mensajeSinResultados({ vista: 'proyectos', anio: '2024', cliente: 'x' }), 'No hay proyectos de ese cliente en 2024. Prueba con otro año o con otro cliente.');
  assert.equal(mensajeSinResultados({ vista: 'deals', anio: '2023', cliente: SIN_CLIENTE }), 'No hay deals con management cotizado sin cliente en 2023. Prueba con otro año o con otro cliente.');
  assert.equal(mensajeSinResultados({ vista: 'personas', anio: SIN_FECHA, cliente: TODOS }), 'No hay nadie con reparto sin fecha. Prueba con otro año.');
});

prueba('la línea de debajo de las cifras dice que suman solo lo que se ve, en la palabra de cada vista, y nada si se ve todo', () => {
  assert.equal(textoDeLoQueSuman({ vista: 'proyectos', quedan: 45, total: 45 }), undefined);
  assert.equal(textoDeLoQueSuman({ vista: 'proyectos', quedan: 8, total: 45 }), 'Las cifras suman solo los 8 proyectos que se ven, de 45.');
  assert.equal(textoDeLoQueSuman({ vista: 'proyectos', quedan: 1, total: 45 }), 'Las cifras suman solo el proyecto que se ve, de 45.');
  assert.equal(textoDeLoQueSuman({ vista: 'deals', quedan: 3, total: 12 }), 'Las cifras suman solo los 3 deals que se ven, de 12.');
  assert.equal(textoDeLoQueSuman({ vista: 'personas', quedan: 1, total: 9 }), 'Las cifras suman solo la persona que se ve, de 9.');
  assert.equal(textoDeLoQueSuman({ vista: 'personas', quedan: 4, total: 9 }), 'Las cifras suman solo las 4 personas que se ven, de 9.');
  assert.equal(textoDeLoQueSuman({ vista: 'deals', quedan: 0, total: 12 }), 'Ningún deal coincide con los filtros: las cifras quedan en cero.');
  assert.equal(textoDeLoQueSuman({ vista: 'personas', quedan: 0, total: 9 }), 'Ninguna persona coincide con los filtros: las cifras quedan en cero.');
});

console.log(fallas ? `\n${fallas} de ${n} pruebas fallaron` : `\nlas ${n} pruebas pasaron`);
process.exit(fallas ? 1 : 0);
