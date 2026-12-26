import { useState } from "react";
import { NumberInput } from "@/components/ui/number-input";

export function RuleNumberInput({ value, onCommit, label, unit, max, disabled }: { value: number; onCommit: (value: number) => void; label: string; unit: "%" | "a day"; max: number; disabled: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft.trim() !== "") onCommit(Number(draft));
    setDraft(null);
  };
  return (
    <div className="flex items-center gap-2">
      <NumberInput
        aria-label={label}
        min={unit === "%" ? 0 : 1}
        max={max}
        step={unit === "%" ? "any" : 1}
        disabled={disabled}
        value={draft ?? String(value)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") setDraft(null);
        }}
        className="h-8 w-24 text-right"
      />
      <span className="w-10 text-xs text-muted-foreground">{unit}</span>
    </div>
  );
}
