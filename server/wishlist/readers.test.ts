import { describe, expect, it } from "vitest";
import { isRobotPage, parsePrice, readProduct } from "./readers";

const page = (head: string, body = "") => `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;
const ld = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
const link = "https://shop.example/products/lamp?utm_source=x&variant=2#top";

describe("parsePrice", () => {
  it.each([
    ["$1,299.99", 1299.99],
    ["1.299,99 €", 1299.99],
    ["1 299,50", 1299.5],
    ["1,299", 1299],
    ["1.299 €", 1299],
    ["0.299", 0.3],
    ["1299.000000", 1299],
    ["12,5", 12.5],
    ["CHF 1'250.00", 1250],
    ["1.234.567", 1234567],
    [24.5, 24.5],
    ["0", null],
    ["free", null],
    [-3, null],
    [Number.NaN, null],
  ])("%s is %s", (text, value) => expect(parsePrice(text)).toBe(value));
});

describe("schema.org pages", () => {
  it("reads name, picture, price, list price and stock, past a broken block", () => {
    const html = page(
      `<script type="application/ld+json">{ broken</script><meta property="og:site_name" content="Lamp &amp; Co">${ld({
        "@graph": [
          { "@type": "BreadcrumbList" },
          {
            "@type": "Product",
            name: "Desk &amp; lamp",
            image: ["/lamp.jpg"],
            offers: {
              "@type": "Offer",
              price: "40.00",
              priceCurrency: "cad",
              availability: "https://schema.org/InStock",
              priceSpecification: [{ "@type": "UnitPriceSpecification", priceType: "https://schema.org/ListPrice", price: 50 }],
            },
          },
        ],
      })}`,
    );
    expect(readProduct(html, link)).toEqual({
      url: "https://shop.example/products/lamp?variant=2",
      name: "Desk & lamp",
      image: "https://shop.example/lamp.jpg",
      store: "Lamp & Co",
      currency: "CAD",
      price: 40,
      listPrice: 50,
      availability: "in",
    });
  });

  it("takes the variant the link names", () => {
    const variant = (id: number, price: number) => ({ "@type": "Product", name: `Lamp ${id}`, offers: { "@type": "Offer", url: `https://shop.example/products/lamp?variant=${id}`, price, priceCurrency: "USD" } });
    const html = page(ld({ "@type": "ProductGroup", name: "Lamp", hasVariant: [variant(1, 10), variant(2, 20)] }));
    expect(readProduct(html, link)).toMatchObject({ name: "Lamp 2", price: 20, currency: "USD" });
  });

  it("prefers an offer in stock and reads an aggregate offer", () => {
    const offers = [
      { price: 5, priceCurrency: "EUR", availability: "OutOfStock" },
      { price: 7, priceCurrency: "EUR", availability: "InStock" },
    ];
    expect(readProduct(page(ld({ "@type": "Product", name: "A", offers })), "https://shop.example/a")).toMatchObject({ price: 7, availability: "in" });
    expect(readProduct(page(ld({ "@type": ["Product"], name: "A", offers: { "@type": "AggregateOffer", lowPrice: "3.5", priceCurrency: "EUR", offers } })), "https://shop.example/a")).toMatchObject({ price: 3.5, currency: "EUR" });
  });
});

it("keeps the price behind a letter that grows in lower case", () => {
  const html = page(`<title>${"\u0130".repeat(50)}</title>${ld({ "@type": "Product", name: "Lamp", offers: { price: 40, priceCurrency: "TRY" } })}`);
  expect(readProduct(html, link)).toMatchObject({ price: 40, currency: "TRY" });
});

it.each(["<div ", '<div content="', "<title", "<script", "<img ", ' id="landingImage"', ' id="productTitle">', ' id="availability"><div '])("reads 2 MB of %s without blocking", (piece) => {
  const html = piece.repeat(Math.ceil(2_000_000 / piece.length));
  const start = performance.now();
  readProduct(html, link);
  readProduct(html, "https://www.amazon.com/dp/B0ABCDEF12");
  expect(performance.now() - start).toBeLessThan(3000);
});

describe("meta tags", () => {
  it("reads Open Graph with a sale price", () => {
    const html = page(
      `<meta property="og:title" content="Kettle"><meta content="https://cdn.example/k.jpg" property="og:image"><meta property="product:price:amount" content="80.00"><meta property="product:sale_price:amount" content="60.00"><meta property="product:price:currency" content="GBP"><meta property="product:availability" content="out of stock">`,
    );
    expect(readProduct(html, "https://kettles.example/k")).toMatchObject({ name: "Kettle", image: "https://cdn.example/k.jpg", price: 60, listPrice: 80, currency: "GBP", availability: "out", store: "kettles.example" });
  });

  it("takes the currency of the store's country when the page names none, and none otherwise", () => {
    const html = page(`<title>Mug</title><meta itemprop="price" content="12.00">`);
    expect(readProduct(html, "https://mugs.ca/1")).toMatchObject({ name: "Mug", price: 12, currency: "CAD" });
    expect(readProduct(html, "https://mugs.example/1").currency).toBeNull();
  });

  it("reports no price instead of guessing one from the text", () => {
    expect(readProduct(page("<title>Mug</title>", "<p>Only $12.00 today</p>"), "https://mugs.ca/1").price).toBeNull();
  });

  it("drops scripts and odd addresses from what the page says", () => {
    const html = page(`<meta property="og:title" content="&lt;b&gt;Mug&lt;/b&gt;&#0;&#8238;x"><meta property="og:image" content="javascript:alert(1)">`);
    expect(readProduct(html, "https://mugs.ca/1")).toMatchObject({ name: "<b>Mug</b> x", image: null });
  });
});

describe("Amazon", () => {
  const box = (now: string, extra = "") => `<div id="corePriceDisplay_desktop_feature_div" class="x">${now}${extra}</div>`;
  const span = (text: string, attrs = 'class="a-price aok-align-center"') => `<span ${attrs}><span class="a-offscreen">${text}</span></span>`;
  const amazon = (body: string) => page(`<meta property="og:image" content="https://m.media-amazon.com/og.jpg"><title>Amazon.ca: Headphones</title>`, `<span id="productTitle" class="a-size-large">  Headphones, black </span><img src="s.jpg" id="landingImage" data-old-hires="https://m.media-amazon.com/big.jpg">${body}`);
  const url = "https://www.amazon.ca/Some-Name/dp/B0ABCDEF12/ref=sr_1_1?tag=abc&th=1";

  it("reads the buy box, the crossed-out price and the stock line, and shortens the link", () => {
    const html = amazon(`${span("$5.00")}${box(span("$199.99"), span("$249.99", 'class="a-price a-text-price" data-a-strike="true"'))}<div id="availability"><script>var a;</script><span> In Stock </span></div>`);
    expect(readProduct(html, url)).toEqual({
      url: "https://www.amazon.ca/dp/B0ABCDEF12",
      name: "Headphones, black",
      image: "https://m.media-amazon.com/big.jpg",
      store: "Amazon.ca",
      currency: "CAD",
      price: 199.99,
      listPrice: 249.99,
      availability: "in",
    });
  });

  it("joins a price split into whole and fraction", () => {
    const html = amazon(box(`<span class="a-price"><span class="a-offscreen"> </span><span aria-hidden="true"><span class="a-price-whole">1,049<span class="a-price-decimal">.</span></span><span class="a-price-fraction">95</span></span></span>`));
    expect(readProduct(html, url).price).toBe(1049.95);
  });

  it("gives no price for a page without a buy box, even with other prices on it", () => {
    const html = amazon(`${span("$5.00")}<div id="availability">Currently unavailable.</div>`);
    expect(readProduct(html, url)).toMatchObject({ name: "Headphones, black", price: null, availability: "out" });
  });

  it.each([
    ["CAD21.47", "", "CAD"],
    ["CAD 21.47", "", "CAD"],
    ["21,47 EUR", "", "EUR"],
    ["$21.47", "$", "USD"],
    [" ", "CAD", "CAD"],
    [" ", "CDN$", "CAD"],
    [" ", "$", "USD"],
  ])("reads the currency of '%s' with the sign '%s' on Amazon.com as %s", (text, sign, currency) => {
    const html = amazon(box(`<span class="a-price"><span class="a-offscreen">${text}</span><span aria-hidden="true"><span class="a-price-symbol">${sign}</span><span class="a-price-whole">21<span class="a-price-decimal">.</span></span><span class="a-price-fraction">47</span></span></span>`));
    expect(readProduct(html, "https://www.amazon.com/dp/B0ABCDEF12")).toMatchObject({ price: 21.47, currency });
  });

  it("stops at the end of an empty price box, past nested boxes and scripts", () => {
    const html = amazon(`${box("<div><div></div></div><script>var a = '</div><div><div>';</script>")}<div id="availability">Currently unavailable.</div><div>${span("$5.00")}</div>`);
    expect(readProduct(html, url)).toMatchObject({ price: null, availability: "out" });
    expect(readProduct(amazon(box(`<div><div></div></div><div>${span("$7.00")}</div>`)), url).price).toBe(7);
  });

  it("knows the robot check", () => {
    expect(isRobotPage(page("<title>Robot Check</title>", '<form action="/errors/validateCaptcha">'))).toBe(true);
    expect(isRobotPage(amazon(box(span("$1.00"))))).toBe(false);
  });
});
