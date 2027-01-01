import type { Task, Transaction } from "@/contexts/AppContext";
import type { CalendarEvent } from "@/hooks/useGoogleCalendar";
import { cardPayments, money, recurringSourceId, type Account, type Recurring } from "@/lib/finance/finance";
import type { Habit, HabitCheck } from "@/lib/orbit/habits";
import { eventItem, jobItem, mailItem, tradeDay, tradeTitle, type QueuedPost } from "@/lib/items/itemSources";
import type { ItemRef } from "@/lib/items/items";
import type { MailItem } from "@/lib/mail/mail";
import type { Subscription } from "@/lib/mail/subscriptions";
import type { TradeEvent } from "@/lib/trades/trades";
import { currencyIn, parseAmount } from "@/lib/mail/mailPurchases";
import { holds, phrase, words } from "@/lib/search/phrases";
import { cleanRepeat, taskFallsOnDate, toLocalDateStr } from "@/lib/utils";
import type { Job, Need } from "@/modules/jobs/model";
import type { TabId } from "@/modules/registry";

export const DAY_SECTIONS = ["events", "tasks", "bills", "trades", "posts", "jobs", "habits", "focus"] as const;
export type DaySection = (typeof DAY_SECTIONS)[number];

export const SECTION_LABEL: Record<DaySection, string> = {
  events: "Events",
  tasks: "Tasks due",
  bills: "Bills and renewals",
  trades: "Trades",
  posts: "Posts due",
  jobs: "Interviews and follow-ups",
  habits: "Habits done",
  focus: "Focus sessions",
};

export const SECTION_PAGE: Record<DaySection, TabId> = { events: "calendar", tasks: "tasks", bills: "financials", trades: "trades", posts: "posts", jobs: "jobs", habits: "orbit", focus: "orbit" };

export interface DayRow {
  key: string;
  section: DaySection;
  time: string;
  end: string;
  title: string;
  detail: string;
  ref: ItemRef | null;
  done: boolean;
}

export interface FocusRun {
  id: string;
  endedAt: string;
  seconds: number;
  taskId: string | null;
  taskTitle: string | null;
}

export interface DayInput {
  events: readonly CalendarEvent[];
  tasks: readonly Task[];
  recurring: readonly Recurring[];
  transactions: readonly Transaction[];
  accounts: readonly Account[];
  mail: readonly MailItem[];
  subscriptions: readonly Subscription[];
  trades: readonly TradeEvent[];
  posts: readonly QueuedPost[];
  jobs: readonly Job[];
  needs: readonly Need[];
  habits: readonly Habit[];
  checks: readonly HabitCheck[];
  focus: readonly FocusRun[];
}

export const NO_DAY: DayInput = { events: [], tasks: [], recurring: [], transactions: [], accounts: [], mail: [], subscriptions: [], trades: [], posts: [], jobs: [], needs: [], habits: [], checks: [], focus: [] };

const pad = (n: number) => String(n).padStart(2, "0");
export const clockOf = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

type Loose = Partial<DayRow> & Pick<DayRow, "key" | "title">;
const row = (section: DaySection, r: Loose): DayRow => ({ section, time: "", end: "", detail: "", ref: null, done: false, ...r, key: `${section}:${r.key}` });

interface Owed {
  key: string;
  name: string;
  amount?: number;
}

const dollars = (text: string | undefined) => ((currencyIn(text) ?? "CAD") === "CAD" ? (parseAmount(text) ?? undefined) : undefined);

const startsAlike = (one: string, two: string) => {
  const [a, b] = [phrase(one), phrase(two)];
  return !!a && !!b && (a.startsWith(b) || b.startsWith(a));
};

const covers = (owed: readonly Owed[]) => {
  const used = new Set<string>();
  return (from: string, text: string, price: string | undefined) => {
    const amount = dollars(price);
    const free = owed.filter((o) => !used.has(o.key));
    const by =
      free.find((o) => amount !== undefined && o.amount === amount && (holds(text, o.name) || holds(o.name, from))) ??
      free.find((o) => words(o.name) === words(from)) ??
      free.find((o) => (amount === undefined || o.amount === undefined) && (startsAlike(o.name, from) || (o.amount === undefined && holds(text, o.name))));
    if (by) used.add(by.key);
    return !!by;
  };
};

const BUILD: Record<DaySection, (day: string, input: DayInput) => DayRow[]> = {
  events: (day, { events }) =>
    events.flatMap((e) => {
      if (e.startDate > day || e.endDate < day) return [];
      const starts = e.startDate === day;
      const ends = e.endDate === day;
      if (!e.allDay && !starts && ends && e.endTime === "00:00") return [];
      const whole = e.allDay || (!starts && !ends);
      const item = eventItem(e);
      return [row("events", { key: e.id, title: item.title, detail: e.location, ref: item, ...(!whole && { time: starts ? e.startTime : "00:00", end: ends ? e.endTime : "24:00" }) })];
    }),

  tasks: (day, { tasks }) =>
    tasks.flatMap((t) => {
      if (t.someday || (t.snoozedUntil && t.snoozedUntil > day)) return [];
      const repeats = !!cleanRepeat(t.repeat);
      if (t.endDate !== day && !(repeats && !t.completed && t.endDate < day && taskFallsOnDate(t, day))) return [];
      return [row("tasks", { key: t.id, title: t.name, detail: t.completed ? "Done" : "", time: t.endTime, done: t.completed, ref: { kind: "task", id: t.id, title: t.name } })];
    }),

  bills: (day, { recurring, transactions, accounts, mail, subscriptions }) => {
    const logged = new Set(transactions.filter((t) => t.date === day).map((t) => t.sourceId));
    const planned = recurring
      .filter((r) => r.nextDate === day || logged.has(recurringSourceId(r.id, day)))
      .map((r) => row("bills", { key: `rec:${r.id}`, title: r.name, detail: money(r.amount), ref: { kind: "subscription", id: `rec:${r.id}`, title: r.name } }));
    const cards = cardPayments([...accounts], day)
      .filter((c) => c.dueDate === day)
      .map((c) => row("bills", { key: `card:${c.account.id}`, title: `${c.account.name} payment` }));
    const own: Owed[] = [
      ...recurring.map((r) => ({ key: `bills:rec:${r.id}`, name: r.name, amount: r.amount })).filter((o) => planned.some((r) => r.key === o.key)),
      ...cards.map((r) => ({ key: r.key, name: r.title.replace(/ payment$/, "") })),
    ];
    const renewed = covers(own);
    const renewing = subscriptions.filter((s) => s.next === day && !renewed(s.service, s.service, s.price));
    const renewals = renewing.map((s) => row("bills", { key: `mail:${s.key}`, title: s.service, detail: s.price ?? "", ref: { kind: "subscription", id: `mail:${s.key}`, title: s.service } }));
    const billed = covers([...own, ...renewing.map((s) => ({ key: `bills:mail:${s.key}`, name: s.service, amount: dollars(s.price) }))]);
    const seen = new Set<string>();
    const bills = mail
      .filter((m) => {
        if (m.category !== "bill" || m.dueDate !== day) return false;
        const same = [m.subject, m.from, m.amount].join("|").toLowerCase();
        return !seen.has(same) && !!seen.add(same) && !billed(m.from, `${m.from} ${m.subject}`, m.amount);
      })
      .map((m) => {
        const item = mailItem(m);
        return row("bills", { key: `bill:${m.id}`, title: item.title, detail: [m.from, m.amount].filter(Boolean).join(", "), ref: item });
      });
    return [...planned, ...cards, ...renewals, ...bills];
  },

  trades: (day, { trades }) =>
    trades
      .filter((t) => (t.status === "filled" || t.status === "partial") && tradeDay(t) === day)
      .map((t) => {
        const at = new Date(t.time);
        const dated = toLocalDateStr(at) === day && !/T00:00:00(\.0+)?Z$/.test(t.time);
        return row("trades", { key: t.id, title: tradeTitle(t).split(" · ")[0], detail: t.price === undefined ? "" : money(t.price), time: dated ? clockOf(at) : "", done: true, ref: { kind: "trade", id: t.id, title: tradeTitle(t) } });
      }),

  posts: (day, { posts }) => posts.filter((p) => p.at.slice(0, 10) === day).map((p) => row("posts", { key: p.item.id, title: p.item.title, time: p.at.slice(11, 16), ref: p.item })),

  jobs: (day, { jobs, needs }) => {
    const calls = jobs.filter((j) => j.status !== "closed" && j.call_at.slice(0, 10) === day);
    const called = new Set(calls.map((j) => j.path));
    return [
      ...calls.map((j) => row("jobs", { key: `call:${j.path}`, title: jobItem(j).title, detail: "Call", time: j.call_at.slice(11, 16), ref: jobItem(j) })),
      ...needs.filter((n) => (n.kind === "follow" || n.kind === "reply" || n.kind === "next") && !called.has(n.job.path)).map((n) => row("jobs", { key: `need:${n.job.path}:${n.kind}`, title: jobItem(n.job).title, detail: n.kind === "follow" ? "Follow up" : n.kind === "reply" ? "Reply" : n.job.next, ref: jobItem(n.job) })),
    ];
  },

  habits: (day, { habits, checks }) => {
    const names = new Map(habits.map((h) => [h.id, h.name]));
    return checks.filter((c) => c.day === day && !c.partial && names.has(c.habitId)).map((c) => row("habits", { key: c.habitId, title: names.get(c.habitId)!, detail: "Done", done: true }));
  },

  focus: (day, { focus }) =>
    focus
      .filter((f) => toLocalDateStr(new Date(f.endedAt)) === day)
      .map((f) => {
        const end = new Date(f.endedAt);
        const start = new Date(end.getTime() - f.seconds * 1000);
        return row("focus", {
          key: f.id,
          title: f.taskTitle || "Focus",
          detail: `${Math.max(1, Math.round(f.seconds / 60))} min`,
          time: toLocalDateStr(start) === day ? clockOf(start) : "00:00",
          end: clockOf(end),
          done: true,
          ref: f.taskId ? { kind: "task", id: f.taskId, title: f.taskTitle ?? "" } : null,
        });
      }),
};

const place = (r: DayRow) => (r.time ? 1 : r.done ? 2 : 0);

export const dayRows = (day: string, input: DayInput, sections: readonly DaySection[]): DayRow[] =>
  sections.flatMap((s) => BUILD[s](day, input)).sort((a, b) => place(a) - place(b) || a.time.localeCompare(b.time) || a.end.localeCompare(b.end) || a.title.localeCompare(b.title));

export const isPast = (r: DayRow, clock: string) => r.done || (r.section !== "tasks" && !!r.time && (r.end ? r.end <= clock : r.time < clock));

export function nextRow(rows: readonly DayRow[], clock: string): DayRow | null {
  const left = rows.filter((r) => !isPast(r, clock));
  return left.find((r) => r.time && (r.end || r.time) >= clock) ?? left[0] ?? null;
}

export function msToNextChange(rows: readonly DayRow[], now: Date): number | null {
  const clock = clockOf(now);
  const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const next = Math.min(...rows.filter((r) => !r.done && r.time).map((r) => (r.end ? minutes(r.end) : minutes(r.time) + 1)).filter((t) => t > minutes(clock)));
  if (!Number.isFinite(next)) return null;
  const at = new Date(now);
  at.setHours(0, next, 0, 50);
  return Math.max(1000, at.getTime() - now.getTime());
}
