import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { m } from "framer-motion";
import { ArrowLeft, Flame, FolderOpen, GraduationCap, Inbox, Plus } from "lucide-react";
import { toast } from "sonner";
import { GlideEffect } from "@/components/crystal/GlideEffect";
import { Button } from "@/components/ui/button";
import { SkeletonLines } from "@/components/ui/dashboard-skeletons";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useShortcut } from "@/hooks/useShortcut";
import { useAppActivity } from "@/lib/appActivity";
import { appUi, useAppUi } from "@/lib/appUi";
import { HABIT_COLORS } from "@/lib/habits";
import { isDesktop } from "@/lib/platform";
import { toLocalDateStr } from "@/lib/utils";
import { revealVaultPath } from "@/lib/vaultNative";
import { ALL_TOPICS } from "./askChats";
import { AskButton } from "./AskButton";
import { AskWorkspace } from "./AskWorkspace";
import { CourseDialog, type CourseDraft } from "./CourseDialog";
import { CoursePage } from "./CoursePage";
import { DEEP_SKY } from "./deepsky/deepsky";
import { DeepSkyView } from "./deepsky/DeepSkyView";
import { DropZone } from "./DropZone";
import { errorText } from "./errorText";
import { FileSearch } from "./FileSearch";
import { IconAction } from "./IconAction";
import { checkIdle, releaseFocus, startFocusLogging, studyActivity } from "./focus";
import { FindAllQuestionsButton } from "./FindQuestions";
import { InboxView } from "./InboxView";
import { isCourse, outlineToCourse, plural, type Course, type Topic } from "./model";
import type { ParsedOutline } from "./outline";
import { OutlineButton } from "./OutlineButton";
import { OutlineMergeDialog } from "./OutlineMergeDialog";
import { enterPlace, goBack, goForward, here, keepScroll, replacePlace, resetPlaces, restoreScroll, useCanGoForward, type Place } from "./places";
import { ProcessAllButton } from "./ProcessAllButton";
import { useResources } from "./resources/ingest";
import { ReviewView } from "./ReviewView";
import { useObservatorySettings } from "./settings";
import { studyStats } from "./stats";
import { useCourses, useProgress, useTopics, type CourseEntry } from "./useObservatory";

interface DialogState {
  initial: Partial<CourseDraft>;
  topics?: Topic[];
}

const DAY = 86_400_000;
const TABS = [
  { id: "courses", label: "Topics" },
  { id: "deepsky", label: "Deep Sky" },
] as const;

function nextExamLabel(course: Course): string | null {
  if (!isCourse(course)) return null;
  const exam = course.exams.find((x) => !x.done && x.date);
  if (!exam?.date) return null;
  const days = Math.round((Date.parse(exam.date) - Date.parse(toLocalDateStr())) / DAY);
  if (days < 0) return "Exam date passed";
  return days === 0 ? "Next exam today" : `Next exam in ${days} day${days === 1 ? "" : "s"}`;
}

function CourseCard({ entry, onOpen }: { entry: CourseEntry; onOpen: () => void }) {
  const { course } = entry;
  const { topics } = useTopics(course.code);
  const exam = nextExamLabel(course);
  return (
    <button type="button" onClick={onOpen} className={`glass-card glass-card-hover p-4 text-left space-y-1.5 w-full ${course.archived ? "!border-2 !border-dotted !border-muted-foreground/60" : ""}`}>
      <div className="flex items-center gap-2">
        <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: course.color }} aria-hidden="true" />
        <span className="font-semibold">{course.code}</span>
        <span className="text-xs text-muted-foreground ml-auto">{course.archived ? "Archived" : isCourse(course) && course.term}</span>
      </div>
      <p className="text-sm truncate">{course.name}</p>
      <p className="text-xs text-muted-foreground">
        {plural(topics.length, "subtopic")}
        {exam && ` · ${exam}`}
      </p>
    </button>
  );
}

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
      <span className="flex items-center gap-1 text-sm" aria-label={`Streak: ${stats.streak} day${stats.streak === 1 ? "" : "s"}`}>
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
  const nextColor = () => HABIT_COLORS.find((c) => !used.has(c)) ?? HABIT_COLORS[0];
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
            <IconAction
              icon={Inbox}
              label={`_inbox, ${unsorted.length} unsorted`}
              hint="PDFs that still need a topic"
              action={() => openView("inbox")}
              badge={<span className="absolute -right-1 -top-1 rounded-full bg-primary px-1 text-[10px] font-semibold leading-4 text-primary-foreground tabular-nums"><AnimatedNumber value={unsorted.length} /></span>}
            />
          )}
          {!open && browsing && tab === "courses" && <ProcessAllButton codes={courses.filter((e) => !e.course.archived).map((e) => e.course.code)} />}
          {!open && browsing && tab === "courses" && (
            <FindAllQuestionsButton codes={courses.filter((e) => !e.course.archived).map((e) => e.course.code)} label="Find questions in every topic with AI" />
          )}
          {!open && browsing && tab === "courses" && (
            <AskButton disabled={!live.length} label="Ask about every topic" onOpen={() => openView("ask")} />
          )}
          {isDesktop() && (
            <IconAction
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
          <IconAction icon={GraduationCap} label="Review" hint="Due and new cards (R)" action={() => (reviewing ? undefined : openView("review"))} />
          <IconAction icon={Plus} label="New topic" hint="N" variant="default" action={openNewCourse} />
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

      <DropZone courseHint={open && browsing && tab === "courses" ? open.course.code : undefined} box={!open && browsing && tab === "courses"} />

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
            <Button variant="ghost" size="sm" onClick={back}>
              <ArrowLeft className="mr-1 h-4 w-4" /> Back
            </Button>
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
          <div className="observatory-panel grid content-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map((e) => (
              <CourseCard key={e.course.code} entry={e} onOpen={() => show(enterPlace({ section: "courses", code: e.course.code }))} />
            ))}
          </div>
          </div>
        )}
      </m.div>

      {dialog && <CourseDialog initial={dialog.initial} topics={dialog.topics} onClose={() => setDialog(null)} />}
      {merge && <OutlineMergeDialog course={merge.course} outline={merge.outline} onClose={() => setMerge(null)} />}
    </div>
  );
}
