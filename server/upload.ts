import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { getSupabaseAdmin } from './supabaseAdmin';
import { resolveAuth } from './auth';
import { Suppliers, pool } from './compat';
import { verifySessionToken } from './preworkAuth';
import { subirFoto } from '../src/serverUtils/formularios/storage';
import { CARPETA_ESTIMULOS as CARPETA_ESTIMULOS_PREWORK, carpetaDe as carpetaDePrework, subirArchivo as subirArchivoPrework } from '../src/serverUtils/prework/storage';
import { revisarFoto } from '../src/serverUtils/prework/fotos';

/**
 * POST /api/upload — ruta dedicada, NO pasa por el dispatcher genérico de
 * server/index.ts (que solo entiende JSON vía c.req.json()). multipart/
 * form-data necesita su propio parseo, así que vive aparte y se monta antes
 * del dispatcher genérico en index.ts.
 *
 * Guarda en Supabase Storage con el service_role key (server/supabaseAdmin.ts,
 * ya usado por inviteUsers.ts) y devuelve { fileUrl, name, size, mimeType } —
 * la forma que espera uploadFile() en src/shims/zite-file-upload-sdk.ts.
 */

// Mismo límite que ya tienen los buckets zite-uploads/purchase-orders
// (ver server/scripts/migrate-zite-uploads.mjs y migrate-monday-po-pdfs.mjs,
// ambos creados con fileSizeLimit: '50MB') — no se inventa un número nuevo.
const MAX_SIZE = 50 * 1024 * 1024;
// Fotos de celular de participantes de un formulario: con 20MB sobra y el enlace es público.
const MAX_FOTO_FORMULARIO = 20 * 1024 * 1024;
// Prework: un video corto de celular de un minuto ronda 50–100 MB en 1080p; con 50 MB caben las fotos, las notas de voz y un video corto.
const MAX_ARCHIVO_PREWORK = 50 * 1024 * 1024;

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  // Formato nativo de cámara de iPhone — rechazarlo aquí bloqueaba la subida
  // directa de fotos de participantes antes de siquiera llegar al problema
  // de que el navegador no las puede previsualizar (ver DynamicColumns.tsx,
  // FilePreviewDialog: se convierten a JPEG del lado del cliente al verlas).
  'image/heic', 'image/heif',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'application/xml', 'text/xml',
  'text/plain',
  // Prework: video/nota de voz de participantes (foto ya cubierta arriba). El micrófono del navegador da audio/webm en
  // Chrome y Android, audio/mp4 en iPhone; los demás son por si suben un archivo grabado con otra app.
  'video/mp4', 'video/quicktime', 'video/webm', 'video/3gpp',
  'audio/mpeg', 'audio/mp4', 'audio/webm', 'audio/ogg', 'audio/x-m4a', 'audio/aac', 'audio/wav', 'audio/x-wav',
]);

function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9.\-_]/g, '_').slice(-150) || 'archivo';
}

/**
 * `purchase-orders` y `zite-uploads` ya existen (migrados desde Zite/Monday —
 * ver los scripts de arriba). Los adjuntos ad-hoc de PoAttachmentsSection van
 * a `purchase-orders/attachments/`, separados de los PDFs migrados que viven
 * en la raíz del bucket como `${po.id}.pdf` — para no chocar con esos paths.
 * Todo lo demás va a `zite-uploads/<folder o "misc">/`.
 */
function bucketAndPathFor(folder: string | undefined, filename: string): { bucket: string; path: string } {
  const safe = sanitizeFilename(filename);
  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safe}`;
  if (folder === 'purchase-orders') return { bucket: 'purchase-orders', path: `attachments/${unique}` };
  return { bucket: 'zite-uploads', path: `${folder || 'misc'}/${unique}` };
}

export const uploadApp = new Hono();

uploadApp.post(
  '/upload',
  bodyLimit({
    maxSize: MAX_SIZE,
    onError: (c) => c.json({ message: `El archivo supera el límite de ${MAX_SIZE / (1024 * 1024)}MB` }, 413),
  }),
  async (c) => {
    let body: Record<string, unknown>;
    try {
      body = await c.req.parseBody();
    } catch {
      return c.json({ message: 'No se pudo leer el archivo enviado' }, 400);
    }

    const file = body.file;
    if (!(file instanceof File)) {
      return c.json({ message: 'Falta el archivo' }, 400);
    }
    const folder = typeof body.folder === 'string' ? body.folder : undefined;

    // ── Participante de Tools → Formularios: público por el código del
    // formulario. Solo fotos, a un bucket PRIVADO dentro de la carpeta del
    // formulario (submitFormularioRespuesta solo acepta rutas de esa carpeta).
    const formularioCodigo = typeof body.formularioCodigo === 'string' ? body.formularioCodigo : undefined;
    if (formularioCodigo) {
      const { rows: [form] } = await pool.query(
        `select id from formularios where codigo = $1 and estado in ('prueba', 'en_vivo')`,
        [formularioCodigo],
      );
      if (!form) return c.json({ message: 'Este formulario ya no recibe respuestas' }, 400);
      if (!file.type.startsWith('image/') || !ALLOWED_MIME_TYPES.has(file.type)) {
        return c.json({ message: 'Solo se aceptan fotos' }, 400);
      }
      if (file.size > MAX_FOTO_FORMULARIO) {
        return c.json({ message: `La foto supera el límite de ${MAX_FOTO_FORMULARIO / (1024 * 1024)}MB` }, 413);
      }
      const ruta = `${form.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${sanitizeFilename(file.name)}`;
      try {
        await subirFoto(ruta, Buffer.from(await file.arrayBuffer()), file.type);
      } catch (err) {
        console.error('[upload] Falló la foto de un formulario', { ruta, error: (err as Error).message });
        return c.json({ message: 'No se pudo subir la foto' }, 500);
      }
      return c.json({ fileUrl: ruta, name: file.name, size: file.size, mimeType: file.type });
    }

    // ── Auth: sesión normal, portal de proveedores (token+password), o
    // portal de participante de Prework (preworkToken) — tres orígenes
    // posibles para un archivo, cada uno con su propio criterio de acceso.
    const portalToken = typeof body.token === 'string' ? body.token : undefined;
    const portalPassword = typeof body.password === 'string' ? body.password : undefined;
    const preworkToken = typeof body.preworkToken === 'string' ? body.preworkToken : undefined;

    // ── Participante de Prework: público por su token de sesión. Fotos, notas de voz o videos, al bucket PRIVADO, en su
    // carpeta (prework/<participante>/…): preworkSubmitRespuesta solo acepta rutas de esa carpeta y el panel del equipo
    // los ve con liga firmada. El navegador manda «audio/webm;codecs=opus»: se guarda el tipo sin la parte de codecs.
    if (preworkToken) {
      const sesion = verifySessionToken(preworkToken);
      if (!sesion) return c.json({ message: 'Sesión de Prework inválida o expirada' }, 401);
      const tipo = file.type.split(';')[0].trim();
      if (!/^(image|audio|video)\//.test(tipo) || !ALLOWED_MIME_TYPES.has(tipo)) {
        return c.json({ message: 'Solo se aceptan fotos, notas de voz o videos' }, 400);
      }
      if (file.size > MAX_ARCHIVO_PREWORK) {
        return c.json({ message: `El archivo pesa más de ${MAX_ARCHIVO_PREWORK / (1024 * 1024)} MB; graba un video más corto o elige otra foto` }, 413);
      }
      const ruta = `${carpetaDePrework(sesion.participanteId)}${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${sanitizeFilename(file.name)}`;
      const datos = Buffer.from(await file.arrayBuffer());
      // Una foto casi negra (lente tapado, sin luz) se sube igual, pero se le avisa a la persona en el momento para que la repita
      // (captura/Foto.tsx); si la deja, el aviso viaja con la foto y el equipo y la IA lo ven.
      const aviso = tipo.startsWith('image/') ? await revisarFoto(datos) : undefined;
      try {
        await subirArchivoPrework(ruta, datos, tipo);
      } catch (err) {
        console.error('[upload] Falló un archivo de Prework', { ruta, error: (err as Error).message });
        return c.json({ message: 'No se pudo subir el archivo' }, 500);
      }
      return c.json({ fileUrl: ruta, name: file.name, size: file.size, mimeType: tipo, ...(aviso ? { aviso } : {}) });
    }

    if (portalToken) {
      const supplier = await Suppliers.findOne({ filters: { accessToken: portalToken } });
      if (!supplier || supplier.portalPassword !== portalPassword) {
        return c.json({ message: 'Token o clave de acceso inválidos' }, 401);
      }
    } else {
      const resolved = await resolveAuth(c.req.header('Authorization'));
      if (!resolved.user) {
        return c.json({ message: 'Sesión requerida' }, 401);
      }
    }

    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      return c.json({ message: `Tipo de archivo no permitido: ${file.type || 'desconocido'}` }, 400);
    }
    if (file.size > MAX_SIZE) {
      return c.json({ message: `El archivo supera el límite de ${MAX_SIZE / (1024 * 1024)}MB` }, 413);
    }

    const buffer = Buffer.from(await file.arrayBuffer());

    // ── Imagen de estímulo de una misión de Prework (la sube el equipo, con sesión): privada, en prework/estimulos/…;
    // el participante la ve con liga firmada desde preworkGetMisiones.
    if (folder === 'prework-estimulos' && !portalToken) {
      if (!file.type.startsWith('image/')) return c.json({ message: 'El estímulo tiene que ser una imagen' }, 400);
      const ruta = `${CARPETA_ESTIMULOS_PREWORK}${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${sanitizeFilename(file.name)}`;
      try {
        await subirArchivoPrework(ruta, buffer, file.type);
      } catch (err) {
        console.error('[upload] Falló la imagen de estímulo de Prework', { ruta, error: (err as Error).message });
        return c.json({ message: 'No se pudo subir la imagen' }, 500);
      }
      return c.json({ fileUrl: ruta, name: file.name, size: file.size, mimeType: file.type });
    }
    const { bucket, path } = bucketAndPathFor(folder, file.name);

    const admin = getSupabaseAdmin();
    const { error: upErr } = await admin.storage.from(bucket).upload(path, buffer, {
      contentType: file.type || 'application/octet-stream',
      upsert: false,
    });
    if (upErr) {
      console.error('[upload] Falló la subida a Supabase Storage', { bucket, path, error: upErr.message });
      return c.json({ message: 'No se pudo subir el archivo' }, 500);
    }

    const { data: pub } = admin.storage.from(bucket).getPublicUrl(path);
    return c.json({ fileUrl: pub.publicUrl, name: file.name, size: file.size, mimeType: file.type });
  },
);
