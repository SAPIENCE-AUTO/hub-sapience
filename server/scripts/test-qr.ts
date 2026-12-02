// Pruebas del generador de QR de «Dinámicas» (src/lib/qr): que el código tenga la forma que pide el estándar (tamaños, esquinas, líneas de sincronía, información de
// formato y de versión contra las tablas del estándar), que el PNG y el SVG estén bien armados y, en una Mac, que un lector de QR de verdad (CoreImage, el mismo motor
// de la cámara de iPhone) lea de vuelta el texto exacto en las 10 versiones y las 8 máscaras, también con el código dañado. Todos los textos son inventados.
// uso: node server/node_modules/.bin/tsx server/scripts/test-qr.ts
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { crearQr, palabrasDelTexto, penalizacionDe, rutaSvg, type CodigoQr } from '../../src/lib/qr/qr';
import { ladoDelPng, qrComoPng } from '../../src/lib/qr/png';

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

/** Bytes que caben en cada versión (1 a 10) con corrección de nivel M, en modo de bytes: la tabla del estándar, no sacada del código. */
const CAPACIDAD = [14, 26, 42, 62, 84, 106, 122, 152, 180, 213];
/** La información de formato del estándar para nivel M y máscaras 0 a 7 (ya con la máscara 0x5412 aplicada). */
const FORMATO_M = [0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0];
/** La información de versión del estándar (18 bits) para las versiones 7 a 10. */
const VERSION_INFO: Record<number, number> = { 7: 0x07c94, 8: 0x085bc, 9: 0x09a99, 10: 0x0a4d3 };

/** Texto de ASCII «de link» de un largo exacto, siempre el mismo para la misma semilla. */
function texto(largo: number, semilla = 1): string {
  const alfabeto = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_./:?=';
  let s = semilla * 2654435761 % 4294967296;
  let r = 'https://hub.ejemplo.test/d/';
  while (r.length < largo) { s = (s * 1664525 + 1013904223) % 4294967296; r += alfabeto[Math.floor(s / 65536) % alfabeto.length]; }
  return r.slice(0, largo);
}

const oscuros = (qr: CodigoQr): number => qr.modulos.reduce((s, fila) => s + fila.filter(Boolean).length, 0);

console.log('— forma del código —');

await prueba('la versión y el tamaño salen del largo, justo en los límites de la tabla del estándar', () => {
  CAPACIDAD.forEach((cap, i) => {
    const v = i + 1;
    const lleno = crearQr(texto(cap));
    assert.equal(lleno.version, v, `con ${cap} bytes debía ser la versión ${v}`);
    assert.equal(lleno.tamano, 4 * v + 17);
    assert.equal(lleno.modulos.length, 4 * v + 17);
    assert.ok(lleno.modulos.every((fila) => fila.length === 4 * v + 17));
    if (v >= 2) assert.equal(crearQr(texto(CAPACIDAD[i - 1] + 1)).version, v, `con ${CAPACIDAD[i - 1] + 1} bytes debía ser la versión ${v}`);
  });
});

await prueba('un texto de 214 bytes no cabe y avisa en claro; uno vacío sí', () => {
  assert.throws(() => crearQr(texto(214)), /demasiado largo/);
  assert.equal(crearQr('').version, 1);
});

await prueba('cuenta bytes y no letras: con acentos caben menos', () => {
  assert.equal(crearQr('é'.repeat(106)).version, 10); // 212 bytes
  assert.throws(() => crearQr('é'.repeat(107)), /demasiado largo/); // 214 bytes
});

await prueba('las tres esquinas llevan su patrón de 7×7 con el borde claro alrededor', () => {
  const esperado = (x: number, y: number) => { const d = Math.max(Math.abs(x - 3), Math.abs(y - 3)); return d !== 2; };
  for (let v = 1; v <= 10; v++) {
    const qr = crearQr(texto(CAPACIDAD[v - 1]));
    const t = qr.tamano;
    for (const [ox, oy] of [[0, 0], [t - 7, 0], [0, t - 7]]) {
      for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) assert.equal(qr.modulos[oy + y][ox + x], esperado(x, y), `v${v} esquina ${ox},${oy} en ${x},${y}`);
    }
    for (let i = 0; i < 8; i++) { // la franja clara que separa cada patrón del resto
      assert.equal(qr.modulos[7][i], false); assert.equal(qr.modulos[i][7], false);
      assert.equal(qr.modulos[7][t - 8 + i], false); assert.equal(qr.modulos[i][t - 8], false);
      assert.equal(qr.modulos[t - 8][i], false); assert.equal(qr.modulos[t - 8 + i][7], false);
    }
  }
});

await prueba('las líneas de sincronía alternan y el módulo oscuro fijo está', () => {
  for (let v = 1; v <= 10; v++) {
    const qr = crearQr(texto(CAPACIDAD[v - 1]));
    const t = qr.tamano;
    for (let i = 8; i <= t - 9; i++) {
      assert.equal(qr.modulos[6][i], i % 2 === 0, `v${v}: fila 6, columna ${i}`);
      assert.equal(qr.modulos[i][6], i % 2 === 0, `v${v}: columna 6, fila ${i}`);
    }
    assert.equal(qr.modulos[t - 8][8], true, `v${v}: módulo oscuro fijo`);
  }
});

await prueba('los patrones de alineación están donde dice el estándar (v2 a v10)', () => {
  const posiciones: Record<number, number[]> = { 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50] };
  for (const v of Object.keys(posiciones).map(Number)) {
    const qr = crearQr(texto(CAPACIDAD[v - 1]));
    const pos = posiciones[v];
    pos.forEach((cx, i) => pos.forEach((cy, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === pos.length - 1) || (i === pos.length - 1 && j === 0)) return; // ahí van los buscadores
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) assert.equal(qr.modulos[cy + dy][cx + dx], Math.max(Math.abs(dx), Math.abs(dy)) !== 1, `v${v} alineación ${cx},${cy} en ${dx},${dy}`);
    }));
  }
});

await prueba('la información de formato: las dos copias dicen nivel M y la máscara, igual que la tabla del estándar', () => {
  for (const v of [1, 4, 7, 10]) {
    for (let mascara = 0; mascara < 8; mascara++) {
      const qr = crearQr(texto(CAPACIDAD[v - 1]), { mascara });
      const t = qr.tamano;
      const m = qr.modulos;
      let primera = 0;
      let segunda = 0;
      const sumar = (acumulado: number, i: number, oscuro: boolean) => acumulado | ((oscuro ? 1 : 0) << i);
      for (let i = 0; i <= 5; i++) primera = sumar(primera, i, m[i][8]);
      primera = sumar(primera, 6, m[7][8]); primera = sumar(primera, 7, m[8][8]); primera = sumar(primera, 8, m[8][7]);
      for (let i = 9; i < 15; i++) primera = sumar(primera, i, m[8][14 - i]);
      for (let i = 0; i < 8; i++) segunda = sumar(segunda, i, m[8][t - 1 - i]);
      for (let i = 8; i < 15; i++) segunda = sumar(segunda, i, m[t - 15 + i][8]);
      assert.equal(primera, FORMATO_M[mascara], `v${v} máscara ${mascara}: primera copia 0x${primera.toString(16)}`);
      assert.equal(segunda, FORMATO_M[mascara], `v${v} máscara ${mascara}: segunda copia 0x${segunda.toString(16)}`);
      assert.equal(qr.mascara, mascara);
    }
  }
});

await prueba('la información de versión (v7 a v10) está en las dos esquinas y es la del estándar', () => {
  for (const v of [7, 8, 9, 10]) {
    const qr = crearQr(texto(CAPACIDAD[v - 1]));
    const t = qr.tamano;
    let arriba = 0;
    let abajo = 0;
    for (let i = 0; i < 18; i++) {
      const a = t - 11 + (i % 3);
      const b = Math.floor(i / 3);
      arriba |= (qr.modulos[b][a] ? 1 : 0) << i;
      abajo |= (qr.modulos[a][b] ? 1 : 0) << i;
    }
    assert.equal(arriba, VERSION_INFO[v], `v${v} arriba a la derecha: 0x${arriba.toString(16)}`);
    assert.equal(abajo, VERSION_INFO[v], `v${v} abajo a la izquierda: 0x${abajo.toString(16)}`);
  }
});

await prueba('los datos van como pide el estándar: modo de bytes, cuántos son, los bytes, y se rellena con 0xEC y 0x11 hasta llenar la versión', () => {
  // «A» en la versión 1: 0100 (bytes), 00000001 (uno), 01000001 (la A), 0000 (fin) → 40 14 10, y de ahí a 16 palabras con el relleno que alterna.
  assert.deepEqual(palabrasDelTexto([0x41], 1), [0x40, 0x14, 0x10, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec]);
  // Dos bytes: 4 + 8 + 16 = 28 bits, el fin lo completa a 32.
  assert.deepEqual(palabrasDelTexto([0x48, 0x69], 1).slice(0, 5), [0x40, 0x24, 0x86, 0x90, 0xec]);
  // Versión 10: el conteo ocupa 16 bits. 0100 + 0000000000000011 + tres bytes + 0000.
  assert.deepEqual(palabrasDelTexto([1, 2, 3], 10).slice(0, 7), [0x40, 0x00, 0x30, 0x10, 0x20, 0x30, 0xec]);
  assert.equal(palabrasDelTexto([1, 2, 3], 10).length, 216); // palabras de datos de la versión 10, nivel M
  assert.equal(palabrasDelTexto([], 1).length, 16);
});

await prueba('es determinista; la máscara que elige sola es una de las ocho; pedir una fuera de 0 a 7 avisa', () => {
  const t = texto(60, 7);
  assert.deepEqual(crearQr(t), crearQr(t));
  const sola = crearQr(t);
  assert.ok(sola.mascara >= 0 && sola.mascara <= 7);
  assert.deepEqual(crearQr(t, { mascara: sola.mascara }).modulos, sola.modulos);
  assert.notDeepEqual(crearQr(t, { mascara: (sola.mascara + 1) % 8 }).modulos, sola.modulos);
  assert.throws(() => crearQr(t, { mascara: 8 }), /0 a 7/);
  assert.throws(() => crearQr(t, { mascara: -1 }), /0 a 7/);
  assert.throws(() => crearQr(t, { mascara: 1.5 }), /0 a 7/);
});

await prueba('textos distintos dan códigos distintos y el mismo texto, el mismo', () => {
  assert.notDeepEqual(crearQr(texto(40, 1)).modulos, crearQr(texto(40, 2)).modulos);
});

await prueba('la penalización cuenta como el estándar: una cuadrícula toda clara de 21×21 suma 2088 (rachas 798, bloques 1200, proporción 90)', () => {
  const clara = Array.from({ length: 21 }, () => new Array<boolean>(21).fill(false));
  assert.equal(penalizacionDe(clara), 2088);
  const oscura = clara.map((fila) => fila.map(() => true));
  assert.equal(penalizacionDe(oscura), 2088); // lo mismo al revés (la proporción también está a 100% de distancia del centro)
});

await prueba('la máscara que elige sola es la de menor penalización (la primera si hay empate), en 12 textos de largos distintos', () => {
  for (let k = 0; k < 12; k++) {
    const t = texto(8 + k * 17, 40 + k);
    const penas = Array.from({ length: 8 }, (_, m) => penalizacionDe(crearQr(t, { mascara: m }).modulos));
    const minima = Math.min(...penas);
    const sola = crearQr(t);
    assert.equal(sola.mascara, penas.indexOf(minima), `texto de ${t.length} bytes: penalizaciones ${penas.join(', ')}, eligió ${sola.mascara}`);
    assert.equal(penalizacionDe(sola.modulos), minima);
  }
  // Y no siempre es la misma: si lo fuera, en realidad no estaría eligiendo.
  const elegidas = new Set(Array.from({ length: 12 }, (_, k) => crearQr(texto(8 + k * 17, 40 + k)).mascara));
  assert.ok(elegidas.size >= 3, `solo eligió ${[...elegidas].join(', ')}`);
});

console.log('— archivos para descargar —');

await prueba('trazo SVG: un cuadro por cada módulo oscuro, corrido por el margen', () => {
  const qr = crearQr(texto(50));
  assert.equal((rutaSvg(qr).match(/M/g) ?? []).length, oscuros(qr));
  assert.ok(rutaSvg(qr).startsWith('M4,4h1v1h-1z')); // el módulo de la esquina (siempre oscuro) cae en 0,0 + el margen de 4
  assert.ok(rutaSvg(qr, 0).startsWith('M0,0h1v1h-1z'));
  assert.ok(!rutaSvg(qr).includes('NaN'));
});

/** Parte un PNG en pedazos y comprueba la suma de cada uno con una cuenta aparte (bit a bit, sin la tabla que usa png.ts). */
function pedazosDe(png: Uint8Array): Array<{ tipo: string; datos: Buffer }> {
  const b = Buffer.from(png);
  assert.deepEqual([...b.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], 'firma de PNG');
  const salida: Array<{ tipo: string; datos: Buffer }> = [];
  for (let p = 8; p < b.length;) {
    const largo = b.readUInt32BE(p);
    const tipo = b.subarray(p + 4, p + 8).toString('latin1');
    const datos = b.subarray(p + 8, p + 8 + largo);
    const crc = b.readUInt32BE(p + 8 + largo);
    let c = 0xffffffff;
    for (const x of Buffer.concat([b.subarray(p + 4, p + 8), datos])) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; }
    assert.equal((c ^ 0xffffffff) >>> 0, crc, `suma del pedazo ${tipo}`);
    salida.push({ tipo, datos: Buffer.from(datos) });
    p += 12 + largo;
  }
  return salida;
}

for (const [etiqueta, largo] of [['v1', 10], ['v4', 60], ['v10', 213]] as const) {
  await prueba(`PNG (${etiqueta}): firma, medidas, sumas, descomprime y cada módulo cae en su píxel; el margen es blanco`, () => {
    const qr = crearQr(texto(largo));
    const png = qrComoPng(qr);
    const trozos = pedazosDe(png);
    assert.deepEqual(trozos.map((t) => t.tipo), ['IHDR', 'IDAT', 'IEND']);
    const lado = ladoDelPng(qr);
    const modulos = qr.tamano + 8;
    const esc = lado / modulos;
    assert.ok(Number.isInteger(esc) && esc >= 8 && lado >= 700, `lado ${lado}, escala ${esc}`);
    const ihdr = trozos[0].datos;
    assert.equal(ihdr.readUInt32BE(0), lado); assert.equal(ihdr.readUInt32BE(4), lado);
    assert.equal(ihdr[8], 1); assert.equal(ihdr[9], 0);
    const bytesPorFila = Math.ceil(lado / 8);
    const crudo = zlib.inflateSync(trozos[1].datos); // también comprueba la suma Adler-32
    assert.equal(crudo.length, lado * (1 + bytesPorFila));
    const pixel = (x: number, y: number) => (crudo[y * (1 + bytesPorFila) + 1 + (x >>> 3)] >>> (7 - (x & 7))) & 1; // 0 = negro
    for (let y = 0; y < lado; y++) assert.equal(crudo[y * (1 + bytesPorFila)], 0, `filtro de la fila ${y}`);
    for (let my = 0; my < qr.tamano; my++) {
      for (let mx = 0; mx < qr.tamano; mx++) {
        const esperado = qr.modulos[my][mx] ? 0 : 1;
        for (const [dx, dy] of [[0, 0], [esc - 1, 0], [0, esc - 1], [esc - 1, esc - 1], [esc >> 1, esc >> 1]]) {
          assert.equal(pixel((mx + 4) * esc + dx, (my + 4) * esc + dy), esperado, `módulo ${mx},${my}`);
        }
      }
    }
    for (let i = 0; i < lado; i++) { // las cuatro orillas, de 4 módulos de ancho, son blancas
      for (let k = 0; k < 4 * esc; k++) { assert.equal(pixel(i, k), 1); assert.equal(pixel(i, lado - 1 - k), 1); assert.equal(pixel(k, i), 1); assert.equal(pixel(lado - 1 - k, i), 1); }
    }
  });
}

await prueba('PNG: escala y margen a gusto', () => {
  const qr = crearQr(texto(20));
  assert.equal(ladoDelPng(qr, { escala: 5, margen: 2 }), (qr.tamano + 4) * 5);
  const trozos = pedazosDe(qrComoPng(qr, { escala: 5, margen: 2 }));
  assert.equal(trozos[0].datos.readUInt32BE(0), (qr.tamano + 4) * 5);
});

console.log('— lectura con un lector de QR de verdad —');

/** CoreImage (el motor de la cámara de iPhone y de Vista Previa) lee cada imagen y regresa el texto, o null si no encuentra ningún QR. */
const LECTOR_JXA = `
ObjC.import('CoreImage');
ObjC.import('Foundation');
function run(argv) {
  const detector = $.CIDetector.detectorOfTypeContextOptions('CIDetectorTypeQRCode', $(), $({ CIDetectorAccuracy: 'CIDetectorAccuracyHigh' }));
  const salida = {};
  for (const ruta of argv) {
    const imagen = $.CIImage.imageWithContentsOfURL($.NSURL.fileURLWithPath(ruta));
    const encontrados = detector.featuresInImage(imagen);
    salida[ruta] = ObjC.unwrap(encontrados.count) > 0 ? ObjC.unwrap(encontrados.objectAtIndex(0).messageString) : null;
  }
  return JSON.stringify(salida);
}`;

function hayLector(): boolean {
  if (process.platform !== 'darwin') return false;
  try { execFileSync('osascript', ['-l', 'JavaScript', '-e', "ObjC.import('CoreImage'); typeof $.CIDetector"], { stdio: 'pipe' }); return true; } catch { return false; }
}

if (!hayLector()) {
  console.log('se omiten: el lector de QR (CoreImage) solo existe en una Mac');
} else {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'prueba-qr-'));
  try {
    const guion = path.join(carpeta, 'leer.js');
    fs.writeFileSync(guion, LECTOR_JXA);
    const leer = (casos: Array<{ nombre: string; png: Uint8Array }>): Record<string, string | null> => {
      const rutas = casos.map((c) => { const r = path.join(carpeta, `${c.nombre}.png`); fs.writeFileSync(r, c.png); return r; });
      const sale = execFileSync('osascript', ['-l', 'JavaScript', guion, ...rutas], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim();
      const porRuta = JSON.parse(sale) as Record<string, string | null>;
      return Object.fromEntries(casos.map((c, i) => [c.nombre, porRuta[rutas[i]]]));
    };
    const fallos = (casos: Array<{ nombre: string; texto: string; png: Uint8Array }>) => {
      const leido = leer(casos);
      return casos.filter((c) => leido[c.nombre] !== c.texto).map((c) => `${c.nombre} (leyó ${JSON.stringify(leido[c.nombre])})`);
    };

    await prueba('las 10 versiones × las 8 máscaras, con el texto más largo y el más corto de cada versión, se leen de vuelta exactos', () => {
      const casos: Array<{ nombre: string; texto: string; png: Uint8Array }> = [];
      for (let v = 1; v <= 10; v++) {
        for (const largo of [CAPACIDAD[v - 1], v === 1 ? 1 : CAPACIDAD[v - 2] + 1]) {
          for (let mascara = 0; mascara < 8; mascara++) {
            const t = texto(largo, v * 100 + mascara);
            casos.push({ nombre: `v${v}-largo${largo}-m${mascara}`, texto: t, png: qrComoPng(crearQr(t, { mascara })) });
          }
        }
      }
      assert.equal(casos.length, 160);
      const mal = fallos(casos);
      assert.deepEqual(mal, [], `no se leyeron ${mal.length} de ${casos.length}: ${mal.slice(0, 5).join('; ')}`);
    });

    await prueba('el link de una dinámica, con la máscara que elige solo, se lee exacto', () => {
      const links = [
        'https://hub.ejemplo.test/d/GRUPO-1-K7Q2',
        'https://hub.ejemplo.test/d/PERFIL-SENSORIAL-CERVEZAS-9XZ1',
        'http://localhost:5173/d/PRUEBA-AB12',
        'https://hub.ejemplo.test/d/GRUPO-DE-PRUEBA-ABC-ABC-ABC-ABC-Z9Z9?origen=qr&sesion=1',
      ];
      const casos = links.map((t, i) => ({ nombre: `link${i}`, texto: t, png: qrComoPng(crearQr(t)) }));
      assert.deepEqual(fallos(casos), []);
    });

    await prueba('con un pedazo dañado del código (5×5 módulos al centro) se lee igual: la corrección de errores funciona', () => {
      const casos: Array<{ nombre: string; texto: string; png: Uint8Array }> = [];
      for (const v of [2, 4, 6, 8, 10]) {
        const t = texto(CAPACIDAD[v - 1], v);
        const qr = crearQr(t);
        const c = qr.tamano >> 1;
        const dañado = { ...qr, modulos: qr.modulos.map((fila) => fila.slice()) };
        for (let y = c - 2; y <= c + 2; y++) for (let x = c - 2; x <= c + 2; x++) dañado.modulos[y][x] = !dañado.modulos[y][x];
        assert.notDeepEqual(dañado.modulos, qr.modulos);
        casos.push({ nombre: `daño-v${v}`, texto: t, png: qrComoPng(dañado) });
      }
      assert.deepEqual(fallos(casos), []);
    });

    await prueba('el lector sí distingue: una imagen sin QR y un código con la mitad borrada no se leen como el texto', () => {
      const t = texto(60);
      const qr = crearQr(t);
      const vacio = { ...qr, modulos: qr.modulos.map((fila) => fila.map(() => false)) };
      const mitad = { ...qr, modulos: qr.modulos.map((fila, y) => (y > qr.tamano / 2 ? fila.map(() => false) : fila.slice())) };
      const leido = leer([{ nombre: 'vacio', png: qrComoPng(vacio) }, { nombre: 'mitad', png: qrComoPng(mitad) }, { nombre: 'bueno', png: qrComoPng(qr) }]);
      assert.equal(leido.vacio, null);
      assert.notEqual(leido.mitad, t);
      assert.equal(leido.bueno, t);
    });

    await prueba('con acentos y emoji (UTF-8) el lector regresa los mismos bytes', () => {
      const t = 'Ñandú: sesión 1 🎉';
      const leido = leer([{ nombre: 'utf8', png: qrComoPng(crearQr(t)) }]).utf8;
      assert.ok(leido === t || (leido !== null && Buffer.from(leido, 'latin1').toString('utf8') === t), `leyó ${JSON.stringify(leido)}`);
    });
  } finally {
    fs.rmSync(carpeta, { recursive: true, force: true });
  }
}

console.log(fallas ? `\n${fallas} de ${n} pruebas fallaron` : `\nlas ${n} pruebas pasaron`);
process.exit(fallas ? 1 : 0);
