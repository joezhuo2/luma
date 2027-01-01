import { useState } from "react";
import { Plus, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DEFAULT_MOOD_LABELS, MOOD_TAGS, MOOD_WORDS } from "@/lib/obsidian/dailyNote";
import { orbitStore, useOrbitStore } from "@/lib/orbit/orbitStore";

const TAG_MAX = 24;

export function MoodSettings({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { moodLabels, moodTags } = useOrbitStore();
  const [tag, setTag] = useState("");
  const clean = tag.trim().toLowerCase().replace(/,/g, "");

  const addTag = () => {
    if (!clean || moodTags.includes(clean)) return;
    orbitStore.setMoodTags([...moodTags, clean]);
    setTag("");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="orbit-dialog max-w-md max-h-[85vh] overflow-y-auto scrollbar-thin">
        <DialogHeader>
          <DialogTitle className="text-foreground text-lg">Moods and tags</DialogTitle>
          <DialogDescription className="text-xs">
            Each name covers two steps of the 1 to 10 scale. Rename them, and choose the tags offered in Today. Saved on this device.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-2">
          <div className="flex items-center justify-between">
            <p className="orbit-card-title">Moods</p>
            <Button type="button" variant="outline" size="sm" aria-label="Reset mood names" onClick={() => orbitStore.setMoodLabels({ ...DEFAULT_MOOD_LABELS })}>
              <RotateCcw /> Reset
            </Button>
          </div>
          {MOOD_WORDS.map((mood, i) => (
            <label key={mood} className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground w-8 shrink-0 tabular-nums">{i * 2 + 1}–{i * 2 + 2}</span>
              <input
                value={moodLabels[mood]}
                onChange={(e) => orbitStore.setMoodLabels({ ...moodLabels, [mood]: e.target.value })}
                onBlur={(e) => !e.target.value.trim() && orbitStore.setMoodLabels({ ...moodLabels, [mood]: DEFAULT_MOOD_LABELS[mood] })}
                maxLength={TAG_MAX}
                aria-label={`Name for moods ${i * 2 + 1} and ${i * 2 + 2}`}
                className="orbit-textarea flex-1"
              />
            </label>
          ))}
        </div>

        <div className="grid gap-2 border-t border-[hsl(var(--orbit-ice)/0.12)] pt-4">
          <div className="flex items-center justify-between">
            <p className="orbit-card-title">Tags</p>
            <Button type="button" variant="outline" size="sm" aria-label="Reset tags" onClick={() => orbitStore.setMoodTags([...MOOD_TAGS])}>
              <RotateCcw /> Reset
            </Button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {moodTags.length === 0 && <p className="orbit-empty">No tags.</p>}
            {moodTags.map((t) => (
              <span key={t} className="orbit-chip text-[11px] inline-flex items-center gap-1">
                {t}
                <IconButton icon={X} label={`Remove ${t}`} variant="ghost" tone="orbit" small onClick={() => orbitStore.setMoodTags(moodTags.filter((x) => x !== t))} />
              </span>
            ))}
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              addTag();
            }}
          >
            <input
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              maxLength={TAG_MAX}
              placeholder="New tag"
              aria-label="New tag"
              className="orbit-textarea flex-1"
            />
            <Button type="submit" size="sm" disabled={!clean || moodTags.includes(clean)}>
              <Plus aria-hidden="true" />
              Add
            </Button>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
