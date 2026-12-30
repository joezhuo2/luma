import { useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { projectFolders, useProjectFolders } from "./settings";

export function ProjectFolders() {
  const folders = useProjectFolders();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const add = (e: FormEvent) => {
    e.preventDefault();
    const problem = projectFolders.add(draft);
    setError(problem);
    if (!problem) setDraft("");
  };

  return (
    <div className="flex w-72 max-w-full flex-col gap-2">
      <form onSubmit={add} className="flex gap-2">
        <Input
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setError(null);
          }}
          aria-label="Add project folder"
          aria-invalid={error !== null}
          placeholder="C:\Projects\app"
          className="h-8 min-w-0 flex-1 text-xs"
        />
        <Button type="submit" variant="outline" size="sm" disabled={!draft.trim()}>
          Add
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      {folders.length > 0 && (
        <ul aria-label="Project folders" className="flex flex-col gap-1">
          {folders.map((dir) => (
            <li key={dir} className="flex items-center gap-2 rounded-md bg-white/5 py-0.5 pl-2 pr-0.5 text-xs">
              <GlassTip label={dir}>
                <span className="min-w-0 flex-1 truncate">{dir.split(/[\\/]/).pop()}</span>
              </GlassTip>
              <IconButton icon={X} label={`Remove ${dir.split(/[\\/]/).pop()}`} variant="ghost" className="h-6 w-6 shrink-0" onClick={() => projectFolders.remove(dir)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
