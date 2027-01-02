import { useRef, useState } from "react";
import { toast } from "@/lib/app/toast";
import { ImagePlus, Trash2 } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumberInput as ThemedNumberInput } from "@/components/ui/number-input";
import { Slider } from "@/components/ui/slider";
import { IMAGE_TYPES } from "@/lib/weather/atmosphereImage";

/**
 * Picks, previews and removes a background image. The file is checked and
 * stored by `onChoose`; failures show as a toast and keep the current
 * background. Removing the user's image goes back to the default.
 */
export function ImagePicker({
  imageUrl,
  custom,
  onChoose,
  onClear,
}: {
  imageUrl: string | null;
  custom: boolean;
  onChoose: (file: File) => Promise<void>;
  onClear: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      await onChoose(file);
    } catch (err) {
      toast.error("Could not use that image", { description: err instanceof Error ? err.message : undefined });
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div className="flex items-center gap-2">
      {imageUrl && (
        <span
          aria-hidden="true"
          className="h-8 w-14 rounded-md border border-white/10 bg-cover bg-center"
          style={{ backgroundImage: `url("${imageUrl}")` }}
        />
      )}
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_TYPES.join(",")}
        className="hidden"
        onChange={(e) => choose(e.target.files?.[0])}
      />
      <IconButton icon={ImagePlus} label={busy ? "Saving…" : custom ? "Change" : "Choose image"} spinning={busy} onClick={() => inputRef.current?.click()} />
      {custom && (
        <Button type="button" variant="outline" size="sm" aria-label="Remove background image and use the default" disabled={busy} onClick={onClear}>
          <Trash2 /> Remove
        </Button>
      )}
    </div>
  );
}

/**
 * A 0–100% amount, such as how much a background image is blurred. Moves
 * freely while dragging and commits once on release, since each blur is a
 * canvas pass over the whole image.
 */
export function PercentSlider({ value, label, onCommit }: { value: number; label: string; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? value;
  return (
    <div className="flex items-center gap-3">
      <Slider
        className="w-40"
        min={0}
        max={100}
        step={1}
        value={[shown]}
        onValueChange={([v]) => setDraft(v)}
        onValueCommit={([v]) => {
          onCommit(v);
          setDraft(null);
        }}
        aria-label={label}
      />
      <span className="w-9 text-right text-xs tabular-nums text-muted-foreground">{shown}%</span>
    </div>
  );
}

/**
 * A whole number typed freely and saved (clamped by the store) on blur or
 * Enter, so a half-typed number is not cut short.
 */
export function NumberInput({
  value,
  min,
  max,
  unit,
  label,
  disabled,
  onCommit,
}: {
  value: number;
  min: number;
  max: number;
  unit: string;
  label: string;
  disabled?: boolean;
  onCommit: (draft: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null) onCommit(draft);
    setDraft(null);
  };
  return (
    <div className="flex items-center gap-2">
      <ThemedNumberInput
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        disabled={disabled}
        value={draft ?? String(value)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") setDraft(null);
        }}
        className="h-8 w-24 text-right"
        aria-label={label}
      />
      <span className="text-xs text-muted-foreground">{unit}</span>
    </div>
  );
}

export function KeyForm({ label, saved, placeholder, disabled, onSave, onRemove }: { label: string; saved: boolean; placeholder: string; disabled: boolean; onSave: (key: string, clear: () => void) => void; onRemove: () => void }) {
  const [key, setKey] = useState("");
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(key.trim(), () => setKey(""));
      }}
    >
      <Input type="password" autoComplete="off" className="h-8 w-44" aria-label={label} placeholder={saved ? "Key saved" : placeholder} value={key} onChange={(e) => setKey(e.target.value)} disabled={disabled} />
      <Button type="submit" size="sm" disabled={disabled || !key.trim()}>
        Save
      </Button>
      {saved && (
        <Button type="button" size="sm" variant="outline" onClick={onRemove} disabled={disabled}>
          Remove
        </Button>
      )}
    </form>
  );
}

export const SAVED_HERE = "Saved to .env.local on this computer and never shown again.";
