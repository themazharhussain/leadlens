import { describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";
import { rateLimit } from "../src/common/rate-limit.js";

function makeRes() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    setHeader: vi.fn(),
  } as unknown as Response;
}

function req(path: string, ip = "1.2.3.4"): Request {
  return { path, socket: { remoteAddress: ip }, header: (n: string) => (n === "cf-connecting-ip" ? ip : undefined) } as unknown as Request;
}

describe("rateLimit", () => {
  it("allows up to the limit, then returns 429", () => {
    const limiter = rateLimit({ windowMs: 1000, max: 3 });
    const res = makeRes();
    const next = vi.fn() as NextFunction;
    for (let i = 0; i < 3; i++) limiter(req("/businesses"), makeRes(), next);
    expect(next).toHaveBeenCalledTimes(3);
    limiter(req("/businesses"), res, next);
    expect(next).toHaveBeenCalledTimes(3);
    expect(res.status).toHaveBeenCalledWith(429);
  });

  it("keeps separate counts per client IP", () => {
    const limiter = rateLimit({ windowMs: 1000, max: 1 });
    const next = vi.fn() as NextFunction;
    limiter(req("/businesses", "1.1.1.1"), makeRes(), next);
    const blocked = makeRes();
    limiter(req("/businesses", "1.1.1.1"), blocked, next);
    expect(blocked.status).toHaveBeenCalledWith(429);
    const other = makeRes();
    limiter(req("/businesses", "2.2.2.2"), other, next);
    expect(other.status).not.toHaveBeenCalled();
  });

  it("never limits the health check", () => {
    const limiter = rateLimit({ windowMs: 1000, max: 1 });
    const next = vi.fn() as NextFunction;
    for (let i = 0; i < 5; i++) limiter(req("/health"), makeRes(), next);
    expect(next).toHaveBeenCalledTimes(5);
  });

  it("resets after the window", () => {
    vi.useFakeTimers();
    const limiter = rateLimit({ windowMs: 1000, max: 1 });
    const next = vi.fn() as NextFunction;
    limiter(req("/businesses"), makeRes(), next);
    const blocked = makeRes();
    limiter(req("/businesses"), blocked, next);
    expect(blocked.status).toHaveBeenCalledWith(429);
    vi.advanceTimersByTime(1001);
    const after = makeRes();
    limiter(req("/businesses"), after, next);
    expect(after.status).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});
