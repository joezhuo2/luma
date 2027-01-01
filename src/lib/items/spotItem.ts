import { itemKey, type ItemRef } from "@/lib/items/items";

const TRIES = 30;
const STEP_MS = 50;
const SPOT_MS = 2500;

export function spotItem(item: Pick<ItemRef, "kind" | "id">, missing?: () => void): () => void {
  let timer = 0;
  const key = itemKey(item);
  const look = (tries: number) => {
    const row = [...document.querySelectorAll<HTMLElement>("[data-item]")].find((el) => el.dataset.item === key);
    if (!row) {
      if (tries > 0) timer = window.setTimeout(() => look(tries - 1), STEP_MS);
      else missing?.();
      return;
    }
    row.scrollIntoView?.({ block: "center", behavior: "smooth" });
    const ring = "inset 0 0 0 2px hsl(var(--primary) / 0.6)";
    row.animate?.([{ boxShadow: ring, borderRadius: "0.5rem" }, { boxShadow: ring, borderRadius: "0.5rem", offset: 0.8 }, { boxShadow: "inset 0 0 0 2px transparent", borderRadius: "0.5rem" }], { duration: SPOT_MS });
  };
  look(TRIES);
  return () => window.clearTimeout(timer);
}
