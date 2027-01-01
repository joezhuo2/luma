import { createCustomApp } from "@/lib/portal/portalApps";
import { portal } from "@/lib/portal/portalStore";
import { readLines, storeOf, type Cart } from "./model";
import { wishlist } from "./store";

export const AMAZON_CARTS = ["ca", "com", "co.uk", "de", "fr", "com.au"].map((end) => ({ value: `https://www.amazon.${end}/gp/cart/view.html`, label: `Amazon.${end}` }));

export type CartRead = { state: "done"; cart: Cart } | { state: "signed-out" | "changed" };

const siteOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");

export function portalAppFor(url: string) {
  const site = siteOf(url);
  return portal.getState().apps.find((a) => {
    const other = siteOf(a.url);
    return other === site || site.endsWith(`.${other}`) || other.endsWith(`.${site}`);
  });
}

export const cartStore = (url: string) => AMAZON_CARTS.find((s) => s.value === url)?.label ?? storeOf(url);

export async function readCart(url: string): Promise<CartRead> {
  const app = portalAppFor(url);
  if (!app) return { state: "signed-out" };
  const { invoke } = await import("@tauri-apps/api/core");
  const page = await invoke<{ state: string; posts: unknown[] }>("cart_read", { id: app.id, url });
  if (page.state === "signed-out") return { state: "signed-out" };
  if (page.state !== "done") return { state: "changed" };
  const cart: Cart = { id: siteOf(url), store: cartStore(url), url, at: new Date().toISOString(), lines: readLines(page.posts) };
  wishlist.saveCart(cart);
  return { state: "done", cart };
}

export function openInPortal(url: string): string | null {
  const known = portalAppFor(url);
  if (known) {
    portal.setActive(known.id);
    return null;
  }
  const made = createCustomApp(cartStore(url).slice(0, 40), new URL(url).origin, portal.getState().apps);
  if (made.ok === false) return made.error;
  portal.add(made.app);
  return null;
}
