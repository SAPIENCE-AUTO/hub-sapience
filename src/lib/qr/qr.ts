// Generador de códigos QR, sin dependencias (el Hub no trae ninguna librería de QR y no vale la pena sumar una para un solo link). Codifica texto en bytes (UTF-8) con
// corrección de errores de nivel M (se lee bien aunque se ensucie o se proyecte con poca luz) en las versiones 1 a 10: hasta 213 bytes, de sobra para el link de una
// dinámica. Sigue el estándar ISO 18004 y la estructura del generador de referencia de Project Nayuki (dominio público en su idea): datos, Reed-Solomon, patrones de
// función, módulos de datos, máscara con la menor penalización y bits de formato. La prueba (server/scripts/test-qr.ts) lo comprueba contra un lector de QR de verdad.

/** Palabras de corrección por bloque y número de bloques, nivel M, versiones 1 a 10 (índice = versión - 1). */
const ECC_POR_BLOQUE = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const NUM_BLOQUES = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
/** Los dos bits del nivel M en la información de formato. */
const BITS_NIVEL_M = 0;
export const VERSION_MAXIMA = 10;

export interface CodigoQr {
  version: number;
  /** Lado de la cuadrícula, en módulos (sin el margen blanco). */
  tamano: number;
  mascara: number;
  /** `modulos[y][x]`: true = oscuro. */
  modulos: boolean[][];
}

const bit = (x: number, i: number): boolean => ((x >>> i) & 1) !== 0;

/** Módulos de la versión `v` que llevan datos o corrección (todos menos los patrones de función y la información de formato y versión). */
function modulosDeDatos(v: number): number {
  let r = (16 * v + 128) * v + 64;
  if (v >= 2) {
    const n = Math.floor(v / 7) + 2;
    r -= (25 * n - 10) * n - 55;
    if (v >= 7) r -= 36;
  }
  return r;
}
/** Palabras de código (bytes) que caben de datos en la versión `v`, ya sin las de corrección. */
const palabrasDeDatos = (v: number): number => Math.floor(modulosDeDatos(v) / 8) - ECC_POR_BLOQUE[v - 1] * NUM_BLOQUES[v - 1];

function posicionesDeAlineacion(v: number): number[] {
  if (v === 1) return [];
  const n = Math.floor(v / 7) + 2;
  const paso = Math.ceil((v * 4 + 4) / (n * 2 - 2)) * 2;
  const r = [6];
  for (let pos = v * 4 + 10; r.length < n; pos -= paso) r.splice(1, 0, pos);
  return r;
}

// ── Reed-Solomon sobre GF(2^8) con el polinomio 0x11D ────────────────────────
function multiplicar(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}
function divisorRs(grado: number): number[] {
  const r = new Array<number>(grado).fill(0);
  r[grado - 1] = 1;
  let raiz = 1;
  for (let i = 0; i < grado; i++) {
    for (let j = 0; j < r.length; j++) {
      r[j] = multiplicar(r[j], raiz);
      if (j + 1 < r.length) r[j] ^= r[j + 1];
    }
    raiz = multiplicar(raiz, 0x02);
  }
  return r;
}
function restoRs(datos: number[], divisor: number[]): number[] {
  const r = divisor.map(() => 0);
  for (const b of datos) {
    const factor = b ^ (r.shift() as number);
    r.push(0);
    divisor.forEach((coef, i) => { r[i] ^= multiplicar(coef, factor); });
  }
  return r;
}

/** Los bytes en bits (modo de bytes, relleno incluido) y de ahí a palabras de código. Se exporta para la prueba, que revisa el relleno del estándar (0xEC, 0x11…). */
export function palabrasDelTexto(bytes: number[], v: number): number[] {
  const capacidad = palabrasDeDatos(v) * 8;
  const bits: number[] = [];
  const poner = (valor: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((valor >>> i) & 1); };
  poner(0b0100, 4); // modo de bytes
  poner(bytes.length, v < 10 ? 8 : 16);
  for (const b of bytes) poner(b, 8);
  poner(0, Math.min(4, capacidad - bits.length));
  poner(0, (8 - (bits.length % 8)) % 8);
  for (let relleno = 0xec; bits.length < capacidad; relleno ^= 0xec ^ 0x11) poner(relleno, 8);
  const palabras = new Array<number>(bits.length / 8).fill(0);
  bits.forEach((b, i) => { palabras[i >>> 3] |= b << (7 - (i & 7)); });
  return palabras;
}

/** Parte los datos en bloques, les calcula su corrección y los entrelaza como pide el estándar. */
function conCorreccion(datos: number[], v: number): number[] {
  const bloques = NUM_BLOQUES[v - 1];
  const eccLen = ECC_POR_BLOQUE[v - 1];
  const crudas = Math.floor(modulosDeDatos(v) / 8);
  const cortos = bloques - (crudas % bloques);
  const largoCorto = Math.floor(crudas / bloques);
  const divisor = divisorRs(eccLen);
  const lista: number[][] = [];
  for (let i = 0, k = 0; i < bloques; i++) {
    const dat = datos.slice(k, k + largoCorto - eccLen + (i < cortos ? 0 : 1));
    k += dat.length;
    const ecc = restoRs(dat, divisor);
    if (i < cortos) dat.push(0);
    lista.push(dat.concat(ecc));
  }
  const salida: number[] = [];
  for (let i = 0; i < lista[0].length; i++) {
    lista.forEach((bloque, j) => { if (i !== largoCorto - eccLen || j >= cortos) salida.push(bloque[i]); });
  }
  return salida;
}

// ── La cuadrícula ────────────────────────────────────────────────────────────
class Cuadricula {
  readonly tamano: number;
  readonly modulos: boolean[][];
  private readonly esFuncion: boolean[][];

  constructor(readonly version: number) {
    this.tamano = version * 4 + 17;
    this.modulos = Array.from({ length: this.tamano }, () => new Array<boolean>(this.tamano).fill(false));
    this.esFuncion = Array.from({ length: this.tamano }, () => new Array<boolean>(this.tamano).fill(false));
    this.dibujarPatronesDeFuncion();
  }

  private poner(x: number, y: number, oscuro: boolean) { this.modulos[y][x] = oscuro; this.esFuncion[y][x] = true; }

  private dibujarPatronesDeFuncion() {
    const n = this.tamano;
    for (let i = 0; i < n; i++) { this.poner(6, i, i % 2 === 0); this.poner(i, 6, i % 2 === 0); }
    this.dibujarBuscador(3, 3);
    this.dibujarBuscador(n - 4, 3);
    this.dibujarBuscador(3, n - 4);
    const pos = posicionesDeAlineacion(this.version);
    pos.forEach((px, i) => pos.forEach((py, j) => {
      const esquina = (i === 0 && j === 0) || (i === 0 && j === pos.length - 1) || (i === pos.length - 1 && j === 0);
      if (!esquina) this.dibujarAlineacion(px, py);
    }));
    this.dibujarFormato(0); // solo para reservar el lugar: se vuelve a dibujar con la máscara elegida
    this.dibujarVersion();
  }

  private dibujarBuscador(cx: number, cy: number) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        const x = cx + dx;
        const y = cy + dy;
        if (x >= 0 && x < this.tamano && y >= 0 && y < this.tamano) this.poner(x, y, dist !== 2 && dist !== 4);
      }
    }
  }
  private dibujarAlineacion(cx: number, cy: number) {
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) this.poner(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }

  /** La información de formato (nivel de corrección y máscara) con su código BCH, en las dos copias que pide el estándar. */
  dibujarFormato(mascara: number) {
    const n = this.tamano;
    const datos = (BITS_NIVEL_M << 3) | mascara;
    let resto = datos;
    for (let i = 0; i < 10; i++) resto = (resto << 1) ^ ((resto >>> 9) * 0x537);
    const bits = ((datos << 10) | resto) ^ 0x5412;
    for (let i = 0; i <= 5; i++) this.poner(8, i, bit(bits, i));
    this.poner(8, 7, bit(bits, 6));
    this.poner(8, 8, bit(bits, 7));
    this.poner(7, 8, bit(bits, 8));
    for (let i = 9; i < 15; i++) this.poner(14 - i, 8, bit(bits, i));
    for (let i = 0; i < 8; i++) this.poner(n - 1 - i, 8, bit(bits, i));
    for (let i = 8; i < 15; i++) this.poner(8, n - 15 + i, bit(bits, i));
    this.poner(8, n - 8, true); // el módulo que siempre es oscuro
  }

  private dibujarVersion() {
    if (this.version < 7) return;
    let resto = this.version;
    for (let i = 0; i < 12; i++) resto = (resto << 1) ^ ((resto >>> 11) * 0x1f25);
    const bits = (this.version << 12) | resto;
    for (let i = 0; i < 18; i++) {
      const a = this.tamano - 11 + (i % 3);
      const b = Math.floor(i / 3);
      this.poner(a, b, bit(bits, i));
      this.poner(b, a, bit(bits, i));
    }
  }

  /** Pone las palabras de código en zigzag, de abajo hacia arriba y de derecha a izquierda, saltándose los patrones de función. */
  dibujarPalabras(palabras: number[]) {
    const n = this.tamano;
    let i = 0;
    for (let derecha = n - 1; derecha >= 1; derecha -= 2) {
      if (derecha === 6) derecha = 5;
      for (let vert = 0; vert < n; vert++) {
        for (let j = 0; j < 2; j++) {
          const x = derecha - j;
          const hacia = ((derecha + 1) & 2) === 0;
          const y = hacia ? n - 1 - vert : vert;
          if (!this.esFuncion[y][x] && i < palabras.length * 8) {
            this.modulos[y][x] = bit(palabras[i >>> 3], 7 - (i & 7));
            i++;
          }
        }
      }
    }
  }

  /** Invierte los módulos de datos según la máscara. Aplicarla dos veces la deshace. */
  aplicarMascara(mascara: number) {
    for (let y = 0; y < this.tamano; y++) {
      for (let x = 0; x < this.tamano; x++) {
        let invertir: boolean;
        switch (mascara) {
          case 0: invertir = (x + y) % 2 === 0; break;
          case 1: invertir = y % 2 === 0; break;
          case 2: invertir = x % 3 === 0; break;
          case 3: invertir = (x + y) % 3 === 0; break;
          case 4: invertir = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
          case 5: invertir = ((x * y) % 2) + ((x * y) % 3) === 0; break;
          case 6: invertir = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0; break;
          default: invertir = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0; break;
        }
        if (!this.esFuncion[y][x] && invertir) this.modulos[y][x] = !this.modulos[y][x];
      }
    }
  }
}

/**
 * La penalización de un código (la cuadrícula completa) según las cuatro reglas del estándar: rachas, bloques de 2×2, patrones parecidos a un buscador y proporción
 * de oscuros. La regla de los patrones parecidos a un buscador es la versión simple (no cuenta los que quedan pegados al borde): solo afecta cuál de las ocho
 * máscaras se prefiere, y las ocho se leen.
 */
export function penalizacionDe(m: boolean[][]): number {
  const n = m.length;
  let total = 0;
  // 1) rachas de 5 o más módulos iguales en una fila o columna
  for (let eje = 0; eje < 2; eje++) {
    for (let a = 0; a < n; a++) {
      let racha = 1;
      for (let b = 1; b < n; b++) {
        const igual = (eje === 0 ? m[a][b] === m[a][b - 1] : m[b][a] === m[b - 1][a]);
        if (igual) { racha++; if (racha === 5) total += 3; else if (racha > 5) total += 1; } else racha = 1;
      }
    }
  }
  // 2) bloques de 2×2 del mismo color
  for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) if (m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) total += 3;
  // 3) patrón 1:1:3:1:1 con cuatro claros de un lado
  const A = [true, false, true, true, true, false, true, false, false, false, false];
  const B = [false, false, false, false, true, false, true, true, true, false, true];
  const coincide = (leer: (k: number) => boolean, patron: boolean[]) => patron.every((p, k) => leer(k) === p);
  for (let a = 0; a < n; a++) {
    for (let b = 0; b + 11 <= n; b++) {
      for (const patron of [A, B]) {
        if (coincide((k) => m[a][b + k], patron)) total += 40;
        if (coincide((k) => m[b + k][a], patron)) total += 40;
      }
    }
  }
  // 4) proporción de módulos oscuros
  let oscuros = 0;
  for (const fila of m) for (const v of fila) if (v) oscuros++;
  total += (Math.ceil(Math.abs(oscuros * 20 - n * n * 10) / (n * n)) - 1) * 10;
  return total;
}


/**
 * Genera el QR de un texto (UTF-8). Lanza un error si no cabe en la versión 10 (213 bytes). Normalmente se elige sola la máscara con menos penalización;
 * `mascara` (0 a 7) fuerza una, y sirve para que la prueba compruebe las ocho con un lector de QR de verdad.
 */
export function crearQr(texto: string, opciones: { mascara?: number } = {}): CodigoQr {
  const bytes = Array.from(new TextEncoder().encode(texto));
  let version = 0;
  for (let v = 1; v <= VERSION_MAXIMA; v++) {
    if (4 + (v < 10 ? 8 : 16) + 8 * bytes.length <= palabrasDeDatos(v) * 8) { version = v; break; }
  }
  if (!version) throw new Error(`El texto es demasiado largo para un código QR (${bytes.length} bytes; caben hasta 213).`);

  const c = new Cuadricula(version);
  c.dibujarPalabras(conCorreccion(palabrasDelTexto(bytes, version), version));
  let mejor = 0;
  if (opciones.mascara !== undefined) {
    if (!Number.isInteger(opciones.mascara) || opciones.mascara < 0 || opciones.mascara > 7) throw new Error('La máscara va de 0 a 7.');
    mejor = opciones.mascara;
  } else {
    let minima = Number.POSITIVE_INFINITY;
    for (let mascara = 0; mascara < 8; mascara++) {
      c.aplicarMascara(mascara);
      c.dibujarFormato(mascara);
      const pena = penalizacionDe(c.modulos);
      if (pena < minima) { mejor = mascara; minima = pena; }
      c.aplicarMascara(mascara); // se deshace
    }
  }
  c.aplicarMascara(mejor);
  c.dibujarFormato(mejor);
  return { version, tamano: c.tamano, mascara: mejor, modulos: c.modulos };
}

/** Los cuadros oscuros como un solo trazo SVG (un cuadro de 1×1 por módulo, corrido por el margen): con él se dibuja el QR en pantalla, nítido a cualquier tamaño. */
export function rutaSvg(qr: CodigoQr, margen = 4): string {
  const partes: string[] = [];
  qr.modulos.forEach((fila, y) => fila.forEach((oscuro, x) => { if (oscuro) partes.push(`M${x + margen},${y + margen}h1v1h-1z`); }));
  return partes.join('');
}
