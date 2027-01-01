import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

const clampZoom = (z: number) => Math.min(3, Math.max(0.5, z));

/** Eases the zoom of the PDF pane and keeps the point under the pointer in place. `sharp` is the scale to draw pages at. */
export function useSmoothZoom(pane: RefObject<HTMLDivElement>, initial: number) {
  const [zoom, setZoom] = useState(initial);
  const [sharp, setSharp] = useState(1.5);
  const zoomNow = useRef(zoom);
  const zoomTarget = useRef(zoom);
  const zoomFrame = useRef(0);
  const zoomAt = useRef<{ x: number; y: number } | undefined>(undefined);
  const anchor = useRef<{ page: Element; fx: number; fy: number; x: number; y: number } | null>(null);
  const zoomStep = () => {
    const el = pane.current;
    const gap = zoomTarget.current - zoomNow.current;
    const next = Math.abs(gap) < 0.004 ? zoomTarget.current : zoomNow.current + gap * 0.35;
    if (el) {
      const frame = el.getBoundingClientRect();
      const x = zoomAt.current?.x ?? frame.left + frame.width / 2;
      const y = zoomAt.current?.y ?? frame.top + frame.height / 2;
      const pages = Array.from(el.querySelectorAll("[data-page]"));
      const page = pages.find((p) => p.getBoundingClientRect().bottom > y) ?? pages[pages.length - 1];
      const r = page?.getBoundingClientRect();
      anchor.current = page && r && r.width > 0 && r.height > 0 ? { page, fx: (x - r.left) / r.width, fy: (y - r.top) / r.height, x, y } : null;
    }
    zoomNow.current = next;
    setZoom(next);
    zoomFrame.current = next === zoomTarget.current ? 0 : requestAnimationFrame(zoomStep);
  };
  const zoomBy = (factor: number, at?: { x: number; y: number }) => {
    const to = clampZoom(zoomTarget.current * factor);
    zoomTarget.current = Math.abs(to - 1) < 1e-6 ? 1 : to;
    zoomAt.current = at;
    zoomFrame.current ||= requestAnimationFrame(zoomStep);
  };
  useEffect(() => {
    const el = pane.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      zoomBy(Math.exp(-Math.max(-10, Math.min(10, e.deltaY)) * 0.01), { x: e.clientX, y: e.clientY });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", onWheel);
      cancelAnimationFrame(zoomFrame.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useLayoutEffect(() => {
    const a = anchor.current;
    const el = pane.current;
    anchor.current = null;
    if (!a || !el) return;
    const r = a.page.getBoundingClientRect();
    el.scrollTop += r.top + a.fy * r.height - a.y;
    el.scrollLeft += r.left + a.fx * r.width - a.x;
  }, [zoom]);
  useEffect(() => {
    const t = window.setTimeout(() => setSharp(zoom > 1.5 ? 3 : 1.5), 250);
    return () => window.clearTimeout(t);
  }, [zoom]);

  return { zoom, sharp, zoomBy, zoomTarget };
}
