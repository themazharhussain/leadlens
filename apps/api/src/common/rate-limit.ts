import type { NextFunction, Request, Response } from "express";

const OPEN_PATHS = new Set(["/health"]);

/** The real client, preferring Cloudflare's header (set at the edge) over the forwarded chain. */
function clientIp(req: Request): string {
  const cf = req.header("cf-connecting-ip");
  if (cf) return cf.trim();
  const fwd = req.header("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]!.trim();
  return req.socket.remoteAddress ?? "unknown";
}

/**
 * A small fixed-window, in-memory per-IP limiter. Defence in depth for the hosted API: even if the
 * shared key leaks or the origin is reached without Cloudflare Access, no single client can hammer it.
 * In-memory is enough because the hosted API runs as a single instance.
 */
export function rateLimit({ windowMs, max }: { windowMs: number; max: number }) {
  const hits = new Map<string, { count: number; resetAt: number }>();

  return (req: Request, res: Response, next: NextFunction) => {
    if (OPEN_PATHS.has(req.path)) return next();
    const now = Date.now();
    const ip = clientIp(req);
    let entry = hits.get(ip);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(ip, entry);
    }
    entry.count++;

    // Opportunistically drop expired buckets so the map can't grow without bound.
    if (hits.size > 5000) {
      for (const [k, v] of hits) if (now >= v.resetAt) hits.delete(k);
    }

    const remaining = Math.max(0, max - entry.count);
    res.setHeader("X-RateLimit-Limit", String(max));
    res.setHeader("X-RateLimit-Remaining", String(remaining));
    if (entry.count > max) {
      res.setHeader("Retry-After", String(Math.ceil((entry.resetAt - now) / 1000)));
      return res.status(429).json({ statusCode: 429, message: "Too many requests" });
    }
    return next();
  };
}
