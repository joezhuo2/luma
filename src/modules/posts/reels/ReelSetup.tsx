import { useEffect, useState } from "react";
import { FolderOpen } from "lucide-react";
import { toast } from "sonner";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { isDesktop } from "@/lib/native/platform";
import { errorText } from "@/modules/observatory/errorText";
import { cleanDir, cleanName, dirProblem, nameProblem, reelSettings, useReelSettings } from "./settings";

function Choice({ label, value, placeholder, clean, problem, onSave }: { label: string; value: string; placeholder: string; clean: (text: string) => string; problem: (value: string) => string | null; onSave: (value: string) => void }) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setDraft(value), [value]);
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
        aria-invalid={error !== null}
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
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

export function ReelsFolder() {
  const { dir } = useReelSettings();
  const pick = async () => {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const chosen = await invoke<string | null>("harness_pick_folder", { start: dir || null });
      if (!chosen) return;
      const wrong = dirProblem(cleanDir(chosen));
      if (wrong) toast.error(wrong);
      else reelSettings.set({ dir: cleanDir(chosen) });
    } catch (err) {
      toast.error("Could not open the folder picker", { description: errorText(err) });
    }
  };
  return (
    <div className="flex w-72 max-w-full items-start gap-2">
      <Choice label="Reels folder" value={dir} placeholder="C:\Videos\reels" clean={cleanDir} problem={dirProblem} onSave={(next) => reelSettings.set({ dir: next })} />
      {isDesktop() && <IconButton icon={FolderOpen} label="Choose a folder" onClick={() => void pick()} />}
    </div>
  );
}

export function InstagramName() {
  const { name } = useReelSettings();
  return (
    <div className="w-72 max-w-full">
      <Choice label="Instagram name" value={name} placeholder="yourname" clean={cleanName} problem={nameProblem} onSave={(next) => reelSettings.set({ name: next })} />
    </div>
  );
}

export function ReelSetup() {
  const { dir, name } = useReelSettings();
  const [needs] = useState({ dir: !dir, name: !name });
  if (dir && name) return null;
  return (
    <section aria-label="Set up Instagram" className="glass-card space-y-4 p-5">
      {needs.dir && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1 basis-56">
            <p className="text-sm font-medium">Reels folder</p>
            <p className="text-xs text-muted-foreground">Every video in it becomes a card.</p>
          </div>
          <ReelsFolder />
        </div>
      )}
      {needs.name && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1 basis-56">
            <p className="text-sm font-medium">Instagram name</p>
            <p className="text-xs text-muted-foreground">Sync reads the public numbers of this account.</p>
          </div>
          <InstagramName />
        </div>
      )}
    </section>
  );
}
