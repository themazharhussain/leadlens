import { timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

export const ACCESS_KEY_HEADER = "x-leadlens-key";
const OPEN_PATHS = new Set(["/health"]);

function isSameKey(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Refuses requests without the shared key, so the hosted API only answers the LeadLens web app. */
export function requireAccessKey(expected: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (OPEN_PATHS.has(req.path)) return next();
    const given = req.header(ACCESS_KEY_HEADER) ?? "";
    if (isSameKey(given, expected)) return next();
    res.status(401).json({ statusCode: 401, message: "Not allowed" });
  };
}
