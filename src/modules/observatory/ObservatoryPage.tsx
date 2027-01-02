import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { IconButton } from "@/components/ui/icon-button";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { m } from "framer-motion";
import { ArrowLeft, Flame, FolderOpen, GraduationCap, Inbox, Plus } from "lucide-react";
import { toast } from "@/lib/app/toast";
import { CardControls } from "@/components/cards/CardControls";
import { CardGrid } from "@/components/cards/CardGrid";
import { GlideEffect } from "@/components/crystal/GlideEffect";
import { Button } from "@/components/ui/button";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useShortcut } from "@/hooks/useShortcut";
import { useAppActivity } from "@/lib/app/appActivity";
import { appUi, useAppUi } from "@/lib/app/appUi";
import { currentPalette } from "@/lib/settings/look";
import { isDesktop } from "@/lib/native/platform";
import { revealVaultPath } from "@/lib/native/vaultNative";
import { plural } from "@/lib/values";
import { ALL_TOPICS } from "./askChats";
import { AskButton } from "./AskButton";
import { AskWorkspace } from "./AskWorkspace";
import { CourseDialog, type CourseDraft } from "./CourseDialog";
import { topicDef } from "./cards";
import { CoursePage } from "./CoursePage";
import { DEEP_SKY } from "./deepsky/deepsky";
import { DeepSkyView } from "./deepsky/DeepSkyView";
import { DropZone } from "./DropZone";
import { errorText } from "./errorText";
import { FileSearch } from "./FileSearch";
import { checkIdle, releaseFocus, startFocusLogging, studyActivity } from "./focus";
import { FindAllQuestionsButton } from "./FindQuestions";
import { InboxView } from "./InboxView";
import { outlineToCourse, type Course, type Topic } from "./model";
import type { ParsedOutline } from "./outline";
import { OutlineButton } from "./OutlineButton";
import { OutlineMergeDialog } from "./OutlineMergeDialog";
import { enterPlace, goBack, goForward, here, keepScroll, replacePlace, resetPlaces, restoreScroll, useCanGoForward, type Place } from "./places";
import { ProcessAllButton } from "./ProcessAllButton";
import { useResources } from "./resources/ingest";
import { ReviewView } from "./ReviewView";
import { useObservatorySettings } from "./settings";
import { studyStats } from "./stats";
import { useCourses, useProgress } from "./useObservatory";

interface DialogState {
  initial: Partial<CourseDraft>;
  topics?: Topic[];
}

const TABS = [
  { id: "courses", label: "Topics" },
  { id: "deepsky", label: "Deep Sky" },
] as const;

function GoalRing({ today, goal }: { today: number; goal: number }) {
  const { still } = useAppActivity();
  const r = 15;
  const c = 2 * Math.PI * r;
  return (
    <div className="flex items-center gap-2" role="img" aria-label={`Daily goal: ${today} of ${goal} observations`}>
      <svg viewBox="0 0 36 36" className="h-9 w-9 -rotate-90" aria-hidden="true">
        <circle cx="18" cy="18" r={r} fill="none" strokeWidth="3.5" className="stroke-secondary" />
        <m.circle
          cx="18"
          cy="18"
          r={r}
          fill="none"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={c}
          className="stroke-primary"
          initial={false}
          animate={{ strokeDashoffset: c * (1 - Math.min(1, today / goal)) }}
          transition={{ duration: still ? 0 : 0.5 }}
        />
      </svg>
      <span className="text-sm tabular-nums">
        <AnimatedNumber value={Math.min(today, goal)} />/{goal}
      </span>
    </div>
  );
}

function StudyHeader({ codes }: { codes: string[] }) {
  const { dailyGoal } = useObservatorySettings();
  const { progress } = useProgress(codes);
  const stats = studyStats(Object.values(progress), dailyGoal);
  return (
    <div className="flex items-center gap-4 text-muted-foreground">
      <GoalRing today={stats.today} goal={stats.goal} />
      <span className="flex items-center gap-1 text-sm" aria-label={`Streak: ${plural(stats.streak, "day")}`}>
        <Flame className={`h-4 w-4 ${stats.streak ? "text-primary" : ""}`} aria-hidden="true" />
        {stats.streak}
      </span>
    </div>
  );
}

export default function ObservatoryPage() {
  const { still } = useAppActivity();
  const { folder } = useObservatorySettings();
  const { courses, loading, error } = useCourses();
  const [showArchived, setShowArchived] = useState(false);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [merge, setMerge] = useState<{ course: Course; outline: ParsedOutline } | null>(null);
  const [{ place, visit }, setPlace] = useState(() => ({ place: here(), visit: 0 }));
  const show = (next: Place) => setPlace((p) => ({ place: next, visit: p.visit + 1 }));
  const back = () => show(goBack());
  const openView = (view: "inbox" | "review" | "ask") => show(enterPlace({ section: here().section, view }));
  const reviewing = place.view === "review";
  const inbox = place.view === "inbox";
  const asking = place.view === "ask";
  const browsing = !reviewing && !inbox && !asking;
  const tab = place.section;
  const canGoForward = useCanGoForward();
  const root = useRef<HTMLDivElement>(null);
  const { resources: unsorted } = useResources(null);
  const target = useAppUi((s) => s.observatoryTarget);

  useEffect(() => {
    startFocusLogging();
    const idle = setInterval(() => checkIdle(), 30_000);
    return () => {
      clearInterval(idle);
      releaseFocus();
    };
  }, []);

  useEffect(() => {
    if (!target) return;
    appUi.setObservatoryTarget(null);
    if (target.here) return show(here());
    while (here().view && here().from) goBack();
    if (here().view) resetPlaces();
    const { view, code, tab: courseTab, topic, resource, page } = target;
    if (view === "inbox") enterPlace({ section: "courses", view });
    else if (view === "review") enterPlace({ section: "courses", view, reviewCode: code });
    else if (view === "deepsky" || code === DEEP_SKY) replacePlace({ section: "deepsky", scroll: undefined });
    else if (!code) replacePlace({ section: "courses", scroll: undefined });
    else {
      resetPlaces();
      enterPlace({ section: "courses", code, tab: courseTab, topic });
      if (resource) enterPlace({ section: "courses", code, tab: courseTab, pdf: resource, spot: { page } });
    }
    show(here());
  }, [target]);

  useLayoutEffect(() => keepScroll(root.current!), []);
  useLayoutEffect(() => restoreScroll(root.current!), [visit]);

  const used = new Set(courses.map((e) => e.course.color));
  const nextColor = () => {
    const palette = currentPalette();
    return palette.find((c) => !used.has(c)) ?? palette[0];
  };
  const openNewCourse = () => setDialog({ initial: { color: nextColor() } });
  useShortcut("observatory.newCourse", openNewCourse, !dialog && !reviewing);
  useShortcut("observatory.review", () => openView("review"), !dialog && !merge && !reviewing);
  useShortcut("observatory.back", back, reviewing || inbox || asking);
  useShortcut("observatory.forward", () => show(goForward()), canGoForward && !dialog && !merge);

  const importOutline = (outline: ParsedOutline) => {
    const existing = courses.find((e) => e.course.code === outline.code);
    if (existing) return setMerge({ course: existing.course, outline });
    const { course, topics } = outlineToCourse(outline, nextColor());
    setDialog({ initial: course, topics });
  };

  const open = courses.find((e) => e.course.code === place.code);
  const live = useMemo(() => courses.filter((e) => !e.course.archived).map((e) => e.course), [courses]);
  const visible = courses.filter((e) => showArchived || !e.course.archived);
  const shownCodes = visible.map((e) => e.course.code).join("|");
  const cards = useMemo(
    () => shownCodes.split("|").filter(Boolean).map((code) => topicDef(code, () => setPlace((p) => ({ place: enterPlace({ section: "courses", code }), visit: p.visit + 1 })))),
    [shownCodes],
  );
  const home = !open && browsing && tab === "courses";

  return (
    <div ref={root} className="observatory-page space-y-5" onPointerDownCapture={studyActivity} onPointerMoveCapture={studyActivity} onWheelCapture={studyActivity} onKeyDownCapture={studyActivity}>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight">
            <span className="text-foreground">The Observatory</span>
          </h1>
        </div>
        {courses.length > 0 && <StudyHeader codes={courses.map((e) => e.course.code)} />}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2">
            <Switch id="obs-archived" checked={showArchived} onCheckedChange={setShowArchived} />
            <Label htmlFor="obs-archived" className="text-sm">
              Show archived
            </Label>
          </div>
          <OutlineButton iconOnly onOutline={importOutline} />
          {unsorted.length > 0 && (
            <IconButton
              icon={Inbox}
              label={`_inbox, ${unsorted.length} unsorted`}
              hint="PDFs that still need a topic"
              action={() => openView("inbox")}
              badge={<span className="absolute -right-1 -top-1 rounded-full bg-primary px-1 text-[10px] font-semibold leading-4 text-primary-foreground tabular-nums"><AnimatedNumber value={unsorted.length} /></span>}
            />
          )}
          {home && <ProcessAllButton codes={courses.filter((e) => !e.course.archived).map((e) => e.course.code)} />}
          {home && (
            <FindAllQuestionsButton codes={courses.filter((e) => !e.course.archived).map((e) => e.course.code)} label="Find questions in every topic with AI" />
          )}
          {home && (
            <AskButton disabled={!live.length} label="Ask about every topic" onOpen={() => openView("ask")} />
          )}
          {isDesktop() && (
            <IconButton
              icon={FolderOpen}
              label={open ? `Open ${open.course.code} in File Explorer` : "Open The Observatory in File Explorer"}
              hint={open ? `${folder}/${open.course.code}` : folder}
              className="hover:bg-primary/10 hover:text-primary"
              action={async () => {
                await revealVaultPath(open ? `${folder}/${open.course.code}` : folder).catch((err: unknown) => toast.error("Could not open the folder", { description: errorText(err) }));
                return false;
              }}
            />
          )}
          {home && cards.length > 0 && <CardControls page="observatory" cards={cards} />}
          <IconButton icon={GraduationCap} label="Review" hint="Due and new cards (R)" action={() => (reviewing ? undefined : openView("review"))} />
          <Button size="sm" onClick={openNewCourse}>
            <Plus aria-hidden="true" /> New topic
          </Button>
        </div>
      </header>

      {browsing && (
        <GlideEffect
          role="tablist"
          aria-label="Observatory sections"
          className="flex w-fit glass-card p-0.5 rounded-lg [--cd-glide-bg:hsl(var(--primary))] [--cd-glide-shadow:none] [--cd-glide-radius:0.375rem]"
        >
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => t.id !== tab && show(replacePlace({ section: t.id, scroll: undefined }))}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${tab === t.id ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              {t.label}
            </button>
          ))}
        </GlideEffect>
      )}

      <DropZone courseHint={open && browsing && tab === "courses" ? open.course.code : undefined} box={home} />

      <m.div key={reviewing ? "review" : inbox ? "inbox" : asking ? "ask" : tab === "deepsky" ? "deepsky" : open ? "course" : "grid"} initial={still ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}>
        {reviewing ? (
          <ReviewView
            courses={courses.map((e) => e.course)}
            initialFilter={place.reviewCode}
            onClose={back}
          />
        ) : inbox ? (
          <InboxView courses={courses.map((e) => e.course)} onClose={back} />
        ) : asking ? (
          <div className="space-y-3">
            <IconButton icon={ArrowLeft} label="Back" variant="ghost" onClick={back} />
            <div className="observatory-panel">
              <AskWorkspace scopeId={ALL_TOPICS} courses={live} label="Ask about every topic" />
            </div>
          </div>
        ) : tab === "deepsky" ? (
          <DeepSkyView courses={courses.map((e) => e.course)} />
        ) : open ? (
          <CoursePage key={`${open.course.code}-${visit}`} entry={open} initialTab={place.tab} initialTopic={place.topic} initialResource={place.pdf ? { ...place.spot, pdf: place.pdf } : undefined} onBack={back} />
        ) : loading ? (
          <div role="status" aria-label="Loading topics" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="glass-card p-4">
                <SkeletonLines count={3} />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="glass-card p-8 text-center text-sm text-destructive">Could not load topics: {error.message}</div>
        ) : courses.length === 0 ? (
          <div className="glass-card p-8 text-center space-y-4">
            <p className="text-muted-foreground">No topics yet. Create one, or import a University of Waterloo course outline.</p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={openNewCourse}>New topic</Button>
              <OutlineButton variant="outline" onOutline={importOutline}>
                Import outline
              </OutlineButton>
            </div>
          </div>
        ) : visible.length === 0 ? (
          <div className="glass-card p-8 text-center text-muted-foreground">All topics are archived</div>
        ) : (
          <div className="space-y-3">
            <FileSearch codes={courses.filter((e) => !e.course.archived).map((e) => e.course.code)} label="Search files in every topic" />
            <CardGrid page="observatory" cards={cards} />
          </div>
        )}
      </m.div>

      {dialog && <CourseDialog initial={dialog.initial} topics={dialog.topics} onClose={() => setDialog(null)} />}
      {merge && <OutlineMergeDialog course={merge.course} outline={merge.outline} onClose={() => setMerge(null)} />}
    </div>
  );
}
