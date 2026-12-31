import { createServer, type IncomingHttpHeaders, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { fetchPage, isPublicAddress, type FetchOptions } from "./fetchPage";
import { createWishlistMiddleware } from "./plugin";

let server: Server;
let base = "";
let answer: RequestListener;
let seen: { url?: string; headers: IncomingHttpHeaders }[] = [];

const listen = (s: Server) => new Promise<string>((ok) => s.listen(0, "127.0.0.1", () => ok(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)));

beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push({ url: req.url, headers: req.headers });
    answer(req, res);
  });
  base = await listen(server);
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});
beforeEach(() => {
  seen = [];
});

const testing: FetchOptions = { anyPort: true, allowAddress: (a) => a === "127.0.0.1" || isPublicAddress(a) };
const html = (body: string): RequestListener => (_, res) => res.writeHead(200, { "content-type": "text/html" }).end(body);

describe("addresses", () => {
  it.each(["127.0.0.1", "0.0.0.0", "10.1.2.3", "172.31.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "224.0.0.1", "255.255.255.255", "::1", "::", "fe80::1", "fc00::1", "::ffff:127.0.0.1", "::ffff:8.8.8.8", "64:ff9b::a00:1", "2002:7f00:1::", "2001::1", "ff02::1", "nonsense"])("refuses %s", (a) =>
    expect(isPublicAddress(a)).toBe(false),
  );
  it.each(["8.8.8.8", "172.32.0.1", "2606:4700::1111"])("allows %s", (a) => expect(isPublicAddress(a)).toBe(true));

  it.each(["http://127.0.0.1/", "http://2130706433/", "http://0x7f.1/", "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://localhost/", "http://169.254.169.254/latest/meta-data"])("does not open %s", async (link) => {
    await expect(fetchPage(link)).rejects.toThrow(/private address/);
  });

  it("refuses a public name when any of its addresses is private", async () => {
    const resolve = async () => [
      { address: "8.8.8.8", family: 4 },
      { address: "10.0.0.1", family: 4 },
    ];
    await expect(fetchPage("https://shop.example/", { resolve })).rejects.toThrow(/private address/);
  });

  it.each(["file:///c:/secrets.txt", "ftp://shop.example/", "https://me:pw@shop.example/", "https://shop.example:8080/", "nonsense"])("refuses %s", (link) => expect(fetchPage(link)).rejects.toMatchObject({ status: 400 }));
});

describe("fetching", () => {
  it("connects to the address it checked and sends no cookies", async () => {
    answer = (_, res) => res.writeHead(200, { "content-type": "text/html", "set-cookie": "a=b" }).end("<p>hi</p>");
    const port = new URL(base).port;
    const page = await fetchPage(`http://shop.example:${port}/x`, { ...testing, resolve: async () => [{ address: "127.0.0.1", family: 4 }] });
    expect(page).toEqual({ url: `http://shop.example:${port}/x`, html: "<p>hi</p>" });
    expect(seen[0].headers.host).toBe(`shop.example:${port}`);
    expect(seen[0].headers).not.toHaveProperty("cookie");
  });

  it("follows a redirect without its cookie, and checks where it leads", async () => {
    answer = (req, res) => (req.url === "/a" ? res.writeHead(302, { location: "/b", "set-cookie": "a=b" }).end() : html("ok")(req, res));
    expect((await fetchPage(`${base}/a`, testing)).url).toBe(`${base}/b`);
    expect(seen[1].headers).not.toHaveProperty("cookie");

    for (const location of ["http://10.0.0.1/", "http://inside.example/", "file:///etc/passwd"]) {
      seen = [];
      answer = (_, res) => res.writeHead(302, { location }).end();
      await expect(fetchPage(`${base}/a`, { ...testing, resolve: async () => [{ address: "192.168.0.10", family: 4 }] })).rejects.toMatchObject({ status: 400 });
      expect(seen).toHaveLength(1);
    }
  });

  it("stops at a redirect loop, an error page and a file", async () => {
    answer = (_, res) => res.writeHead(302, { location: "/a" }).end();
    await expect(fetchPage(`${base}/a`, testing)).rejects.toThrow(/too many/);
    answer = (_, res) => res.writeHead(503).end();
    await expect(fetchPage(`${base}/a`, testing)).rejects.toThrow(/503/);
    answer = (_, res) => res.writeHead(200, { "content-type": "application/pdf" }).end("x");
    await expect(fetchPage(`${base}/a`, testing)).rejects.toThrow(/not a web page/);
  });

  it("counts the size after unpacking and gives up on a slow page", async () => {
    answer = (_, res) => res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" }).end(gzipSync("a".repeat(50_000)));
    expect((await fetchPage(`${base}/a`, testing)).html).toHaveLength(50_000);
    await expect(fetchPage(`${base}/a`, { ...testing, maxBytes: 10_000 })).rejects.toThrow(/too large/);
    answer = (_, res) => void res.writeHead(200, { "content-type": "text/html" }).write("<p>");
    await expect(fetchPage(`${base}/a`, { ...testing, timeoutMs: 150 })).rejects.toMatchObject({ status: 504 });
  });
});

describe("the route", () => {
  const ask = async (requireUser: Parameters<typeof createWishlistMiddleware>[0], body: unknown) => {
    const middleware = createWishlistMiddleware(requireUser, testing);
    const api = createServer((req, res) => void middleware(req as never, res, () => res.writeHead(404).end("{}")));
    const at = await listen(api);
    const res = await fetch(`${at}/api/wishlist/read`, { method: "POST", body: JSON.stringify(body) });
    api.close();
    return { status: res.status, body: await res.json() };
  };
  const user = async () => ({ id: "u" });

  it("reads a product for a signed-in app only", async () => {
    answer = html('<meta property="og:title" content="Mug"><meta property="og:price:amount" content="9.50"><meta property="og:price:currency" content="USD">');
    expect((await ask(async () => null, { url: `${base}/m` })).status).toBe(401);
    expect(seen).toHaveLength(0);
    expect(await ask(user, { url: `${base}/m` })).toMatchObject({ status: 200, body: { name: "Mug", price: 9.5, currency: "USD" } });
  });

  it("answers with a message for a robot check or no link", async () => {
    answer = html("<title>Robot Check</title>");
    expect(await ask(user, { url: `${base}/m` })).toMatchObject({ status: 422, body: { error: expect.stringContaining("robot") } });
    expect((await ask(user, {})).status).toBe(400);
  });
});
