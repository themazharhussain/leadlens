import http from "node:http";
import type { AddressInfo } from "node:net";
import { safeRequest } from "../crawler/safe-http.js";
import { BlockedUrlError, HostVerdictCache, assertPublicUrl, isPublicAddress, parseAndCheckUrl } from "./url-guard.js";

describe("SSRF guard", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.5",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "::1",
    "fe80::1",
    "fc00::1",
    "::ffff:127.0.0.1",
    "224.0.0.1",
    "100.100.100.200",
  ])("treats %s as non-public", (ip) => {
    expect(isPublicAddress(ip)).toBe(false);
  });

  it.each(["93.184.215.14", "8.8.8.8", "2606:4700:4700::1111"])("treats %s as public", (ip) => {
    expect(isPublicAddress(ip)).toBe(true);
  });

  it.each([
    ["ftp://example.com/", "Only http and https"],
    ["http://user:pw@example.com/", "credentials"],
    ["http://localhost/", "not allowed"],
    ["http://printer.local/", "not allowed"],
    ["http://metadata.google.internal/", "not allowed"],
    ["http://169.254.169.254/latest/meta-data/", "private or reserved"],
    ["http://[::1]/", "private or reserved"],
    ["http://example.com:22/", "Port 22"],
    ["http://intranet/", "not a public domain"],
    ["not a url", "Not a valid URL"],
  ])("blocks %s", (url, message) => {
    expect(() => parseAndCheckUrl(url)).toThrow(message);
  });

  it("blocks hostnames that resolve to private addresses (DNS check)", async () => {
    await expect(assertPublicUrl("https://evil.example/", { lookup: async () => ["10.0.0.7"] })).rejects.toThrow(/private or reserved/);
    await expect(assertPublicUrl("https://mixed.example/", { lookup: async () => ["93.184.215.14", "127.0.0.1"] })).rejects.toThrow(BlockedUrlError);
    await expect(assertPublicUrl("https://fine.example/", { lookup: async () => ["93.184.215.14"] })).resolves.toBeInstanceOf(URL);
  });

  it("reports unresolvable hosts", async () => {
    await expect(
      assertPublicUrl("https://nope.example/", {
        lookup: async () => {
          throw new Error("ENOTFOUND");
        },
      }),
    ).rejects.toThrow(/Could not resolve/);
  });

  it("caches verdicts per host", async () => {
    let lookups = 0;
    const cache = new HostVerdictCache({ lookup: async () => (lookups++, ["93.184.215.14"]) });
    expect(await cache.check("https://a.example/1")).toBeNull();
    expect(await cache.check("https://a.example/2")).toBeNull();
    expect(lookups).toBe(1);
    expect(await cache.check("http://localhost/")).toMatch(/not allowed/);
  });
});

describe("safeRequest", () => {
  it("refuses loopback targets and redirects into private networks", async () => {
    const server = http.createServer((req, res) => {
      if (req.url === "/redirect") {
        res.writeHead(302, { location: "http://169.254.169.254/latest/meta-data/" });
        return res.end();
      }
      res.end("ok");
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;
    try {
      // Without the test-only allowance, localhost itself is refused...
      await expect(safeRequest(`http://127.0.0.1:${port}/`, { allowPrivate: false })).rejects.toThrow(/private or reserved|Port/);
      // ...and with it, a redirect to the metadata address is still checked hop by hop.
      const allowed = await safeRequest(`http://127.0.0.1:${port}/`, { allowPrivate: true });
      expect(allowed.body).toBe("ok");
      const blocked = await safeRequest(`http://127.0.0.1:${port}/redirect`, { allowPrivate: true, followRedirects: false });
      expect(blocked.status).toBe(302);
      expect(() => parseAndCheckUrl(String(blocked.headers.location))).toThrow(/private or reserved/);
    } finally {
      server.close();
    }
  });
});
