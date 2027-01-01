type Box = Pick<Element, "scrollTop" | "scrollHeight" | "clientHeight">;

export function stickBottom(slack = 80) {
  let stuck = true;
  let last = 0;
  return {
    scrolled(el: Box) {
      const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (el.scrollTop < last && gap > 2) stuck = false;
      else if (gap < slack) stuck = true;
      last = el.scrollTop;
    },
    follow(el: Box) {
      if (!stuck) return;
      el.scrollTop = el.scrollHeight;
      last = el.scrollTop;
    },
    reset() {
      stuck = true;
    },
  };
}
