import { useEffect, useState } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { calendarEventsQuery, calendarWasConnected } from "@/hooks/useGoogleCalendar";
import { historyQuery } from "@/hooks/useOrbitReview";
import { pickedCalendarId } from "@/hooks/useTodayCapacity";
import { useAppActivity } from "@/lib/app/appActivity";
import { assistantAi } from "@/lib/settings/assistantSettings";
import { gatherDay, writeDay, type DaySources } from "@/lib/orbit/dayDraft";
import { installedModules } from "@/lib/settings/installedModules";
import { mailWasConnected } from "@/lib/mail/mail";
import { isDesktop, usesSidecar } from "@/lib/native/platform";
import { fetchTrades } from "@/lib/trades/trades";
import { useVaultNotes } from "@/hooks/useVault";
import { addDays } from "@/lib/utils";
import { dayDrafts, daysToOffer, isOutdated, runningDay, useDayDrafts, useOfferClock, type DayDraft } from "@/modules/orbit/draftDays";
import { githubQuery, pcTimesQuery } from "@/modules/orbit/sources";

const midnight = (day: string) => new Date(`${day}T00:00:00`).toISOString();

function sourcesFor(queryClient: QueryClient, day: string, fresh: boolean): DaySources {
  const age = fresh ? { staleTime: 0 } : {};
  const has = installedModules.isInstalled;
  return {
    history: () => queryClient.fetchQuery({ ...historyQuery(day, day), ...age }),
    ...(isDesktop() && {
      github: () => queryClient.fetchQuery({ ...githubQuery(day, day), ...age }),
      pc: () => queryClient.fetchQuery({ ...pcTimesQuery, ...age }),
    }),
    ...(has("trades") &&
      (!usesSidecar() || mailWasConnected()) && {
        trades: () => queryClient.fetchQuery({ queryKey: ["trades"], queryFn: fetchTrades, staleTime: 60_000, ...age }),
      }),
    ...(has("calendar") &&
      calendarWasConnected() && {
        calendar: async () => {
          const range = { calendarId: pickedCalendarId(), timeMin: midnight(day), timeMax: midnight(addDays(day, 1)) };
          return (await queryClient.fetchQuery({ ...calendarEventsQuery(range), ...age })).events;
        },
      }),
  };
}

/** Drafts being written, so leaving the page and coming back does not start a second one. */
const running = new Map<string, Promise<void>>();

function write(queryClient: QueryClient, day: string, fresh: boolean): Promise<void> {
  const busy = running.get(day);
  if (busy) return busy;
  const work = (async () => {
    const facts = await gatherDay(day, sourcesFor(queryClient, day, fresh));
    const written = await writeDay(day, facts, assistantAi("orbit"));
    if (dayDrafts.getState().done.includes(day)) return;
    const before: Partial<DayDraft> = dayDrafts.getState().drafts[day] ?? {};
    dayDrafts.save(day, { notes: "", ...before, ...written, missing: facts.missing, edited: false, at: Date.now() });
  })().finally(() => running.delete(day));
  running.set(day, work);
  return work;
}

/** The day's draft, written the first time it is needed while the window can be seen. */
export function useDayDraft(day: string | null): { draft: DayDraft | null; writing: boolean; redo: () => void } {
  const queryClient = useQueryClient();
  const { visible } = useAppActivity();
  const stored = useDayDrafts().drafts;
  const draft = (day && stored[day]) || null;
  const [writing, setWriting] = useState<string | null>(null);
  const wanted = !!day && visible && (!draft || isOutdated(draft, day, new Date()));

  const start = (target: string, fresh: boolean) => {
    setWriting(target);
    void write(queryClient, target, fresh).finally(() => setWriting((w) => (w === target ? null : w)));
  };

  useEffect(() => {
    if (wanted && day) start(day, false);
  }, [wanted, day]); // eslint-disable-line react-hooks/exhaustive-deps

  return { draft, writing: !!day && writing === day, redo: () => day && start(day, true) };
}

const NONE: string[] = [];

export function useOfferedDays() {
  const { on, since, done } = useDayDrafts();
  const now = useOfferClock();
  useEffect(() => {
    if (on) dayDrafts.begin(addDays(runningDay(now), -1));
  }, [on, now]);
  const notes = useVaultNotes({ limit: 1_000_000 });
  return { on, now, notes, days: on && !notes.isError ? daysToOffer(now, { since, done }) : NONE };
}
