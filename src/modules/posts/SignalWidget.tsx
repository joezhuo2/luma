import { RadioTower } from "lucide-react";
import { CardBars } from "@/components/cards/CardBars";
import { CardFrame, CardLine, CardSections } from "@/components/cards/CardFrame";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { homeSize, type HomeCardProps } from "@/components/views/HomeCard";
import { formatWhen } from "@/modules/jobs/noteBody";
import { firstLine, PLATFORM_LABEL } from "./model";
import { usePosts } from "./usePosts";

const RECENT = 7;

export default function SignalWidget({ onClick, ...card }: HomeCardProps) {
  const { w, h, max, big } = homeSize(card);
  const { posts, loading, error } = usePosts();
  const queued = posts.filter((p) => p.status === "queued").sort((a, b) => (a.scheduled || "9").localeCompare(b.scheduled || "9"));
  const drafts = posts.filter((p) => p.status === "draft").sort((a, b) => b.date.localeCompare(a.date));
  const next = [...queued, ...drafts];
  const viewed = posts
    .filter((p) => p.status === "posted" && p.views !== null)
    .sort((a, b) => a.posted_at.localeCompare(b.posted_at))
    .slice(-RECENT);
  const when = (p: (typeof next)[number]) => (p.status === "draft" ? "Draft" : p.scheduled ? formatWhen(p.scheduled) : "Queued");

  return (
    <CardFrame icon={RadioTower} onOpen={onClick} loading={loading}>
      {error ? (
        <p className="text-sm text-muted-foreground">Could not read your posts. Check the vault folder in Settings.</p>
      ) : posts.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing written yet. Open The Signal to start a post.</p>
      ) : (
        <CardSections
          w={w}
          h={h}
          max={max}
          top={
            <p className="flex items-baseline gap-2">
              <AnimatedNumber className="text-3xl font-bold" value={queued.length} />
              <span className="truncate text-sm text-muted-foreground">
                queued, {drafts.length} draft{drafts.length !== 1 ? "s" : ""}
              </span>
            </p>
          }
          items={next}
          empty="No drafts and nothing queued."
          row={(p) => (
            <CardLine key={p.path} end={`${when(p)} · ${PLATFORM_LABEL[p.platform]}`}>
              {firstLine(p.text) || p.idea}
            </CardLine>
          )}
          extra={
            big &&
            viewed.length > 0 && (
              <CardBars
                label="Views of your last posts"
                bars={viewed.map((p) => ({ label: new Date(p.posted_at).toLocaleDateString("en-US", { month: "short", day: "numeric" }), name: firstLine(p.text, 60), value: p.views ?? 0 }))}
                format={(n) => n.toLocaleString("en-US")}
              />
            )
          }
        />
      )}
    </CardFrame>
  );
}
