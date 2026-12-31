import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { loadJson, serial, setAside, writeAtomic } from "../files";
import type { MailAccount, MailCategory, MailItem, MailSubscription, SubscriptionPeriod } from "./types";

const FILE = "mail-subscriptions.json";
const DAY_MS = 86_400_000;
const PERIOD_DAYS: Record<SubscriptionPeriod, number> = { week: 7, month: 31, quarter: 92, year: 366 };
const GRACE_DAYS = 60;
const NO_PERIOD_DAYS = 30;

export const SUBSCRIPTION_ACTIONS = ["hide", "remove", "restore"] as const;
export type SubscriptionAction = (typeof SUBSCRIPTION_ACTIONS)[number];

interface Note extends MailSubscription {
  id: string;
  category: MailCategory;
  receivedAt: string;
  url: string;
  seller?: string;
}

interface Entry {
  accountId: string;
  key: string;
  hidden?: boolean;
  removedAt?: string;
  ids?: string[];
  notes: Note[];
}

const isFile = (v: unknown): v is { entries: unknown[] } => !!v && typeof v === "object" && Array.isArray((v as { entries?: unknown }).entries);
const isText = (v: unknown): v is string => typeof v === "string";
const isNote = (v: unknown): v is Note => {
  const n = v as Partial<Note> | null;
  return !!n && [n.id, n.category, n.receivedAt, n.url, n.kind, n.service].every(isText) && !Number.isNaN(Date.parse(n.receivedAt!));
};
const isEntry = (v: unknown): v is Entry => {
  const e = v as Partial<Entry> | null;
  return !!e && isText(e.accountId) && isText(e.key) && Array.isArray(e.notes);
};

function mendNote({ price, oldPrice, period, date, seller, ...note }: Note): Note {
  return {
    ...note,
    ...(isText(seller) && { seller }),
    ...(isText(price) && { price }),
    ...(isText(oldPrice) && { oldPrice }),
    ...(isText(period) && Object.hasOwn(PERIOD_DAYS, period) && { period }),
    ...(isText(date) && /^\d{4}-\d{2}-\d{2}$/.test(date) && { date }),
  };
}

const mend = ({ ids, ...e }: Entry): Entry => ({
  ...e,
  ...(Array.isArray(ids) && { ids: ids.filter(isText) }),
  notes: e.notes.filter(isNote).map(mendNote),
});
const isDropped = (e: Entry) => !!e.hidden || !!e.removedAt;

const newest = (a: Note, b: Note) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt);

function condense(notes: Note[]): Note[] {
  const sorted = [...notes].sort(newest);
  const kept = sorted.filter((n, i) => sorted.findIndex((o) => o.kind === n.kind) === i);
  const period = sorted.find((n) => n.period)?.period;
  const price = sorted.find((n) => n.price && n.kind !== "price")?.price;
  const at = kept.findIndex((n) => n.kind !== "price" && n.kind !== "ended");
  if (at >= 0) kept[at] = { ...kept[at], ...(period && { period: kept[at].period ?? period }), ...(price && { price: kept[at].price ?? price }) };
  return kept;
}

function isStale(notes: Note[], now: number): boolean {
  const period = notes.find((n) => n.period)?.period;
  const last = Math.max(...notes.flatMap((n) => [Date.parse(n.receivedAt), n.date ? Date.parse(n.date) : 0]));
  return now - last > (GRACE_DAYS + (period ? PERIOD_DAYS[period] : NO_PERIOD_DAYS)) * DAY_MS;
}

function toNote({ id, category, receivedAt, url, from, subscription }: MailItem): Note {
  return { ...(subscription as MailSubscription), id, category, receivedAt, url, seller: from };
}

function toItem(account: MailAccount, { id, category, receivedAt, url, seller, ...subscription }: Note): MailItem {
  return {
    id,
    accountId: account.id,
    provider: account.provider,
    account: account.email,
    category,
    confident: true,
    classifiedBy: "rules",
    from: seller || subscription.service,
    fromAddress: "",
    subject: subscription.service,
    snippet: "",
    receivedAt,
    url,
    subscription,
    kept: true,
  };
}

export function createSubscriptionStore(rootDir: string) {
  const file = path.join(rootDir, FILE);

  async function load(): Promise<Entry[]> {
    const loaded = await loadJson(file, isFile);
    if (loaded.state === "damaged") await setAside(file);
    return loaded.state === "ok" ? loaded.value.entries.filter(isEntry).map(mend) : [];
  }

  const update = (change: (entries: Entry[]) => Entry[]): Promise<void> =>
    serial(file, async () => {
      const before = await load();
      const after = change(before);
      if (!isDeepStrictEqual(before, after)) await writeAtomic(file, JSON.stringify({ entries: after }, null, 2));
    });

  function sync(accounts: MailAccount[], items: MailItem[], cachedIds: ReadonlySet<string>, now = Date.now()): Promise<void> {
    return update((entries) => {
      if (accounts.length === 0) return entries;
      const next = new Map<string, Entry>();
      const earlier = new Map(entries.flatMap((e) => e.notes.map((n) => [n.id, n] as const)));
      const dropped = new Map<string, Entry>();
      for (const e of entries) {
        if (!accounts.some((a) => a.id === e.accountId)) continue;
        const ids = isDropped(e) ? [...new Set([...(e.ids ?? []), ...e.notes.map((n) => n.id)])] : [];
        for (const id of ids) dropped.set(id, e);
        next.set(`${e.accountId}|${e.key}`, { ...e, ids, notes: e.notes.filter((n) => !cachedIds.has(n.id)) });
      }
      for (const item of items) {
        if (!item.subscription) continue;
        const held = dropped.get(item.id);
        const key = held?.key ?? item.subscription.service.trim().toLowerCase();
        const slot = `${item.accountId}|${key}`;
        const entry = next.get(slot) ?? { accountId: item.accountId, key, notes: [] };
        const before = earlier.get(item.id);
        const note = { ...toNote(item), ...(held && { service: before?.service ?? held.notes[0]?.service ?? key }) };
        entry.ids = [...new Set([...(entry.ids ?? []), item.id])];
        entry.notes.push({ ...note, ...(!note.period && before?.period && { period: before.period }), ...(!note.price && before?.price && { price: before.price }) });
        next.set(slot, entry);
      }
      return [...next.values()]
        .map((e) => ({ ...e, notes: e.notes.length > 0 && !isStale(e.notes, now) ? condense(e.notes) : [] }))
        .filter((e) => e.notes.length > 0 || e.hidden || e.removedAt);
    });
  }

  async function list(accounts: MailAccount[]): Promise<MailItem[]> {
    const entries = await serial(file, load);
    return accounts.flatMap((account) =>
      entries
        .filter((e) => e.accountId === account.id && !e.hidden)
        .flatMap((e) => e.notes.filter((n) => !e.removedAt || n.receivedAt > e.removedAt).map((n) => toItem(account, n))),
    );
  }

  const act = (key: string, action: SubscriptionAction, now = new Date()): Promise<void> =>
    update((entries) =>
      entries.map(({ hidden: _hidden, removedAt: _removedAt, ...e }) => {
        if (e.key !== key) return { ...e, ...(_hidden && { hidden: _hidden }), ...(_removedAt && { removedAt: _removedAt }) };
        if (action === "restore") return e;
        return action === "hide" ? { ...e, hidden: true } : { ...e, removedAt: now.toISOString() };
      }),
    );

  const forget = (accountId: string): Promise<void> => update((entries) => entries.filter((e) => e.accountId !== accountId));

  return { sync, list, act, forget };
}

export type SubscriptionStore = ReturnType<typeof createSubscriptionStore>;
