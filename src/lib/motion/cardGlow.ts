import { perfSettings } from "@/lib/settings/perfSettings";
import { themeSettings } from "@/lib/settings/themeSettings";

export function installCardGlow() {
  let raf = 0;
  let event: PointerEvent | null = null;

  const apply = () => {
    raf = 0;
    const target = event?.target;
    if (!event || !(target instanceof Element) || themeSettings.getState().theme !== "default" || perfSettings.getState().noCardGlow) return;
    const card = target.closest<HTMLElement>('.glass-card, .glass-card-hover, [class*="home-card-"]');
    if (!card) return;
    const rect = card.getBoundingClientRect();
    card.style.setProperty("--glow-x", `${event.clientX - rect.left}px`);
    card.style.setProperty("--glow-y", `${event.clientY - rect.top}px`);
  };

  document.addEventListener(
    "pointermove",
    (e) => {
      event = e;
      if (!raf) raf = requestAnimationFrame(apply);
    },
    { passive: true },
  );
}
