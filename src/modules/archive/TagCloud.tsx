import { memo } from "react";

function TagChip({
  tag,
  active,
  onClick,
}: {
  tag: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      data-active={active || undefined}
      className="obsidian-chip px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors border"
    >
      {tag}
    </button>
  );
}

/** The tag filter. Memoised: `allTags` only changes when the listing does. */
export const TagCloud = memo(function TagCloud({
  tags,
  activeTag,
  onToggle,
}: {
  tags: string[];
  activeTag: string | null;
  onToggle: (tag: string | null) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      <TagChip tag="all" active={activeTag === null} onClick={() => onToggle(null)} />
      {tags.map((tag) => (
        <TagChip key={tag} tag={tag} active={activeTag === tag} onClick={() => onToggle(tag)} />
      ))}
    </div>
  );
});
