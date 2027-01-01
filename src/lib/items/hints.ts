import type { Task, Transaction } from "@/contexts/AppContext";
import type { CalendarEvent } from "@/hooks/useGoogleCalendar";
import type { Recurring } from "@/lib/finance/finance";
import { eventItem, jobItem, mailItem } from "@/lib/items/itemSources";
import { itemKey, KINDS, type ItemRef } from "@/lib/items/items";
import { formatDay, jobCompany, type MailItem } from "@/lib/mail/mail";
import { holds, phrase, words } from "@/lib/search/phrases";
import { addDays, toLocalDateStr } from "@/lib/utils";
import { lastPoint, type WishItem } from "@/modules/financials/wishlist/model";
import { companyKey } from "@/modules/jobs/fromMail";
import type { Job } from "@/modules/jobs/model";
import type { TabId } from "@/modules/registry";

export const HINT_KINDS = ["mail-job", "purchase-wish", "purchase-sub", "task-event", "exam-review", "call-event"] as const;
export type HintKind = (typeof HINT_KINDS)[number];

export const HINT_LABEL: Record<HintKind, { title: string; description: string }> = {
  "mail-job": { title: "Emails about an application", description: "A new email comes from a company you have one open application with" },
  "purchase-wish": { title: "Wishlist items you bought", description: "A purchase has the store and the price of a wishlist item" },
  "purchase-sub": { title: "Subscription payments", description: "A purchase has the name, price and day of a subscription" },
  "task-event": { title: "Tasks due during an event", description: "A task is due while you are in an event" },
  "exam-review": { title: "Reviews before an exam", description: "Cards of a course come due before its exam in the calendar" },
  "call-event": { title: "Calls missing from the calendar", description: "An application has a call and the calendar is empty at that time" },
};

export interface Hint {
  id: string;
  kind: HintKind;
  item: ItemRef;
  text: string;
  open?: ItemRef;
  send?: "event";
}

export interface ExamDue {
  code: string;
  name: string;
  eventId: string;
  due: number;
}

export interface HintInput {
  now: Date;
  tasks: readonly Task[];
  transactions: readonly Transaction[];
  events: readonly CalendarEvent[];
  covered: (day: string) => boolean;
  jobs: readonly Job[];
  mail: readonly MailItem[];
  wishes: readonly WishItem[];
  recurring: readonly Recurring[];
  exams: readonly ExamDue[];
}

const MAIL_DAYS = 14;
const BUY_DAYS = 30;
const CALL_DAYS = 14;
const LONGEST_EVENT_MINUTES = 240;
const TAX = [0, 0.05, 0.12, 0.13, 0.14, 0.15];

const cents = (n: number) => Math.round(n * 100);
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const only = <T>(list: T[]): T | null => (list.length === 1 ? list[0] : null);

const hint = (kind: HintKind, item: ItemRef, rest: Omit<Hint, "id" | "kind" | "item">, other = ""): Hint => ({ id: `${kind}|${rest.open ? [itemKey(item), itemKey(rest.open)].sort().join("|") : `${itemKey(item)}|${other}`}`, kind, item, ...rest });

export function mailJob({ now, jobs, mail }: Pick<HintInput, "now" | "jobs" | "mail">): Hint[] {
  const open = new Map<string, Job[]>();
  for (const job of jobs) {
    if (job.status === "closed" || job.status === "idea") continue;
    const key = companyKey(job.company);
    if (key.length > 2) open.set(key, [...(open.get(key) ?? []), job]);
  }
  if (!open.size) return [];
  const since = addDays(toLocalDateStr(now), -MAIL_DAYS);
  const from = Date.parse(`${since}T00:00:00`);
  const newest = new Map<string, MailItem>();
  for (const m of mail) {
    if (m.category !== "job" || !m.confident || Date.parse(m.receivedAt) < from) continue;
    const job = only(open.get(companyKey(jobCompany(m))) ?? []);
    if (!job) continue;
    const day = toLocalDateStr(new Date(m.receivedAt));
    if (day <= (job.last_contact || job.applied)) continue;
    const known = newest.get(job.path);
    if (!known || known.receivedAt < m.receivedAt) newest.set(job.path, m);
  }
  return jobs.flatMap((job) => {
    const m = newest.get(job.path);
    if (!m) return [];
    const day = formatDay(toLocalDateStr(new Date(m.receivedAt)));
    return [
      hint("mail-job", jobItem(job), { text: `New email from ${m.from}, ${day}`, open: mailItem(m) }),
      hint("mail-job", mailItem(m), { text: `You have an open application with ${job.company}`, open: jobItem(job) }),
    ];
  });
}

const storeWord = (w: WishItem) => {
  const host = w.store.toLowerCase().replace(/^www\./, "");
  return host.includes(".") ? host.split(".").slice(-2)[0] : host;
};

const purchases = ({ now, transactions }: Pick<HintInput, "now" | "transactions">) => {
  const since = addDays(toLocalDateStr(now), -BUY_DAYS);
  return transactions.filter((t) => t.type === "expense" && t.date >= since && !t.sourceId?.startsWith("rec:"));
};

export function purchaseWish(input: Pick<HintInput, "now" | "transactions" | "wishes">): Hint[] {
  const waiting = input.wishes.flatMap((wish) => {
    const point = lastPoint(wish);
    if (wish.boughtAt || !point || point.price < 5) return [];
    const names = [phrase(storeWord(wish)), phrase(wish.store)].filter((n) => n !== null);
    return [{ wish, names, prices: TAX.map((tax) => cents(point.price * (1 + tax))), currency: point.currency ?? "CAD", from: toLocalDateStr(new Date(wish.addedAt)) }];
  });
  if (!waiting.length) return [];
  const byPrice = new Map<number, Set<(typeof waiting)[number]>>();
  for (const w of waiting) for (const p of w.prices) for (const near of [p - 1, p, p + 1]) byPrice.set(near, (byPrice.get(near) ?? new Set()).add(w));
  return purchases(input).flatMap((t) => {
    const priced = [...(byPrice.get(cents(t.amount)) ?? [])].filter(({ currency, from }) => t.date >= from && (t.currency ?? "CAD") === currency);
    if (!priced.length) return [];
    const name = words(t.name);
    const found = only(priced.filter(({ names }) => names.some((n) => name.includes(n))));
    if (!found) return [];
    const wish: ItemRef = { kind: "wish", id: found.wish.id, title: found.wish.name || found.wish.store };
    const purchase: ItemRef = { kind: "transaction", id: t.id, title: t.name };
    return [
      hint("purchase-wish", purchase, { text: `This may be ${wish.title} from your wishlist`, open: wish }),
      hint("purchase-wish", wish, { text: `You may have bought this on ${formatDay(t.date)}`, open: purchase }),
    ];
  });
}

export function purchaseSub(input: Pick<HintInput, "now" | "transactions" | "recurring">): Hint[] {
  const subs = input.recurring.filter((r) => r.type === "expense").map((r) => ({ ...r, price: cents(r.amount), from: addDays(r.nextDate, -3), until: addDays(r.nextDate, 3) }));
  if (!subs.length) return [];
  return purchases(input).flatMap((t) => {
    if ((t.currency ?? "CAD") !== "CAD") return [];
    const paid = cents(t.amount);
    const found = only(subs.filter((r) => r.price === paid && t.date >= r.from && t.date <= r.until && holds(t.name, r.name)));
    if (!found) return [];
    const sub: ItemRef = { kind: "subscription", id: `rec:${found.id}`, title: found.name };
    return [hint("purchase-sub", { kind: "transaction", id: t.id, title: t.name }, { text: `This looks like the ${found.name} payment due ${formatDay(found.nextDate)}`, open: sub })];
  });
}

const isDefaultTime = (t: Task) => t.startTime === "09:00" && t.endTime === "10:00";

export function taskEvent({ now, tasks, events }: Pick<HintInput, "now" | "tasks" | "events">): Hint[] {
  const today = toLocalDateStr(now);
  const until = addDays(today, 7);
  const byDay = new Map<string, CalendarEvent[]>();
  for (const e of events) {
    if (e.allDay || !e.startTime || !e.endTime || e.startDate !== e.endDate || e.startDate < today || e.startDate > until) continue;
    if (minutes(e.endTime) - minutes(e.startTime) > LONGEST_EVENT_MINUTES) continue;
    byDay.set(e.startDate, [...(byDay.get(e.startDate) ?? []), e]);
  }
  return tasks.flatMap((t) => {
    if (t.completed || t.someday || t.repeat || !t.endTime || isDefaultTime(t) || (t.snoozedUntil && t.snoozedUntil > today)) return [];
    const during = only((byDay.get(t.endDate) ?? []).filter((e) => t.endTime > e.startTime && t.endTime < e.endTime));
    if (!during || holds(t.name, during.summary) || holds(during.summary, t.name)) return [];
    const event = eventItem(during);
    return [
      hint("task-event", { kind: "task", id: t.id, title: t.name }, { text: `Due at ${t.endTime}, during ${event.title}`, open: event }),
      hint("task-event", event, { text: `${t.name} is due at ${t.endTime}, during this`, open: { kind: "task", id: t.id, title: t.name } }),
    ];
  });
}

export function examReview({ now, events, exams }: Pick<HintInput, "now" | "events" | "exams">): Hint[] {
  const today = toLocalDateStr(now);
  const byId = new Map(events.map((e) => [e.id, e]));
  return exams.flatMap((x) => {
    const event = byId.get(x.eventId);
    if (!event || event.startDate < today || x.due < 1) return [];
    return [hint("exam-review", eventItem(event), { text: `${x.due} ${x.code} ${x.due === 1 ? "card is" : "cards are"} due for review before ${x.name}` }, `${x.code}/${x.name}`)];
  });
}

export function callEvent({ now, jobs, events, covered }: Pick<HintInput, "now" | "jobs" | "events" | "covered">): Hint[] {
  const today = toLocalDateStr(now);
  const until = addDays(today, CALL_DAYS);
  return jobs.flatMap((job) => {
    const at = Date.parse(job.call_at);
    const day = job.call_at.slice(0, 10);
    if (job.status === "closed" || Number.isNaN(at) || at <= now.getTime() || day > until || !covered(day)) return [];
    const busy = events.some((e) => (e.allDay ? e.startDate <= day && e.endDate >= day && holds(e.summary, job.company) : Date.parse(e.startISO) <= at + 30 * 60_000 && Date.parse(e.endISO) > at - 30 * 60_000));
    return busy ? [] : [hint("call-event", jobItem(job), { text: `The call on ${formatDay(day)} at ${job.call_at.slice(11, 16)} is not in your calendar`, send: "event" }, job.call_at)];
  });
}

const RULES: Record<HintKind, (input: HintInput) => Hint[]> = {
  "call-event": callEvent,
  "task-event": taskEvent,
  "mail-job": mailJob,
  "exam-review": examReview,
  "purchase-sub": purchaseSub,
  "purchase-wish": purchaseWish,
};

export const PER_PAGE = 2;

export interface HintIndex {
  byItem: Map<string, Hint>;
  byPage: Map<TabId, Hint[]>;
}

export const NO_HINTS: HintIndex = { byItem: new Map(), byPage: new Map() };

export const findHints = (input: HintInput, on: (kind: HintKind) => boolean): Hint[] => (Object.keys(RULES) as HintKind[]).flatMap((kind) => (on(kind) ? RULES[kind](input) : []));

export function pickHints(hints: readonly Hint[], dismissed: ReadonlySet<string>): HintIndex {
  const byItem = new Map<string, Hint>();
  const byPage = new Map<TabId, Hint[]>();
  for (const h of hints) {
    const key = itemKey(h.item);
    if (dismissed.has(h.id) || byItem.has(key)) continue;
    byItem.set(key, h);
    const page = KINDS[h.item.kind].page;
    const list = byPage.get(page) ?? [];
    if (list.length < PER_PAGE && !list.some((l) => l.id === h.id)) byPage.set(page, [...list, h]);
  }
  return { byItem, byPage };
}
