import { useCallback, useMemo } from "react";
import { useAppLoading, useLoadError, useTasks, useTransactions } from "@/contexts/AppContext";
import { useCached } from "@/hooks/useCached";
import { useFinanceQuery } from "@/hooks/useFinance";
import { ALL_CALENDARS, calendarWasConnected, savedCalendarRanges, useCalendarEvents, useCalendarStatus, type CalendarEvent, type EventsQuery } from "@/hooks/useGoogleCalendar";
import { useMailDigest, useMailStatus } from "@/hooks/useMail";
import { pickedCalendarId } from "@/hooks/useTodayCapacity";
import { useTrades } from "@/hooks/useTrades";
import { useVaultNotes } from "@/hooks/useVault";
import { useInstalledModules } from "@/lib/settings/installedModules";
import { ITEM_KINDS, KINDS, type Item, type ItemKind, type ItemRef } from "@/lib/items/items";
import {
  COMPLETE,
  eventItems,
  mailItems,
  noteItems,
  NO_SOURCE,
  subscriptionItems,
  taskItems,
  tradeItems,
  transactionItems,
  wishItems,
  type ItemSource,
} from "@/lib/items/itemSources";
import { mailWasConnected, type MailDigest } from "@/lib/mail/mail";
import { PALETTE_EVENT_DAYS_AHEAD, PALETTE_EVENT_DAYS_BACK } from "@/lib/search/paletteSearch";
import { usesSidecar } from "@/lib/native/platform";
import { addDays, toLocalDateStr } from "@/lib/utils";
import { useWishlist } from "@/modules/financials/wishlist/store";
import { useObservatorySettings } from "@/modules/observatory/settings";

const EVERY_NOTE = { limit: 100_000 };

export interface CalendarRange {
  params: EventsQuery;
  events: CalendarEvent[];
  at: number;
}

export function useCachedCalendar(): readonly CalendarRange[] {
  const cached = useCached<{ events: CalendarEvent[] }>("gcal", "events");
  return useMemo(() => {
    const live = cached.map((c) => ({ params: c.key[2] as EventsQuery, events: c.data.events, at: c.at }));
    const id = (p: EventsQuery) => `${p.calendarId}|${p.timeMin}|${p.timeMax}`;
    const have = new Set(live.map((r) => id(r.params)));
    return [...live, ...savedCalendarRanges().filter((r) => !have.has(id(r.params)))].sort((a, b) => b.at - a.at);
  }, [cached]);
}

export function mergeEvents(ranges: readonly CalendarRange[]): CalendarEvent[] {
  const spans = ranges.map((r) => ({ calendarId: r.params.calendarId, from: Date.parse(r.params.timeMin), to: Date.parse(r.params.timeMax) }));
  const seen = new Map<string, CalendarEvent>();
  ranges.forEach((range, i) => {
    const newer = spans.slice(0, i);
    for (const e of range.events) {
      if (seen.has(e.id)) continue;
      const at = Date.parse(e.startISO || `${e.startDate}T12:00:00`);
      const replaced = newer.some((s) => (s.calendarId === ALL_CALENDARS || s.calendarId === e.calendarId) && s.from <= at && at < s.to);
      if (!replaced) seen.set(e.id, e);
    }
  });
  return [...seen.values()];
}

export const useCachedDigest = () => useCached<MailDigest>("mail", "digest")[0]?.data;

export function useVaultItems(enabled: boolean) {
  const { folder } = useObservatorySettings();
  const { data, isError } = useVaultNotes(EVERY_NOTE, enabled);
  const notes = data?.notes;
  return { found: useMemo(() => (notes ? noteItems(notes, folder) : null), [notes, folder]), failed: isError };
}

export function useLoadOnline(on: boolean) {
  const { uninstalled } = useInstalledModules();
  const calendar = on && !uninstalled.includes("calendar") && (!usesSidecar() || calendarWasConnected());
  const mail = on && !uninstalled.includes("mail") && (!usesSidecar() || mailWasConnected());
  const status = useCalendarStatus(calendar);
  const today = toLocalDateStr();
  const range = useMemo(
    () => ({
      calendarId: pickedCalendarId(),
      timeMin: new Date(`${addDays(today, -PALETTE_EVENT_DAYS_BACK)}T00:00:00`).toISOString(),
      timeMax: new Date(`${addDays(today, PALETTE_EVENT_DAYS_AHEAD)}T00:00:00`).toISOString(),
    }),
    [today],
  );
  useCalendarEvents(range, calendar && status.data?.connected === true);
  const accounts = useMailStatus(mail).data?.accounts;
  useMailDigest(mail ? accounts : undefined);
}

const VAULT_KINDS: ItemKind[] = ["note", "job", "post", "topic"];

export function useItems(kinds: readonly ItemKind[]) {
  const { uninstalled } = useInstalledModules();
  const wanted = kinds.join();
  const want = useMemo(() => new Set(wanted.split(",").filter((k) => k && !uninstalled.includes(KINDS[k as ItemKind].page)) as ItemKind[]), [wanted, uninstalled]);

  const tasks = useTasks();
  const transactions = useTransactions();
  const loading = useAppLoading();
  const appLoading = useLoadError() || loading;
  const finance = useFinanceQuery(want.has("subscription")).data;
  const trades = useTrades(want.has("trade") && (!usesSidecar() || mailWasConnected())).data;
  const { found: vault } = useVaultItems(VAULT_KINDS.some((k) => want.has(k)));
  const wishes = useWishlist().items;
  const calendar = useCachedCalendar();
  const digest = useCachedDigest();
  const today = toLocalDateStr();
  const events = useMemo(() => mergeEvents(calendar), [calendar]);

  const sources = useMemo(() => {
    const all: Record<ItemKind, ItemSource | null> = {
      task: appLoading ? null : taskItems(tasks),
      transaction: appLoading ? null : transactionItems(transactions),
      event: eventItems(events),
      trade: trades ? tradeItems(trades) : null,
      mail: digest ? mailItems(digest) : null,
      note: vault?.notes ?? null,
      job: vault?.jobs ?? null,
      post: vault?.posts ?? null,
      topic: vault?.topics ?? null,
      wish: wishItems(wishes),
      subscription: finance ? subscriptionItems(finance.recurring, digest, today) : null,
    };
    return Object.fromEntries(ITEM_KINDS.map((k) => [k, want.has(k) ? all[k] : null])) as Record<ItemKind, ItemSource | null>;
  }, [want, appLoading, tasks, transactions, events, trades, digest, vault, wishes, finance, today]);

  const find = useCallback((ref: Pick<ItemRef, "kind" | "id">): Item | undefined => sources[ref.kind]?.byId.get(ref.id), [sources]);
  const gone = useCallback((ref: Pick<ItemRef, "kind" | "id">) => COMPLETE.has(ref.kind) && !!sources[ref.kind] && !sources[ref.kind]!.byId.has(ref.id), [sources]);
  const all = useMemo(() => ITEM_KINDS.flatMap((k) => (sources[k] ?? NO_SOURCE).list.filter((i) => !i.hidden)), [sources]);
  return { find, gone, all };
}
