import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, api, buildQuery, errorMessage } from "./api";

describe("buildQuery", () => {
  it("drops empty values and joins arrays", () => {
    expect(buildQuery({ q: "", status: ["NEW", "DISCOVERED"], page: 2, x: undefined, y: null, empty: [] })).toBe("?status=NEW%2CDISCOVERED&page=2");
  });
  it("returns an empty string with nothing to send", () => {
    expect(buildQuery({})).toBe("");
    expect(buildQuery()).toBe("");
  });
});

describe("api client", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("returns parsed JSON on success", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })));
    await expect(api.get("/health")).resolves.toEqual({ ok: true });
  });

  it("turns the API error body into an ApiError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ statusCode: 409, error: "Conflict", message: "Already exists", details: { existingId: "b1" } }), { status: 409 })),
    );
    const err = (await api.post("/businesses", { name: "x" }).catch((e: unknown) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 409, message: "Already exists", details: { existingId: "b1" } });
    expect(err.offline).toBe(false);
  });

  it("reports an unreachable API as offline", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("fetch failed"))));
    const err = (await api.get("/health").catch((e: unknown) => e)) as ApiError;
    expect(err.offline).toBe(true);
    expect(errorMessage(err)).toMatch(/Can't reach the LeadLens API/);
  });
});
