import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { acceleratorFromEvent, formatAccelerator } from "@/lib/native/hotkey";
import { takenInside } from "@/lib/settings/keymapConflicts";
import { Keyboard, Loader2 } from "lucide-react";
import { toast } from "@/lib/app/toast";
import { errorText } from "@/lib/values";

interface KeyDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  current: string;
  fallback: string;
  failed?: boolean;
  usedBy?: (accelerator: string) => string | null | undefined | false;
  save: (accelerator: string) => Promise<unknown>;
  pause?: (paused: boolean) => Promise<void>;
}

export default function KeyDialog({ open, onOpenChange, title, description, current, fallback, failed = false, usedBy, save: store, pause }: KeyDialogProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDraft(null);
    setHint(null);
    setError(null);
    void pause?.(true);
    return () => {
      void pause?.(false);
    };
  }, [open, pause]);

  const takenBy = (accelerator: string) => takenInside(accelerator) || usedBy?.(accelerator);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const bare = !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey;
    if (bare && (e.key === "Escape" || e.key === "Tab")) return;

    e.preventDefault();
    e.stopPropagation();
    const result = acceleratorFromEvent(e.nativeEvent);
    setError(null);
    const taken = result.kind === "ok" && takenBy(result.accelerator);
    if (result.kind === "ok" && taken) {
      setDraft(null);
      setHint(null);
      setError(`${formatAccelerator(result.accelerator)} is already used by ${taken}.`);
    } else if (result.kind === "ok") {
      setDraft(result.accelerator);
      setHint(null);
    } else if (result.kind === "invalid") {
      setHint(result.reason);
    }
  };

  const save = async (accelerator: string) => {
    const taken = takenBy(accelerator);
    if (taken) return setError(`${formatAccelerator(accelerator)} is already used by ${taken}.`);
    setSaving(true);
    setError(null);
    try {
      await store(accelerator);
      toast.success(accelerator ? `${title} set to ${formatAccelerator(accelerator)}` : `${title} cleared`);
      onOpenChange(false);
    } catch (err) {
      const message = errorText(err);
      setError(message);
      toast.error("Could not set the shortcut", { description: message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-primary" />
            {title}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <div
            tabIndex={0}
            autoFocus
            role="textbox"
            aria-label="Press a new key combination"
            onKeyDown={onKeyDown}
            className={cn(
              "flex h-16 items-center justify-center rounded-lg border bg-background/40 text-lg font-medium outline-none",
              "focus:border-primary/60 focus:ring-2 focus:ring-primary/20",
              error ? "border-red-500/50" : "border-input",
            )}
          >
            {draft ? (
              formatAccelerator(draft)
            ) : (
              <span className="text-sm text-muted-foreground">Press a key combination…</span>
            )}
          </div>

          <p className={cn("text-xs min-h-4", error ? "text-red-400" : "text-muted-foreground")}>
            {error ?? hint ?? `Current: ${current ? formatAccelerator(current) : "not set"}${failed ? " (not registered)" : ""}`}
          </p>
        </div>

        <div className="flex justify-between gap-2">
          <Button
            variant="ghost"
            disabled={saving || (current === fallback && !failed)}
            onClick={() => save(fallback)}
          >
            {fallback ? `Reset to ${formatAccelerator(fallback)}` : "Clear"}
          </Button>
          <div className="flex gap-2">
            <Button variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button disabled={saving || !draft} onClick={() => draft && save(draft)}>
              {saving && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Save
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
