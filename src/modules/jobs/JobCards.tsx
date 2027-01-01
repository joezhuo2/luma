import { useMemo, type ReactNode } from "react";
import { Briefcase, CalendarClock, ChartColumn, CircleAlert } from "lucide-react";
import { Chart } from "@/components/charts/Chart";
import type { ChartStyle } from "@/components/charts/data";
import type { CardProps } from "@/components/cards/card";
import { CardFrame, CardLine, CardSections } from "@/components/cards/CardFrame";
import { LINE_PX, NUMBER_PX } from "@/components/cards/cardRows";
import { useColumns } from "@/components/cards/useColumns";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { useNow } from "@/hooks/useOrbitReview";
import { useToday } from "@/hooks/useToday";
import { formatDay } from "@/lib/mail/mail";
import { openItem } from "@/lib/items/openItem";
import { errorText } from "@/modules/observatory/errorText";
import { daysSince, needs, needText, type Job, type Need } from "./model";
import { NeedsYou } from "./NeedsYou";
import { formatWhen, localNow } from "./noteBody";
import { Rows, TabbedList } from "./pageCards";
import { useSkill } from "./skill";
import { useStored } from "@/lib/data/stored";
import { isSent, makeCards, readTracker, sortCards, STATE_LABEL, tabOf } from "./tracker";
import { useJobs } from "./useJobs";
import { shownTabs, TABS, type VoyageTab } from "./voyageTabs";
import { chartPx, weekData } from "./weekChart";

export function JobFrame({ icon, count, children }: { icon: typeof Briefcase; count?: ReactNode; children: ReactNode }) {
  const { loading, error } = useJobs();
  return (
    <CardFrame icon={icon} loading={loading} actions={count}>
      {error ? <p className="text-sm text-muted-foreground">Could not read your job notes. Check the vault folder in Settings.</p> : children}
    </CardFrame>
  );
}

export const upcoming = (jobs: Job[], now: Date) => jobs.filter((j) => j.status !== "closed" && j.call_at >= localNow(now)).sort((a, b) => a.call_at.localeCompare(b.call_at));

function useJobCards() {
  const { jobs, loading } = useJobs();
  const { files, loading: reading, error } = useSkill();
  const cards = useMemo(() => makeCards(readTracker(files?.tracker ?? ""), jobs), [files?.tracker, jobs]);
  return { cards, loading: loading || reading, error };
}

const openJob = ({ path, company }: Pick<Job, "path" | "company">) => openItem({ kind: "job", id: path, title: company });
const openCard = (c: { key: string; company: string; job?: Job | null }) => openJob({ path: c.job?.path ?? c.key, company: c.company });

const FolderProblem = ({ error, children }: { error: unknown; children: ReactNode }) => (
  <p role="alert" className="text-sm text-destructive">
    Your job folder could not be read. {errorText(error)}. {children}
  </p>
);

export function NeedsCard({ w, h, settings, busy = false, onOpen = (need) => openJob(need.job), onDone }: CardProps & { busy?: boolean; onOpen?: (need: Need) => void; onDone?: (need: Need) => void }) {
  const { jobs } = useJobs();
  const now = useNow();
  const due = useMemo(() => needs(jobs, now).filter((n) => settings.follow !== false || n.kind !== "follow"), [jobs, now, settings.follow]);
  const small = useColumns() > 1 && w * h === 1;
  return (
    <JobFrame icon={CircleAlert} count={!small && due.length > 0 && <span className="text-sm font-medium tabular-nums">{due.length}</span>}>
      {small ? (
        <CardSections
          w={w}
          h={h}
          max={settings.items as number}
          top={
            <p className="flex items-baseline gap-2">
              <AnimatedNumber className="text-3xl font-bold" value={due.length} />
              <span className="truncate text-sm text-muted-foreground">waiting on you</span>
            </p>
          }
          items={due}
          empty="Nothing is waiting on you."
          row={(need) => (
            <CardLine key={need.job.path} onClick={() => onOpen(need)}>
              {need.job.company} <span className="text-muted-foreground">{needText(need, now)}</span>
            </CardLine>
          )}
        />
      ) : (
        <NeedsYou needs={due} now={now} busy={busy} onOpen={onOpen} onDone={onDone} />
      )}
    </JobFrame>
  );
}

export function ApplicationsCard({ settings }: CardProps) {
  const { cards, loading, error } = useJobCards();
  const [picked, setTab] = useStored<VoyageTab>("luna-jobs-tab", "applied");
  const tab = picked === "profile" ? "applied" : picked;
  const tabs = shownTabs(settings.closed !== false, tab).filter((t) => t.id !== "profile");
  const rows = useMemo(() => sortCards(cards.filter((c) => tabOf(c) === tab), tab), [cards, tab]);
  if (loading) return <CardFrame icon={Briefcase} loading />;
  return (
    <JobFrame icon={Briefcase}>
      <TabbedList<VoyageTab> label="Applications" notice={!!error && <FolderProblem error={error}>Only your job notes are listed.</FolderProblem>} value={tab} onChange={setTab} tabs={tabs.map((t) => ({ id: t.id, label: t.label, count: cards.filter((c) => tabOf(c) === t.id).length }))}>
        <Rows
          empty={TABS.find((t) => t.id === tab)?.empty}
          rows={rows.map((c, i) => (
            <CardLine key={`${c.key} ${i}`} onClick={() => openCard(c)} sub={[c.role || "No role written down", settings.notes !== false && c.notes].filter(Boolean).join(" · ")} end={c.date && formatDay(c.date)}>
              {c.company}
            </CardLine>
          ))}
        />
      </TabbedList>
    </JobFrame>
  );
}

const CALL_PX = 48;

export function NextCard({ w, h, settings, onOpen = openJob }: CardProps & { onOpen?: (job: Job) => void }) {
  const { jobs } = useJobs();
  const now = useNow();
  const today = useToday();
  const [next, ...later] = useMemo(() => upcoming(jobs, now), [jobs, now]);
  const away = next ? daysSince(today, next.call_at.slice(0, 10)) : 0;
  const facts = next && w * h > 1 ? [next.role, next.contact && `With ${next.contact}`, next.next].filter(Boolean) : [];
  return (
    <JobFrame icon={CalendarClock}>
      {next ? (
        <CardSections
          w={w}
          h={h}
          max={settings.items as number}
          topPx={CALL_PX}
          top={
            <button type="button" onClick={() => onOpen(next)} className="block min-h-12 w-full rounded-md text-left transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60 active:opacity-80">
              <span data-private className="block truncate text-xl font-bold leading-7">
                {next.company}
              </span>
              <span className="block truncate text-sm leading-5 text-muted-foreground">
                {formatWhen(next.call_at)}, {away === 0 ? "today" : away === 1 ? "tomorrow" : `in ${away} days`}
              </span>
            </button>
          }
          label="Later calls"
          items={later}
          row={(job) => (
            <CardLine key={job.path} onClick={() => onOpen(job)} end={formatWhen(job.call_at)}>
              {job.company}
            </CardLine>
          )}
          extraPx={facts.length * LINE_PX}
          extra={
            facts.length > 0 && (
              <ul aria-label="About this call">
                {facts.map((fact) => (
                  <CardLine key={fact}>{fact}</CardLine>
                ))}
              </ul>
            )
          }
        />
      ) : (
        <p className="text-sm text-muted-foreground">No call is planned. Add a day and time to an application and it shows here.</p>
      )}
    </JobFrame>
  );
}

export function WeeksCard({ w, h, settings }: CardProps) {
  const { cards, loading, error } = useJobCards();
  const today = useToday();
  const weeks = Number(settings.weeks);
  const sent = useMemo(
    () => cards.flatMap((c) => (isSent(c.state) && (c.job?.applied || c.date) ? [{ card: c, day: c.job?.applied || c.date, value: 1 }] : [])).sort((a, b) => b.day.localeCompare(a.day)),
    [cards],
  );
  const data = useMemo(() => weekData(sent, weeks, today, "Applications"), [sent, weeks, today]);
  const counts = data.series[0].values as number[];
  const height = chartPx(h);
  if (loading) return <CardFrame icon={ChartColumn} loading />;
  if (error)
    return (
      <JobFrame icon={ChartColumn}>
        <FolderProblem error={error}>Without it the counts would be too low. Check the folder in The Voyage&apos;s settings.</FolderProblem>
      </JobFrame>
    );
  return (
    <JobFrame icon={ChartColumn}>
      <CardSections
        w={w}
        h={h}
        max={settings.items as number}
        topPx={NUMBER_PX + 12 + height}
        top={
          <>
            <p className="mb-3 flex items-baseline gap-2">
              <AnimatedNumber className="text-3xl font-bold" value={counts[counts.length - 1]} />
              <span className="truncate text-sm text-muted-foreground">
                this week, {counts.reduce((sum, n) => sum + n, 0)} in {weeks} weeks
              </span>
            </p>
            <Chart title="Applications per week" data={data} style={settings.style as ChartStyle} height={height} />
          </>
        }
        label="Newest applications"
        items={sent}
        row={({ card, day }) => (
          <CardLine key={`${card.key} ${card.row?.at}`} onClick={() => openCard(card)} end={formatDay(day)}>
            {card.company} <span className="text-muted-foreground">{STATE_LABEL[card.state]}</span>
          </CardLine>
        )}
      />
    </JobFrame>
  );
}
