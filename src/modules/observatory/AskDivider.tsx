import { useState } from "react";

export interface AskLayout { left: number; right: number; side: number }

const KEY = "luna-observatory-ai-layout";
const DEFAULTS: AskLayout = { left: 200, right: 300, side: 50 };
const LIMITS: Record<keyof AskLayout, [min: number, max: number]> = { left: [140, 420], right: [220, 620], side: [20, 80] };

const clamp = (key: keyof AskLayout, v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.min(LIMITS[key][1], Math.max(LIMITS[key][0], Math.round(v))) : DEFAULTS[key]);

function read(): AskLayout {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<AskLayout> | null;
    return { left: clamp("left", v?.left), right: clamp("right", v?.right), side: clamp("side", v?.side) };
  } catch {
    return DEFAULTS;
  }
}

export function useAskLayout() {
  const [layout, setLayout] = useState(read);
  const resize = (key: keyof AskLayout, value: number) =>
    setLayout((old) => {
      const next = { ...old, [key]: clamp(key, value) };
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        // Storage blocked: the size still applies until the view closes.
      }
      return next;
    });
  return { layout, resize };
}

interface Props {
  name: keyof AskLayout;
  label: string;
  value: number;
  perPixel: (el: HTMLElement) => number;
  onResize: (key: keyof AskLayout, value: number) => void;
}

const STEP_PX = 16;

export function AskDivider({ name, label, value, perPixel, onResize }: Props) {
  const flat = name === "side";
  const [min, max] = LIMITS[name];
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={flat ? "horizontal" : "vertical"}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      title="Drag to resize, double-click to reset"
      className={`hidden shrink-0 touch-none rounded-full transition-colors hover:bg-primary/40 focus-visible:bg-primary/60 focus-visible:outline-none lg:block ${flat ? "my-1 h-1 cursor-row-resize" : "mx-1 w-1 cursor-col-resize"}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const el = e.currentTarget;
        const start = flat ? e.clientY : e.clientX;
        const unit = perPixel(el);
        const move = (m: PointerEvent) => onResize(name, value + ((flat ? m.clientY : m.clientX) - start) * unit);
        const stop = () => {
          el.removeEventListener("pointermove", move);
          el.removeEventListener("pointerup", stop);
          el.removeEventListener("pointercancel", stop);
        };
        el.setPointerCapture(e.pointerId);
        el.addEventListener("pointermove", move);
        el.addEventListener("pointerup", stop);
        el.addEventListener("pointercancel", stop);
      }}
      onKeyDown={(e) => {
        const dir = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
        if (!dir || flat !== (e.key === "ArrowUp" || e.key === "ArrowDown")) return;
        e.preventDefault();
        e.stopPropagation();
        onResize(name, value + dir * STEP_PX * perPixel(e.currentTarget));
      }}
      onDoubleClick={() => onResize(name, DEFAULTS[name])}
    />
  );
}
