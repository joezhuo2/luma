import type { Mood } from "@/lib/obsidian/dailyNote";
import { useOrbitStore } from "@/lib/orbit/orbitStore";
import { MoodBar } from "@/modules/orbit/MoodBar";

/** The mood bar and tags, for today or for the day being written up. */
export function MoodPicker({
  mood,
  tags = [],
  onMood,
  onTags,
  disabled,
}: {
  mood: Mood | null;
  tags?: string[];
  onMood: (mood: Mood | null) => void;
  onTags: (tags: string[]) => void;
  disabled?: boolean;
}) {
  const { moodTags } = useOrbitStore();
  return (
    <>
      <MoodBar mood={mood} onMood={onMood} disabled={disabled} />
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Mood tags">
        <span className="text-xs text-muted-foreground mr-1">Tags</span>
        {[...new Set([...moodTags, ...tags])].map((tag) => {
          const on = tags.includes(tag);
          return (
            <button
              key={tag}
              type="button"
              aria-pressed={on}
              onClick={() => onTags(on ? tags.filter((t) => t !== tag) : [...tags, tag])}
              className={`orbit-chip text-[11px] ${on ? "orbit-chip-on" : ""}`}
              disabled={disabled}
            >
              {tag}
            </button>
          );
        })}
      </div>
    </>
  );
}
