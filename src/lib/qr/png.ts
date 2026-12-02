// El QR como archivo PNG para descargar, armado a mano (negro y blanco de 1 bit, sin comprimir): sin dependencias y sin canvas, así que sale igual en cualquier
// navegador y la prueba (server/scripts/test-qr.ts) puede abrir exactamente el mismo archivo que se descarga con un lector de QR de verdad.
import type { CodigoQr } from './qr';

const TABLA_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLA_CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i++) { a = (a + bytes[i]) % 65521; b = (b + a) % 65521; }
  return ((b << 16) | a) >>> 0;
}

const aBytes4 = (n: number): number[] => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

/** Un pedazo del PNG: largo, tipo, datos y la suma de comprobación de tipo + datos. */
function pedazo(tipo: string, datos: Uint8Array): Uint8Array {
  const cuerpo = new Uint8Array(4 + datos.length);
  for (let i = 0; i < 4; i++) cuerpo[i] = tipo.charCodeAt(i);
  cuerpo.set(datos, 4);
  const salida = new Uint8Array(8 + datos.length + 4);
  salida.set(aBytes4(datos.length), 0);
  salida.set(cuerpo, 4);
  salida.set(aBytes4(crc32(cuerpo)), 8 + datos.length);
  return salida;
}

/** Los datos en un flujo zlib con bloques «guardados» (sin comprimir): el formato más simple que todo lector entiende. */
function zlibSinComprimir(crudo: Uint8Array): Uint8Array {
  const MAX = 65535;
  const bloques = Math.max(1, Math.ceil(crudo.length / MAX));
  const salida = new Uint8Array(2 + crudo.length + bloques * 5 + 4);
  let p = 0;
  salida[p++] = 0x78;
  salida[p++] = 0x01;
  for (let b = 0; b < bloques; b++) {
    const desde = b * MAX;
    const largo = Math.min(MAX, crudo.length - desde);
    salida[p++] = b === bloques - 1 ? 1 : 0;
    salida[p++] = largo & 255; salida[p++] = largo >>> 8;
    salida[p++] = ~largo & 255; salida[p++] = (~largo >>> 8) & 255;
    salida.set(crudo.subarray(desde, desde + largo), p);
    p += largo;
  }
  salida.set(aBytes4(adler32(crudo)), p);
  return salida;
}

export interface OpcionesPng {
  /** Píxeles por módulo. Por defecto el que deja la imagen en unos 1000 px de lado: sale nítida aunque se proyecte en una pantalla grande. */
  escala?: number;
  /** Módulos blancos alrededor. El estándar pide 4: sin ese margen, algunos lectores no lo encuentran. */
  margen?: number;
}

/** Lado en píxeles del PNG que saldría con estas opciones. */
export function ladoDelPng(qr: CodigoQr, { escala, margen = 4 }: OpcionesPng = {}): number {
  const modulos = qr.tamano + margen * 2;
  return modulos * (escala ?? Math.max(8, Math.ceil(1000 / modulos)));
}

/** El QR como archivo PNG (bytes), blanco y negro, con su margen blanco. */
export function qrComoPng(qr: CodigoQr, { escala, margen = 4 }: OpcionesPng = {}): Uint8Array<ArrayBuffer> {
  const modulos = qr.tamano + margen * 2;
  const esc = escala ?? Math.max(8, Math.ceil(1000 / modulos));
  const lado = modulos * esc;
  const bytesPorFila = Math.ceil(lado / 8);
  const crudo = new Uint8Array(lado * (1 + bytesPorFila));
  const fila = new Uint8Array(1 + bytesPorFila);
  for (let my = 0; my < modulos; my++) {
    fila.fill(255); // blanco; el primer byte (el filtro) se pone en 0 abajo
    fila[0] = 0;
    const origen = qr.modulos[my - margen];
    if (origen) {
      for (let mx = 0; mx < modulos; mx++) {
        if (!origen[mx - margen]) continue;
        for (let px = mx * esc; px < (mx + 1) * esc; px++) fila[1 + (px >>> 3)] &= ~(0x80 >>> (px & 7)); // 0 = negro
      }
    }
    for (let k = 0; k < esc; k++) crudo.set(fila, (my * esc + k) * fila.length);
  }

  const cabecera = new Uint8Array(13);
  cabecera.set(aBytes4(lado), 0);
  cabecera.set(aBytes4(lado), 4);
  cabecera[8] = 1; // 1 bit por píxel
  cabecera[9] = 0; // escala de grises
  const partes = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), pedazo('IHDR', cabecera), pedazo('IDAT', zlibSinComprimir(crudo)), pedazo('IEND', new Uint8Array(0))];
  const salida = new Uint8Array(partes.reduce((s, x) => s + x.length, 0));
  let p = 0;
  for (const x of partes) { salida.set(x, p); p += x.length; }
  return salida;
}
