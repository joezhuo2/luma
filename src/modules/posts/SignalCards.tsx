import { useContext, useMemo, type ReactNode } from "react";
import { ChartColumn, Flag, History, Lightbulb, MessageSquareReply, RadioTower, Trophy } from "lucide-react";
import { Chart } from "@/components/charts/Chart";
import type { ChartStyle } from "@/components/charts/data";
import type { CardProps } from "@/components/cards/card";
import { CardFrame, CardLine, CardSections } from "@/components/cards/CardFrame";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { useToday } from "@/hooks/useToday";
import type { CardValues } from "@/lib/cards/cardLayout";
import { formatDay } from "@/lib/mail/mail";
import { openItem } from "@/lib/items/openItem";
import { Rows, TabbedList } from "@/modules/jobs/pageCards";
import { readStored, useStored } from "@/lib/data/stored";
import { plural } from "@/lib/values";
import { useOpenNote } from "@/modules/jobs/ui";
import { chartPx, weekData } from "@/modules/jobs/weekChart";
import { errorText } from "@/modules/observatory/errorText";
import { isFull } from "./cards";
import { Lessons, Results } from "./Insights";
import { median, ratedPosts } from "./lessons";
import { firstLine, PLATFORM_LABEL, type Platform, type Post } from "./model";
import { reelLessonsPath, MIN_REELS, ratedReels } from "./reels/lessons";
import { INSTAGRAM, reelTitle, tabOf, type Reel, type Site } from "./reels/model";
import { ReelResults } from "./reels/ReelResults";
import { useReelComments, useReelLessons, useReels } from "./reels/useReels";
import { LastRun, Priorities } from "./RoutineCards";
import { countedTabs, REEL_TABS, reelTabOf, SignalPage, SITE_KEY, TABS, type Info, type ReelTab, type Tab } from "./tabs";
import { bareLink, type Studied } from "./studied";
import { useStudied } from "./useStudied";
import { lessonsPath, useComments, useLessons, usePosts, useReplies } from "./usePosts";

type Metric = "views" | "likes" | "comments";
interface Item {
  path: string;
  title: string;
  at: string;
  posted: boolean;
  counts: Record<Metric, number | null>;
}

const DIGITS = new Intl.NumberFormat("en-US");
const NO_LEARNING = { busy: false, error: null };

function useSite(settings: CardValues): Site {
  const page = useContext(SignalPage);
  return settings.site && settings.site !== "page" ? (settings.site as Site) : (page?.site ?? readStored<Site>(SITE_KEY, "x"));
}

const ofPost = ({ path, text, idea, posted_at, date, status, views, likes, comments }: Post): Item => ({ path, title: firstLine(text) || idea, at: posted_at || date, posted: status === "posted", counts: { views, likes, comments } });
const ofReel = (r: Reel): Item => ({ path: r.path, title: reelTitle(r), at: r.posted_at || r.date, posted: r.status === "posted", counts: { views: r.views, likes: r.likes, comments: r.comments } });

function useItems(site: Site) {
  const { posts, loading, error } = usePosts();
  const reels = useReels();
  const onReels = site === INSTAGRAM;
  const items = useMemo(() => (onReels ? reels.reels.map(ofReel) : posts.filter((p) => p.platform === site).map(ofPost)), [onReels, reels.reels, posts, site]);
  return { items, posts, reels: reels.reels, loading: loading || (onReels && reels.loading), error: error ?? (onReels ? reels.error : null) };
}

function SignalFrame({ icon, loading, error, children }: { icon: typeof RadioTower; loading: boolean; error: unknown; children: ReactNode }) {
  return (
    <CardFrame icon={icon} loading={loading}>
      {error ? <p className="text-sm text-muted-foreground">Could not read your posts. Check the vault folder in Settings.</p> : children}
    </CardFrame>
  );
}

const Top = ({ value, children }: { value: number; children: ReactNode }) => (
  <p className="flex items-baseline gap-2">
    <AnimatedNumber className="text-3xl font-bold" value={value} />
    <span className="truncate text-sm text-muted-foreground">{children}</span>
  </p>
);

export function RepliesCard({ w, h, settings }: CardProps) {
  const site = useSite(settings);
  const page = useContext(SignalPage);
  const onReels = site === INSTAGRAM;
  const { folders, loading, error } = usePosts();
  const ready = !loading && !error;
  const replies = useReplies(folders, ready && !onReels);
  const comments = useReelComments(folders, ready && onReels);
  const open = onReels
    ? comments.value.filter((c) => c.state === "open").map((c) => ({ key: c.id, from: c.from, text: c.text, at: c.at }))
    : replies.replies.filter((r) => r.platform === site && r.state === "open").map((r) => ({ key: r.url, from: r.from, text: r.text, at: r.at }));
  return (
    <SignalFrame icon={MessageSquareReply} loading={loading || (onReels ? comments.loading : replies.loading)} error={error ?? (onReels ? comments.error : replies.error)}>
      <CardSections
        w={w}
        h={h}
        max={settings.items as number}
        top={<Top value={open.length}>waiting for an answer</Top>}
        label="Replies waiting"
        items={open}
        empty="Nobody is waiting for an answer."
        row={(r) => (
          <CardLine key={r.key} onClick={() => (page ? page.openReplies(site) : openTab(site, onReels ? "comments" : "replies"))} end={formatDay(r.at.slice(0, 10))}>
            {r.from} <span className="text-muted-foreground">{firstLine(r.text)}</span>
          </CardLine>
        )}
      />
    </SignalFrame>
  );
}

const views = (item: Item) => item.counts.views !== null && DIGITS.format(item.counts.views);

export function ResultsCard({ w, h, settings }: CardProps) {
  const site = useSite(settings);
  const { posts, reels, loading, error } = useItems(site);
  const onReels = site === INSTAGRAM;
  const here = useMemo(() => posts.filter((p) => p.platform === site), [posts, site]);
  const rated = useMemo(() => (onReels ? ratedReels(reels).map(ofReel) : ratedPosts(here).map(ofPost)), [onReels, reels, here]);
  return (
    <SignalFrame icon={Trophy} loading={loading} error={error}>
      {isFull({ w, h }) || !rated.length ? (
        onReels ? (
          <ReelResults reels={reels} tables={settings.tables !== false} />
        ) : (
          <Results posts={here} tables={settings.tables !== false} />
        )
      ) : (
        <CardSections
          w={w}
          h={h}
          max={settings.items as number}
          top={<Top value={Math.round(median(rated.map((r) => r.counts.views ?? 0)))}>median views, {plural(rated.length, onReels ? "reel" : "post")}</Top>}
          label="Most views"
          items={rated}
          row={(r) => (
            <CardLine key={r.path} onClick={() => openPost(r)} end={views(r)}>
              {r.title}
            </CardLine>
          )}
        />
      )}
    </SignalFrame>
  );
}

export function WeeksCard({ w, h, settings }: CardProps) {
  const site = useSite(settings);
  const { items, loading, error } = useItems(site);
  const today = useToday();
  const metric = settings.metric as Metric;
  const weeks = Number(settings.weeks);
  const { data, best, total } = useMemo(() => {
    const counted = items.flatMap((item) => (item.posted && item.at && item.counts[metric] !== null ? [{ item, day: item.at.slice(0, 10), value: item.counts[metric]! }] : []));
    const data = weekData(counted, weeks, today, metric);
    return { data, best: counted.filter((c) => c.day >= data.keys[0]).sort((a, b) => b.value - a.value), total: (data.series[0].values as number[]).reduce((sum, n) => sum + n, 0) };
  }, [items, metric, weeks, today]);
  const height = chartPx(h);
  return (
    <SignalFrame icon={ChartColumn} loading={loading} error={error}>
      <CardSections
        w={w}
        h={h}
        max={settings.items as number}
        topPx={48 + height}
        top={
          <>
            <div className="mb-3">
              <Top value={total}>
                {metric} in {weeks} weeks
              </Top>
            </div>
            <Chart title={`${metric} per week, by the day posted`} data={data} style={settings.style as ChartStyle} height={height} format={(n) => DIGITS.format(n)} />
          </>
        }
        label={`Most ${metric}`}
        items={best}
        row={({ item, value }) => (
          <CardLine key={item.path} onClick={() => openPost(item)} end={DIGITS.format(value)}>
            {item.title}
          </CardLine>
        )}
      />
    </SignalFrame>
  );
}

export function PrioritiesCard({ w, h }: CardProps) {
  const { folders, loading, error } = usePosts();
  const openNote = useOpenNote();
  return (
    <SignalFrame icon={Flag} loading={loading} error={error}>
      <Priorities folders={folders} onOpen={openNote} size={{ w, h }} />
    </SignalFrame>
  );
}

const logOf = (site: Site) => (site === INSTAGRAM ? "_reel-log.md" : undefined);

export function LastRunCard({ w, h, settings }: CardProps) {
  const site = useSite(settings);
  const { folders, loading, error } = usePosts();
  const openNote = useOpenNote();
  return (
    <SignalFrame icon={History} loading={loading} error={error}>
      <LastRun folders={folders} file={logOf(site)} onOpen={openNote} size={{ w, h }} />
    </SignalFrame>
  );
}

function LessonsOf({ site, rules = true, size }: { site: Site; rules?: boolean; size?: { w: number; h: number } }) {
  const page = useContext(SignalPage);
  const openNote = useOpenNote();
  const { posts, folders, loading, error } = usePosts();
  const { reels } = useReels();
  const onReels = site === INSTAGRAM;
  const ready = !loading && !error;
  const platform = site === INSTAGRAM ? "x" : site;
  const ofPosts = useLessons(folders, platform, ready && !onReels);
  const ofReels = useReelLessons(folders, ready && onReels);
  const learning = page && (page.site === INSTAGRAM) === onReels ? page.learning : NO_LEARNING;
  if (onReels ? ofReels.loading : !ofPosts.read && !ofPosts.error) return <SkeletonLines count={4} />;
  return onReels ? (
    <Lessons size={size} rules={[]} learned={ofReels.value.learned} updated={ofReels.value.updated} rated={ratedReels(reels).length} need={MIN_REELS} unit="reel" busy={learning.busy} error={learning.error ?? (ofReels.error ? errorText(ofReels.error) : null)} onOpen={() => openNote(reelLessonsPath(folders))} />
  ) : (
    <Lessons size={size} rules={rules ? ofPosts.rules : []} learned={ofPosts.learned} updated={ofPosts.updated} rated={ratedPosts(posts).length} busy={learning.busy} error={learning.error ?? (ofPosts.error ? errorText(ofPosts.error) : null)} onOpen={() => openNote(lessonsPath(folders, platform))} />
  );
}

export function LessonsCard({ w, h, settings }: CardProps) {
  const site = useSite(settings);
  const { loading, error } = usePosts();
  return (
    <SignalFrame icon={Lightbulb} loading={loading} error={error}>
      <LessonsOf site={site} rules={settings.rules !== false} size={{ w, h }} />
    </SignalFrame>
  );
}

const Line = ({ title, text, at, onClick }: { title: string; text?: ReactNode; at?: string; onClick: () => void }) => (
  <CardLine onClick={onClick} end={at && formatDay(at.slice(0, 10))}>
    {title} {text && <span className="text-muted-foreground">{text}</span>}
  </CardLine>
);

const openPost = ({ path, title }: Pick<Item, "path" | "title">) => openItem({ kind: "post", id: path, title });
const openTab = (site: Site, tab: Tab | ReelTab) => openItem({ kind: "post", id: tab, title: "", meta: { site, tab } });

const itemRow = (item: Item) => <Line key={item.path} onClick={() => openPost(item)} title={item.title} text={item.counts.views !== null && `${DIGITS.format(item.counts.views)} views`} at={item.at} />;

const studiedRow = (s: Studied, site: Site) => <Line key={s.key} onClick={() => openTab(site, "studied")} title={s.about || s.title || s.from || bareLink(s.url)} text={s.works} at={s.studied} />;

const PROBLEM: Record<string, string> = { comments: "Your comments note", replies: "Your replies note", studied: "Your studied note" };

function InfoTab({ tab, site }: { tab: Info; site: Site }) {
  const openNote = useOpenNote();
  const { folders } = usePosts();
  const { posts, reels } = useItems(site);
  if (tab === "last-run") return <LastRun folders={folders} file={logOf(site)} onOpen={openNote} />;
  if (tab === "priorities") return <Priorities folders={folders} onOpen={openNote} />;
  if (tab === "lessons") return <LessonsOf site={site} />;
  return site === INSTAGRAM ? <ReelResults reels={reels} /> : <Results posts={posts.filter((p) => p.platform === site)} />;
}

const isInfo = (tab: string): tab is Info => ["last-run", "priorities", "results", "lessons"].includes(tab);

function TabBody({ tab, site, note, rows, empty }: { tab: string; site: Site; note?: { loading: boolean; error: unknown }; rows: ReactNode[]; empty?: string }) {
  if (isInfo(tab)) return <InfoTab tab={tab} site={site} />;
  if (note?.loading) return <SkeletonLines count={3} />;
  if (note?.error)
    return (
      <p role="alert" className="text-sm text-destructive">
        {PROBLEM[tab]} could not be read. {errorText(note.error)}
      </p>
    );
  return <Rows rows={rows} empty={empty} />;
}

function PostTabs({ site, settings }: { site: Platform; settings: CardValues }) {
  const [tab, setTab] = useStored<Tab>("luna-posts-tab", "draft");
  const { posts, answers, folders } = usePosts();
  const comments = useComments(folders, true);
  const replies = useReplies(folders, true);
  const studied = useStudied(folders, site, true);
  const mine = comments.comments.filter((c) => c.platform === site);
  const waiting = replies.replies.filter((r) => r.platform === site && r.state === "open");
  const inTab = (t: Tab) => [...posts, ...answers].filter((p) => p.platform === site && (p.kind === "post" ? p.status === t : p.status === "dropped" && t === "dropped"));
  const count = (t: Tab) => (t === "comments" ? mine.length : t === "replies" ? waiting.length : t === "studied" ? studied.list.length : inTab(t).length);
  const rows =
    tab === "comments"
      ? mine.map((c) => <Line key={`${c.url} ${c.at}`} onClick={() => openTab(site, "comments")} title={firstLine(c.text)} text={c.to && `to ${c.to}`} at={c.at} />)
      : tab === "replies"
        ? waiting.map((r) => <Line key={r.url} onClick={() => openTab(site, "replies")} title={r.from} text={firstLine(r.text)} at={r.at} />)
        : tab === "studied"
          ? studied.list.map((s) => studiedRow(s, site))
          : inTab(tab)
            .sort((a, b) => (tab === "queued" ? a.scheduled.localeCompare(b.scheduled) : b.date.localeCompare(a.date)))
            .map((p) => itemRow({ ...ofPost(p), at: tab === "queued" ? p.scheduled : p.posted_at || p.date }));
  return (
    <TabbedList<Tab> label={`${PLATFORM_LABEL[site]} posts`} value={tab} onChange={setTab} tabs={countedTabs(TABS, settings, tab, count)}>
      <TabBody tab={tab} site={site} note={tab === "comments" ? comments : tab === "replies" ? replies : tab === "studied" ? studied : undefined} rows={rows} empty={TABS.find((t) => t.id === tab)?.empty} />
    </TabbedList>
  );
}

function ReelTabs({ settings }: { settings: CardValues }) {
  const [saved, setTab] = useStored<string>("luna-posts-reel-tab", "idea");
  const tab = reelTabOf(saved);
  const { folders } = usePosts();
  const { reels } = useReels();
  const commentsNote = useReelComments(folders, true);
  const studiedNote = useStudied(folders, INSTAGRAM, true);
  const comments = commentsNote.value.filter((c) => c.state === "open");
  const inTab = (t: ReelTab) => reels.filter((r) => tabOf(r) === t);
  const count = (t: ReelTab) => (t === "comments" ? comments.length : t === "studied" ? studiedNote.list.length : inTab(t).length);
  const rows =
    tab === "comments"
      ? comments.map((c) => <Line key={c.id} onClick={() => openTab(INSTAGRAM, "comments")} title={c.from} text={firstLine(c.text)} at={c.at} />)
      : tab === "studied"
        ? studiedNote.list.map((s) => studiedRow(s, INSTAGRAM))
        : inTab(tab)
            .map(ofReel)
            .sort((a, b) => b.at.localeCompare(a.at))
            .map(itemRow);
  return (
    <TabbedList<ReelTab> label="Reels" value={tab} onChange={setTab} tabs={countedTabs(REEL_TABS, settings, tab, count)}>
      <TabBody tab={tab} site={INSTAGRAM} note={tab === "comments" ? commentsNote : tab === "studied" ? studiedNote : undefined} rows={rows} empty={REEL_TABS.find((t) => t.id === tab)?.empty} />
    </TabbedList>
  );
}

export function PostsCard({ settings }: CardProps) {
  const site = useSite(settings);
  const { loading, error } = useItems(site);
  return (
    <SignalFrame icon={RadioTower} loading={loading} error={error}>
      {site === INSTAGRAM ? <ReelTabs settings={settings} /> : <PostTabs site={site} settings={settings} />}
    </SignalFrame>
  );
}
