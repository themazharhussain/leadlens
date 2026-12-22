import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import dns from "node:dns";
import { BlockedUrlError, isPublicAddress, parseAndCheckUrl, type UrlGuardOptions } from "../websites/url-guard.js";

export interface SafeResponse {
  url: string;
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
  raw: Buffer;
  redirects: string[];
}

export interface SafeRequestOptions extends UrlGuardOptions {
  method?: "GET" | "HEAD";
  timeoutMs?: number;
  maxRedirects?: number;
  maxBytes?: number;
  userAgent?: string;
  /** When false, the first 3xx response is returned instead of followed. */
  followRedirects?: boolean;
}

export const USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 LeadLens/0.1 (website audit)";

/**
 * A DNS lookup that refuses private addresses at connect time. Because the socket connects to
 * exactly the address checked here, DNS rebinding between "check" and "connect" is not possible.
 */
function guardedLookup(allowPrivate: boolean): LookupFunction {
  return (hostname, options, callback) => {
    dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return callback(err, "", 4);
      const list = addresses as unknown as dns.LookupAddress[];
      const ok = allowPrivate ? list : list.filter((a) => isPublicAddress(a.address));
      if (ok.length === 0) {
        return callback(new BlockedUrlError(`${hostname} resolves to a private or reserved address`, hostname), "", 4);
      }
      if ((options as { all?: boolean }).all) return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, ok);
      callback(null, ok[0].address, ok[0].family);
    });
  };
}

function once(url: URL, opts: Required<Pick<SafeRequestOptions, "method" | "timeoutMs" | "maxBytes" | "userAgent">> & { allowPrivate: boolean }) {
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; raw: Buffer }>((resolve, reject) => {
    const mod = url.protocol === "https:" ? https : http;
    const req = mod.request(
      url,
      {
        method: opts.method,
        headers: { "user-agent": opts.userAgent, accept: "text/html,application/xhtml+xml,*/*;q=0.8" },
        lookup: guardedLookup(opts.allowPrivate),
        timeout: opts.timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > opts.maxBytes) {
            res.destroy();
            return;
          }
          chunks.push(chunk);
        });
        res.on("close", () =>
          resolve({ status: res.statusCode ?? 0, headers: res.headers, raw: Buffer.concat(chunks) }),
        );
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new Error(`Timed out after ${opts.timeoutMs} ms`)));
    req.on("error", reject);
    req.end();
  });
}

/** HTTP request with SSRF checks on every hop, manual redirect validation, timeouts and a size cap. */
export async function safeRequest(input: string, options: SafeRequestOptions = {}): Promise<SafeResponse> {
  const opts = {
    method: options.method ?? "GET",
    timeoutMs: options.timeoutMs ?? 10000,
    maxBytes: options.maxBytes ?? 512 * 1024,
    userAgent: options.userAgent ?? USER_AGENT,
    allowPrivate: options.allowPrivate ?? false,
  };
  const maxRedirects = options.maxRedirects ?? 5;
  const redirects: string[] = [];
  let current = parseAndCheckUrl(input, { allowPrivate: opts.allowPrivate });

  for (let hop = 0; ; hop++) {
    const res = await once(current, opts);
    const location = res.headers.location;
    if (res.status >= 300 && res.status < 400 && location && options.followRedirects !== false) {
      if (hop >= maxRedirects) throw new Error(`Too many redirects (more than ${maxRedirects})`);
      const next = new URL(location, current);
      // Redirect destinations get the same checks as the original URL.
      current = parseAndCheckUrl(next.toString(), { allowPrivate: opts.allowPrivate });
      redirects.push(current.toString());
      continue;
    }
    return { url: current.toString(), status: res.status, headers: res.headers, body: res.raw.toString("utf8"), raw: res.raw, redirects };
  }
}
