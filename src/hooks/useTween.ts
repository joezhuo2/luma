import { useEffect, useRef, useState } from "react";

const TWEEN_MS = 450;

const ease = (p: number) => 1 - (1 - p) ** 3;

export function blend(from: number[][], to: number[][], part: number, start?: number): number[][] {
  return to.map((list, n) => {
    const old = from[n]?.length ? from[n] : start === undefined ? list : [start];
    return list.map((v, i) => {
      const at = list.length > 1 ? (i / (list.length - 1)) * (old.length - 1) : 0;
      const low = Math.floor(at);
      const was = old[low] + ((old[low + 1] ?? old[low]) - old[low]) * (at - low);
      return was + (v - was) * part;
    });
  });
}

const fits = (a: number[][], b: number[][]) => a.length === b.length && a.every((list, n) => list.length === b[n].length);
const same = (a: number[][], b: number[][]) => fits(a, b) && a.every((list, n) => list.every((v, i) => v === b[n][i]));

export function useTween(to: number[][], on: boolean, start?: number): number[][] {
  const [shown, setShown] = useState(to);
  const at = useRef(to);

  useEffect(() => {
    const from = at.current;
    const show = (next: number[][]) => {
      at.current = next;
      setShown(next);
    };
    if (from === to) return;
    if (!on || same(from, to)) return show(to);
    const since = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const p = Math.min(1, Math.max(0, now - since) / TWEEN_MS);
      show(p < 1 ? blend(from, to, ease(p), start) : to);
      if (p < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [to, on, start]);

  if (!on) return to;
  return fits(shown, to) ? shown : blend(shown, to, 0, start);
}
