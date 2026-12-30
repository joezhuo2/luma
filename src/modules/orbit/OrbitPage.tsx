import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { toast } from "sonner";
import {
  AlertTriangle,
  BookOpen,
  CalendarCheck,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Download,
  Flame,
  Lightbulb,
  ListChecks,
  Loader2,
  Minus,
  Sparkles,
  Timer,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { GlassTip } from "@/components/ui/glass-tooltip";
import { GlideEffect } from "@/components/crystal/GlideEffect";
import { FocusBars, FocusMonthBars, MoneyBars, TaskOrbit } from "@/modules/orbit/OrbitCharts";
import { FocusPie } from "@/modules/orbit/FocusPie";
import { MoodCard } from "@/modules/orbit/MoodCard";
import { MoodYear } from "@/modules/orbit/MoodYear";
import { DayDraftCard } from "@/modules/orbit/DayDraftCard";
import { FinishedCard } from "@/modules/orbit/FinishedCard";
import { SleepCard } from "@/modules/orbit/SleepCard";
import { StudyCard } from "@/modules/orbit/StudyCard";
import { useFinishedMarkdown } from "@/modules/orbit/useFinished";
import { useStudyMarkdown, withSection } from "@/modules/orbit/useOrbitStudy";
import { useIsInstalled } from "@/lib/installedModules";
import { TodayCard } from "@/modules/orbit/TodayCard";
import { OrbitHistoryError, useNow, useOrbitReview, type OrbitReviewResult } from "@/hooks/useOrbitReview";
import { useCreateNote, vaultErrorCode } from "@/hooks/useVault";
import { useShortcut } from "@/hooks/useShortcut";
import { useAppActivity } from "@/lib/appActivity";
import {
  REFLECTION_PROMPTS,
  REVIEW_KINDS,
  TREND_WINDOW,
  agendaDayLabel,
  exportPath,
  formatClockTime,
  formatEstimateDiff,
  formatMinutes,
  budgetUsed,
  formatMoney,
  formatTrendValue,
  inProgressPeriod,
  kindLabel,
  latestReadyPeriod,
  monthLabel,
  periodLabel,
  promptLabel,
  shiftPeriod,
  toMarkdown,
  unitOf,
  weekOfPeriod,
  type AgendaItem,
  type Reflection,
  type ReflectionPrompt,
  type Review,
  type ReviewKind,
  type ReviewPeriod,
  type Trend,
} from "@/lib/orbitReview";
import { orbitStore, useOrbitStore } from "@/lib/orbitStore";
import { useStored } from "@/modules/jobs/stored";

/** Length of each half of the Weekly/Monthly/Yearly fade: out, then in. Matches .orbit-view in index.css. */
const VIEW_FADE_MS = 200;

/** Names shown before the "+N more" button. */
const NAMES_SHOWN = 5;

interface Target {
  kind: ReviewKind;
  /** 0 is the newest ready review; -1 the one before; 1 the period still in progress. */
  offset: number;
}

interface Shown {
  kind: ReviewKind;
  period: ReviewPeriod;
  result: OrbitReviewResult;
}

/* ------------------------------------------------------------------ *
 * Small pieces
 * ------------------------------------------------------------------ */

function CardTitle({ icon: Icon, children, aside }: { icon: React.ElementType; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 mb-3">
      <h2 className="orbit-card-title">
        <Icon className="w-3.5 h-3.5" aria-hidden="true" />
        {children}
      </h2>
      {aside}
    </div>
  );
}

/** A list of names, the first few shown and the rest behind "+N more". */
function NameList({ names, empty }: { names: string[]; empty: string }) {
  const [open, setOpen] = useState(false);
  if (!names.length) return <p className="orbit-empty">{empty}</p>;
  const shown = open ? names : names.slice(0, NAMES_SHOWN);
  const hidden = names.length - NAMES_SHOWN;
  return (
    <ul className="orbit-names">
      {shown.map((name, i) => (
        <GlassTip key={`${name}-${i}`} label={name} tone="orbit">
          <li className="truncate">{name}</li>
        </GlassTip>
      ))}
      {hidden > 0 && (
        <li>
          <button type="button" className="orbit-more" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {open ? "Show less" : `+${hidden} more`}
          </button>
        </li>
      )}
    </ul>
  );
}

function Stat({ value, label, tone }: { value: string; label: string; tone?: "ice" | "mauve" }) {
  return (
    <div>
      <div className={`orbit-stat ${tone === "mauve" ? "orbit-stat-mauve" : ""}`}>{value}</div>
      <div className="orbit-stat-label">{label}</div>
    </div>
  );
}

/** ▲/▼ with the change, coloured by whether the change is good news. */
function Delta({ trend, against, unit }: { trend: Trend; against: number; unit: string }) {
  const diff = trend.value - against;
  const good = diff === 0 ? null : diff > 0 === trend.higherIsBetter;
  const Icon = diff > 0 ? TrendingUp : diff < 0 ? TrendingDown : Minus;
  return (
    <GlassTip label={`vs ${unit}: ${formatTrendValue(trend, against)}`} tone="orbit">
      <span className={`orbit-delta ${good === null ? "" : good ? "orbit-delta-good" : "orbit-delta-bad"}`}>
        <Icon className="w-3 h-3" aria-hidden="true" />
        {diff === 0 ? "same" : formatTrendValue(trend, Math.abs(diff))}
        <span className="sr-only"> {diff > 0 ? "up" : diff < 0 ? "down" : ""} vs {unit}</span>
      </span>
    </GlassTip>
  );
}

/* ------------------------------------------------------------------ *
 * Cards
 * ------------------------------------------------------------------ */

function TasksCard({ review }: { review: Review }) {
  const { stats } = review;
  return (
    <section className="orbit-card md:col-span-2" aria-labelledby="orbit-tasks">
      <CardTitle icon={ListChecks}>
        <span id="orbit-tasks">Tasks</span>
      </CardTitle>
      <div className="flex items-center gap-5 mb-4">
        <TaskOrbit done={stats.done} added={stats.added} />
        <div className="flex gap-8">
          <Stat value={String(stats.done)} label="completed" />
          <Stat value={String(stats.added)} label="added" tone="mauve" />
        </div>
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <h3 className="orbit-subhead orbit-subhead-ice">Completed</h3>
          <NameList names={review.completedTitles} empty="Nothing ticked off." />
        </div>
        <div>
          <h3 className="orbit-subhead orbit-subhead-mauve">Added</h3>
          <NameList names={review.addedTitles} empty="No new tasks." />
        </div>
      </div>
    </section>
  );
}

function FocusCard({ review }: { review: Review }) {
  const kind = review.period.kind;
  return (
    <section className="orbit-card" aria-labelledby="orbit-focus">
      <CardTitle icon={Flame}>
        <span id="orbit-focus">Focus</span>
      </CardTitle>
      <div className="flex gap-6 mb-3 flex-wrap">
        <Stat value={formatMinutes(review.stats.focusMinutes)} label="total" />
        <Stat value={formatMinutes(review.focusPerDay)} label="per day" tone="mauve" />
        {kind !== "weekly" && <Stat value={formatMinutes(review.focusPerWeek)} label="per week" tone="mauve" />}
        {kind === "yearly" && <Stat value={formatMinutes(review.focusPerMonth)} label="per month" tone="mauve" />}
      </div>
      {kind === "yearly" ? <FocusMonthBars months={review.focusByMonth} /> : <FocusBars days={review.focusByDay} />}
      {review.focusByTask.length > 0 && <FocusPie slices={review.focusByTask} />}
    </section>
  );
}

function MoneyCard({ review }: { review: Review }) {
  const { stats, previous } = review;
  const unit = unitOf(review.period.kind);
  const net = stats.income - stats.expenses;
  const spendDiff = stats.expenses - previous.expenses;
  return (
    <section className="orbit-card" aria-labelledby="orbit-money">
      <CardTitle icon={Wallet}>
        <span id="orbit-money">Money</span>
      </CardTitle>
      <div className="flex items-baseline gap-2 mb-1">
        <span data-private className={`orbit-stat ${net < 0 ? "orbit-stat-rust" : ""}`}>
          {net >= 0 ? "+" : "−"}
          {formatMoney(Math.abs(net))}
        </span>
        <span className="orbit-stat-label">net</span>
      </div>
      <p data-private className="text-xs text-muted-foreground mb-2 tabular-nums">
        {formatMoney(stats.income)} in · {formatMoney(stats.expenses)} out ·{" "}
        <span className={spendDiff > 0 ? "orbit-text-rust" : spendDiff < 0 ? "orbit-text-ice" : ""}>
          spending {spendDiff === 0 ? "level" : `${spendDiff > 0 ? "up" : "down"} ${formatMoney(Math.abs(spendDiff))}`} vs last {unit}
        </span>
      </p>
      <MoneyBars income={stats.income} expenses={stats.expenses} prevIncome={previous.income} prevExpenses={previous.expenses} unit={unit} />
      <div className="orbit-legend" aria-hidden="true">
        <span><i className="orbit-swatch orbit-swatch-prev" /> last {unit}</span>
        <span><i className="orbit-swatch" /> this {unit}</span>
      </div>
      {review.budgets && review.budgets.length > 0 && (
        <ul aria-label="Budgets" className="mt-3 space-y-1 text-xs tabular-nums">
          {review.budgets.map((b) => {
            const pct = budgetUsed(b);
            return (
              <li key={b.name} className={`flex items-baseline justify-between gap-2 ${pct >= 100 ? "orbit-text-rust" : "text-muted-foreground"}`}>
                <span className="truncate">{b.name}</span>
                <span data-private>
                  {formatMoney(b.spent)} of {formatMoney(b.budget)} · {pct}%
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function TrendsCard({ review }: { review: Review }) {
  const kind = review.period.kind;
  const unit = unitOf(kind);
  return (
    <section className="orbit-card" aria-labelledby="orbit-trends">
      <CardTitle icon={Sparkles}>
        <span id="orbit-trends">Trends</span>
      </CardTitle>
      <div className="orbit-trend-head" aria-hidden="true">
        <span />
        <span>vs last {unit}</span>
        <span>vs {TREND_WINDOW[kind]}-{unit} avg</span>
      </div>
      <ul className="orbit-trends">
        {review.trends.map((t) => (
          <li key={t.id}>
            <span className="min-w-0">
              <span className="block text-xs text-muted-foreground truncate">{t.label}</span>
              <AnimatedNumber className="block text-sm font-semibold" value={t.value} format={(n) => formatTrendValue(t, Number.isInteger(t.value) ? Math.round(n) : n)} />
            </span>
            <Delta trend={t} against={t.previous} unit={`last ${unit}`} />
            <Delta trend={t} against={t.average} unit={`${TREND_WINDOW[kind]}-${unit} average`} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function InsightsCard({ review }: { review: Review }) {
  return (
    <section className="orbit-card" aria-labelledby="orbit-insights">
      <CardTitle icon={Lightbulb}>
        <span id="orbit-insights">Insights</span>
      </CardTitle>
      <ul className="space-y-2 text-sm">
        {review.insights.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  );
}

function EstimatesCard({ review }: { review: Review }) {
  const unit = unitOf(review.period.kind);
  return (
    <section className="orbit-card" aria-labelledby="orbit-estimates">
      <CardTitle icon={Timer}>
        <span id="orbit-estimates">Estimates vs actual</span>
      </CardTitle>
      <ul className="space-y-2">
        {review.estimates.map((e) => (
          <li key={e.key} className="flex items-center justify-between gap-3 min-w-0">
            <span className="flex items-center gap-2 min-w-0">
              {e.color && <span className="orbit-habit-dot" style={{ background: e.color }} aria-hidden="true" />}
              <span className="min-w-0">
                <span className="block truncate text-sm">{e.label}</span>
                <span className="block text-xs text-muted-foreground tabular-nums">
                  {e.tasks} {e.tasks === 1 ? "task" : "tasks"} · {formatMinutes(e.estimateMinutes)} estimated · {formatMinutes(e.actualMinutes)} focused
                </span>
              </span>
            </span>
            <GlassTip
              label={formatEstimateDiff(e)}
              hint={`Average ${e.avgDiffMinutes > 0 ? "over-run" : e.avgDiffMinutes < 0 ? "under-run" : "difference"} per task this ${unit}`}
              tone="orbit"
            >
              <span
                className={`text-sm font-semibold tabular-nums shrink-0 ${e.avgDiffMinutes > 0 ? "orbit-text-rust" : e.avgDiffMinutes < 0 ? "orbit-text-ice" : ""}`}
                tabIndex={0}
              >
                {formatEstimateDiff(e)}
              </span>
            </GlassTip>
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-muted-foreground mt-3">Completed tasks with an estimate and Pomodoro focus logged to them.</p>
    </section>
  );
}

function HabitsCard({
  review,
  inProgress,
  note,
  onNote,
}: {
  review: Review;
  inProgress: boolean;
  note: string;
  onNote: (note: string) => void;
}) {
  const unit = unitOf(review.period.kind);
  const endLabel = inProgress ? "today" : `on ${agendaDayLabel(review.period.end)}`;
  return (
    <section className="orbit-card md:col-span-3" aria-labelledby="orbit-habits">
      <CardTitle
        icon={CalendarCheck}
        aside={
          <GlassTip label={`${review.stats.habitRate}% of habit days done`} hint={`Across every habit this ${unit}`} tone="orbit">
            <span className="orbit-stat orbit-stat-sm" tabIndex={0}>
              {review.stats.habitRate}%
            </span>
          </GlassTip>
        }
      >
        <span id="orbit-habits">Habits</span>
      </CardTitle>
      <div className="orbit-habit-head" aria-hidden="true">
        <span>Habit</span>
        <span>Done</span>
        <span />
        <span>Longest</span>
        <span>{inProgress ? "Now" : "At end"}</span>
      </div>
      <ul className="orbit-habit-list">
        {review.habits.map((h) => (
          <li key={h.id} className="orbit-habit-line">
            <span className="flex items-center gap-2 min-w-0">
              <span className="orbit-habit-dot" style={{ background: h.color }} aria-hidden="true" />
              <GlassTip label={h.name} tone="orbit">
                <span className="truncate text-sm">{h.name}</span>
              </GlassTip>
            </span>
            <span className="text-sm tabular-nums text-foreground/90">
              <AnimatedNumber value={h.done} />/{h.active}
              <span className="sr-only"> days</span>
            </span>
            <GlassTip label={`${h.rate}%`} hint={`${h.done} of ${h.active} ${h.active === 1 ? "day" : "days"} this ${unit}`} tone="orbit">
              <span className="orbit-habit-bar" role="img" aria-label={`${h.rate}% done`} tabIndex={0}>
                <span className="graph-glide" style={{ width: `${h.rate}%`, background: h.color, color: h.color }} />
              </span>
            </GlassTip>
            <GlassTip label={`${h.longest} ${h.longest === 1 ? "day" : "days"}`} hint={`Longest streak this ${unit}`} tone="orbit">
              <span className="orbit-habit-streak" tabIndex={0}>
                <Flame className="w-3 h-3" aria-hidden="true" />
                {h.longest}
              </span>
            </GlassTip>
            <GlassTip label={`${h.streakAtEnd} ${h.streakAtEnd === 1 ? "day" : "days"}`} hint={`Streak ${endLabel}`} tone="orbit">
              <span className={`orbit-habit-streak ${h.streakAtEnd ? "orbit-habit-streak-live" : ""}`} tabIndex={0}>
                {h.streakAtEnd}
              </span>
            </GlassTip>
          </li>
        ))}
      </ul>
      {!inProgress && (
        <div className="mt-4">
          <label className="text-xs text-muted-foreground" htmlFor="orbit-habit-note">
            Habit note (optional)
          </label>
          <textarea
            id="orbit-habit-note"
            value={note}
            onChange={(e) => onNote(e.target.value)}
            rows={2}
            maxLength={1000}
            placeholder={`How did your habits go this ${unit}?`}
            className="orbit-textarea mt-1"
          />
          <p className="text-[11px] text-muted-foreground mt-1">Goes into the review when you export it.</p>
        </div>
      )}
    </section>
  );
}

function VaultCard({ review, unavailable }: { review: Review; unavailable: boolean }) {
  return (
    <section className="orbit-card" aria-labelledby="orbit-vault">
      <CardTitle icon={BookOpen}>
        <span id="orbit-vault">Vault notes</span>
      </CardTitle>
      {unavailable ? (
        <p className="orbit-empty">The vault isn't connected, so new notes can't be counted. Set it up in Settings.</p>
      ) : (
        <>
          <Stat value={String(review.stats.notes)} label={`${review.stats.notes === 1 ? "note" : "notes"} added`} />
          <div className="mt-3">
            <NameList names={review.noteTitles} empty="No new notes." />
          </div>
        </>
      )}
    </section>
  );
}

function AgendaRow({ item }: { item: AgendaItem }) {
  return (
    <li className="orbit-agenda-row">
      <span className={`orbit-agenda-dot ${item.kind === "task" ? "orbit-agenda-dot-task" : ""}`} aria-hidden="true" />
      <span className="orbit-agenda-time">{item.time ? formatClockTime(item.time) : item.kind === "task" ? "Task" : "All day"}</span>
      <GlassTip label={item.title} hint={item.repeats ? "Repeats" : undefined} tone="orbit">
        <span className="truncate">
          {item.title}
          {item.repeats && <span className="orbit-agenda-tag">repeats</span>}
        </span>
      </GlassTip>
    </li>
  );
}

/** A group of agenda rows, the first few shown and the rest behind "+N more". */
function AgendaGroup({ label, items, cap }: { label: string; items: AgendaItem[]; cap: number }) {
  const [open, setOpen] = useState(false);
  const shown = open ? items : items.slice(0, cap);
  const hidden = items.length - cap;
  return (
    <div className="orbit-agenda-group">
      <h3 className="orbit-subhead">{label}</h3>
      {items.length ? (
        <ul className="space-y-1">
          {shown.map((item, i) => (
            <AgendaRow key={`${item.day}-${item.title}-${i}`} item={item} />
          ))}
          {hidden > 0 && (
            <li>
              <button type="button" className="orbit-more" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
                {open ? "Show less" : `+${hidden} more`}
              </button>
            </li>
          )}
        </ul>
      ) : (
        <p className="orbit-empty">Clear.</p>
      )}
    </div>
  );
}

function AgendaCard({ review, calendarConnected, wide }: { review: Review; calendarConnected: boolean; wide?: boolean }) {
  const kind = review.period.kind;
  const unit = unitOf(kind);
  const wideGrid = kind !== "weekly";
  const groups = useMemo(() => {
    const map = new Map<string, AgendaItem[]>();
    for (const item of review.agenda) {
      const key =
        kind === "yearly" ? monthLabel(item.day) : kind === "monthly" ? `Week ${weekOfPeriod(review.next, item.day)}` : agendaDayLabel(item.day);
      map.set(key, [...(map.get(key) ?? []), item]);
    }
    return [...map.entries()];
  }, [review.agenda, review.next, kind]);

  return (
    <section className={`orbit-card ${wide ? "md:col-span-3" : "md:col-span-2"}`} aria-labelledby="orbit-agenda">
      <CardTitle
        icon={CalendarRange}
        aside={<span className="text-xs text-muted-foreground">{periodLabel(review.next)}</span>}
      >
        <span id="orbit-agenda">Next {unit}</span>
      </CardTitle>
      {!calendarConnected && (
        <p className="orbit-empty mb-2">Google Calendar isn't connected, so only tasks are listed.</p>
      )}
      {groups.length ? (
        <div className={`grid gap-4 ${wideGrid ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-2"}`}>
          {groups.map(([label, items]) => (
            <AgendaGroup key={label} label={label} items={items} cap={kind === "monthly" ? 4 : 3} />
          ))}
        </div>
      ) : (
        <p className="orbit-empty">Nothing scheduled yet. Open skies.</p>
      )}
    </section>
  );
}

function ReflectionCard({ review, habitNote }: { review: Review; habitNote: string }) {
  const [{ prompt, note }, setDraft] = useStored<{ prompt: ReflectionPrompt | null; note: string }>(
    `luna-orbit-reflection:${review.period.kind}-${review.period.key}`,
    { prompt: null, note: "" },
  );
  const [confirm, setConfirm] = useState(false);
  const create = useCreateNote();
  const study = useStudyMarkdown(review.period, useIsInstalled("observatory"));
  const finished = useFinishedMarkdown(review.period, review);
  const path = exportPath(review.period);
  const kind = review.period.kind;

  const write = (overwrite: boolean) => {
    const reflection: Reflection = { prompt, note, habitNote };
    create.mutate(
      { path, content: withSection(withSection(toMarkdown(review, reflection), finished.markdown), study.markdown), overwrite },
      {
        onSuccess: (res) => {
          setConfirm(false);
          toast.success(res.created ? "Review exported" : "Review replaced", { description: res.path });
        },
        onError: (err) => {
          if (!overwrite && vaultErrorCode(err) === "conflict") {
            setConfirm(true);
            return;
          }
          setConfirm(false);
          toast.error("Could not export the review", { description: err.message });
        },
      },
    );
  };

  return (
    <section className="orbit-card flex flex-col" aria-labelledby="orbit-reflect">
      <CardTitle icon={Sparkles}>
        <span id="orbit-reflect">Reflect &amp; export</span>
      </CardTitle>
      <p className="text-xs text-muted-foreground mb-2">Optional. Pick a prompt, add a note, or skip both.</p>
      <div className="flex flex-wrap gap-1.5 mb-2" role="radiogroup" aria-label="Reflection prompt">
        {REFLECTION_PROMPTS.map((p) => (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={prompt === p}
            onClick={() => setDraft((cur) => ({ ...cur, prompt: cur.prompt === p ? null : p }))}
            className={`orbit-chip ${prompt === p ? "orbit-chip-on" : ""}`}
          >
            {promptLabel(p, kind)}
          </button>
        ))}
      </div>
      <label className="sr-only" htmlFor="orbit-note">
        Reflection note
      </label>
      <textarea
        id="orbit-note"
        value={note}
        onChange={(e) => setDraft((cur) => ({ ...cur, note: e.target.value }))}
        rows={3}
        maxLength={2000}
        placeholder={prompt ? `${promptLabel(prompt, kind)}…` : "A small note…"}
        className="orbit-textarea flex-1 min-h-[72px]"
      />
      <button type="button" className="orbit-button mt-3" onClick={() => write(false)} disabled={create.isPending || finished.loading}>
        {create.isPending ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Download className="w-4 h-4" aria-hidden="true" />}
        Export to vault
      </button>
      <GlassTip label={path} hint="Vault path" tone="orbit">
        <p className="mt-1.5 text-[11px] text-muted-foreground truncate">{path}</p>
      </GlassTip>

      <AlertDialog open={confirm} onOpenChange={(open) => !create.isPending && setConfirm(open)}>
        <AlertDialogContent className="orbit-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Replace the existing review?</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="orbit-path">{path}</span> is already in your vault. Overwriting replaces the whole note, including anything you
              added to it in Obsidian.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="orbit-button-ghost" disabled={create.isPending}>
              Keep it
            </AlertDialogCancel>
            <AlertDialogAction
              className="orbit-button orbit-button-danger"
              disabled={create.isPending}
              onClick={(e) => {
                e.preventDefault();
                write(true);
              }}
            >
              {create.isPending && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              Overwrite
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function OrbitSkeleton() {
  return (
    <div className="grid gap-4 md:grid-cols-3" role="status" aria-busy="true" aria-label="Loading the review">
      {[2, 1, 1, 1, 1, 2, 1].map((span, i) => (
        <div key={i} aria-hidden="true" className={`orbit-card orbit-skeleton ${span === 2 ? "md:col-span-2" : ""}`}>
          <div className="orbit-skeleton-bar w-24 mb-4" />
          <div className="orbit-skeleton-bar w-16 h-7 mb-3" />
          <div className="orbit-skeleton-bar w-full h-16" />
        </div>
      ))}
      <span className="sr-only">Loading the review</span>
    </div>
  );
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

/* ------------------------------------------------------------------ *
 * Page
 * ------------------------------------------------------------------ */

export default function OrbitPage() {
  const store = useOrbitStore();
  const { still } = useAppActivity();
  const now = useNow();
  // The Home card asks for this week so far, or for the Today card. Read once,
  // then cleared so a later visit opens normally.
  const [landing] = useState(() => store.landing);
  useEffect(() => orbitStore.land(null), []);

  // One step past the newest ready review is the period still running, until
  // it is ready itself.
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
    landing === "current" ? { kind: "weekly", offset: maxOffset.weekly } : { kind: store.view, offset: maxOffset[store.view] },
  );
  const [offsets, setOffsets] = useState<Record<ReviewKind, number>>(() => ({
    weekly: maxOffset.weekly,
    monthly: maxOffset.monthly,
    yearly: maxOffset.yearly,
  }));

  // Once a running period's review turns ready it is offset 0, so a view one
  // step past it would be the future: clamp.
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

  // Weekly and monthly load together, so the switch has their numbers ready.
  // The yearly review reads years of history, so it loads the first time it
  // is picked; the old view stays up, fading, until it is ready.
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

  // While switching, the old review fades out, then the new one fades in: its
  // cards if its data is in, otherwise the skeleton until it is.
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

  // The skeleton stands in until every source of the review is in; then the
  // cards fade in over it.
  const waiting = shown.result.loading;
  const wasWaiting = useRef(waiting);
  useEffect(() => {
    const was = wasWaiting.current;
    wasWaiting.current = waiting;
    if (was && !waiting && !still) fadeIn();
  }, [waiting, still, fadeIn]);

  const [habitNotes, setHabitNotes] = useStored<Record<string, string>>("luna-orbit-habit-notes", {});
  const { review, loading, historyError, vaultUnavailable, calendarConnected } = shown.result;
  const studyInstalled = useIsInstalled("observatory");

  // Seeing the newest review clears its ready badge.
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
        <div className="flex items-center gap-2">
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

      <div>
        <DayDraftCard />
        <TodayCard focusOnMount={landing === "today"} kind={target.kind === "weekly" ? "weekly" : "monthly"} />
      </div>

      <div className="orbit-view space-y-4" data-fade={fade ?? undefined}>
        {historyError && <HistoryBanner error={historyError} />}
        {loading ? (
          <OrbitSkeleton />
        ) : review ? (
          <>
            {empty && !historyError && (
              <p className="orbit-hint" data-fade-unit>
                {inProgress
                  ? `Nothing logged yet this ${unit}. Tasks you tick and focus runs show up here as they happen.`
                  : `No completions or focus time logged this ${unit}. The Orbit records them from v0.8.0 onward.`}
              </p>
            )}
            <div className="grid gap-4 md:grid-cols-3">
              {review.period.kind === "yearly" && <MoodYear key={review.period.key} review={review} showOnMount={toMoods} />}
              <TasksCard review={review} />
              <FocusCard review={review} />
              <FinishedCard key={`${review.period.kind}-${review.period.key}`} review={review} />
              <MoneyCard review={review} />
              <TrendsCard review={review} />
              {review.insights.length > 0 && <InsightsCard review={review} />}
              {review.period.kind !== "yearly" && (
                <MoodCard
                  review={review}
                  onYear={() => {
                    go({ kind: "yearly", offset: offsets.yearly });
                    setToMoods(true);
                  }}
                />
              )}
              <SleepCard review={review} />
              {studyInstalled && <StudyCard review={review} />}
              <VaultCard review={review} unavailable={vaultUnavailable} />
              {review.estimates.length > 0 && <EstimatesCard review={review} />}
              {review.habits.length > 0 && (
                <HabitsCard
                  review={review}
                  inProgress={inProgress}
                  note={habitNotes[`${review.period.kind}-${review.period.key}`] ?? ""}
                  onNote={(n) => setHabitNotes((cur) => ({ ...cur, [`${review.period.kind}-${review.period.key}`]: n }))}
                />
              )}
              {/* With no Reflect card, the agenda fills its row. */}
              <AgendaCard review={review} calendarConnected={calendarConnected} wide={inProgress} />
              {!inProgress && <ReflectionCard
                  key={`${review.period.kind}-${review.period.key}`}
                  review={review}
                  habitNote={habitNotes[`${review.period.kind}-${review.period.key}`] ?? ""}
                />}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
