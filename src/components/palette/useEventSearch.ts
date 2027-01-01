import { useMemo } from "react";
import { toLocalDateStr, useDebouncedValue } from "@/lib/utils";
import { calendarWasConnected, useCalendarEvents, useCalendarStatus } from "@/hooks/useGoogleCalendar";
import { pickedCalendarId } from "@/hooks/useTodayCapacity";
import { capacityWindow, useCapacitySettings } from "@/lib/settings/capacitySettings";
import { findFreeSlot, FREE_SLOT_DAYS, parseFreeSlot } from "@/lib/tasks/freeSlot";
import { usesSidecar } from "@/lib/native/platform";
import { PALETTE_EVENT_DAYS_AHEAD, PALETTE_EVENT_DAYS_BACK, parseSearchFilters, searchEvents, upcomingEvents, wantsType } from "@/lib/search/paletteSearch";

interface EventSearchOptions {
  search: string;
  filters: ReturnType<typeof parseSearchFilters>;
  calendarOn: boolean;
  prefixed: boolean;
}

export function useEventSearch({ search, filters, calendarOn, prefixed }: EventSearchOptions) {
  const text = filters.text;
  // ---------- "next 5h": the next free block in The Horizon ----------
  const slot = parseFreeSlot(search);
  const slotMinutes = slot?.minutes ?? null;
  const capacity = useCapacitySettings();
  const eventsWanted = calendarOn && !prefixed && slotMinutes === null && wantsType(filters, "event") && !filters.overdue;
  const eventQuery = eventsWanted ? text : "";
  const debouncedEventQuery = useDebouncedValue(eventQuery, 250);
  const eventsByFilter = eventsWanted && !text && (filters.type === "event" || filters.dueBy !== null);
  const eventSearchOn = debouncedEventQuery.length >= 2 || eventsByFilter;
  const calendarStatus = useCalendarStatus(calendarOn && (slotMinutes !== null || eventSearchOn) && (!usesSidecar() || calendarWasConnected()));
  const calendarConnected = calendarStatus.data?.connected === true;
  const slotRange = useMemo(() => {
    const now = new Date();
    return {
      calendarId: pickedCalendarId(),
      timeMin: new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString(),
      timeMax: new Date(now.getFullYear(), now.getMonth(), now.getDate() + FREE_SLOT_DAYS).toISOString(),
    };
  }, []);
  const slotEvents = useCalendarEvents(slotRange, calendarOn && slotMinutes !== null && calendarConnected);
  const slotLoading = calendarStatus.isLoading || (calendarConnected && slotEvents.isLoading);
  const freeSlot =
    slotMinutes === null || slotLoading
      ? null
      : findFreeSlot({
          events: slotEvents.data?.events ?? [],
          now: new Date(),
          minutes: slotMinutes,
          window: capacityWindow(capacity),
          days: slot?.days,
        });

  const eventRange = useMemo(() => {
    const now = new Date();
    return {
      calendarId: pickedCalendarId(),
      timeMin: new Date(now.getFullYear(), now.getMonth(), now.getDate() - PALETTE_EVENT_DAYS_BACK).toISOString(),
      timeMax: new Date(now.getFullYear(), now.getMonth(), now.getDate() + PALETTE_EVENT_DAYS_AHEAD).toISOString(),
    };
  }, []);
  const rangeEvents = useCalendarEvents(eventRange, eventSearchOn && calendarConnected);
  const inDueRange = (e: { startDate: string; endDate: string }) => !filters.dueBy || (e.endDate >= toLocalDateStr() && e.startDate <= filters.dueBy);
  const matchedEvents = !eventSearchOn
    ? []
    : eventsByFilter
      ? upcomingEvents(rangeEvents.data?.events ?? [], toLocalDateStr(), filters.dueBy)
      : searchEvents((rangeEvents.data?.events ?? []).filter(inDueRange), debouncedEventQuery, toLocalDateStr());

  return { matchedEvents, slot: calendarOn && slotMinutes !== null ? { minutes: slotMinutes, days: slot?.days, loading: slotLoading, connected: calendarConnected, free: freeSlot, capacity } : null };
}

export type SlotSearch = NonNullable<ReturnType<typeof useEventSearch>["slot"]>;
