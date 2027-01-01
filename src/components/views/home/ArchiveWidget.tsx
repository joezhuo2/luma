import { useState } from "react";
import { BookOpen, Gem, NotebookPen } from "lucide-react";
import { formatDistanceToNowStrict } from "date-fns";
import { CardLine, CardSections } from "@/components/cards/CardFrame";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { IconButton } from "@/components/ui/icon-button";
import { useVaultNotes } from "@/hooks/useVault";
import { appUi } from "@/lib/app/appUi";
import { HomeCard, type HomeCardProps, homeSize } from "../HomeCard";

export function ArchiveWidget({ onClick, ...card }: HomeCardProps) {
  const { w, h, max, big } = homeSize(card);
  const { setSelectedNotePath, setShowQuickAdd, setQuickAddDraft } = appUi;
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const { data, isLoading, error } = useVaultNotes({ tag: activeTag ?? undefined, limit: 20 });
  const tiny = w * h === 1;
  const tagChips = (count: number, height: string) => {
    const tags = data?.allTags ?? [];
    if (!tags.length) return null;
    const at = activeTag ? tags.indexOf(activeTag) : -1;
    const shown = at >= count ? [tags[at], ...tags.slice(0, count - 1)] : tags.slice(0, count);
    return (
      <div className={`flex flex-wrap gap-2 overflow-hidden ${height}`} role="group" aria-label="Tags">
        {shown.map((tag) => (
          <button
            key={tag}
            type="button"
            aria-pressed={activeTag === tag}
            onClick={() => setActiveTag(activeTag === tag ? null : tag)}
            className={`max-w-full truncate rounded-full border px-2 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60 ${activeTag === tag ? "border-primary/60 bg-primary/15 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}
          >
            {tag}
          </button>
        ))}
      </div>
    );
  };
  const tagLine = big ? null : tagChips(5, "h-[26px]");
  return (
    <HomeCard
      space="archive"
      image="archive"
      icon={Gem}
      onOpen={onClick}
      loading={isLoading}
      actions={
        <IconButton
          icon={NotebookPen}
          variant="ghost"
          label="Quick add to vault"
          onClick={() => {
            setQuickAddDraft("");
            setShowQuickAdd(true);
          }}
        />
      }
    >
      {error || !data ? (
        <p className="text-sm text-muted-foreground">Could not read your vault. Check its folder in Settings.</p>
      ) : (
        <CardSections
          w={w}
          h={h}
          max={max}
          topPx={tiny ? (tagLine ? 26 : 36) : tagLine ? 70 : 36}
          top={
            <>
              {!(tiny && tagLine) && (
                <p className="flex items-baseline gap-2">
                  <AnimatedNumber className="text-3xl font-bold" value={data.total} />
                  <span className="truncate text-sm text-muted-foreground">
                    note{data.total !== 1 ? "s" : ""}
                    {activeTag && ` in ${activeTag}`}
                  </span>
                </p>
              )}
              {tagLine && <div className={tiny ? undefined : "mt-2"}>{tagLine}</div>}
            </>
          }
          items={data.notes}
          total={data.total}
          empty="No notes for this tag."
          row={(note) => (
            <CardLine
              key={note.path}
              icon={<BookOpen className="h-4 w-4 shrink-0 text-primary" aria-hidden />}
              end={formatDistanceToNowStrict(new Date(note.date ? Date.parse(note.date) : note.mtime), { addSuffix: true })}
              onClick={() => {
                setSelectedNotePath(note.path);
                onClick?.();
              }}
            >
              {note.title}
            </CardLine>
          )}
          extraPx={94}
          extra={big && tagChips(12, "max-h-[94px]")}
        />
      )}
    </HomeCard>
  );
}
