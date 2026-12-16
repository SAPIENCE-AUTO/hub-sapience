// Lo que el servidor mira de una foto de participante: si salió casi negra (al subirla, server/upload.ts, para avisarle a la
// persona en el momento y que la repita) y una copia chica para que la IA la vea (analisis.ts). Con sharp, que el Hub ya usa.
// Nunca truena: si una imagen no se puede leer (formato raro, archivo dañado), se contesta null y no se bloquea a nadie.
import sharp from 'sharp';

/**
 * Brillo medio por debajo del cual una foto se toma como casi negra (0 = negro, 255 = blanco). Una foto normal de interior
 * anda en 80–140; una de noche con alguna luz, en 35–60; una con el lente tapado o sin luz, por debajo de 15. En la primera
 * prueba real (15-dic-2026) una foto así pasó sin aviso y la IA describió lo que «debería» mostrar.
 */
export const UMBRAL_OSCURA = 26;

/** Brillo medio de 0 a 255 (luminancia sRGB de una copia de 64 px, derecha según EXIF), o null si sharp no pudo leer la imagen. */
export async function brilloDeImagen(datos: Buffer): Promise<number | null> {
  try {
    const { data, info } = await sharp(datos).rotate().resize(64, 64, { fit: 'inside' }).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
    const canales = info.channels;
    if (data.length === 0 || canales < 1) return null;
    let suma = 0;
    for (let i = 0; i < data.length; i += canales) {
      suma += canales >= 3 ? 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2] : data[i];
    }
    return suma / (data.length / canales);
  } catch {
    return null;
  }
}

/** 'oscura' si la foto salió casi negra; nada si se ve, o si no se pudo medir (una medición fallida no detiene una subida). */
export async function revisarFoto(datos: Buffer): Promise<'oscura' | undefined> {
  const brillo = await brilloDeImagen(datos);
  return brillo !== null && brillo < UMBRAL_OSCURA ? 'oscura' : undefined;
}

/** La foto como la ve la IA: JPEG de lado mayor 1024 (sin agrandar), derecha según EXIF, con su brillo medio. null si no se pudo leer. */
export async function fotoParaIA(datos: Buffer): Promise<{ base64: string; brillo: number | null } | null> {
  try {
    const jpeg = await sharp(datos).rotate().resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
    return { base64: jpeg.toString('base64'), brillo: await brilloDeImagen(jpeg) };
  } catch {
    return null;
  }
}

/**
 * Una copia para bajar o para el PowerPoint: JPEG, rotada como la tomó el celular (EXIF, que PowerPoint no respeta), lado mayor
 * `lado` px. null si no se puede leer (entonces se baja el archivo tal cual).
 */
export async function fotoParaExportar(datos: Buffer, lado = 2000): Promise<Buffer | null> {
  try {
    return await sharp(datos).rotate().resize(lado, lado, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
  } catch {
    return null;
  }
}
