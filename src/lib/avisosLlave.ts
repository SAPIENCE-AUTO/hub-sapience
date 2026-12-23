// La llave pública de los avisos viene en base64url; el navegador la quiere en bytes (docs/avisos.md). Aparte de
// avisosPush.ts para poder probarla sin el resto de la pantalla.
export function llaveEnBytes(base64url: string): Uint8Array {
  const relleno = '='.repeat((4 - (base64url.length % 4)) % 4);
  const b64 = (base64url + relleno).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
