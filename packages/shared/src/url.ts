// URL and identity normalisation shared by the API (duplicate detection) and the web app.

const STRIP_PREFIXES = ["www.", "m."];

/**
 * Normalise a website or domain to a lower-case host without scheme, port,
 * path or leading "www.". Returns null when the input is not a usable public host.
 */
export function normalizeDomain(input: string | null | undefined): string | null {
  if (!input) return null;
  let raw = input.trim().toLowerCase();
  if (!raw) return null;
  if (raw.startsWith("mailto:")) raw = raw.slice(7);
  if (raw.includes("@") && !raw.includes("/")) raw = raw.split("@").pop() ?? "";
  if (!/^[a-z][a-z0-9+.-]*:\/\//.test(raw)) raw = `http://${raw}`;
  let host: string;
  try {
    host = new URL(raw).hostname;
  } catch {
    return null;
  }
  host = host.replace(/\.$/, "");
  for (const prefix of STRIP_PREFIXES) {
    if (host.startsWith(prefix) && host.split(".").length > 2) host = host.slice(prefix.length);
  }
  // Must look like a public DNS name: at least one dot, valid labels, alphabetic TLD.
  if (!/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) return null;
  return host;
}

/** Normalise a website URL to https://host/ form when only a domain is given. Keeps paths. */
export function normalizeWebsiteUrl(input: string | null | undefined): string | null {
  if (!input) return null;
  const raw = input.trim();
  if (!raw) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!normalizeDomain(url.hostname)) return null;
    url.hash = "";
    url.username = "";
    url.password = "";
    return url.toString();
  } catch {
    return null;
  }
}

/** Key used to spot duplicate businesses that have no domain: name + city, simplified. */
export function businessNameKey(name: string, city?: string | null): string {
  const simplify = (s: string) =>
    s
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/&/g, " and ")
      .replace(/\b(ltd|limited|llc|inc|co|company|plc|gmbh|pvt|private|the)\b\.?/g, " ")
      .replace(/[^a-z0-9]+/g, " ")
      .trim()
      .replace(/\s+/g, " ");
  return `${simplify(name)}|${city ? simplify(city) : ""}`;
}
