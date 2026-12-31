import { useEffect, useMemo, useRef } from "react";
import { Clapperboard, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { IconButton } from "@/components/ui/icon-button";
import { LazyList } from "@/components/ui/lazy-list";
import { PillTabs } from "@/components/ui/pill-tabs";
import { SectionTitle } from "@/modules/jobs/shared";
import { useStored } from "@/modules/jobs/stored";
import { useOpenNote } from "@/modules/jobs/ui";
import { errorText } from "@/modules/observatory/errorText";
import { Lessons } from "../Insights";
import { LastRun } from "../RoutineCards";
import { reelOfComment } from "./answers";
import { MIN_REELS, reelLessonsPath } from "./lessons";
import { isPost, tabOf, type Reel, type ReelStatus } from "./model";
import { ReelCard } from "./ReelCard";
import { DraftAnswers, ReelCommentCard } from "./ReelComments";
import { ReelInspiration } from "./ReelInspiration";
import { ReelResults } from "./ReelResults";
import { ReelSetup } from "./ReelSetup";
import type { ReelStudio } from "./useReelStudio";

export type ReelTab = ReelStatus | "posts" | "comments" | "inspiration" | "last-run" | "results" | "lessons";

const TABS: { id: ReelTab; label: string; empty?: string }[] = [
  { id: "idea", label: "Ideas", empty: "No ideas. Press Draft reel ideas above, then pick the ones Claude should make." },
  { id: "draft", label: "Ready", empty: "No finished reels. Make one from an idea, or put a video in your reels folder." },
  { id: "posted", label: "Reels", empty: "No reels posted yet. Sync brings in the reels of your account." },
  { id: "posts", label: "Posts", empty: "No picture or carousel posts yet. Sync brings in the ones on your account." },
  { id: "comments", label: "Comments", empty: "No comments yet. Sync looks for new ones on your reels." },
  { id: "dropped", label: "Dropped", empty: "Nothing dropped." },
  { id: "inspiration", label: "Inspiration" },
  { id: "last-run", label: "Last run" },
  { id: "results", label: "Results" },
  { id: "lessons", label: "Lessons" },
];

function Allow({ studio }: { studio: ReelStudio }) {
  if (!studio.ask) return null;
  const { ask } = studio;
  return (
    <section aria-label="Let Claude film and render" className="glass-card flex flex-wrap items-center justify-between gap-3 p-5">
      <p className="min-w-0 flex-1 basis-72 text-sm">To make a video, Claude has to run programs and write files on this computer without asking each time. You can turn this off in Settings, The Signal.</p>
      <div className="flex flex-wrap items-center gap-2">
        {ask.what === "today" && (
          <Button size="sm" variant="outline" onClick={studio.onlyIdea}>
            Only write the idea
          </Button>
        )}
        <Button size="sm" onClick={() => studio.allow(ask)}>
          Allow and start
        </Button>
        <IconButton icon={X} label="Close" variant="ghost" onClick={studio.closeAsk} />
      </div>
    </section>
  );
}

function Released({ studio }: { studio: ReelStudio }) {
  const waiting = useMemo(() => {
    const has = (repo: string, day: string) => studio.reels.some((r) => (r.repo || r.project).split("/").pop()!.toLowerCase() === repo.split("/").pop()!.toLowerCase() && r.date.slice(0, 10) >= day);
    return (studio.releases ?? []).filter((r, i, all) => all.findIndex((x) => x.repo === r.repo) === i && !has(r.repo, r.at.slice(0, 10))).slice(0, 4);
  }, [studio.releases, studio.reels]);
  if (!waiting.length) return null;
  return (
    <div className="mb-3 space-y-2">
      <SectionTitle>Released, no reel yet</SectionTitle>
      <div className="flex flex-wrap gap-2">
        {waiting.map((r) => (
          <Button key={r.url} size="sm" variant="outline" className="max-w-full" disabled={!!studio.running} onClick={() => studio.fromRelease(`${r.repo}: ${r.title} (${r.url})`)}>
            <Clapperboard />
            <span className="min-w-0 truncate">
              {r.repo.split("/").pop()} {r.title}
            </span>
          </Button>
        ))}
      </div>
    </div>
  );
}

const inTab = (reels: Reel[], tab: ReelTab) => reels.filter((r) => tabOf(r) === tab).sort((a, b) => b.date.localeCompare(a.date) || a.path.localeCompare(b.path));

export function ReelsPanel({ studio, folder, tab, onTab, spot }: { studio: ReelStudio; folder: string; tab: ReelTab; onTab: (tab: ReelTab) => void; spot: string | null }) {
  const [editing, setEditing] = useStored<string | null>("luna-posts-reel-editing", null);
  const openNote = useOpenNote();
  const { reels, files, settings, comments, inspiration, lessons, learning, actions, running, sent } = studio;
  const rows = useMemo(() => inTab(reels, tab), [reels, tab]);
  const front = useRef<string | null>(null);
  useEffect(() => {
    if (spot) front.current = spot;
  }, [spot]);
  const waiting = comments.value.filter((c) => c.state === "open");
  const count = (t: ReelTab) => (t === "comments" ? waiting.length : t === "inspiration" ? inspiration.value.length : inTab(reels, t).length);
  const first = spot ?? front.current;

  const cards =
    tab === "comments"
      ? [...waiting, ...comments.value.filter((c) => c.state !== "open")].map((c) => <ReelCommentCard key={c.id} comment={c} reel={reelOfComment(c, reels)} studio={studio} />)
      : rows
          .slice()
          .sort((a, b) => Number(b.path === first) - Number(a.path === first))
          .map((reel) => <ReelCard key={reel.path} reel={reel} dir={settings.dir} found={files.data} actions={actions} busy={!!running} sent={sent.includes(reel.path)} spot={spot === reel.path} editing={editing === reel.path} onEdit={setEditing} />);

  const info =
    tab === "last-run" ? (
      <LastRun folder={folder} file="_reel-log.md" onOpen={openNote} />
    ) : tab === "results" ? (
      <ReelResults reels={reels.filter((r) => !isPost(r))} />
    ) : tab === "lessons" ? (
      <Lessons rules={[]} learned={lessons.value.learned} updated={lessons.value.updated} rated={studio.rated} need={MIN_REELS} unit="reel" busy={learning.busy} error={learning.error ?? (lessons.error ? errorText(lessons.error) : null)} onOpen={() => openNote(reelLessonsPath(folder))} />
    ) : null;

  const problem = tab === "comments" && comments.error ? { what: "The comments on your reels", error: comments.error } : tab === "inspiration" && inspiration.error ? { what: "Your inspiration note", error: inspiration.error } : studio.error ? { what: "Your reels", error: studio.error } : null;
  const shown = TABS.find((t) => t.id === tab)!;

  return (
    <>
      <ReelSetup />
      <Allow studio={studio} />
      <section aria-label="Reels" className="space-y-3">
        <PillTabs<ReelTab>
          even
          label="Reels"
          value={tab}
          onChange={(next) => {
            front.current = null;
            onTab(next);
          }}
          items={TABS.map((t) => ({ id: t.id, label: t.label, count: count(t.id) }))}
        />
        <div key={tab} role="tabpanel" aria-label={shown.label} className="glass-card flex h-[36rem] max-h-[80vh] flex-col p-4">
          {files.error && (tab === "draft" || tab === "posted" || tab === "posts") && (
            <p role="alert" className="mb-3 text-xs text-amber-400">
              Your reels folder could not be read. {errorText(files.error)}
            </p>
          )}
          {tab === "idea" && <Released studio={studio} />}
          {tab === "comments" && <DraftAnswers studio={studio} />}
          {problem ? (
            <p role="alert" className="text-sm text-destructive">
              {problem.what} could not be read. {errorText(problem.error)}
            </p>
          ) : info ? (
            <div tabIndex={0} className="-mr-2 min-h-0 flex-1 overflow-y-auto overscroll-auto rounded-lg pr-2 scrollbar-thin focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">{info}</div>
          ) : studio.loading || (tab === "comments" && comments.loading) || (tab === "inspiration" && inspiration.loading) ? (
            <SkeletonLines count={6} />
          ) : tab === "inspiration" ? (
            <ReelInspiration studio={studio} />
          ) : cards.length ? (
            <LazyList className="-mr-2 min-h-0 flex-1 space-y-3 pr-2" rows={cards} />
          ) : (
            <p className="text-sm text-muted-foreground">{shown.empty}</p>
          )}
        </div>
      </section>
    </>
  );
}
