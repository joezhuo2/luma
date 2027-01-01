import { useState, type KeyboardEvent, type PointerEvent } from "react";
import { usePalette } from "@/lib/settings/look";
import { HEX_COLOR, hsvToHex, toHsv, type Hsv } from "@/lib/settings/hsv";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

const FALLBACK: Hsv = { h: 239, s: 0.6, v: 0.95 };
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const SLIDER_CLASS = "relative touch-none outline-none focus-visible:ring-2 focus-visible:ring-primary/60";
const HANDLE_CLASS = "pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.4)]";

function dragTo(e: PointerEvent<HTMLDivElement>, set: (x: number, y: number) => void) {
  if (e.type !== "pointerdown" && !e.currentTarget.hasPointerCapture?.(e.pointerId)) return;
  if (e.type === "pointerdown") e.currentTarget.setPointerCapture?.(e.pointerId);
  const r = e.currentTarget.getBoundingClientRect();
  set(r.width ? clamp((e.clientX - r.left) / r.width, 0, 1) : 0, r.height ? clamp((e.clientY - r.top) / r.height, 0, 1) : 0);
}

function arrowDelta(e: KeyboardEvent): [number, number] | null {
  const step = e.shiftKey ? 10 : 1;
  const map: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
  return map[e.key] ?? null;
}

function ColorPanel({ value, onChange, label, swatches }: { value: string; onChange: (color: string) => void; label: string; swatches?: readonly string[] }) {
  const [hsv, setHsv] = useState(() => toHsv(value) ?? FALLBACK);
  const [seen, setSeen] = useState(value);
  const [draft, setDraft] = useState<string | null>(null);
  const hex = hsvToHex(hsv);
  if (value !== seen) {
    setSeen(value);
    const next = toHsv(value);
    if (next && value.toLowerCase() !== hex) setHsv(next);
  }

  const pick = (next: Hsv) => {
    setHsv(next);
    onChange(hsvToHex(next));
  };
  const svDrag = (e: PointerEvent<HTMLDivElement>) => dragTo(e, (x, y) => pick({ ...hsv, s: x, v: 1 - y }));
  const hueDrag = (e: PointerEvent<HTMLDivElement>) => dragTo(e, (x) => pick({ ...hsv, h: Math.round(x * 360) }));

  const svKey = (e: KeyboardEvent) => {
    const d = arrowDelta(e);
    if (!d) return;
    e.preventDefault();
    pick({ ...hsv, s: clamp(hsv.s + d[0] / 100, 0, 1), v: clamp(hsv.v + d[1] / 100, 0, 1) });
  };
  const hueKey = (e: KeyboardEvent) => {
    const d = arrowDelta(e);
    const h = e.key === "Home" ? 0 : e.key === "End" ? 360 : d ? clamp(Math.round(hsv.h) + d[0] + d[1], 0, 360) : null;
    if (h === null) return;
    e.preventDefault();
    pick({ ...hsv, h });
  };

  const sat = Math.round(hsv.s * 100);
  const bright = Math.round(hsv.v * 100);
  return (
    <div className="grid gap-3" role="group" aria-label={label}>
      <div
        role="slider"
        tabIndex={0}
        aria-label="Saturation and brightness"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={sat}
        aria-valuetext={`Saturation ${sat}%, brightness ${bright}%`}
        onPointerDown={svDrag}
        onPointerMove={svDrag}
        onKeyDown={svKey}
        className={cn(SLIDER_CLASS, "h-32 w-full cursor-crosshair rounded-lg")}
        style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent), hsl(${hsv.h} 100% 50%)` }}
      >
        <span className={HANDLE_CLASS} style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: hex }} />
      </div>
      <div
        role="slider"
        tabIndex={0}
        aria-label="Hue"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(hsv.h)}
        onPointerDown={hueDrag}
        onPointerMove={hueDrag}
        onKeyDown={hueKey}
        className={cn(SLIDER_CLASS, "h-3 w-full cursor-pointer rounded-full")}
        style={{ background: "linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)" }}
      >
        <span className={cn(HANDLE_CLASS, "top-1/2")} style={{ left: `${(hsv.h / 360) * 100}%`, background: `hsl(${hsv.h} 100% 50%)` }} />
      </div>
      <div className="flex items-center gap-2">
        <span className="h-7 w-7 shrink-0 rounded-md border border-white/10" style={{ background: hex }} aria-hidden="true" />
        <input
          value={draft ?? hex}
          onChange={(e) => {
            setDraft(e.target.value);
            const next = toHsv(e.target.value);
            if (HEX_COLOR.test(e.target.value) && next) pick(next);
          }}
          onBlur={() => setDraft(null)}
          aria-label="Hex code"
          spellCheck={false}
          className="min-w-0 flex-1 rounded-lg bg-secondary/50 px-2 py-1.5 font-mono text-xs outline-none focus:ring-1 focus:ring-primary/50"
        />
      </div>
      {swatches && swatches.length > 0 && (
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Presets">
          {swatches.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={value === c}
              aria-label={c}
              onClick={() => {
                const next = toHsv(c);
                if (next) setHsv(next);
                onChange(c);
              }}
              className={cn("h-5 w-5 rounded-full transition-transform hover:scale-110 motion-reduce:transition-none", value === c && "ring-2 ring-foreground ring-offset-1 ring-offset-popover")}
              style={{ background: c }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function ColorSwatchButton({
  value,
  onChange,
  label,
  swatches,
  className,
}: {
  value: string;
  onChange: (color: string) => void;
  label: string;
  swatches?: readonly string[];
  className?: string;
}) {
  return (
    <Popover>
      <PopoverTrigger
        type="button"
        aria-label={label}
        className={cn("shrink-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-primary/60", className)}
        style={{ background: value }}
      />
      <PopoverContent
        align="start"
        className="w-60 rounded-xl border-border/60 bg-popover/95 p-3 shadow-2xl shadow-black/50 ring-1 ring-white/5 backdrop-blur-xl motion-reduce:animate-none"
      >
        <ColorPanel value={value} onChange={onChange} label={label} swatches={swatches} />
      </PopoverContent>
    </Popover>
  );
}

export function ColorPicker({ value, onChange, label }: { value: string; onChange: (color: string) => void; label: string }) {
  const [hex, setHex] = useState(HEX_COLOR.test(value) ? value : "");
  const palette = usePalette();
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={label}>
        {palette.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={value === c}
            aria-label={c}
            onClick={() => {
              onChange(c);
              setHex("");
            }}
            className={`orbit-swatch-pick ${value === c ? "orbit-swatch-pick-on" : ""}`}
            style={{ background: c }}
          />
        ))}
      </div>
      <div className="flex items-center gap-2">
        <ColorSwatchButton
          value={value}
          onChange={(c) => {
            onChange(c);
            setHex(c);
          }}
          label="Pick any colour"
          className="orbit-swatch-pick block"
        />
        <input
          value={hex}
          onChange={(e) => {
            setHex(e.target.value);
            if (HEX_COLOR.test(e.target.value)) onChange(e.target.value);
          }}
          placeholder="#7d80f0"
          aria-label="Hex colour"
          className="orbit-textarea py-1.5 font-mono text-xs"
        />
        <span className="text-[11px] text-muted-foreground shrink-0">Hex</span>
      </div>
    </div>
  );
}
