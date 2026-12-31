import { useEffect, useState } from "react";
import { GlassTip } from "@/components/ui/glass-tooltip";

const DELAY_MS = 250;
const WARM_MS = 500;

interface Tip {
  text: string;
  box: DOMRect;
}

const hidden = (el: Element) => document.documentElement.classList.contains("privacy-mode") && !!el.closest("[data-private]");

export function NativeTips() {
  const [tip, setTip] = useState<Tip | null>(null);

  useEffect(() => {
    let held: { el: Element; title: string } | null = null;
    let timer = 0;
    let open = false;
    let closedAt = -WARM_MS;

    const close = () => {
      window.clearTimeout(timer);
      if (open) closedAt = performance.now();
      open = false;
      setTip(null);
    };
    const release = () => {
      close();
      if (held && !held.el.hasAttribute("title")) held.el.setAttribute("title", held.title);
      held = null;
    };
    const over = (e: PointerEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (held && target && held.el.contains(target) && !target.closest("[title]")) return;
      release();
      const el = target?.closest("[title]:not(iframe)");
      const title = el?.getAttribute("title");
      if (!el || !title?.trim() || e.pointerType === "touch") return;
      held = { el, title };
      el.removeAttribute("title");
      if (hidden(el)) return;
      const show = () => {
        if (!el.isConnected) return;
        open = true;
        setTip({ text: title, box: el.getBoundingClientRect() });
      };
      timer = window.setTimeout(show, performance.now() - closedAt < WARM_MS ? 0 : DELAY_MS);
    };
    const out = (e: PointerEvent) => {
      if (!e.relatedTarget) release();
    };

    document.addEventListener("pointerover", over, true);
    document.addEventListener("pointerout", out, true);
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", close, true);
    document.addEventListener("tooltip.open", close);
    document.addEventListener("scroll", close, true);
    window.addEventListener("blur", release);
    return () => {
      release();
      document.removeEventListener("pointerover", over, true);
      document.removeEventListener("pointerout", out, true);
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", close, true);
      document.removeEventListener("tooltip.open", close);
      document.removeEventListener("scroll", close, true);
      window.removeEventListener("blur", release);
    };
  }, []);

  if (!tip) return null;
  const { left, top, width, height } = tip.box;
  return (
    <GlassTip key={`${left} ${top} ${tip.text}`} open label={tip.text}>
      <span aria-hidden="true" className="pointer-events-none fixed" style={{ left, top, width, height }} />
    </GlassTip>
  );
}
