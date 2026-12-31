import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ChevronLeft, ChevronRight } from "lucide-react";
import { CardControls } from "@/components/cards/CardControls";
import { CardGrid } from "@/components/cards/CardGrid";
import type { CardDef } from "@/components/cards/card";
import { GlideEffect } from "@/components/crystal/GlideEffect";
import { OrbitHistoryError, useNow, useOrbitReview, type OrbitReviewResult } from "@/hooks/useOrbitReview";
import { useShortcut } from "@/hooks/useShortcut";
import { useAppActivity } from "@/lib/appActivity";
import { useIsInstalled } from "@/lib/installedModules";
import {
  REVIEW_KINDS,
  inProgressPeriod,
  kindLabel,
  latestReadyPeriod,
  periodLabel,
  shiftPeriod,
  unitOf,
  type ReviewKind,
  type ReviewPeriod,
} from "@/lib/orbitReview";
import { orbitStore, useOrbitStore } from "@/lib/orbitStore";
import { DayDraftCard } from "@/modules/orbit/DayDraftCard";
import { TodayCard } from "@/modules/orbit/TodayCard";
import { HabitsCard } from "@/modules/orbit/HabitsCard";
import { MoodYearCard } from "@/modules/orbit/MoodYear";
import { TasksCard } from "@/modules/orbit/TasksCard";
import { FocusCard } from "@/modules/orbit/FocusCard";
import { FinishedCard } from "@/modules/orbit/FinishedCard";
import { MoneyCard } from "@/modules/orbit/MoneyCard";
import { MoodCard } from "@/modules/orbit/MoodCard";
import { SleepCard } from "@/modules/orbit/SleepCard";
import { StudyCard } from "@/modules/orbit/StudyCard";
import { ReflectionCard } from "@/modules/orbit/ReflectionCard";
import { AgendaCard, EstimatesCard, HabitReviewCard, InsightsCard, NotesCard, TrendsCard } from "@/modules/orbit/ReviewLists";
import { orbitCards } from "@/modules/orbit/specs";
import { useOfferedDays } from "@/modules/orbit/useDayDraft";
import { useHasTopics } from "@/modules/orbit/useOrbitStudy";
import { OrbitPageContext, type OrbitPageView } from "@/modules/orbit/view";

const VIEW_FADE_MS = 200;

const CARDS = orbitCards({
  "day-draft": DayDraftCard,
  today: TodayCard,
  habits: HabitsCard,
  "mood-year": MoodYearCard,
  tasks: TasksCard,
  focus: FocusCard,
  finished: FinishedCard,
  money: MoneyCard,
  trends: TrendsCard,
  insights: InsightsCard,
  mood: MoodCard,
  sleep: SleepCard,
  study: StudyCard,
  notes: NotesCard,
  estimates: EstimatesCard,
  "habit-review": HabitReviewCard,
  agenda: AgendaCard,
  reflect: ReflectionCard,
}).map((card) => ({ ...card, settings: card.settings?.filter((f) => f.key !== "period") }));

interface Target {
  kind: ReviewKind;
  offset: number;
}

interface Shown {
  kind: ReviewKind;
  period: ReviewPeriod;
  result: OrbitReviewResult;
}

interface Has {
  draft: boolean;
  topics: boolean;
}

export function cardsFor({ result, period, inProgress, habitGrid }: Pick<OrbitPageView, "result" | "period" | "inProgress" | "habitGrid">, has: Has): CardDef[] {
  const { review, vaultUnavailable } = result;
  const yearly = period.kind === "yearly";
  const off: Record<string, boolean> = {
    "day-draft": !has.draft,
    "mood-year": !yearly,
    mood: yearly || vaultUnavailable,
    sleep: yearly,
    study: !has.topics,
    insights: !review?.insights.length,
    estimates: !review?.estimates.length,
    "habit-review": !review?.habits.length,
    reflect: inProgress,
  };
  return CARDS.filter((c) => !off[c.id]).map((c) => {
    if (c.id === "agenda" && inProgress) return { ...c, defaultSize: { w: 3, h: 2 } };
    if (c.id === "habits" && habitGrid === "monthly") return { ...c, defaultSize: { w: 3, h: 2 } };
    return c;
  });
}

function HistoryBanner({ error }: { error: Error }) {
  const missing = error instanceof OrbitHistoryError && error.missingTables;
  return (
    <div className="orbit-card orbit-banner" role="alert">
      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
      <div className="text-sm">
        {missing ? (
          <>
            <p className="font-medium">The Orbit's history tables aren't set up yet.</p>
            <p className="text-muted-foreground mt-0.5">
              Run <code className="orbit-path">supabase/migrations/0003_orbit_review.sql</code> in the Supabase SQL Editor, then reload. Tasks
              ticked off and focus runs are recorded from then on.
            </p>
          </>
        ) : (
          <>
            <p className="font-medium">Couldn't load completions and focus time.</p>
            <p className="text-muted-foreground mt-0.5">{error.message}</p>
          </>
        )}
      </div>
    </div>
  );
}

export default function OrbitPage() {
  const store = useOrbitStore();
  const { still } = useAppActivity();
  const now = useNow();
  const [landing] = useState(() => store.landing);
  useEffect(() => orbitStore.land(null), []);

  const running: Record<ReviewKind, ReviewPeriod | null> = {
    weekly: inProgressPeriod("weekly", now),
    monthly: inProgressPeriod("monthly", now),
    yearly: inProgressPeriod("yearly", now),
  };
  const maxOffset: Record<ReviewKind, number> = {
    weekly: running.weekly ? 1 : 0,
    monthly: running.monthly ? 1 : 0,
    yearly: running.yearly ? 1 : 0,
  };

  const [target, setTarget] = useState<Target>(() =>
    landing === "current" ? { kind: "weekly", offset: maxOffset.weekly } : { kind: store.view, offset: landing === "finished" ? 0 : maxOffset[store.view] },
  );
  const [offsets, setOffsets] = useState<Record<ReviewKind, number>>(() => ({
    weekly: maxOffset.weekly,
    monthly: maxOffset.monthly,
    yearly: maxOffset.yearly,
    [target.kind]: target.offset,
  }));

  const weeklyOffset = Math.min(offsets.weekly, maxOffset.weekly);
  const monthlyOffset = Math.min(offsets.monthly, maxOffset.monthly);
  const yearlyOffset = Math.min(offsets.yearly, maxOffset.yearly);
  const latest: Record<ReviewKind, ReviewPeriod> = {
    weekly: latestReadyPeriod("weekly", now),
    monthly: latestReadyPeriod("monthly", now),
    yearly: latestReadyPeriod("yearly", now),
  };
  const weeklyPeriod = useMemo(() => shiftPeriod(latest.weekly, weeklyOffset), [latest.weekly.key, weeklyOffset]); // eslint-disable-line react-hooks/exhaustive-deps
  const monthlyPeriod = useMemo(() => shiftPeriod(latest.monthly, monthlyOffset), [latest.monthly.key, monthlyOffset]); // eslint-disable-line react-hooks/exhaustive-deps
  const yearlyPeriod = useMemo(() => shiftPeriod(latest.yearly, yearlyOffset), [latest.yearly.key, yearlyOffset]); // eslint-disable-line react-hooks/exhaustive-deps

  const [yearlyWanted, setYearlyWanted] = useState(target.kind === "yearly");
  const weekly = useOrbitReview(weeklyPeriod);
  const monthly = useOrbitReview(monthlyPeriod);
  const yearly = useOrbitReview(yearlyPeriod, yearlyWanted);
  const views: Record<ReviewKind, Shown> = {
    weekly: { kind: "weekly", period: weeklyPeriod, result: weekly },
    monthly: { kind: "monthly", period: monthlyPeriod, result: monthly },
    yearly: { kind: "yearly", period: yearlyPeriod, result: yearly },
  };
  const live = views[target.kind];

  const [frozen, setFrozen] = useState<Shown | null>(null);
  const [fade, setFade] = useState<"out" | "in" | null>(null);
  const [outDone, setOutDone] = useState(true);
  const timer = useRef<number>();
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const [toMoods, setToMoods] = useState(false);
  const go = (next: Target) => {
    setToMoods(false);
    if (next.kind === target.kind && next.offset === target.offset) return;
    if (next.kind !== target.kind) orbitStore.setView(next.kind);
    if (next.kind === "yearly") setYearlyWanted(true);
    setFrozen((cur) => cur ?? live);
    setTarget(next);
    setOffsets((o) => ({ ...o, [next.kind]: next.offset }));
    window.clearTimeout(timer.current);
    if (still) {
      setFade(null);
      setOutDone(true);
      return;
    }
    setFade("out");
    setOutDone(false);
    timer.current = window.setTimeout(() => setOutDone(true), VIEW_FADE_MS);
  };

  useShortcut("orbit.cycleView", () => {
    const next = REVIEW_KINDS[(REVIEW_KINDS.indexOf(target.kind) + 1) % REVIEW_KINDS.length];
    go({ kind: next, offset: offsets[next] });
  });

  const fadeIn = useCallback(() => {
    window.clearTimeout(timer.current);
    setFade("in");
    timer.current = window.setTimeout(() => setFade(null), VIEW_FADE_MS);
  }, []);

  useEffect(() => {
    if (!frozen || !outDone) return;
    setFrozen(null);
    if (still) setFade(null);
    else fadeIn();
  }, [frozen, outDone, still, fadeIn]);

  const shown = frozen ?? live;

  const waiting = shown.result.loading;
  const wasWaiting = useRef(waiting);
  useEffect(() => {
    const was = wasWaiting.current;
    wasWaiting.current = waiting;
    if (was && !waiting && !still) fadeIn();
  }, [waiting, still, fadeIn]);

  const { review, loading, historyError, vaultUnavailable } = shown.result;
  const studyInstalled = useIsInstalled("observatory");
  const hasTopics = useHasTopics() && studyInstalled;
  const hasDraft = useOfferedDays().days.length > 0;

  const latestKey = latest[shown.kind].key;
  useEffect(() => {
    if (!frozen && review && shown.period.key === latestKey) orbitStore.markSeen(shown.kind, latestKey);
  }, [frozen, review, shown.kind, shown.period.key, latestKey]);

  const unit = unitOf(shown.kind);
  const atReady = Math.min(target.offset, maxOffset[target.kind]) === 0;
  const atNewest = target.offset >= maxOffset[target.kind];
  const runningKey = running[shown.kind]?.key;
  const inProgress = shown.period.key === runningKey;
  const empty = review && review.stats.done === 0 && review.stats.focusMinutes === 0;

  const seeYear = useRef(() => {});
  seeYear.current = () => {
    go({ kind: "yearly", offset: offsets.yearly });
    setToMoods(true);
  };
  const habitGrid = target.kind === "weekly" ? "weekly" : "monthly";
  const view: OrbitPageView = {
    result: shown.result,
    period: shown.period,
    inProgress,
    habitGrid,
    focusToday: landing === "today",
    toMoods,
    onYear: () => seeYear.current(),
  };
  const cards = useMemo(
    () => cardsFor({ result: { review, vaultUnavailable } as OrbitReviewResult, period: shown.period, inProgress, habitGrid }, { draft: hasDraft, topics: hasTopics }),
    [review, vaultUnavailable, shown.period, inProgress, habitGrid, hasDraft, hasTopics],
  );

  return (
    <div className="orbit-page space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight">
            <span className="text-foreground">The Orbit</span>
          </h1>
          <div className={`orbit-view flex items-center gap-2 mt-1`} data-fade={fade ?? undefined}>
            <p className="text-sm text-muted-foreground" data-fade-unit aria-live="polite">
              {kindLabel(shown.kind)} review · <span className="text-foreground/90">{periodLabel(shown.period)}</span>
              {inProgress && <span className="orbit-so-far"> · so far</span>}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <CardControls page="orbit" cards={cards} />
          <div className="orbit-stepper" role="group" aria-label={`Browse ${unit}s`}>
            <button
              type="button"
              className="orbit-icon-button"
              onClick={() => go({ kind: target.kind, offset: target.offset - 1 })}
              aria-label={`Previous ${unitOf(target.kind)}`}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              className="orbit-icon-button"
              onClick={() => go({ kind: target.kind, offset: 0 })}
              disabled={atReady}
              aria-label="Latest review"
            >
              <span className="text-xs font-medium px-1">Latest</span>
            </button>
            <button
              type="button"
              className="orbit-icon-button"
              onClick={() => go({ kind: target.kind, offset: target.offset + 1 })}
              disabled={atNewest}
              aria-label={`Next ${unitOf(target.kind)}`}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          <GlideEffect className="orbit-switch" role="tablist" aria-label="Review length">
            {REVIEW_KINDS.map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={target.kind === k}
                onClick={() => go({ kind: k, offset: offsets[k] })}
                className={`orbit-switch-option ${target.kind === k ? "orbit-switch-on" : ""}`}
              >
                {kindLabel(k)}
              </button>
            ))}
          </GlideEffect>
        </div>
      </header>

      <div className="orbit-view space-y-4" data-fade={fade ?? undefined}>
        {historyError && <HistoryBanner error={historyError} />}
        {loading && (
          <span role="status" className="sr-only">
            Loading the review
          </span>
        )}
        {!loading && empty && !historyError && (
          <p className="orbit-hint" data-fade-unit>
            {inProgress
              ? `Nothing logged yet this ${unit}. Tasks you tick and focus runs show up here as they happen.`
              : `No completions or focus time logged this ${unit}. The Orbit records them from v0.8.0 onward.`}
          </p>
        )}
        <OrbitPageContext.Provider value={view}>
          <CardGrid page="orbit" cards={cards} />
        </OrbitPageContext.Provider>
      </div>
    </div>
  );
}
