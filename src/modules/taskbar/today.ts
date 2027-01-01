import type { Task, FinancialCategory, Transaction } from "@/contexts/AppContext";
import type { CalendarEvent } from "@/hooks/useGoogleCalendar";
import type { WeatherData } from "@/hooks/useWeather";
import { skyWeather } from "@/lib/weather/atmosphereScene";
import { busyIntervals, mergeIntervals, suggestNextTask, todaysOpenTasks, type CapacityWindow } from "@/lib/tasks/capacity";
import { accountBalances, budgetLines, cardPayments, cashFlow, periodStart, since, spendingSlices, UNCATEGORISED, type Account } from "@/lib/finance/finance";
import { inBase } from "@/lib/finance/fx";
import type { GitHubInbox } from "@/lib/search/github";
import { currentStreak, indexChecks, isDueOn, restDays, type Habit, type HabitCheck } from "@/lib/orbit/habits";
import { PRIORITY_RANK, upcomingTasks } from "@/lib/tasks/homeTasks";
import { deliveries, jobCompany, jobPipeline, needsFollowUp, type MailItem } from "@/lib/mail/mail";
import { taskEndsOnDate } from "@/lib/app/notifications";
import { isUnreadFill, readCutoff } from "@/lib/trades/ledgerRead";
import { isUnreadMail } from "@/lib/mail/mailRead";
import { awakeTasks } from "@/lib/tasks/snooze";
import { buildLedger, inUsd, ledgerFills, pnlByTicker, usdPerCad } from "@/lib/trades/tradeLedger";
import { checkRules, type TradeRules } from "@/lib/trades/tradeRules";
import { instrumentLabel, type FxConversion, type TradeEvent } from "@/lib/trades/trades";
import { addDays, isTaskOverdue, taskFallsOnDate, toLocalDateStr } from "@/lib/utils";
import { CARD_PERIODS, type CardPeriod } from "@/lib/settings/vaultSettings";
import type { TodayEvent, TodayGap, TodayGithub, TodayLedger, TodayMail, TodayMoney, TodayOrbit, TodayPage, TodayTasks, TodayWeather, WeatherIcon } from "./todayTypes";

export const LIMITS = { items: 8, events: 300, fills: 20, mail: 20, github: 20, habits: 30, pages: 300, repos: 300, tasks: 100, hours: 24 };

const localMs = (day: string, time = "00:00") => new Date(`${day}T${time}:00`).getTime();

export function weatherIcon(code: number): WeatherIcon {
  if (code === 43) return "wind";
  const sky = skyWeather(code);
  if (sky.lightning) return "storm";
  if (sky.precip === "rain") return "rain";
  if (sky.precip === "snow" || sky.precip === "sleet") return "snow";
  if (sky.fog) return "fog";
  if (code === 0 || code === 1) return "sun";
  if (code === 30 || code === 31) return "moon";
  return "partly";
}

const percent = (value: string | null) => {
  const n = value === null || value === "" ? NaN : Number(value);
  return Number.isFinite(n) ? n : null;
};

export function weatherPart(data: WeatherData, alert: string | null, now: number): TodayWeather {
  const { current } = data;
  return {
    place: data.cityName,
    temp: current.temperature,
    condition: current.condition,
    icon: weatherIcon(current.iconCode),
    feels: current.windChill,
    humidity: current.humidity,
    wind: `${current.windDirection} ${current.windSpeed} km/h`.trim(),
    hours: data.hourly
      .flatMap((h) => (h.temperature === null ? [] : { at: Date.parse(h.timestamp), temp: h.temperature, icon: weatherIcon(h.iconCode), rain: h.lop }))
      .filter((h) => h.at > now - 3_600_000)
      .slice(0, LIMITS.hours),
    days: data.dailyForecasts.map((d) => ({
      name: d.dayName,
      high: d.high,
      low: d.low,
      icon: weatherIcon(d.dayCondition ? d.dayIcon : d.nightIcon),
      rain: percent(d.dayPrecipitation ?? d.nightPrecipitation),
    })),
    alert,
  };
}

export function githubPart(inbox: GitHubInbox): TodayGithub {
  const items = [
    ...inbox.reviews.map((i) => ({ item: i, kind: "pr" as const })),
    ...inbox.issues.map((i) => ({ item: i, kind: "issue" as const })),
  ];
  return {
    unread: items.length,
    items: items.slice(0, LIMITS.github).map(({ item, kind }) => ({ title: item.title, repo: item.repo, url: item.url, kind })),
    days: [],
    today: 0,
  };
}

export function eventRange(now: number) {
  const d = new Date(now);
  return {
    from: new Date(d.getFullYear(), d.getMonth() - 1, 1),
    to: new Date(d.getFullYear(), d.getMonth() + 2, 1),
  };
}

export function eventsPart(events: CalendarEvent[], tasks: Task[], now: number): TodayEvent[] {
  const { from, to } = eventRange(now);
  const today = toLocalDateStr(new Date(now));
  const out: TodayEvent[] = events.map((e) => ({
    id: e.id,
    title: e.summary || "(No title)",
    at: e.allDay ? localMs(e.startDate) : Date.parse(e.startISO),
    end: e.allDay ? localMs(addDays(e.endDate, 1)) : Date.parse(e.endISO),
    allDay: e.allDay,
    kind: "event",
  }));
  const open = awakeTasks(tasks, today).filter((t) => !t.completed);
  const last = toLocalDateStr(to);
  for (let day = toLocalDateStr(from); day < last; day = addDays(day, 1)) {
    for (const t of open) {
      if (!taskEndsOnDate(t, day)) continue;
      const timed = /^\d{2}:\d{2}$/.test(t.endTime);
      const at = localMs(day, timed ? t.endTime : "00:00");
      out.push({ id: `${t.id}:${day}`, title: t.name, at, end: timed ? at : localMs(addDays(day, 1)), allDay: !timed, kind: "task" });
    }
  }
  const start = localMs(today);
  return out
    .filter((e) => Number.isFinite(e.at) && e.at < to.getTime() && Math.max(e.end, e.at) >= from.getTime())
    .sort((a, b) => Number(a.end < start) - Number(b.end < start) || a.at - b.at)
    .slice(0, LIMITS.events)
    .sort((a, b) => a.at - b.at);
}

export function dueTasks(tasks: Task[], today: string): Task[] {
  return awakeTasks(tasks, today)
    .filter((t) => !t.completed && (taskFallsOnDate(t, today) || isTaskOverdue(t, today)))
    .sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.startDate.localeCompare(b.startDate) || a.startTime.localeCompare(b.startTime));
}

export const nextTasks = (tasks: Task[], today: string) => upcomingTasks(awakeTasks(tasks, today), today);

export function tasksPart(tasks: Task[], now: number): TodayTasks {
  const today = toLocalDateStr(new Date(now));
  const written = (day: string, time: string, how: Intl.DateTimeFormatOptions) => new Date(localMs(day, time)).toLocaleString("en-US", how);
  const clock = (t: Task) => (/^\d{2}:\d{2}$/.test(t.startTime) ? written(today, t.startTime, { hour: "numeric", minute: "2-digit" }) : "");
  const dayName = (day: string) => (day === addDays(today, 1) ? "Tomorrow" : written(day, "12:00", { weekday: "short", month: "short", day: "numeric" }));
  const due = dueTasks(tasks, today);
  const next = due.length ? [] : nextTasks(tasks, today);
  return {
    today: todaysOpenTasks(tasks, today).length,
    all: awakeTasks(tasks, today).filter((t) => !t.completed).length,
    upcoming: next.length,
    items: [
      ...due.slice(0, LIMITS.items).map((t) => {
        const overdue = isTaskOverdue(t, today);
        return { id: t.id, title: t.name, detail: overdue ? `Was due ${written(t.endDate, "12:00", { month: "short", day: "numeric" })}` : clock(t), overdue };
      }),
      ...next.slice(0, LIMITS.items).map(({ task: t, date }) => ({ id: t.id, title: t.name, detail: [dayName(date), clock(t)].filter(Boolean).join(", "), overdue: false })),
    ],
  };
}

export function orbitPart(habits: Habit[], checks: HabitCheck[], mood: number | null, today: string): TodayOrbit {
  const index = indexChecks(checks);
  return {
    habits: habits
      .map((habit) => ({ habit, days: index.get(habit.id) ?? new Set<string>() }))
      .filter(({ habit, days }) => isDueOn(habit, today, days))
      .slice(0, LIMITS.habits)
      .map(({ habit, days }) => ({
        id: habit.id,
        name: habit.name,
        done: days.has(today),
        streak: currentStreak(days, today, restDays(habit, days, today)),
      })),
    mood,
  };
}

export function ledgerPart(events: TradeEvent[], fx: FxConversion[], now: number, own: { rules: TradeRules; accountSize: number | null }, readAt: number): TodayLedger | null {
  if (!events.length) return null;
  const today = toLocalDateStr(new Date(now));
  let closed = buildLedger(events, today).positions.filter((p) => p.status !== "open" && !p.incomplete && p.closedAt && toLocalDateStr(new Date(p.closedAt)) === today);
  if (new Set(closed.map((p) => p.currency)).size > 1) closed = inUsd(closed, usdPerCad(fx));
  const filled = ledgerFills(events);
  const cutoff = readCutoff(readAt, now);
  const rules = checkRules(events, own.rules, own.accountSize, now, usdPerCad(fx));
  const fills = filled
    .map((e) => ({
      id: e.id,
      text: `${e.side === "buy" ? "Bought" : "Sold"} ${e.quantity} ${instrumentLabel(e)}${e.price === undefined ? "" : ` at ${e.price.toFixed(2)}`}`,
      at: Date.parse(e.time),
    }))
    .sort((a, b) => b.at - a.at);
  return {
    pl: closed.length ? Math.round(closed.reduce((sum, p) => sum + p.realizedPnl, 0) * 100) / 100 : null,
    currency: closed[0]?.currency ?? events[0]!.currency,
    symbols: pnlByTicker(closed).map((t) => ({ symbol: t.symbol, pl: t.pnl })),
    fills: fills.slice(0, LIMITS.fills),
    unread: filled.filter((e) => isUnreadFill(e, cutoff)).length,
    rules: rules && { trades: rules.trades, maxTrades: rules.maxTrades, losses: rules.losses, alerts: rules.alerts },
  };
}

export function mailPart(items: MailItem[], now: number, readAt: number): TodayMail[] {
  const today = toLocalDateStr(new Date(now));
  const board = jobPipeline(items);
  const job = (item: MailItem, kind: TodayMail["kind"]): TodayMail => ({ id: item.id, title: jobCompany(item), detail: item.subject, kind, at: Date.parse(item.receivedAt), unread: isUnreadMail(item, readAt) });
  const late = (["applied", "interview"] as const).flatMap((stage) => board[stage].filter((i) => needsFollowUp(i, stage, new Date(now))));
  const all = [
    ...board.offer.map((i) => job(i, "offer")),
    ...board.interview.filter((i) => !late.includes(i)).map((i) => job(i, "interview")),
    ...late.map((i) => job(i, "followup")),
    ...deliveries(items)
      .filter((i) => i.deliveryDate! >= today)
      .map((i): TodayMail => ({ id: i.id, title: i.from, detail: i.subject, kind: "delivery", at: localMs(i.deliveryDate!, "12:00"), unread: isUnreadMail(i, readAt) })),
  ];
  return all.sort((a, b) => b.at - a.at).slice(0, LIMITS.mail);
}

const MAX_SLICES = 7;

export function hexColor(color: string): string {
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(color.trim());
  if (short) return `#${short.slice(1).map((c) => c + c).join("")}`;
  if (/^#[0-9a-f]{6}$/i.test(color.trim())) return color.trim();
  const m = /^hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%/i.exec(color.trim());
  if (!m) return "#808080";
  const [h, s, l] = [Number(m[1]), Number(m[2]) / 100, Number(m[3]) / 100];
  const part = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return `#${[0, 8, 4].map((n) => part(n).toString(16).padStart(2, "0")).join("")}`;
}

const cardStart = (period: CardPeriod, today: string) => (period === "7d" ? addDays(today, -6) : period === "30d" ? addDays(today, -29) : periodStart(period, today)!);

function moneyCharts(transactions: Transaction[], categories: FinancialCategory[], today: string, period: CardPeriod): Pick<TodayMoney, "period" | "flow" | "spending"> {
  const label = CARD_PERIODS.find((p) => p.value === period)!.label;
  if (!transactions.length) return { period: label, flow: [], spending: [] };
  const start = cardStart(period, today);
  const seen = since(transactions, start).filter((t) => t.date <= today);
  const flow = cashFlow(seen, start, today).map((row, i) => ({
    day: /^\d/.test(row.label) ? new Date(`${addDays(start, i)}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : row.label,
    income: row.income,
    spent: row.expense,
  }));
  const slices = spendingSlices(seen, categories).filter((s) => s.value > 0);
  const rest = slices.slice(MAX_SLICES).reduce((sum, s) => sum + s.value, 0);
  const spending = slices.slice(0, MAX_SLICES).map((s) => ({ name: s.name, value: s.value, color: hexColor(s.color) }));
  if (rest > 0) spending.push({ name: "Everything else", value: Math.round(rest * 100) / 100, color: hexColor(UNCATEGORISED.color) });
  return { period: label, flow, spending };
}

export function moneyPart(accounts: Account[], transactions: Transaction[], categories: FinancialCategory[], now: number, own: { period: CardPeriod; cadPerUsd: number }): TodayMoney | null {
  const today = toLocalDateStr(new Date(now));
  const balances = accountBalances(accounts, transactions);
  const cards = cardPayments(accounts, today)
    .sort((a, b) => a.days - b.days)
    .map(({ account, dueDate }) => {
      const owed = -(balances.get(account.id) ?? 0);
      return { name: account.name, amount: owed > 0 ? owed : null, due: localMs(dueDate, "12:00") };
    });
  const budgets = budgetLines(transactions, categories, today.slice(0, 7))
    .sort((a, b) => b.ratio - a.ratio)
    .map((l) => ({ name: l.name, used: l.ratio }));
  const charts = moneyCharts(inBase(transactions, own.cadPerUsd), categories, today, own.period);
  return cards.length || budgets.length || charts.flow.length ? { cards, budgets, currency: "CAD", ...charts } : null;
}

export function gapPart(events: CalendarEvent[], tasks: Task[], window: CapacityWindow, now: number): TodayGap | null {
  const date = new Date(now);
  const today = toLocalDateStr(date);
  const minute = date.getHours() * 60 + date.getMinutes();
  if (minute < window.start || minute >= window.end) return null;
  const next = mergeIntervals(busyIntervals(events, today)).find((b) => b.end > minute);
  const until = Math.min(next?.start ?? window.end, window.end);
  if (until <= minute) return null;
  const queue = todaysOpenTasks(tasks, today).sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.startTime.localeCompare(b.startTime));
  const task = suggestNextTask(queue, until - minute, today)?.task;
  return {
    until: new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, until).getTime(),
    task: task ? { id: task.id, title: task.name, minutes: task.estimateMinutes ?? 0 } : null,
  };
}

export function pagesPart(tabs: { id: string; label: string }[], tasks: Task[], notes: { path: string; title: string }[]): TodayPage[] {
  return [
    ...tabs.map((t): TodayPage => ({ id: t.id, name: t.label, kind: "page" })),
    ...tasks.filter((t) => !t.completed).slice(0, LIMITS.tasks).map((t): TodayPage => ({ id: t.id, name: t.name, kind: "task" })),
    ...notes.map((n): TodayPage => ({ id: n.path, name: n.title, kind: "note" })),
  ].slice(0, LIMITS.pages);
}

export function quizId(course: string, topic: string, question: string, deadline: string | null): string {
  return JSON.stringify([course, topic, question, deadline]);
}

export function parseQuizId(id: string): { course: string; topic: string; question: string; deadline: string | null } | null {
  try {
    const parts: unknown = JSON.parse(id);
    if (!Array.isArray(parts)) return null;
    const [course, topic, question, deadline] = parts as unknown[];
    if (typeof course !== "string" || typeof topic !== "string" || typeof question !== "string") return null;
    return { course, topic, question, deadline: typeof deadline === "string" ? deadline : null };
  } catch {
    return null;
  }
}
