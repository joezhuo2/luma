import type { Task, Transaction } from "@/contexts/AppContext";
import type { CalendarEvent } from "@/hooks/useGoogleCalendar";
import { amountLabel, money, type Recurring } from "@/lib/finance/finance";
import { itemKey, type Item, type ItemInfo, type ItemKind } from "@/lib/items/items";
import { formatDay, isDelivery, type MailDigest, type MailItem } from "@/lib/mail/mail";
import { currencyIn, parseAmount } from "@/lib/mail/mailPurchases";
import { subscriptions } from "@/lib/mail/subscriptions";
import { instrumentLabel, type TradeEvent, type TradesData } from "@/lib/trades/trades";
import { toLocalDateStr } from "@/lib/utils";
import type { VaultNote } from "@/lib/notes/vaultCore";
import { lastPoint, type WishItem } from "@/modules/financials/wishlist/model";
import { jobFrom, JOB_LABEL, type Job } from "@/modules/jobs/model";
import { formatWhen } from "@/modules/jobs/noteBody";

export interface ItemSource {
  list: Item[];
  byId: Map<string, Item>;
}

export const NO_SOURCE: ItemSource = { list: [], byId: new Map() };

const source = (list: Item[]): ItemSource => ({ list, byId: new Map(list.map((i) => [i.id, i])) });

function once<T extends object>(make: (from: T) => Item[]): (from: T) => ItemSource {
  const known = new WeakMap<T, ItemSource>();
  return (from) => {
    const hit = known.get(from) ?? source(make(from));
    known.set(from, hit);
    return hit;
  };
}

export const tradeTitle = (e: Pick<TradeEvent, "side" | "symbol" | "option" | "time">) => `${e.side === "buy" ? "Buy" : "Sell"} ${instrumentLabel(e)} · ${tradeDay(e)}`;

export const tradeDay = ({ time }: Pick<TradeEvent, "time">) => (/T00:00:00(\.0+)?Z$/.test(time) ? time.slice(0, 10) : toLocalDateStr(new Date(time)));

export const taskItem = (t: Task): Item => ({ kind: "task", id: t.id, title: t.name, fact: t.completed ? "Done" : t.someday ? "Someday" : `Due ${formatDay(t.endDate)}`, at: t.endDate, info: { date: t.endDate, time: t.startTime, end: t.endTime, text: t.notes } });

export const taskItems = once((tasks: Task[]) => tasks.map(taskItem));

export const transactionItem = (t: Transaction): Item => ({ kind: "transaction", id: t.id, title: t.name, fact: amountLabel(t), at: t.date, info: { date: t.date, amount: t.amount } });

export const transactionItems = once((transactions: Transaction[]) => transactions.map(transactionItem));

export const eventItem = (e: CalendarEvent): Item => ({
  kind: "event",
  id: e.id,
  title: e.summary || "(No title)",
  fact: `${formatDay(e.startDate)}${e.startTime ? `, ${e.startTime}` : ""}`,
  at: e.startISO || e.startDate,
  info: { date: e.startDate, time: e.startTime, end: e.endTime, text: e.description },
  meta: { calendarId: e.calendarId, date: e.startDate },
});

export const eventItems = once((events: CalendarEvent[]) => events.filter((e) => !isDelivery(e)).map(eventItem));

export const tradeItems = once((data: TradesData) =>
  data.events.map((e): Item => ({ kind: "trade", id: e.id, title: tradeTitle(e), fact: e.status === "filled" ? (e.price === undefined ? `${e.quantity}` : `${e.quantity} at ${money(e.price)}`) : e.status, at: e.time })),
);

const amountIn = (text: string | undefined) => parseAmount(text) ?? undefined;

const PAID: ReadonlySet<string> = new Set(["bill", "order", "subscription"]);

export const mailItem = (m: Pick<MailItem, "id" | "subject" | "from" | "receivedAt" | "url"> & Partial<MailItem>): Item => ({
  kind: "mail",
  id: m.id,
  title: m.subject.trim() || `Email from ${m.from}`,
  fact: m.from,
  at: m.receivedAt,
  meta: { url: m.url },
  info: { date: m.dueDate, amount: amountIn(m.amount), currency: currencyIn(m.amount), url: m.url, text: m.snippet, spend: PAID.has(m.category ?? "") },
});

export const mailItems = once((digest: MailDigest) => digest.items.map(mailItem));

export const subscriptionItems = (recurring: Recurring[], digest: MailDigest | undefined, today: string): ItemSource =>
  source([
    ...recurring.map((r): Item => ({ kind: "subscription", id: `rec:${r.id}`, title: r.name, fact: `${money(r.amount)}, next ${formatDay(r.nextDate)}`, at: r.nextDate, info: { date: r.nextDate, amount: r.amount } })),
    ...(digest ? subscriptions(digest.subscriptions, digest.items, today) : []).map(
      (s): Item => ({ kind: "subscription", id: `mail:${s.key}`, title: s.service, fact: [s.price, s.next && `next ${formatDay(s.next)}`].filter(Boolean).join(", "), at: s.next ?? s.item.receivedAt, info: { date: s.next, amount: amountIn(s.price), currency: currencyIn(s.price) } }),
    ),
  ]);

export const wishItem = (w: WishItem): Item => {
  const point = lastPoint(w);
  return { kind: "wish", id: w.id, title: w.name || w.store, fact: w.boughtAt ? "Bought" : point ? `${money(point.price)}${point.currency && point.currency !== "CAD" ? ` ${point.currency}` : ""}` : w.store, at: w.addedAt, info: { amount: point?.price, currency: point?.currency ?? undefined, url: w.url ?? undefined, text: w.notes } };
};

export const wishItems = once((items: WishItem[]) => items.map(wishItem));

const jobDate = (j: Job): Pick<ItemInfo, "date" | "time"> => {
  const day = j.call_at.slice(0, 10);
  return day && (day >= toLocalDateStr() || !j.next_date) ? { date: day, time: j.call_at.slice(11, 16) } : { date: j.next_date };
};

export const jobItem = (j: Job): Item => ({
  kind: "job",
  id: j.path,
  title: [j.company, j.role].filter(Boolean).join(", "),
  fact: j.status !== "closed" && j.call_at ? `Call ${formatWhen(j.call_at)}` : JOB_LABEL[j.status],
  at: j.call_at || j.last_contact || j.applied,
  info: { ...jobDate(j), url: j.url, text: j.next },
});

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

const POST_STATUS: Record<string, string> = { idea: "Idea", draft: "Draft", queued: "Queued", posted: "Posted", dropped: "Dropped" };

export interface QueuedPost {
  item: Item;
  at: string;
}

function postItem(n: VaultNote): Item | null {
  const { type, status, idea, hook, scheduled } = n.frontmatter;
  if (type !== "post" && type !== "post-reel") return null;
  const state = text(n.status) || text(status) || "draft";
  const when = state === "queued" ? text(scheduled) : "";
  return { kind: "post", id: n.path, title: text(hook) || text(idea) || n.title, fact: when ? `Queued for ${formatWhen(when)}` : (POST_STATUS[state] ?? state), at: when || (n.date ?? undefined), info: { date: when.slice(0, 10), time: when.slice(11, 16) } };
}

export interface NoteItems {
  notes: ItemSource;
  jobs: ItemSource;
  posts: ItemSource;
  topics: ItemSource;
  jobList: Job[];
  queued: QueuedPost[];
}

const noteIndexes = new WeakMap<VaultNote[], Map<string, NoteItems>>();

export function noteItems(notes: VaultNote[], studyFolder: string): NoteItems {
  const known = noteIndexes.get(notes)?.get(studyFolder);
  if (known) return known;
  const all: Item[] = [];
  const jobs: Item[] = [];
  const posts: Item[] = [];
  const topics: Item[] = [];
  const jobList: Job[] = [];
  const queued: QueuedPost[] = [];
  const prefix = `${studyFolder}/`;
  for (const n of notes) {
    const job = jobFrom(n);
    const post = job ? null : postItem(n);
    const topic = n.path.startsWith(prefix) ? /^([^/]+)\/topics\/([^/]+)\.md$/.exec(n.path.slice(prefix.length)) : null;
    if (job) {
      jobs.push(jobItem(job));
      jobList.push(job);
    }
    if (post) {
      posts.push(post);
      const at = text(n.frontmatter.scheduled);
      if ((text(n.status) || text(n.frontmatter.status)) === "queued" && at) queued.push({ item: post, at });
    }
    if (topic) topics.push({ kind: "topic", id: `${topic[1]}/${topic[2]}`, title: n.title, fact: topic[1], at: new Date(n.mtime).toISOString() });
    const folder = n.path.includes("/") ? n.path.slice(0, n.path.lastIndexOf("/")) : "Vault";
    all.push({ kind: "note", id: n.path, title: n.title, fact: folder, at: new Date(n.mtime).toISOString(), hidden: !!(job || post || topic) });
  }
  const made = { notes: source(all), jobs: source(jobs), posts: source(posts), topics: source(topics), jobList, queued };
  const byFolder = noteIndexes.get(notes) ?? new Map<string, NoteItems>();
  byFolder.set(studyFolder, made);
  noteIndexes.set(notes, byFolder);
  return made;
}

export const COMPLETE: ReadonlySet<ItemKind> = new Set(["task", "transaction", "trade", "note", "job", "post", "wish", "topic"]);

const time = (at: string | undefined) => {
  const t = at ? Date.parse(at) : NaN;
  return Number.isNaN(t) ? null : t;
};

export function nearestFirst(items: Item[], recent: string[], now: number): Item[] {
  const rank = new Map(recent.map((key, i) => [key, i]));
  return items
    .map((item) => {
      const at = time(item.at);
      return { item, rank: rank.get(itemKey(item)) ?? Infinity, away: at === null ? Infinity : Math.abs(now - at) };
    })
    .sort((a, b) => (a.rank === b.rank ? (a.away === b.away ? 0 : a.away - b.away) : a.rank - b.rank))
    .map((r) => r.item);
}
