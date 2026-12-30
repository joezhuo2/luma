import { X } from "lucide-react";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { MOOD_MAX, type Mood } from "@/lib/dailyNote";
import { useOrbitStore } from "@/lib/orbitStore";
import { MOOD_COLORS, moodName } from "@/modules/orbit/moodScale";

const STEPS: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 };

export function MoodBar({ mood, onMood, disabled }: { mood: Mood | null; onMood: (mood: Mood | null) => void; disabled?: boolean }) {
  const { moodLabels } = useOrbitStore();
  const set = (next: number) => {
    const kept = Math.min(MOOD_MAX, Math.max(1, next));
    if (kept !== mood) onMood(kept);
  };
  const point = (e: React.PointerEvent<HTMLDivElement>) => {
    const { left, width } = e.currentTarget.getBoundingClientRect();
    if (width) set(Math.ceil(((e.clientX - left) / width) * MOOD_MAX));
  };
  const said = mood ? `${mood} · ${moodName(mood, moodLabels)}` : "Not set";

  return (
    <div className="flex items-center gap-2 min-w-0">
      <span className="text-xs text-muted-foreground shrink-0">Mood</span>
      <div
        role="slider"
        aria-label="Mood"
        aria-valuemin={1}
        aria-valuemax={MOOD_MAX}
        aria-valuenow={mood ?? 1}
        aria-valuetext={said}
        aria-disabled={disabled || undefined}
        tabIndex={disabled ? -1 : 0}
        className="orbit-mood-bar"
        onPointerDown={(e) => {
          if (disabled || e.button !== 0) return;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          point(e);
        }}
        onPointerMove={(e) => {
          if (!disabled && e.currentTarget.hasPointerCapture?.(e.pointerId)) point(e);
        }}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key in STEPS) set(mood ? mood + STEPS[e.key] : MOOD_MAX / 2);
          else if (e.key === "Home") set(1);
          else if (e.key === "End") set(MOOD_MAX);
          else if (e.key === "Delete" || e.key === "Backspace") onMood(null);
          else return;
          e.preventDefault();
        }}
      >
        {MOOD_COLORS.map((color, i) => (
          <span key={color} className="orbit-mood-step" style={mood && i < mood ? { background: color } : undefined} />
        ))}
        {mood && <span className="orbit-mood-moon" style={{ left: `${(mood - 0.5) * (100 / MOOD_MAX)}%` }} />}
      </div>
      <span className="w-24 shrink-0 truncate text-xs tabular-nums" aria-hidden="true">{said}</span>
      <GlassTip label="Clear the mood" tone="orbit">
        <button type="button" className={`orbit-icon-button ${mood ? "" : "invisible"}`} onClick={() => onMood(null)} disabled={disabled} aria-label="Clear the mood">
          <X className="w-3.5 h-3.5" />
        </button>
      </GlassTip>
    </div>
  );
}
