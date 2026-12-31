(() => {
  if (window.top !== window) return;
  const LIMIT = 30000;
  const MAX_LINES = 500;
  const out = (window.__lunaRead = { state: "reading", posts: [], found: 0 });
  const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

  const text = (el) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
  const https = (value) => {
    try {
      const url = new URL(value, location.href);
      if (url.protocol === "http:") url.protocol = "https:";
      return value && url.protocol === "https:" && url.href.length <= 2000 ? url.href : null;
    } catch {
      return null;
    }
  };
  const code = (value) => (typeof value === "string" && /^[A-Z]{3}$/.test(value) ? value : null);
  const amount = (value) => {
    let digits = /\d[\d.,\s'\u2019]*/.exec(String(value ?? ""))?.[0].replace(/[\s'\u2019]/g, "").replace(/[.,]+$/, "");
    if (!digits) return null;
    const mark = Math.max(digits.lastIndexOf("."), digits.lastIndexOf(","));
    if (mark >= 0) {
      const sign = digits[mark];
      const both = digits.includes(".") && digits.includes(",");
      const grouped = !both && (digits.split(sign).length > 2 || /^[1-9]\d{0,2}[.,]\d{3}$/.test(digits));
      digits = grouped ? digits.replace(/[.,]/g, "") : `${digits.slice(0, mark).replace(/[.,]/g, "")}.${digits.slice(mark + 1)}`;
    }
    const n = Number(digits);
    return n > 0 && Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
  };
  const count = (value) => {
    const n = parseInt(value, 10);
    return n > 0 && n < 1000 ? n : 1;
  };
  const COUNTRY = [
    [/\.ca$/, "CAD"],
    [/\.uk$/, "GBP"],
    [/\.com\.au$/, "AUD"],
    [/\.jp$/, "JPY"],
    [/\.in$/, "INR"],
    [/\.com\.mx$/, "MXN"],
    [/\.com\.br$/, "BRL"],
    [/\.se$/, "SEK"],
    [/\.pl$/, "PLN"],
    [/\.ch$/, "CHF"],
    [/\.(de|fr|it|es|nl|ie|at|be|fi|pt)$/, "EUR"],
  ];
  const homeCurrency = () => COUNTRY.find(([end]) => end.test(location.hostname))?.[1] ?? null;
  const written = (value) => code(/(?<![A-Za-z])(CAD|USD|EUR|GBP|JPY|AUD|CHF|SEK|INR|MXN|BRL|PLN)(?![A-Za-z])/.exec(value)?.[1]) ?? (/CDN\$|CA\$/.test(value) ? "CAD" : /US\$/.test(value) ? "USD" : /\u20ac/.test(value) ? "EUR" : /\u00a3/.test(value) ? "GBP" : null);

  const isAmazon = /(^|\.)amazon\.[a-z.]+$/.test(location.hostname);
  const amazonOut = () => !!document.querySelector("#sc-empty-cart-login, [data-nav-ref='nav_ya_signin'], [data-nav-ref='nav_signin']");
  const amazon = () =>
    [...document.querySelectorAll("[data-name='Active Items'] [data-asin][data-quantity], #sc-active-cart [data-asin][data-quantity]")]
      .filter((row) => row.getAttribute("data-asin") && row.getAttribute("data-quantity") !== "0" && row.getAttribute("data-removed") !== "true")
      .map((row) => {
        const shown = text(row.querySelector(".sc-product-price, .sc-item-price-block .a-offscreen, .sc-price"));
        const title = row.querySelector(".sc-product-title .a-truncate-full") ?? row.querySelector(".sc-product-title, .sc-item-product-title-cont");
        return {
          name: text(title),
          url: https(`/dp/${encodeURIComponent(row.getAttribute("data-asin"))}`),
          image: https(row.querySelector("img.sc-product-image, .sc-image-wrapper img, img")?.getAttribute("src")),
          price: amount(row.getAttribute("data-price")) ?? amount(shown),
          currency: written(shown) ?? homeCurrency() ?? "USD",
          quantity: count(row.getAttribute("data-quantity")),
        };
      });

  const get = async (path) => {
    const res = await fetch(path, { method: "GET", credentials: "same-origin", headers: { Accept: "application/json" } });
    return res.ok && /json/.test(res.headers.get("content-type") ?? "") ? res.json() : null;
  };
  const shopify = async () => {
    if (!window.Shopify && !document.querySelector("script[src*='cdn.shopify.com'], link[href*='cdn.shopify.com'], script[src*='/cdn/shop']")) return null;
    const cart = await get("/cart.js");
    if (!Array.isArray(cart?.items)) return null;
    return cart.items.map((i) => ({
      name: String(i.title ?? i.product_title ?? ""),
      url: https(i.url),
      image: https(i.image),
      price: i.final_price > 0 ? i.final_price / 100 : null,
      currency: code(cart.currency),
      quantity: count(i.quantity),
    }));
  };
  const woo = async () => {
    if (!document.querySelector(".woocommerce, .woocommerce-cart, .wc-block-cart, link[href*='woocommerce']")) return null;
    const cart = await get("/wp-json/wc/store/v1/cart");
    if (!Array.isArray(cart?.items)) return null;
    const plain = document.createElement("textarea");
    return cart.items.map((i) => {
      plain.innerHTML = String(i.name ?? "");
      return {
        name: plain.value,
        url: https(i.permalink),
        image: https(i.images?.[0]?.src),
        price: Number(i.prices?.price) > 0 ? Number(i.prices.price) / 10 ** (i.prices.currency_minor_unit ?? 2) : null,
        currency: code(i.prices?.currency_code),
        quantity: count(i.quantity),
      };
    });
  };

  const ROWS = "[data-testid*='cart-item' i], [data-test*='cart-item' i], [data-automation*='cart-item' i], [class*='cart-item' i], [class*='cartitem' i], [class*='cart__item' i], [class*='line-item' i], tr.cart_item";
  const general = () => {
    const whole = (row) => !!row.querySelector("a[href]") && /\d[.,]\d{2}\b/.test(text(row));
    const rows = [...document.querySelectorAll(ROWS)].filter(whole);
    const outer = rows.filter((row) => !rows.some((other) => other !== row && other.contains(row) && rows.filter((r) => other.contains(r) && r !== other).length === 1));
    const single = outer.filter((row) => !outer.some((other) => other !== row && row.contains(other)));
    return single.map((row) => {
      const links = [...row.querySelectorAll("a[href]")];
      const link = links.find((a) => text(a).length > 3) ?? links[0];
      const picture = row.querySelector("img");
      const priced = [...row.querySelectorAll("*")].filter((el) => !el.children.length && !el.closest("s, del, strike") && /\d[.,]\d{2}\b/.test(text(el)));
      const shown = text(priced[0]);
      const input = row.querySelector("input[type='number'], input[name*='quantity' i], select[name*='quantity' i]");
      return {
        name: text(link) || picture?.getAttribute("alt") || "",
        url: https(link.getAttribute("href")),
        image: https(picture?.getAttribute("src")),
        price: amount(shown),
        currency: written(shown) ?? homeCurrency(),
        quantity: count(input?.value),
      };
    });
  };

  const empty = () => /(cart|basket|bag) is (currently )?empty|(cart|basket|bag) has no items|panier est vide/i.test(text(document.body).slice(0, 20000));
  const signIn = () => /\/(ap\/)?(sign-?in|log-?in|identity)(\/|$|\?)/i.test(location.pathname);

  const once = async () => {
    if (isAmazon) return amazon();
    return (await shopify().catch(() => null)) ?? (await woo().catch(() => null)) ?? general();
  };
  const finish = (state, lines = []) => {
    out.posts = lines.filter((l) => l.name.trim()).slice(0, MAX_LINES).map((l) => ({ ...l, name: l.name.trim().slice(0, 300) }));
    out.found = out.posts.length;
    out.state = state;
  };
  const run = async () => {
    const end = Date.now() + LIMIT;
    let last = -1;
    while (Date.now() < end) {
      if (signIn()) return finish("signed-out");
      const lines = await once();
      if (lines.length && lines.length === last) return finish("done", lines);
      last = lines.length;
      if (!lines.length && document.readyState === "complete" && empty()) return finish(isAmazon && amazonOut() ? "signed-out" : "done");
      await sleep(1000);
    }
    finish(isAmazon && amazonOut() ? "signed-out" : "changed");
  };
  const start = () => run().catch(() => finish("changed"));
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
