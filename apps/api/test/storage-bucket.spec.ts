import fs from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { StorageService } from "../src/common/storage.service.js";
import { createTestApp, resetDb } from "./helpers.js";

/** In-memory stand-in for the S3 bucket. */
function fakeBucket() {
  const objects = new Map<string, Buffer>();
  return {
    objects,
    configured: true,
    bucket: "test-bucket",
    failPuts: false,
    async putFile(key: string, absolute: string) {
      if (this.failPuts) throw new Error("network down");
      objects.set(key, await fs.readFile(absolute));
    },
    async getBytes(key: string) {
      return objects.get(key) ?? null;
    },
    async deletePrefix(prefix: string) {
      for (const k of [...objects.keys()]) if (k.startsWith(prefix)) objects.delete(k);
    },
    async check() {
      return { reachable: true, error: null };
    },
  };
}

describe("storage with a bucket", () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let storage: StorageService;
  let bucket: ReturnType<typeof fakeBucket>;
  const B = "cbusiness0000000000000001";
  const A = "canalysis0000000000000001";

  beforeAll(async () => {
    ctx = await createTestApp();
    storage = ctx.app.get(StorageService);
  });
  afterAll(async () => {
    await ctx.app.close();
  });
  beforeEach(async () => {
    await resetDb(ctx.prisma);
    bucket = fakeBucket();
    storage.objects = bucket;
  });

  it("uploads files under their storage-relative key, then removes the local copy", async () => {
    const dir = await storage.screenshotDir(B, A);
    const file = path.join(dir.absolute, "home.jpg");
    await fs.writeFile(file, "jpeg-bytes");
    expect(await storage.persist(`${dir.relative}/home.jpg`)).toBe(1);
    expect(bucket.objects.get(`screenshots/${B}/${A}/home.jpg`)?.toString()).toBe("jpeg-bytes");
    await expect(fs.access(file)).rejects.toThrow();
    // The emptied folders are tidied away too.
    await expect(fs.access(path.join(await storage.root(), "screenshots", B))).rejects.toThrow();
  });

  it("reads uploaded files straight from the bucket without writing them back to disk", async () => {
    const dir = await storage.screenshotDir(B, A);
    const file = path.join(dir.absolute, "home.jpg");
    await fs.writeFile(file, "jpeg-bytes");
    await storage.persist(`${dir.relative}/home.jpg`);

    expect((await storage.read(`${dir.relative}/home.jpg`)).toString()).toBe("jpeg-bytes");
    await expect(fs.access(file)).rejects.toThrow();
  });

  it("404s when the file is on neither disk nor bucket, and refuses paths outside storage", async () => {
    await expect(storage.read(`screenshots/${B}/${A}/missing.jpg`)).rejects.toThrow("File not found");
    await expect(storage.read("../../etc/passwd")).rejects.toThrow("File not found");
    await expect(storage.persist("../outside.txt")).resolves.toBe(0);
  });

  it("keeps the local file when an upload fails", async () => {
    const dir = await storage.screenshotDir(B, A);
    const file = path.join(dir.absolute, "home.jpg");
    await fs.writeFile(file, "x");
    bucket.failPuts = true;
    await expect(storage.persist(`${dir.relative}/home.jpg`)).resolves.toBe(0);
    expect(await fs.readFile(file, "utf8")).toBe("x");
  });

  it("deletes an analysis's objects, or all of a business's", async () => {
    const other = "canalysis0000000000000002";
    bucket.objects.set(`screenshots/${B}/${A}/a.jpg`, Buffer.from("1"));
    bucket.objects.set(`screenshots/${B}/${other}/b.jpg`, Buffer.from("2"));
    bucket.objects.set(`reports/${B}/${A}.html`, Buffer.from("3"));
    bucket.objects.set(`reports/${B}/${other}.md`, Buffer.from("4"));

    await storage.removeAnalysisFiles(B, A);
    expect([...bucket.objects.keys()].sort()).toEqual([`reports/${B}/${other}.md`, `screenshots/${B}/${other}/b.jpg`]);

    await storage.removeAnalysisFiles(B);
    expect(bucket.objects.size).toBe(0);
  });

  it("reports bucket status without keys", async () => {
    const res = await request(ctx.server).get("/integrations/status").expect(200);
    expect(res.body.bucket).toEqual({ configured: true, name: "test-bucket", reachable: true, error: null });
  });
});
