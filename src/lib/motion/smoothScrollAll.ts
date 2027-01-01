import { smoothScroll } from "@/components/crystal/smoothScroll";
import { perfSettings } from "@/lib/settings/perfSettings";

const SKIP = ".xterm, .portal-host";
const REDUCED = "(prefers-reduced-motion: reduce)";

let installed = false;

export function installSmoothScroll() {
  if (installed || typeof document === "undefined") return;
  installed = true;
  const attached = new Map<Element, () => void>();
  let detachWindow: (() => void) | null = null;

  const detach = (el: Element) => {
    attached.get(el)?.();
    attached.delete(el);
  };

  document.addEventListener(
    "wheel",
    (event) => {
      if (!detachWindow) return;
      for (const el of attached.keys()) if (!el.isConnected) detach(el);
      const from = event.target instanceof Element ? event.target : null;
      if (!from || from.closest(SKIP)) return;
      for (let el: Element | null = from; el; el = el.parentElement) {
        const scrolls = el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY);
        if (!scrolls) {
          detach(el);
          continue;
        }
        if (!attached.has(el) && el instanceof HTMLElement) attached.set(el, smoothScroll({ target: el }));
        return;
      }
    },
    { capture: true, passive: true },
  );

  const sync = () => {
    const on = perfSettings.getState().smoothScroll && !window.matchMedia?.(REDUCED).matches;
    if (on === !!detachWindow) return;
    if (on) {
      detachWindow = smoothScroll();
      return;
    }
    detachWindow?.();
    detachWindow = null;
    for (const el of [...attached.keys()]) detach(el);
  };

  perfSettings.subscribe(sync);
  window.matchMedia?.(REDUCED).addEventListener?.("change", sync);
  sync();
}
