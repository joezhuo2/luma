import { AMAZON, tidyLink } from "../../src/lib/productLink";

export type Availability = "in" | "out" | "preorder" | "limited";

export interface ProductDetails {
  url: string;
  name: string | null;
  image: string | null;
  store: string;
  currency: string | null;
  price: number | null;
  listPrice: number | null;
  availability: Availability | null;
}

type Found = Partial<Omit<ProductDetails, "url">>;
type Json = Record<string, unknown>;

const MAX_NAME = 300;
const MAX_URL = 2000;
const MAX_PRICE = 10_000_000;
const MAX_NODES = 5000;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "\u2013", mdash: "\u2014", rsquo: "\u2019", lsquo: "\u2018", ldquo: "\u201c", rdquo: "\u201d", eacute: "\u00e9", reg: "\u00ae", trade: "\u2122", pound: "\u00a3", euro: "\u20ac", yen: "\u00a5" };

export function decode(text: string): string {
  return text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,8}));/gi, (whole, dec?: string, hex?: string, name?: string) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? whole;
    const code = dec ? Number(dec) : parseInt(hex as string, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}

function cleanText(value: unknown, max = MAX_NAME): string | null {
  if (typeof value !== "string") return null;
  const text = decode(value.slice(0, max * 20).replace(/<[^>]{0,2000}>/g, " "))
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\s]+/g, " ")
    .trim()
    .slice(0, max);
  return text || null;
}

export function parsePrice(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 && value < MAX_PRICE ? Math.round(value * 100) / 100 : null;
  if (typeof value !== "string") return null;
  let digits = /\d[\d.,\s\u00a0\u202f'\u2019]*/.exec(value.slice(0, 200))?.[0].replace(/[\s\u00a0\u202f'\u2019]/g, "").replace(/[.,]+$/, "");
  if (!digits) return null;
  const mark = Math.max(digits.lastIndexOf("."), digits.lastIndexOf(","));
  if (mark >= 0) {
    const sign = digits[mark];
    const both = digits.includes(".") && digits.includes(",");
    const grouped = !both && (digits.split(sign).length > 2 || /^[1-9]\d{0,2}[.,]\d{3}$/.test(digits));
    digits = grouped ? digits.replace(/[.,]/g, "") : `${digits.slice(0, mark).replace(/[.,]/g, "")}.${digits.slice(mark + 1)}`;
  }
  return parsePrice(Number(digits));
}

const currencyCode = (value: unknown) => (typeof value === "string" && /^[A-Z]{3}$/i.test(value.trim()) ? value.trim().toUpperCase() : null);

const COUNTRY: [RegExp, string][] = [
  [/\.ca$/, "CAD"],
  [/\.co\.uk$|\.uk$/, "GBP"],
  [/\.com\.au$/, "AUD"],
  [/\.(co\.)?jp$/, "JPY"],
  [/\.in$/, "INR"],
  [/\.com\.mx$/, "MXN"],
  [/\.com\.br$/, "BRL"],
  [/\.se$/, "SEK"],
  [/\.pl$/, "PLN"],
  [/\.ch$/, "CHF"],
  [/\.(de|fr|it|es|nl|ie|at|be|fi|pt)$/, "EUR"],
];
const countryCurrency = (host: string) => COUNTRY.find(([end]) => end.test(host))?.[1] ?? null;

function imageUrl(value: unknown, base: string): string | null {
  const first = Array.isArray(value) ? value[0] : value;
  const raw = first && typeof first === "object" ? ((first as Json).url ?? (first as Json).contentUrl) : first;
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const url = new URL(decode(raw.trim()), base);
    if (url.protocol === "http:") url.protocol = "https:";
    return url.protocol === "https:" && url.href.length <= MAX_URL ? url.href : null;
  } catch {
    return null;
  }
}

function availabilityOf(value: unknown): Availability | null {
  if (typeof value !== "string") return null;
  const text = value.toLowerCase().replace(/[^a-z]/g, "");
  if (/outofstock|soldout|discontinued|unavailable/.test(text)) return "out";
  if (/preorder|presale|backorder/.test(text)) return "preorder";
  if (/limitedavailability/.test(text)) return "limited";
  return /instock|onlineonly|available/.test(text) ? "in" : null;
}

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);
const isObject = (value: unknown): value is Json => !!value && typeof value === "object" && !Array.isArray(value);
const typeIs = (node: Json, name: string) => list(node["@type"]).some((t) => typeof t === "string" && t.replace(/^https?:\/\/schema\.org\//, "") === name);

function jsonBlocks(html: string): unknown[] {
  const blocks: unknown[] = [];
  const lower = html.replace(/\u0130/g, "I").toLowerCase();
  for (let at = lower.indexOf("<script"); at >= 0; at = lower.indexOf("<script", at)) {
    const head = lower.indexOf(">", at);
    const end = head < 0 ? -1 : lower.indexOf("</script", head);
    if (end < 0) break;
    if (lower.slice(at, head).includes("application/ld+json")) {
      const raw = html.slice(head + 1, end).replace(/^\s*<!--|-->\s*$/g, "").trim();
      try {
        blocks.push(JSON.parse(raw));
      } catch {
        try {
          blocks.push(JSON.parse(raw.replace(/[\r\n\t]+/g, " ")));
        } catch {
          blocks.push(null);
        }
      }
    }
    at = end;
  }
  return blocks;
}

function findProduct(blocks: unknown[]): Json | null {
  const queue = [...blocks];
  for (let i = 0; i < queue.length && i < MAX_NODES; i++) {
    const node = queue[i];
    if (Array.isArray(node)) queue.push(...node.slice(0, MAX_NODES));
    if (!isObject(node)) continue;
    if (typeIs(node, "Product") || typeIs(node, "ProductGroup") || typeIs(node, "IndividualProduct")) return node;
    queue.push(node["@graph"], node.mainEntity);
  }
  return null;
}

function sameVariant(node: Json, page: URL): boolean {
  const urls = [node.url, node["@id"], ...list(node.offers).map((o) => (isObject(o) ? o.url : null))];
  return urls.some((u) => {
    if (typeof u !== "string") return false;
    try {
      const url = new URL(u, page);
      if (url.pathname !== page.pathname) return false;
      const variant = page.searchParams.get("variant");
      return variant ? url.searchParams.get("variant") === variant : url.search === page.search;
    } catch {
      return false;
    }
  });
}

function offerPrice(offer: Json): Found {
  const specs = [...list(offer.priceSpecification)].filter(isObject);
  const isList = (s: Json) => /ListPrice|StrikethroughPrice|SRP|MSRP|RegularPrice/i.test(String(s.priceType ?? ""));
  const plain = specs.find((s) => !isList(s) && !typeIs(s, "UnitPriceSpecification")) ?? specs.find((s) => !isList(s) && !s.referenceQuantity);
  const price = parsePrice(offer.price) ?? parsePrice(offer.lowPrice) ?? parsePrice(plain?.price);
  const before = parsePrice(specs.find(isList)?.price);
  return {
    price,
    listPrice: price !== null && before !== null && before > price ? before : null,
    currency: currencyCode(offer.priceCurrency) ?? currencyCode(plain?.priceCurrency),
    availability: availabilityOf(offer.availability),
  };
}

function fromJsonLd(html: string, page: URL): Found {
  const product = findProduct(jsonBlocks(html));
  if (!product) return {};
  const variants = list(product.hasVariant).filter(isObject);
  const variant = variants.find((v) => sameVariant(v, page)) ?? (list(product.offers).length ? undefined : variants[0]);
  const source = variant ?? product;
  const offers = list(source.offers)
    .filter(isObject)
    .flatMap((o) => (parsePrice(o.price) === null && parsePrice(o.lowPrice) === null && !o.priceSpecification ? [...list(o.offers).filter(isObject), o] : [o]));
  const priced = offers.map((o) => ({ offer: o, ...offerPrice(o) })).filter((o) => o.price != null);
  const pick = (page.search && priced.find((o) => sameVariant(o.offer, page))) || priced.find((o) => o.availability !== "out") || priced[0];
  const brand = isObject(product.brand) ? product.brand.name : null;
  return {
    name: cleanText(source.name) ?? cleanText(product.name) ?? cleanText(brand),
    image: imageUrl(source.image, page.href) ?? imageUrl(product.image, page.href),
    price: pick?.price ?? null,
    listPrice: pick?.listPrice ?? null,
    currency: pick?.currency ?? null,
    availability: pick?.availability ?? (offers[0] ? availabilityOf(offers[0].availability) : null),
  };
}

function attribute(tag: string, name: string): string | null {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(tag);
  return match ? (match[1] ?? match[2] ?? match[3]) : null;
}

function metaTags(html: string): Map<string, string> {
  const tags = new Map<string, string>();
  for (const [tag] of html.matchAll(/<(?:meta|link|span|div)\s[^<>]{1,4000}>/gi)) {
    const meta = /^<meta/i.test(tag);
    const prop = attribute(tag, "itemprop");
    const key = (meta && (attribute(tag, "property") ?? attribute(tag, "name"))) || (prop && `item:${prop}`);
    const value = attribute(tag, "content") ?? (prop ? attribute(tag, "href") : null);
    if (key && value && !tags.has(key.toLowerCase())) tags.set(key.toLowerCase(), value);
  }
  return tags;
}

function fromMeta(html: string, page: URL): Found {
  const tags = metaTags(html);
  const first = (...keys: string[]) => keys.map((k) => tags.get(k)).find((v) => v !== undefined);
  const usual = parsePrice(first("product:price:amount", "og:price:amount", "item:price", "twitter:data1:price"));
  const sale = parsePrice(first("product:sale_price:amount", "og:sale_price:amount"));
  const before = parsePrice(first("product:original_price:amount", "og:price:standard_amount", "product:retail_price:amount")) ?? (sale !== null ? usual : null);
  const price = sale ?? usual;
  const title = /<title[^<>]{0,200}>([^<]{1,2000})/i.exec(html)?.[1];
  return {
    name: cleanText(first("og:title", "twitter:title")) ?? cleanText(title),
    image: imageUrl(first("og:image:secure_url", "og:image", "twitter:image"), page.href),
    store: cleanText(first("og:site_name"), 80) ?? undefined,
    price,
    listPrice: price !== null && before !== null && before > price ? before : null,
    currency: currencyCode(first("product:sale_price:currency", "product:price:currency", "og:price:currency", "item:pricecurrency")),
    availability: availabilityOf(first("product:availability", "og:availability", "item:availability")),
  };
}

const PRICE_BOXES = ["corePriceDisplay_desktop_feature_div", "corePriceDisplay_mobile_feature_div", "corePrice_feature_div", "corePrice_desktop", "apex_desktop", "priceblock_ourprice", "priceblock_dealprice"];

function element(html: string, id: string, length: number): string {
  const at = html.search(new RegExp(`\\sid=["']${id}["']`));
  const start = at < 0 ? -1 : html.indexOf(">", at);
  if (start < 0) return "";
  const open = html.lastIndexOf("<", at);
  const tag = /^<([a-z][a-z\d]*)/i.exec(html.slice(open, open + 40))?.[1] ?? "div";
  const rest = html.slice(start + 1, at + length);
  let depth = 1;
  for (const found of rest.matchAll(new RegExp(`<(script|style)\\b[\\s\\S]*?</\\1>|<!--[\\s\\S]*?-->|<(/?)${tag}\\b`, "gi"))) {
    if (found[2] === undefined) continue;
    depth += found[2] ? -1 : 1;
    if (depth === 0) return rest.slice(0, found.index);
  }
  return rest;
}

const SIGNS: [RegExp, string][] = [
  [/CDN\$|CA?\$/, "CAD"],
  [/US\$/, "USD"],
  [/AU?\$/, "AUD"],
  [/MX\$/, "MXN"],
  [/R\$/, "BRL"],
  [/\u20ac/, "EUR"],
  [/\u00a3/, "GBP"],
  [/\u20b9/, "INR"],
];
const writtenCurrency = (text: string) => /(?:^|[\s\d])([A-Z]{3})(?=[\s\d]|$)/.exec(text)?.[1] ?? SIGNS.find(([sign]) => sign.test(text))?.[1] ?? null;

function amazonPrices(html: string, home: string): Found {
  for (const id of PRICE_BOXES) {
    const box = element(html, id, 12_000);
    if (!box) continue;
    let price: number | null = null;
    let listPrice: number | null = null;
    let shown = "";
    for (const part of box.split(/(?=<span[^<>]{0,300}class=["'][^"']{0,200}\ba-price[\s"'])/i)) {
      const tag = part.slice(0, part.indexOf(">") + 1);
      if (!/\ba-price[\s"']/i.test(tag)) continue;
      const text = cleanText(/class=["']a-offscreen["'][^>]{0,100}>([^<]{1,60})</i.exec(part)?.[1]) ?? "";
      const whole = /a-price-whole["'][^>]{0,100}>\s*([\d.,\s]{1,20})/i.exec(part)?.[1].replace(/[^\d]/g, "");
      const value = parsePrice(text) ?? (whole ? parsePrice(`${whole}.${/a-price-fraction["'][^>]{0,100}>\s*(\d{1,2})/i.exec(part)?.[1] ?? "00"}`) : null);
      if (value === null) continue;
      if (/data-a-strike=["']true["']|a-text-price/i.test(tag)) listPrice ??= /pricePerUnit/i.test(tag) ? null : value;
      else if (price === null) {
        price = value;
        shown = `${text} ${cleanText(/a-price-symbol["'][^<>]{0,100}>([^<]{1,20})/i.exec(part)?.[1]) ?? ""}`;
      }
    }
    if (price === null && id.startsWith("priceblock")) {
      shown = cleanText(box.slice(0, 60)) ?? "";
      price = parsePrice(shown);
    }
    if (price !== null) {
      return { price, listPrice: listPrice !== null && listPrice > price ? listPrice : null, currency: writtenCurrency(shown) ?? home };
    }
  }
  const data = /"priceAmount"\s*:\s*(\d{1,8}(?:\.\d{1,2})?)/.exec(element(html, "twisterPlusWWDesktop", 20_000));
  return data ? { price: parsePrice(Number(data[1])), currency: home } : { price: null };
}

function fromAmazon(html: string, page: URL): Found {
  const home = countryCurrency(page.hostname) ?? "USD";
  const stock = cleanText(element(html, "availability", 1500).replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")) ?? "";
  const picture = /<img[^<>]{0,3000}\sid=["']landingImage["'][^<>]{0,3000}>/i.exec(html)?.[0] ?? "";
  const gone = /currently unavailable|out of stock|indisponible|derzeit nicht verf/i.test(stock);
  return {
    name: cleanText(/\sid=["']productTitle["'][^<>]{0,300}>([^<]{1,2000})/i.exec(html)?.[1]),
    image: imageUrl(attribute(picture, "data-old-hires") || attribute(picture, "src"), page.href),
    store: page.hostname.replace(/^(www|smile|m)\./, "").replace(/^a/, "A"),
    ...amazonPrices(html, home),
    availability: gone ? "out" : /only \d+ left/i.test(stock) ? "limited" : /pre-?order/i.test(stock) ? "preorder" : /in stock|usually ships|available/i.test(stock) ? "in" : null,
  };
}

export function isRobotPage(html: string): boolean {
  return html.length < 200_000 && /validateCaptcha|opfcaptcha|cf-chl-|challenge-platform\/h\/|px-captcha|Pardon Our Interruption|<title>\s*(Robot Check|Access Denied|Just a moment)/i.test(html) && !/application\/ld\+json/i.test(html);
}

export function readProduct(html: string, address: string): ProductDetails {
  const page = new URL(address);
  const amazon = AMAZON.test(page.hostname);
  const sources = amazon ? [fromAmazon(html, page), { ...fromMeta(html, page), price: null }] : [fromJsonLd(html, page), fromMeta(html, page)];
  const pick = <K extends keyof Found>(key: K) => sources.map((s) => s[key]).find((v) => v !== null && v !== undefined) ?? null;
  const money = sources.find((s) => s.price != null);
  const price = money?.price ?? null;
  const listPrice = money?.listPrice ?? sources.find((s) => s.listPrice != null && s.price === price)?.listPrice ?? null;
  return {
    url: tidyLink(page),
    name: pick("name"),
    image: pick("image"),
    store: pick("store") ?? page.hostname.replace(/^www\./, ""),
    currency: money?.currency ?? pick("currency") ?? countryCurrency(page.hostname),
    price,
    listPrice,
    availability: pick("availability"),
  };
}
