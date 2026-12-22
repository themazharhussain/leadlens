import { describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";
import { requireAccessKey } from "./access-key.js";

function run(path: string, key?: string, expected = "secret-key") {
  const req = { path, header: () => key } as unknown as Request;
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() } as unknown as Response;
  const next = vi.fn() as NextFunction;
  requireAccessKey(expected)(req, res, next);
  return { res, next };
}

describe("requireAccessKey", () => {
  it("lets a request with the right key through", () => {
    expect(run("/businesses", "secret-key").next).toHaveBeenCalled();
  });

  it("refuses a missing or wrong key", () => {
    for (const key of [undefined, "wrong", "secret-key-longer"]) {
      const { res, next } = run("/businesses", key);
      expect(next).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(401);
    }
  });

  it("keeps the health check open for the host", () => {
    expect(run("/health").next).toHaveBeenCalled();
  });

  it("accepts any key in a comma-separated list, for zero-downtime rotation", () => {
    expect(run("/businesses", "old-key", "old-key, new-key").next).toHaveBeenCalled();
    expect(run("/businesses", "new-key", "old-key, new-key").next).toHaveBeenCalled();
    const { res, next } = run("/businesses", "retired-key", "old-key, new-key");
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
  });
});
