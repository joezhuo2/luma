import { useState } from "react";
import { NumberInput } from "@/components/ui/number-input";
import { DEFAULT_RULES, MAX_FOCUS, MAX_GRACE, autoHabits, useAutoHabits, type AutoKind, type AutoRule } from "@/lib/orbit/autoHabits";
import type { Habit } from "@/lib/orbit/habits";
import { isDesktop } from "@/lib/native/platform";

const KINDS: { kind: AutoKind; label: string; about: string; desktop?: boolean }[] = [
  { kind: "applied", label: "Application sent", about: "Ticks when The Courier sorts a mail as applied, or a job note in the vault says you applied that day." },
  { kind: "wake", label: "First PC use", about: "Ticks when you first use the PC after the night by this time. Needs Luna's taskbar.", desktop: true },
  { kind: "commit", label: "A commit", about: "Ticks on a commit to the default branch of one of your GitHub repos. Needs the GitHub CLI.", desktop: true },
  { kind: "focus", label: "Focus time", about: "Ticks once that much focus is logged in a day." },
];

/** A number saved on blur or Enter, so typing "12" does not save "1" first. */
function Amount({ value, min, max, label, onSave }: { value: number; min: number; max: number; label: string; onSave: (n: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <NumberInput
      unstyled
      min={min}
      max={max}
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft?.trim()) onSave(Number(draft));
        setDraft(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      aria-label={label}
      className="orbit-textarea py-1.5 text-xs w-16 text-right"
    />
  );
}

/** What ticks a habit by itself, if anything. */
export function AutoPicker({ habit }: { habit: Habit }) {
  const rule = useAutoHabits().rules[habit.id];
  const set = (next: AutoRule | null) => autoHabits.setRule(habit.id, next);
  const kinds = KINDS.filter((k) => isDesktop() || !k.desktop || k.kind === rule?.kind);
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={`What ticks ${habit.name}`}>
        <button type="button" aria-pressed={!rule} className={`orbit-chip ${rule ? "" : "orbit-chip-on"}`} onClick={() => set(null)}>
          Only me
        </button>
        {kinds.map(({ kind, label }) => (
          <button
            key={kind}
            type="button"
            aria-pressed={rule?.kind === kind}
            className={`orbit-chip ${rule?.kind === kind ? "orbit-chip-on" : ""}`}
            onClick={() => rule?.kind !== kind && set(DEFAULT_RULES[kind])}
          >
            {label}
          </button>
        ))}
      </div>
      {rule?.kind === "wake" && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          by
          <input
            type="time"
            value={rule.time}
            onChange={(e) => e.target.value && set({ kind: "wake", time: e.target.value, grace: rule.grace })}
            aria-label={`Wake-up time for ${habit.name}`}
            className="orbit-textarea py-1.5 text-xs w-32"
          />
          plus
          <Amount value={rule.grace} min={0} max={MAX_GRACE} label={`Minutes late allowed for ${habit.name}`} onSave={(grace) => set({ kind: "wake", time: rule.time, grace })} />
          min
        </div>
      )}
      {rule?.kind === "focus" && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Amount value={rule.minutes} min={1} max={MAX_FOCUS} label={`Focus minutes for ${habit.name}`} onSave={(minutes) => set({ kind: "focus", minutes })} />
          min in a day
        </div>
      )}
      <p className="text-[11px] text-muted-foreground">
        {rule ? `${KINDS.find((k) => k.kind === rule.kind)?.about} Untick it and it stays unticked that day.` : "Pick something Luna can see, and it ticks this habit for you."}
      </p>
    </div>
  );
}
