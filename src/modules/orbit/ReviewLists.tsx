import { useMemo } from "react";
import { BookOpen, CalendarCheck, CalendarRange, Flame, Lightbulb, Minus, Sparkles, Timer, TrendingDown, TrendingUp } from "lucide-react";
import { CardLine, CardSections } from "@/components/cards/CardFrame";
import { bodyPx, LINE_PX } from "@/components/cards/cardRows";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { GlassTip } from "@/components/ui/glass-tooltip";
import {
  agendaDayLabel,
  formatClockTime,
  formatEstimateDiff,
  formatMinutes,
  formatTrendValue,
  monthLabel,
  periodLabel,
  TREND_WINDOW,
  unitOf,
  weekOfPeriod,
  type AgendaItem,
  type Trend,
} from "@/lib/orbit/orbitReview";
import { openItem } from "@/lib/items/openItem";
import { noteRef } from "@/lib/items/items";
import { useStored } from "@/lib/data/stored";
import { itemsOf, MoreRows, NameList, rowsIn, Stat, STATS_PX } from "@/modules/orbit/bits";
import { OrbitFrame, reviewCard, type ReviewCardProps } from "@/modules/orbit/view";

export const HABIT_NOTES_KEY = "luna-orbit-habit-notes";

const TWO_LINE_PX = 44;
const COLUMNS = ["", "grid-cols-2 gap-6", "grid-cols-3 gap-6"];

function Delta({ trend, against, unit }: { trend: Trend; against: number; unit: string }) {
  const diff = trend.value - against;
  const good = diff === 0 ? null : diff > 0 === trend.higherIsBetter;
  const Icon = diff > 0 ? TrendingUp : diff < 0 ? TrendingDown : Minus;
  return (
    <GlassTip label={`vs ${unit}: ${formatTrendValue(trend, against)}`} tone="orbit">
      <span className={`orbit-delta ${good === null ? "" : good ? "orbit-delta-good" : "orbit-delta-bad"}`}>
        <Icon className="w-3 h-3" aria-hidden="true" />
        {diff === 0 ? "same" : formatTrendValue(trend, Math.abs(diff))}
        <span className="sr-only">
          {" "}
          {diff > 0 ? "up" : diff < 0 ? "down" : ""} vs {unit}
        </span>
      </span>
    </GlassTip>
  );
}

function Trends({ w, h, settings, review }: ReviewCardProps) {
  const { kind } = review.period;
  const unit = unitOf(kind);
  const last = settings.against !== "average";
  const average = settings.against !== "last";
  const cap = rowsIn(review.trends.length, bodyPx(h) - LINE_PX, itemsOf(settings), TWO_LINE_PX);
  const per = Math.min(cap, Math.ceil(Math.min(review.trends.length, itemsOf(settings)) / w));
  const columns = Array.from({ length: w }, (_, i) => review.trends.slice(i * per, i === w - 1 ? undefined : (i + 1) * per)).filter((c) => c.length);
  return (
    <OrbitFrame icon={Sparkles}>
      <div className={`grid ${COLUMNS[columns.length - 1]}`} data-against={settings.against}>
        {columns.map((trends) => (
          <div key={trends[0].id} className="min-w-0">
            <div className="orbit-trend-head" aria-hidden="true">
              <span />
              {last && <span>vs last {unit}</span>}
              {average && (
                <span>
                  vs {TREND_WINDOW[kind]}-{unit} avg
                </span>
              )}
            </div>
            <MoreRows
              className="orbit-trends"
              items={trends}
              cap={per}
              row={(t) => (
                <li key={t.id}>
                  <span className="min-w-0">
                    <span className="block text-xs text-muted-foreground truncate">{t.label}</span>
                    <AnimatedNumber className="block text-sm font-semibold" value={t.value} format={(n) => formatTrendValue(t, Number.isInteger(t.value) ? Math.round(n) : n)} />
                  </span>
                  {last && <Delta trend={t} against={t.previous} unit={`last ${unit}`} />}
                  {average && <Delta trend={t} against={t.average} unit={`${TREND_WINDOW[kind]}-${unit} average`} />}
                </li>
              )}
            />
          </div>
        ))}
      </div>
    </OrbitFrame>
  );
}

function Insights({ w, settings, review }: ReviewCardProps) {
  return (
    <OrbitFrame icon={Lightbulb}>
      {review.insights.length ? (
        <ul className={`text-sm ${w > 1 ? "columns-2 gap-6 [&>li]:mb-2 [&>li]:break-inside-avoid" : "space-y-2"}`}>
          {review.insights.slice(0, itemsOf(settings)).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : (
        <p className="orbit-empty">Too little logged so far to find a pattern.</p>
      )}
    </OrbitFrame>
  );
}

function Estimates({ w, h, settings, review }: ReviewCardProps) {
  const unit = unitOf(review.period.kind);
  return (
    <OrbitFrame icon={Timer}>
      {review.estimates.length ? (
        <>
          <MoreRows
            className={w > 1 ? "grid grid-cols-2 gap-x-6 gap-y-2" : "space-y-2"}
            items={review.estimates}
            cap={rowsIn(review.estimates.length, bodyPx(h) * Math.min(w, 2), itemsOf(settings), TWO_LINE_PX)}
            row={(e) => (
              <li key={e.key} className="flex items-center justify-between gap-3 min-w-0">
                <span className="flex items-center gap-2 min-w-0">
                  {e.color && <span className="orbit-habit-dot" style={{ background: e.color }} aria-hidden="true" />}
                  <span className="min-w-0">
                    <span className="block truncate text-sm">{e.label}</span>
                    <span className="block truncate text-xs text-muted-foreground tabular-nums">
                      {e.tasks} {e.tasks === 1 ? "task" : "tasks"} · {formatMinutes(e.estimateMinutes)} estimated · {formatMinutes(e.actualMinutes)} focused
                    </span>
                  </span>
                </span>
                <GlassTip
                  label={formatEstimateDiff(e)}
                  hint={`Average ${e.avgDiffMinutes > 0 ? "over-run" : e.avgDiffMinutes < 0 ? "under-run" : "difference"} per task this ${unit}`}
                  tone="orbit"
                >
                  <span className={`text-sm font-semibold tabular-nums shrink-0 ${e.avgDiffMinutes > 0 ? "orbit-text-rust" : e.avgDiffMinutes < 0 ? "orbit-text-ice" : ""}`} tabIndex={0}>
                    {formatEstimateDiff(e)}
                  </span>
                </GlassTip>
              </li>
            )}
          />
          <p className="text-[11px] text-muted-foreground mt-3">Completed tasks with an estimate and Pomodoro focus logged to them.</p>
        </>
      ) : (
        <p className="orbit-empty">No finished task has both an estimate and focus time yet.</p>
      )}
    </OrbitFrame>
  );
}

function Notes({ w, h, settings, view, review }: ReviewCardProps) {
  const room = w > 1 && h === 1 ? bodyPx(h) : bodyPx(h) - STATS_PX;
  return (
    <OrbitFrame icon={BookOpen}>
      {view.result.vaultUnavailable ? (
        <p className="orbit-empty">The vault isn't connected, so new notes can't be counted. Set it up in Settings.</p>
      ) : (
        <div className={w > 1 && h === 1 ? "grid grid-cols-2 gap-6" : "space-y-3"}>
          <Stat value={String(review.stats.notes)} label={`${review.stats.notes === 1 ? "note" : "notes"} added`} />
          <NameList names={review.noteTitles} onOpen={(i) => openItem({ ...noteRef(review.notePaths[i]), title: review.noteTitles[i] })} empty="No new notes." cap={rowsIn(review.noteTitles.length, room, itemsOf(settings))} />
        </div>
      )}
    </OrbitFrame>
  );
}

function HabitReview({ w, h, settings, view, review }: ReviewCardProps) {
  const [notes, setNotes] = useStored<Record<string, string>>(HABIT_NOTES_KEY, {});
  const { kind, key, end } = review.period;
  const unit = unitOf(kind);
  const endLabel = view.inProgress ? "today" : `on ${agendaDayLabel(end)}`;
  const noted = !view.inProgress && settings.note !== false && h > 1;
  const rate = (
    <GlassTip label={`${review.stats.habitRate}% of habit days done`} hint={`Across every habit this ${unit}`} tone="orbit">
      <span className="orbit-stat orbit-stat-sm" tabIndex={0}>
        {review.stats.habitRate}%
      </span>
    </GlassTip>
  );
  if (!review.habits.length)
    return (
      <OrbitFrame icon={CalendarCheck}>
        <p className="orbit-empty">No habits this {unit}. Add some under Habits in The Orbit.</p>
      </OrbitFrame>
    );
  const cap = rowsIn(review.habits.length, bodyPx(h) - LINE_PX - (noted ? 112 : 0), itemsOf(settings), w > 1 ? 36 : LINE_PX);
  return (
    <OrbitFrame icon={CalendarCheck} actions={rate}>
      {w === 1 ? (
        <MoreRows
          className=""
          items={review.habits}
          cap={cap}
          row={(habit) => (
            <CardLine key={habit.id} icon={<span className="orbit-habit-dot" style={{ background: habit.color }} aria-hidden="true" />} end={`${habit.done}/${habit.active} · ${habit.rate}%`}>
              {habit.name}
            </CardLine>
          )}
        />
      ) : (
        <>
          <div className="orbit-habit-head" aria-hidden="true">
            <span>Habit</span>
            <span>Done</span>
            <span />
            <span>Longest</span>
            <span>{view.inProgress ? "Now" : "At end"}</span>
          </div>
          <MoreRows
            className="orbit-habit-list"
            items={review.habits}
            cap={cap}
            row={(habit) => (
              <li key={habit.id} className="orbit-habit-line">
                <span className="flex items-center gap-2 min-w-0">
                  <span className="orbit-habit-dot" style={{ background: habit.color }} aria-hidden="true" />
                  <GlassTip label={habit.name} tone="orbit">
                    <span className="truncate text-sm">{habit.name}</span>
                  </GlassTip>
                </span>
                <span className="text-sm tabular-nums text-foreground/90">
                  <AnimatedNumber value={habit.done} />/{habit.active}
                  <span className="sr-only"> days</span>
                </span>
                <GlassTip label={`${habit.rate}%`} hint={`${habit.done} of ${habit.active} ${habit.active === 1 ? "day" : "days"} this ${unit}`} tone="orbit">
                  <span className="orbit-habit-bar" role="img" aria-label={`${habit.rate}% done`} tabIndex={0}>
                    <span className="graph-glide" style={{ width: `${habit.rate}%`, background: habit.color, color: habit.color }} />
                  </span>
                </GlassTip>
                <GlassTip label={`${habit.longest} ${habit.longest === 1 ? "day" : "days"}`} hint={`Longest streak this ${unit}`} tone="orbit">
                  <span className="orbit-habit-streak" tabIndex={0}>
                    <Flame className="w-3 h-3" aria-hidden="true" />
                    {habit.longest}
                  </span>
                </GlassTip>
                <GlassTip label={`${habit.streakAtEnd} ${habit.streakAtEnd === 1 ? "day" : "days"}`} hint={`Streak ${endLabel}`} tone="orbit">
                  <span className={`orbit-habit-streak ${habit.streakAtEnd ? "orbit-habit-streak-live" : ""}`} tabIndex={0}>
                    {habit.streakAtEnd}
                  </span>
                </GlassTip>
              </li>
            )}
          />
        </>
      )}
      {noted && (
        <div className="mt-4">
          <label className="text-xs text-muted-foreground" htmlFor="orbit-habit-note">
            Habit note (optional)
          </label>
          <textarea
            id="orbit-habit-note"
            value={notes[`${kind}-${key}`] ?? ""}
            onChange={(e) => setNotes((cur) => ({ ...cur, [`${kind}-${key}`]: e.target.value }))}
            rows={2}
            maxLength={1000}
            placeholder={`How did your habits go this ${unit}?`}
            className="orbit-textarea mt-1"
          />
          <p className="text-[11px] text-muted-foreground mt-1">Goes into the review when you export it.</p>
        </div>
      )}
    </OrbitFrame>
  );
}

const agendaTime = (item: AgendaItem) => (item.time ? formatClockTime(item.time) : item.kind === "task" ? "Task" : "All day");
const agendaDot = (item: AgendaItem) => <span className={`orbit-agenda-dot shrink-0 ${item.kind === "task" ? "orbit-agenda-dot-task" : ""}`} aria-hidden="true" />;

function AgendaRow({ item }: { item: AgendaItem }) {
  const { ref } = item;
  return (
    <li className="orbit-agenda-row">
      {agendaDot(item)}
      <span className="orbit-agenda-time">{agendaTime(item)}</span>
      <GlassTip label={item.title} hint={item.repeats ? "Repeats" : undefined} tone="orbit">
        {ref ? (
          <button type="button" onClick={() => openItem(ref)} className="min-w-0 truncate rounded-sm text-left transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60 active:opacity-80">
            {item.title}
            {item.repeats && <span className="orbit-agenda-tag">repeats</span>}
          </button>
        ) : (
          <span className="truncate">
            {item.title}
            {item.repeats && <span className="orbit-agenda-tag">repeats</span>}
          </span>
        )}
      </GlassTip>
    </li>
  );
}

function Agenda({ w, h, settings, view, review }: ReviewCardProps) {
  const { kind } = review.period;
  const items = useMemo(() => review.agenda.filter((i) => settings.show === "all" || !settings.show || i.kind === settings.show), [review.agenda, settings.show]);
  const groups = useMemo(() => {
    const map = new Map<string, AgendaItem[]>();
    for (const item of items) {
      const key = kind === "yearly" ? monthLabel(item.day) : kind === "monthly" ? `Week ${weekOfPeriod(review.next, item.day)}` : agendaDayLabel(item.day);
      map.set(key, [...(map.get(key) ?? []), item]);
    }
    return [...map.entries()];
  }, [items, review.next, kind]);
  const notice = !view.result.calendarConnected && <p className="orbit-empty mb-2">Google Calendar isn't connected, so only tasks are listed.</p>;
  const empty = "Nothing scheduled yet. Open skies.";
  const room = bodyPx(h) / Math.max(1, Math.ceil(groups.length / w)) - 40;
  return (
    <OrbitFrame icon={CalendarRange} actions={<span className="text-xs text-muted-foreground">{periodLabel(review.next)}</span>}>
      {w * h === 1 ? (
        <CardSections
          w={w}
          h={h}
          max={itemsOf(settings)}
          top={<p className="truncate text-sm text-muted-foreground">{items.length ? `${items.length} next ${unitOf(kind)}` : empty}</p>}
          topPx={20}
          label={`Next ${unitOf(kind)}`}
          items={items}
          row={(item) => (
            <CardLine key={`${item.day}-${item.kind}-${item.title}-${item.time}`} onClick={item.ref && (() => openItem(item.ref!))} icon={agendaDot(item)} end={agendaDayLabel(item.day)}>
              {item.title}
            </CardLine>
          )}
        />
      ) : (
        <>
          {notice}
          {groups.length ? (
            <div className={`grid ${w > 1 ? COLUMNS[w - 1] : "gap-4"}`}>
              {groups.map(([label, group]) => (
                <div key={label} className="orbit-agenda-group">
                  <h3 className="orbit-subhead">{label}</h3>
                  <MoreRows className="space-y-1" items={group} cap={Math.max(Math.min(3, itemsOf(settings)), rowsIn(group.length, room, itemsOf(settings)))} row={(item, i) => <AgendaRow key={`${item.day}-${item.title}-${i}`} item={item} />} />
                </div>
              ))}
            </div>
          ) : (
            <p className="orbit-empty">{empty}</p>
          )}
        </>
      )}
    </OrbitFrame>
  );
}

export const TrendsCard = reviewCard(Trends, { icon: Sparkles, history: true });
export const InsightsCard = reviewCard(Insights, { icon: Lightbulb, history: true });
export const EstimatesCard = reviewCard(Estimates, { icon: Timer, history: true });
export const NotesCard = reviewCard(Notes, { icon: BookOpen });
export const HabitReviewCard = reviewCard(HabitReview, { icon: CalendarCheck });
export const AgendaCard = reviewCard(Agenda, { icon: CalendarRange });
