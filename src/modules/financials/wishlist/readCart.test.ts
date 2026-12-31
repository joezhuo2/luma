import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

type Read = { state: string; posts: Record<string, unknown>[] };
const source = readFileSync("src-tauri/src/portal/read_cart.js", "utf8");
const page = window as unknown as { __lunaRead?: Read };

const read = async (address: string, html: string, answers: Record<string, unknown> = {}) => {
  document.body.innerHTML = html;
  const fetched = vi.fn(async (path: string, _init: RequestInit) => ({ ok: path in answers, headers: new Headers({ "content-type": "application/json" }), json: async () => answers[path] }));
  new Function("location", "fetch", source)(new URL(address), fetched);
  for (let i = 0; i < 200 && page.__lunaRead!.state === "reading"; i++) await vi.advanceTimersByTimeAsync(250);
  return { ...page.__lunaRead!, fetched };
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  delete page.__lunaRead;
  document.body.innerHTML = "";
});

const row = (asin: string, more = "") =>
  `<div data-asin="${asin}" data-quantity="2" data-price="19.99" ${more}><img class="sc-product-image" src="https://m.example/${asin}.jpg"><span class="sc-product-title"><span class="a-truncate-full">Item ${asin}</span><span class="a-truncate-cut">Item…</span></span></div>`;

it("reads the active items of an Amazon cart, not the ones saved for later", async () => {
  const cart = await read("https://www.amazon.ca/gp/cart/view.html", `<div data-name="Active Items">${row("B1")}${row("B2", 'data-removed="true"')}</div><div data-name="Saved Items">${row("B3")}</div>`);
  expect(cart).toMatchObject({ state: "done", posts: [{ name: "Item B1", url: "https://www.amazon.ca/dp/B1", image: "https://m.example/B1.jpg", price: 19.99, currency: "CAD", quantity: 2 }] });
  expect(cart.posts).toHaveLength(1);
});

it("reads a currency code written against the number", async () => {
  const cart = await read("https://www.amazon.com/gp/cart/view.html", `<div data-name="Active Items">${row("B1", 'x=""').replace("</div>", '<span class="sc-product-price">CAD19.99</span></div>')}</div>`);
  expect(cart.posts).toMatchObject([{ price: 19.99, currency: "CAD" }]);
});

it("tells an empty Amazon cart from a signed-out one", async () => {
  const empty = "<h2>Your Amazon Cart is empty</h2>";
  expect((await read("https://www.amazon.ca/gp/cart/view.html", empty)).state).toBe("done");
  expect((await read("https://www.amazon.ca/gp/cart/view.html", `${empty}<a id="sc-empty-cart-login">Sign in</a>`)).state).toBe("signed-out");
  expect((await read("https://www.amazon.ca/ap/signin", "")).state).toBe("signed-out");
});

it("reads a Shopify cart with one GET and nothing else", async () => {
  const cart = await read("https://shop.example/cart", '<script src="https://cdn.shopify.com/x.js"></script>', {
    "/cart.js": { currency: "USD", items: [{ title: "Lamp", url: "/products/lamp?variant=1", image: "http://cdn.shopify.com/l.jpg", final_price: 4050, quantity: 1 }] },
  });
  expect(cart).toMatchObject({ state: "done", posts: [{ name: "Lamp", url: "https://shop.example/products/lamp?variant=1", image: "https://cdn.shopify.com/l.jpg", price: 40.5, currency: "USD", quantity: 1 }] });
  expect(cart.fetched.mock.calls.every(([path, init]) => path === "/cart.js" && init.method === "GET")).toBe(true);
});

it("reads a plain cart page, with the price that is not crossed out", async () => {
  const line = (name: string) => `<li class="cart-item"><div class="cart-item__info"><a href="/p/${name}"><img src="/i.jpg"></a><a href="/p/${name}">${name}</a><s>£30.00</s><b>£1,025.50</b><input type="number" value="3"></div></li>`;
  const cart = await read("https://plain.example/basket", `<ul>${line("Teapot")}${line("Kettle")}</ul>`);
  expect(cart.posts).toEqual([
    { name: "Teapot", url: "https://plain.example/p/Teapot", image: "https://plain.example/i.jpg", price: 1025.5, currency: "GBP", quantity: 3 },
    expect.objectContaining({ name: "Kettle" }),
  ]);
});

it("says so when it finds no cart", async () => {
  expect((await read("https://plain.example/basket", "<p>Hello</p>")).state).toBe("changed");
});

it("never clicks, submits or sends anything", () => {
  expect(source).not.toMatch(/\.click\(|\.submit\(|dispatchEvent|XMLHttpRequest|sendBeacon|"(POST|PUT|DELETE|PATCH)"/);
});
