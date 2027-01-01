const CARD_WIDTH = 96;
const CARD_HEIGHT = 40;
const CARD_RADIUS = 8;
const LINE_WIDTH = 24;

const drawn = (color: string) => color !== "" && color !== "transparent" && !/(?:, |\/ )0\)$/.test(color);

function looksLikeCard(el: Element, box: DOMRect) {
  if (box.width < CARD_WIDTH || box.height < CARD_HEIGHT) return false;
  const style = getComputedStyle(el);
  if (Number.parseFloat(style.borderTopLeftRadius) < CARD_RADIUS) return false;
  const bordered = Number.parseFloat(style.borderTopWidth) > 0 && drawn(style.borderTopColor);
  return bordered || drawn(style.backgroundColor) || (style.backgroundImage !== "none" && style.backgroundImage !== "");
}

const hasText = (el: Element) => [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());

export function markRestSkeleton(root: Element) {
  for (const el of root.querySelectorAll("[data-rest]")) el.removeAttribute("data-rest");
  const marks: [Element, "card" | "line"][] = [];
  const walk = (parent: Element) => {
    for (const el of parent.children) {
      if (el instanceof SVGElement) continue;
      const box = el.getBoundingClientRect();
      if (box.height > 0 && (box.bottom < 0 || box.top > window.innerHeight)) continue;
      if (hasText(el)) {
        if (box.width >= LINE_WIDTH && box.height > 0) marks.push([el, "line"]);
        continue;
      }
      if (looksLikeCard(el, box)) marks.push([el, "card"]);
      walk(el);
    }
  };
  walk(root);
  for (const [el, kind] of marks) el.setAttribute("data-rest", kind);
}
