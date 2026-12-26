import { MOODS, type Mood } from "@/lib/dailyNote";
import { useOrbitStore } from "@/lib/orbitStore";

/** The mood buttons and tags, for today or for the day being written up. */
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
  const { moodLabels, moodTags } = useOrbitStore();
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Mood">
        <span className="text-xs text-muted-foreground mr-1">Mood</span>
        {MOODS.map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mood === m}
            onClick={() => onMood(mood === m ? null : m)}
            className={`orbit-chip ${mood === m ? "orbit-chip-on" : ""}`}
            disabled={disabled}
          >
            {moodLabels[m]}
          </button>
        ))}
      </div>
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
