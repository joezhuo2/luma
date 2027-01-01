import { GAP_PX, ROW_PX } from "@/lib/cards/cardLayout";

export const LINE_PX = 24;
export const NUMBER_PX = 36;
export const BARS_PX = 120;

const FRAME_PX = 90;
const LIST_GAP_PX = 8;
const EXTRA_GAP_PX = 16;

export const bodyPx = (h: number) => h * (ROW_PX + GAP_PX) - GAP_PX - FRAME_PX;

export const isBeside = (w: number, h: number) => w > 1 && h === 1;

export const listRoom = (w: number, h: number, topPx: number, extraPx: number) =>
  isBeside(w, h) ? bodyPx(h) : bodyPx(h) - topPx - LIST_GAP_PX - (w === 1 && extraPx ? extraPx + EXTRA_GAP_PX : 0);

export function fitRows(total: number, room: number, { max = Infinity, rowPx = LINE_PX, more = true } = {}): { shown: number; more: number; inline?: boolean } {
  const fit = Math.max(0, Math.floor(room / rowPx));
  if (!more || total <= Math.min(fit, max)) return { shown: Math.min(total, fit, max), more: 0 };
  const shown = Math.min(Math.floor((room - LINE_PX) / rowPx), max);
  if (shown > 0) return { shown, more: total - shown };
  return fit ? { shown: 1, more: total - 1, inline: true } : { shown: 0, more: 0 };
}
