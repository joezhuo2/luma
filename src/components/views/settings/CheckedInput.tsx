import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";

export function CheckedInput({ label, value, placeholder, clean, problem, onSave }: { label: string; value: string; placeholder: string; clean: (text: string) => string; problem: (value: string) => string | null; onSave: (value: string) => void }) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setDraft(value), [value]);
  const shown = error ?? (draft === value ? problem(value) : null);
  const commit = () => {
    const next = clean(draft);
    const wrong = problem(next);
    setError(wrong);
    if (wrong) return;
    setDraft(next);
    if (next !== value) onSave(next);
  };
  return (
    <div className="min-w-0 flex-1 space-y-1">
      <Input
        aria-label={label}
        aria-invalid={shown !== null}
        placeholder={placeholder}
        value={draft}
        className="h-8 text-xs"
        onChange={(e) => {
          setDraft(e.target.value);
          setError(null);
        }}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
      />
      {shown && (
        <p role="alert" className="text-xs text-destructive">
          {shown}
        </p>
      )}
    </div>
  );
}
