/**
 * Destino interno después de ingresar. Solo acepta rutas propias: evita que
 * un link armado (?next=//otro-sitio.com) saque al usuario de Gaia.
 */
export function safeNext(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.startsWith("/")) return null;
  try {
    const url = new URL(raw, "http://gaia.local");
    if (url.origin !== "http://gaia.local") return null;
    if (/^\/(login|register|auth)(\/|$)/.test(url.pathname)) return null;
    return url.pathname + url.search;
  } catch {
    return null;
  }
}
