import { lookup as dnsLookup } from "node:dns/promises";
import http, { type ClientRequest, type IncomingMessage } from "node:http";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { pipeline } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { CalendarError as WishlistError } from "../calendar/errors";

const MAX_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 20_000;
const MAX_REDIRECTS = 5;

const privateV4 = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const) privateV4.addSubnet(net, bits, "ipv4");

const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
const specialV6 = new BlockList();
for (const [net, bits] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const) specialV6.addSubnet(net, bits, "ipv6");

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !privateV4.check(address, "ipv4");
  return family === 6 && globalV6.check(address, "ipv6") && !specialV6.check(address, "ipv6");
}

export interface FetchOptions {
  resolve?: (host: string) => Promise<{ address: string; family: number }[]>;
  allowAddress?: (address: string) => boolean;
  anyPort?: boolean;
  maxBytes?: number;
  timeoutMs?: number;
}

export interface FetchedPage {
  url: string;
  html: string;
}

const refused = () => new WishlistError("Luna only opens public web pages, and that link leads to a private address", 400);

function checkedUrl(raw: string, base: string | undefined, anyPort: boolean): URL {
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    throw new WishlistError("That is not a valid link");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new WishlistError("Only http and https links can be read");
  if (url.username || url.password) throw new WishlistError("Links with a user name or password in them cannot be read");
  if (url.port && !anyPort) throw new WishlistError("Links to a special port cannot be read");
  return url;
}

function open(url: URL, address: { address: string; family: number }, started: (req: ClientRequest) => void): Promise<IncomingMessage> {
  const pinned: LookupFunction = (_host, options, callback) => {
    if (options.all) callback(null, [address]);
    else callback(null, address.address, address.family);
  };
  return new Promise((resolve, reject) => {
    const client = url.protocol === "https:" ? https : http;
    const req = client
      .get(
        url,
        {
          agent: false,
          lookup: pinned,
          headers: {
            "User-Agent": "Mozilla/5.0 (compatible; LunaWishlist/1.0)",
            Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
            "Accept-Language": "en-CA,en;q=0.9",
            "Accept-Encoding": "gzip, deflate, br",
          },
        },
        resolve,
      )
      .on("error", reject);
    started(req);
  });
}

function readBody(res: IncomingMessage, maxBytes: number): Promise<string> {
  const encoding = res.headers["content-encoding"]?.toLowerCase();
  const unpack = encoding === "gzip" ? createGunzip() : encoding === "br" ? createBrotliDecompress() : encoding === "deflate" ? createInflate() : null;
  const body = unpack ? pipeline(res, unpack, () => undefined) : res;
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    body.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new WishlistError("That page is too large to read", 422));
        res.destroy();
        body.destroy();
        return;
      }
      chunks.push(chunk);
    });
    body.on("error", reject);
    res.on("error", reject);
    body.on("end", () => {
      const bytes = Buffer.concat(chunks);
      const charset = /charset=["']?([\w-]+)/i.exec(res.headers["content-type"] ?? "")?.[1] ?? /<meta[^>]{0,200}charset=["']?([\w-]+)/i.exec(bytes.toString("latin1", 0, 2048))?.[1];
      try {
        resolve(new TextDecoder(charset ?? "utf-8").decode(bytes));
      } catch {
        resolve(bytes.toString("utf-8"));
      }
    });
  });
}

export async function fetchPage(link: string, options: FetchOptions = {}): Promise<FetchedPage> {
  const { resolve = (host) => dnsLookup(host, { all: true }), allowAddress = isPublicAddress, anyPort = false, maxBytes = MAX_BYTES, timeoutMs = TIMEOUT_MS } = options;
  let url = checkedUrl(link, undefined, anyPort);
  let live: ClientRequest | null = null;
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new WishlistError("The store took too long to answer", 504));
      live?.destroy();
    }, timeoutMs);
  });
  late.catch(() => undefined);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const host = url.hostname.replace(/^\[|\]$/g, "");
      const family = isIP(host);
      const addresses = family ? [{ address: host, family }] : await Promise.race([resolve(host), late]);
      if (addresses.length === 0 || !addresses.every((a) => allowAddress(a.address))) throw refused();
      const res = await Promise.race([
        open(url, addresses[0], (req) => {
          live = req;
        }),
        late,
      ]);
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.destroy();
        url = checkedUrl(res.headers.location, url.href, anyPort);
        continue;
      }
      if (status < 200 || status >= 300) {
        res.destroy();
        throw new WishlistError(status === 404 || status === 410 ? "The store says this page no longer exists" : `The store did not let Luna read this page (${status})`, 422);
      }
      if (!/html/i.test(res.headers["content-type"] ?? "html")) {
        res.destroy();
        throw new WishlistError("That link is not a web page", 422);
      }
      return { url: url.href, html: await Promise.race([readBody(res, maxBytes), late]) };
    }
    throw new WishlistError("That link redirects too many times", 422);
  } catch (err) {
    if (err instanceof WishlistError) throw err;
    throw new WishlistError("Luna could not reach that store", 502);
  } finally {
    clearTimeout(timer);
  }
}
