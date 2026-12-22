import dns from "node:dns/promises";
import net from "node:net";
import ipaddr from "ipaddr.js";

/**
 * SSRF protection. Every URL the crawler (browser or HTTP client) touches goes through here:
 *  - only http/https, default or common web ports, no credentials in the URL
 *  - hostnames like localhost / *.local / *.internal / cloud metadata names are refused
 *  - every resolved address must be public unicast (no private, loopback, link-local,
 *    carrier-grade NAT, multicast, reserved, or cloud metadata ranges)
 */

export class BlockedUrlError extends Error {
  constructor(
    message: string,
    readonly url: string,
  ) {
    super(message);
    this.name = "BlockedUrlError";
  }
}

export interface UrlGuardOptions {
  /** Test-only: allow loopback/private targets so fixtures can be served locally. */
  allowPrivate?: boolean;
  lookup?: (host: string) => Promise<string[]>;
}

const ALLOWED_PORTS = new Set(["", "80", "443", "8080", "8443"]);
const BLOCKED_HOSTNAMES = [
  /^localhost$/,
  /\.localhost$/,
  /\.local$/,
  /\.internal$/,
  /\.intranet$/,
  /\.home\.arpa$/,
  /^metadata$/,
  /^metadata\.google\.internal$/,
  /^instance-data$/,
];
const METADATA_IPS = new Set(["169.254.169.254", "169.254.170.2", "100.100.100.200", "fd00:ec2::254"]);

export function isPublicAddress(address: string): boolean {
  if (!ipaddr.isValid(address)) return false;
  let parsed = ipaddr.parse(address);
  if (parsed.kind() === "ipv6" && (parsed as ipaddr.IPv6).isIPv4MappedAddress()) {
    parsed = (parsed as ipaddr.IPv6).toIPv4Address();
  }
  if (METADATA_IPS.has(parsed.toString())) return false;
  return parsed.range() === "unicast";
}

async function defaultLookup(host: string): Promise<string[]> {
  const records = await dns.lookup(host, { all: true, verbatim: true });
  return records.map((r) => r.address);
}

/** Synchronous checks that need no DNS. Returns the parsed URL. */
export function parseAndCheckUrl(input: string, opts: UrlGuardOptions = {}): URL {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new BlockedUrlError("Not a valid URL", input);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new BlockedUrlError("Only http and https URLs are allowed", input);
  if (url.username || url.password) throw new BlockedUrlError("URLs with credentials are not allowed", input);
  if (!opts.allowPrivate && !ALLOWED_PORTS.has(url.port)) throw new BlockedUrlError(`Port ${url.port} is not allowed`, input);
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host) throw new BlockedUrlError("URL has no host", input);
  if (!opts.allowPrivate) {
    if (BLOCKED_HOSTNAMES.some((re) => re.test(host))) throw new BlockedUrlError(`Host ${host} is not allowed`, input);
    if (net.isIP(host) && !isPublicAddress(host)) throw new BlockedUrlError(`Address ${host} is private or reserved`, input);
    if (!net.isIP(host) && !host.includes(".")) throw new BlockedUrlError(`Host ${host} is not a public domain`, input);
  }
  return url;
}

/** Full check including DNS: every address the host resolves to must be public. */
export async function assertPublicUrl(input: string, opts: UrlGuardOptions = {}): Promise<URL> {
  const url = parseAndCheckUrl(input, opts);
  if (opts.allowPrivate) return url;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) return url;
  let addresses: string[];
  try {
    addresses = await (opts.lookup ?? defaultLookup)(host);
  } catch {
    throw new BlockedUrlError(`Could not resolve ${host}`, input);
  }
  if (addresses.length === 0) throw new BlockedUrlError(`Could not resolve ${host}`, input);
  const bad = addresses.find((a) => !isPublicAddress(a));
  if (bad) throw new BlockedUrlError(`${host} resolves to a private or reserved address (${bad})`, input);
  return url;
}

/**
 * Caches host verdicts for the lifetime of one crawl, so the browser's many sub-requests
 * don't each trigger a DNS lookup.
 */
export class HostVerdictCache {
  private readonly verdicts = new Map<string, Promise<string | null>>();
  constructor(private readonly opts: UrlGuardOptions = {}) {}

  /** Resolves to null when allowed, or the reason it is blocked. */
  check(rawUrl: string): Promise<string | null> {
    let url: URL;
    try {
      url = parseAndCheckUrl(rawUrl, this.opts);
    } catch (e) {
      return Promise.resolve((e as Error).message);
    }
    const key = `${url.hostname}:${url.port}`;
    let verdict = this.verdicts.get(key);
    if (!verdict) {
      verdict = assertPublicUrl(url.toString(), this.opts).then(
        () => null,
        (e: Error) => e.message,
      );
      this.verdicts.set(key, verdict);
    }
    return verdict;
  }
}
