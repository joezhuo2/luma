import { canvasImage, type AiImage } from "./aiImages";
import { cleanCapture, turnRect, type Capture } from "./marks";

export interface Box { x0: number; y0: number; x1: number; y1: number }
export const boxStyle = (b: Box) => ({ left: Math.min(b.x0, b.x1), top: Math.min(b.y0, b.y1), width: Math.abs(b.x1 - b.x0), height: Math.abs(b.y1 - b.y0) });

export function captureBox(el: HTMLElement, box: Box, name: string, turns: number): { image: AiImage; capture?: Capture } | null {
  const frame = el.getBoundingClientRect();
  const { left, top, width, height } = boxStyle(box);
  const x = left - el.scrollLeft + frame.left;
  const y = top - el.scrollTop + frame.top;
  const hits = Array.from(el.querySelectorAll<HTMLCanvasElement>("[data-canvas] canvas")).filter((c) => {
    const r = c.getBoundingClientRect();
    return r.width > 0 && r.right > x && r.left < x + width && r.bottom > y && r.top < y + height;
  });
  if (!hits.length) return null;
  const k = hits[0]!.width / hits[0]!.getBoundingClientRect().width;
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(width * k));
  out.height = Math.max(1, Math.round(height * k));
  const ctx = out.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, out.width, out.height);
  for (const c of hits) {
    const r = c.getBoundingClientRect();
    ctx.drawImage(c, (r.left - x) * k, (r.top - y) * k, r.width * k, r.height * k);
  }
  const first = hits[0]!.getBoundingClientRect();
  const page = hits[0]!.closest<HTMLElement>("[data-page]")?.dataset.page;
  const capture = cleanCapture({ page: Number(page), ...turnRect({ x: (x - first.left) / first.width, y: (y - first.top) / first.height, w: width / first.width, h: height / first.height }, -turns) });
  return { image: canvasImage(out, `${name} page ${page ?? "?"}`), capture };
}
