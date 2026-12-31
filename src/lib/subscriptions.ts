import { newestFirst, type MailItem, type SubscriptionPeriod } from "@/lib/mail";
import { addDays, toLocalDateStr } from "@/lib/utils";

export interface Subscription {
  key: string;
  service: string;
  price?: string;
  period?: SubscriptionPeriod;
  next?: string;
  estimated: boolean;
  trial: boolean;
  priceChange?: { from?: string; to?: string; date?: string };
  item: MailItem;
  mailIds: string[];
}

const PRICE_NEWS_DAYS = 60;
const MONTHS: Partial<Record<SubscriptionPeriod, number>> = { month: 1, quarter: 3, year: 12 };

export const subscriptionKey = (service: string) => service.trim().toLowerCase();
export const hiddenSubscriptionId = (key: string) => `subscription:${key}`;

function addPeriods(date: string, period: SubscriptionPeriod, count: number): string {
  const months = MONTHS[period];
  if (!months) return addDays(date, 7 * count);
  const [y, m, d] = date.split("-").map(Number);
  const last = new Date(y, m - 1 + months * count + 1, 0);
  return toLocalDateStr(new Date(last.getFullYear(), last.getMonth(), Math.min(d, last.getDate())));
}

function nextAfter(date: string, period: SubscriptionPeriod, today: string): string {
  let count = 1;
  while (addPeriods(date, period, count) < today) count++;
  return addPeriods(date, period, count);
}

const receivedDay = (item: MailItem) => toLocalDateStr(new Date(item.receivedAt));

function build(key: string, mails: MailItem[], today: string): Subscription | null {
  const [latest] = mails;
  const notes = mails.map((m) => ({ ...m.subscription!, received: receivedDay(m) }));
  if (notes[0].kind === "ended") return null;
  const period = notes.find((n) => n.period)?.period;
  const priced = notes.find((n) => n.price);
  const change = notes.find((n) => n.kind === "price" && ((n.date ?? "") >= today || n.received >= addDays(today, -PRICE_NEWS_DAYS)));
  const timed = notes.filter((n) => n.kind !== "price");
  const trial = timed[0]?.kind === "trial" && (timed[0].date ?? "") >= today;
  const told = timed.find((n) => n.date)?.date;
  const base = told ?? timed.find((n) => n.kind !== "trial")?.received;
  const known = !!told && told >= today;
  const next = known ? told : base && period ? nextAfter(base, period, today) : undefined;
  return {
    key,
    service: notes[0].service,
    ...(priced && { price: priced.kind === "price" && priced.oldPrice && (priced.date ?? "") > today ? priced.oldPrice : priced.price }),
    ...(period && { period }),
    ...(next && { next }),
    estimated: !!next && !known,
    trial,
    ...(change && { priceChange: { from: change.oldPrice, to: change.price, date: change.date } }),
    item: latest,
    mailIds: mails.map((m) => m.id),
  };
}

export function subscriptions(items: MailItem[], hidden: ReadonlySet<string>, today: string): Subscription[] {
  const groups = new Map<string, MailItem[]>();
  for (const item of (["bill", "order", "subscription"] as const).flatMap((c) => newestFirst(items, c)).sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt))) {
    if (!item.subscription) continue;
    const key = subscriptionKey(item.subscription.service);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups]
    .flatMap(([key, mails]) => (hidden.has(hiddenSubscriptionId(key)) ? [] : (build(key, mails, today) ?? [])))
    .sort((a, b) => (a.next ?? "9999").localeCompare(b.next ?? "9999") || Date.parse(b.item.receivedAt) - Date.parse(a.item.receivedAt));
}
