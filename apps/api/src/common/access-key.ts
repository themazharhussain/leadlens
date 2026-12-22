import { createHash, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

export const ACCESS_KEY_HEADER = "x-leadlens-key";
const OPEN_PATHS = new Set(["/health"]);

/**
 * Constant-time compare that also hides the length of the expected key: both sides are hashed to a
 * fixed 32 bytes first, so a wrong guess leaks neither which byte differed nor how long the key is.
 */
function isSameKey(given: string, expected: string): boolean {
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * Refuses requests without the shared key, so the hosted API only answers the LeadLens web app.
 * `expected` may be a comma-separated list of keys: this lets you rotate with zero downtime — deploy
 * the new key alongside the old, switch the web proxy to the new one, then drop the old key.
 */
export function requireAccessKey(expected: string) {
  const keys = expected.split(",").map((k) => k.trim()).filter(Boolean);
  return (req: Request, res: Response, next: NextFunction) => {
    if (OPEN_PATHS.has(req.path)) return next();
    const given = req.header(ACCESS_KEY_HEADER) ?? "";
    // Check every accepted key (not short-circuiting) so timing doesn't reveal how many match.
    let ok = false;
    for (const key of keys) if (isSameKey(given, key)) ok = true;
    if (ok) return next();
    res.status(401).json({ statusCode: 401, message: "Not allowed" });
  };
}
