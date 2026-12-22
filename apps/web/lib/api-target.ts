/**
 * Builds the API address for a /api/* request, or returns null when the path would
 * leave the API host (for example "/api//other.site/"), so the key is never sent elsewhere.
 */
export function apiTarget(pathname: string, search: string, origin: string): URL | null {
  const path = pathname.slice("/api".length);
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return null;
  const base = new URL(origin);
  const target = new URL(path + search, base);
  return target.origin === base.origin ? target : null;
}
