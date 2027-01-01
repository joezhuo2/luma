import { useCallback, useEffect } from "react";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiRequest, shouldRetry } from "@/lib/data/apiRequest";
import { deletesEvent, isPendingDelete, scheduleDelete } from "@/lib/calendar/pendingEventDeletes";
import { perfSettings } from "@/lib/settings/perfSettings";
import { isDesktop, openExternal } from "@/lib/native/platform";
import { toLocalDateStr } from "@/lib/utils";

const API_BASE = "/api/calendar";

/**
 * Mirrors the server-side AppEvent in server/calendar/events.ts. Re-declared
 * here because that module pulls in `google-auth-library`, which is Node-only
 * and must never enter the client bundle.
 */
export interface CalendarEvent {
  id: string;
  calendarId: string;
  summary: string;
  description: string;
  location: string;
  allDay: boolean;
  /** "YYYY-MM-DD" in the calendar's own timezone. */
  startDate: string;
  /** "HH:MM", or "" when allDay. */
  startTime: string;
  /** Inclusive, unlike Google's exclusive all-day end. */
  endDate: string;
  endTime: string;
  startISO: string;
  endISO: string;
  /** RRULE lines, present on a series master. */
  recurrence: string[] | null;
  /** Set on an instance of a series; points at the master. */
  recurringEventId: string | null;
  htmlLink: string;
  color?: string;
}

export interface CalendarSummary {
  id: string;
  summary: string;
  primary: boolean;
  backgroundColor: string;
  accessRole: string;
  timeZone: string;
  account?: string;
}

export interface CalendarStatus {
  /** Client id and secret are present in .env.local. */
  configured: boolean;
  /** A refresh token is present and Google accepted it. */
  connected: boolean;
  account?: string;
  accounts?: string[];
  expired?: string[];
  error?: string;
}

export type RecurrenceFreq = "NONE" | "HOURLY" | "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";

export interface EventInput {
  summary: string;
  description?: string;
  location?: string;
  allDay: boolean;
  startDate: string;
  startTime?: string;
  endDate: string;
  endTime?: string;
  timeZone?: string;
  recurrence?: string[] | null;
}

/** Which occurrences of a recurring event an edit or delete applies to. */
export type EventScope = "single" | "all";

const request = <T,>(url: string, init?: RequestInit) =>
  apiRequest<T>(url, init, "Calendar API error");

const jsonInit = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/** The browser's IANA zone, so events land on the wall clock the user typed. */
export function localTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    return "";
  }
}

/** Compose the single RRULE line the event form supports. */
export function buildRecurrence(
  freq: RecurrenceFreq,
  until?: string,
  interval = 1,
  allDay = false,
): string[] | null {
  if (freq === "NONE") return null;
  let rule = `RRULE:FREQ=${freq}`;
  if (freq === "HOURLY" && interval > 1) rule += `;INTERVAL=${Math.floor(interval)}`;
  if (until) {
    const last = allDay ? until : new Date(`${until}T23:59:59`).toISOString().slice(0, 19) + "Z";
    rule += `;UNTIL=${last.replace(/[-:]/g, "")}`;
  }
  return [rule];
}

/** Pull the form's two fields back out of an RRULE line. */
export function parseRecurrence(recurrence: string[] | null): {
  freq: RecurrenceFreq;
  until: string;
  interval: number;
} {
  const rule = recurrence?.find((r) => r.startsWith("RRULE:"));
  if (!rule) return { freq: "NONE", until: "", interval: 1 };

  const freq = (/FREQ=([A-Z]+)/.exec(rule)?.[1] ?? "NONE") as RecurrenceFreq;
  const until = /UNTIL=(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z)?/.exec(rule);
  const day = until && `${until[1]}-${until[2]}-${until[3]}`;
  const interval = Number(/INTERVAL=(\d+)/.exec(rule)?.[1]);

  return {
    freq: ["HOURLY", "DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(freq)
      ? freq
      : "NONE",
    until: !day ? "" : until[4] ? toLocalDateStr(new Date(`${day}T${until[4]}:${until[5]}:${until[6]}Z`)) : day,
    interval: freq === "HOURLY" && interval > 0 ? interval : 1,
  };
}

/* ── Queries ── */

export const ALL_CALENDARS = "all";

const CONNECTED_KEY = "luna:calendar-connected";

/**
 * Whether the last status check found the calendar connected. In the
 * packaged desktop app the Home card checks status only when it was, so a
 * session that never uses the calendar never starts the sidecar
 * (src-tauri/src/sidecar.rs).
 */
export function calendarWasConnected(): boolean {
  try {
    return localStorage.getItem(CONNECTED_KEY) === "1";
  } catch {
    return false;
  }
}

export function calendarEverConnected(): boolean {
  try {
    return localStorage.getItem(CONNECTED_KEY) !== null;
  } catch {
    return false;
  }
}

function rememberConnected(connected: boolean, expired = false) {
  if (!connected) clearCalendarCache();
  try {
    if (connected) localStorage.setItem(CONNECTED_KEY, "1");
    else if (expired) localStorage.setItem(CONNECTED_KEY, "expired");
    else localStorage.removeItem(CONNECTED_KEY);
  } catch {
    /* storage blocked: Home just keeps checking */
  }
}

const EVENTS_CACHE_KEY = "luna:calendar-events-cache";
const EVENTS_CACHE_LIMIT = 12;

type EventsCache = Record<string, { at: number; data: { events: CalendarEvent[] } }>;

let eventsCache: EventsCache | null = null;

function loadEventsCache(): EventsCache {
  if (eventsCache) return eventsCache;
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(EVENTS_CACHE_KEY) ?? "{}");
    eventsCache = parsed && typeof parsed === "object" ? (parsed as EventsCache) : {};
  } catch {
    eventsCache = {};
  }
  return eventsCache;
}

const cacheKey = (p: EventsQuery) => `${p.calendarId}|${p.timeMin}|${p.timeMax}`;

/** The last events fetched for this range, kept on disk so the calendar shows at once on launch. */
export function cachedCalendarEvents(params: EventsQuery) {
  if (!perfSettings.getState().cacheCalendar) return undefined;
  const hit = loadEventsCache()[cacheKey(params)];
  return hit && Array.isArray(hit.data?.events) && typeof hit.at === "number" ? hit : undefined;
}

export function savedCalendarRanges(): { params: EventsQuery; events: CalendarEvent[]; at: number }[] {
  if (!perfSettings.getState().cacheCalendar || !calendarWasConnected()) return [];
  return Object.entries(loadEventsCache()).flatMap(([key, hit]) => {
    const [calendarId, timeMin, timeMax] = key.split("|");
    return Array.isArray(hit?.data?.events) && typeof hit.at === "number" ? [{ params: { calendarId, timeMin, timeMax }, events: hit.data.events.filter((e) => !isPendingDelete(e)), at: hit.at }] : [];
  });
}

function saveCalendarEvents(params: EventsQuery, data: { events: CalendarEvent[] }) {
  if (!perfSettings.getState().cacheCalendar) return;
  const next = Object.entries({ ...loadEventsCache(), [cacheKey(params)]: { at: Date.now(), data } })
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, EVENTS_CACHE_LIMIT);
  eventsCache = Object.fromEntries(next);
  try {
    localStorage.setItem(EVENTS_CACHE_KEY, JSON.stringify(eventsCache));
  } catch {
    /* storage full or blocked: the in-memory copy still serves this session */
  }
}

export function clearCalendarCache() {
  eventsCache = {};
  try {
    localStorage.removeItem(EVENTS_CACHE_KEY);
  } catch {
    /* storage blocked: nothing was saved */
  }
}

const STATUS_KEY = ["gcal", "status"] as const;

async function fetchCalendarStatus(): Promise<CalendarStatus> {
  const status = await request<CalendarStatus>(`${API_BASE}/status`);
  rememberConnected(status.connected, Boolean(status.expired?.length));
  return status;
}

const SIGN_IN_POLL_MS = 3_000;
const SIGN_IN_WAIT_MS = 10 * 60_000;
const accountsOf = (s?: CalendarStatus) => (s?.connected ? (s.accounts ?? []).join() : null);

let signIn = 0;

async function waitForSignIn(queryClient: QueryClient) {
  const turn = ++signIn;
  const before = accountsOf(queryClient.getQueryData<CalendarStatus>(STATUS_KEY));
  const until = Date.now() + SIGN_IN_WAIT_MS;
  while (Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, SIGN_IN_POLL_MS));
    if (turn !== signIn) return;
    const status = await fetchCalendarStatus().catch(() => null);
    if (turn !== signIn) return;
    if (!status?.connected || accountsOf(status) === before) continue;
    queryClient.setQueryData(STATUS_KEY, status);
    await queryClient.invalidateQueries({ queryKey: ["gcal"] });
    toast.success("Google Calendar connected");
    return;
  }
}

export function useConnectCalendar() {
  const queryClient = useQueryClient();
  return useMutation<void, Error>({
    mutationFn: async () => {
      const { url } = await request<{ url: string }>(`${API_BASE}/auth/start`);
      await openExternal(url);
      if (isDesktop()) void waitForSignIn(queryClient);
    },
  });
}

/** Whether the integration is configured and connected. Drives the whole tab. */
export function useCalendarStatus(enabled = true) {
  return useQuery<CalendarStatus>({
    queryKey: STATUS_KEY,
    queryFn: fetchCalendarStatus,
    // With cached events, assume the last known connection so they show before the sidecar answers.
    placeholderData: () =>
      perfSettings.getState().cacheCalendar && calendarWasConnected() ? { configured: true, connected: true } : undefined,
    staleTime: 60 * 1000,
    retry: 0,
    enabled,
  });
}

export function useCalendarList(enabled: boolean) {
  return useQuery<{ calendars: CalendarSummary[] }>({
    queryKey: ["gcal", "calendars"],
    queryFn: () =>
      request<{ calendars: CalendarSummary[] }>(`${API_BASE}/calendars`),
    staleTime: 5 * 60 * 1000,
    retry: shouldRetry,
    enabled,
  });
}

export interface EventsQuery {
  calendarId: string;
  /** RFC3339 lower bound, inclusive. */
  timeMin: string;
  /** RFC3339 upper bound, exclusive. */
  timeMax: string;
}

/** Query options for one range of events, shared by the hook and prefetching. */
export function calendarEventsQuery(params: EventsQuery) {
  return {
    queryKey: ["gcal", "events", params] as const,
    queryFn: () => {
      const qs = new URLSearchParams({
        calendarId: params.calendarId,
        timeMin: params.timeMin,
        timeMax: params.timeMax,
      });
      // An event whose delete is waiting out its Undo stays hidden.
      return request<{ events: CalendarEvent[] }>(`${API_BASE}/events?${qs}`).then((data) => {
        const result = { ...data, events: data.events.filter((e) => !isPendingDelete(e)) };
        saveCalendarEvents(params, result);
        return result;
      });
    },
    initialData: () => {
      const hit = cachedCalendarEvents(params);
      return hit && { ...hit.data, events: hit.data.events.filter((e) => !isPendingDelete(e)) };
    },
    initialDataUpdatedAt: () => cachedCalendarEvents(params)?.at,
    staleTime: 30 * 1000,
    retry: shouldRetry,
  };
}

export function useCalendarEvents(params: EventsQuery, enabled: boolean) {
  return useQuery<{ events: CalendarEvent[] }>({ ...calendarEventsQuery(params), enabled });
}

/**
 * Loads the months either side of the one on screen, so paging to them has
 * its events ready and the grid changes in one step.
 */
export function usePrefetchCalendarEvents(ranges: EventsQuery[], enabled: boolean) {
  const queryClient = useQueryClient();
  const key = JSON.stringify(ranges);
  useEffect(() => {
    if (!enabled) return;
    for (const params of JSON.parse(key) as EventsQuery[]) {
      void queryClient.prefetchQuery(calendarEventsQuery(params));
    }
  }, [queryClient, key, enabled]);
}

/* ── Mutations ── */

export interface CreateEventVars {
  calendarId: string;
  input: EventInput;
}

export function useCreateEvent() {
  const queryClient = useQueryClient();

  return useMutation<{ event: CalendarEvent }, Error, CreateEventVars>({
    mutationFn: ({ calendarId, input }) =>
      request<{ event: CalendarEvent }>(
        `${API_BASE}/events?calendarId=${encodeURIComponent(calendarId)}`,
        jsonInit("POST", input),
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["gcal", "events"] });
    },
  });
}

export interface UpdateEventVars extends CreateEventVars {
  eventId: string;
  scope: EventScope;
  /** Required for scope "all" on an instance — the series master's id. */
  recurringEventId?: string | null;
}

export function useUpdateEvent() {
  const queryClient = useQueryClient();

  return useMutation<{ event: CalendarEvent }, Error, UpdateEventVars>({
    mutationFn: ({ calendarId, eventId, scope, recurringEventId, input }) => {
      const qs = new URLSearchParams({ calendarId, scope });
      return request<{ event: CalendarEvent }>(
        `${API_BASE}/events/${encodeURIComponent(eventId)}?${qs}`,
        jsonInit("PATCH", { ...input, recurringEventId }),
      );
    },
    // A single occurrence moves on screen at once; a failed save refetches it back.
    onMutate: ({ eventId, scope, input }) => {
      if (scope !== "single") return;
      const { allDay, startDate, endDate, startTime = "", endTime = "" } = input;
      queryClient.setQueriesData<{ events: CalendarEvent[] }>(
        { queryKey: ["gcal", "events"] },
        (data) => data && { ...data, events: data.events.map((e) => (e.id === eventId ? { ...e, allDay, startDate, endDate, startTime, endTime } : e)) },
      );
    },
    onError: () => {
      queryClient.invalidateQueries({ queryKey: ["gcal", "events"] });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["gcal", "events"] });
    },
  });
}

export interface DeleteEventVars {
  calendarId: string;
  eventId: string;
  scope: EventScope;
  recurringEventId?: string | null;
}

function deleteEventRequest({ calendarId, eventId, scope, recurringEventId }: DeleteEventVars) {
  const qs = new URLSearchParams({ calendarId, scope });
  if (recurringEventId) qs.set("recurringEventId", recurringEventId);
  // keepalive, so a delete flushed as the window closes still goes out.
  return request<{ ok: true }>(
    `${API_BASE}/events/${encodeURIComponent(eventId)}?${qs}`,
    { method: "DELETE", keepalive: true },
  );
}

/**
 * Deletes an event after the 5 s Undo window (src/lib/calendar/pendingEventDeletes.ts).
 * The event leaves the calendar at once; the returned function brings it
 * back, if the delete has not gone out yet.
 */
export function useDeferredDeleteEvent() {
  const queryClient = useQueryClient();

  return useCallback(
    (vars: DeleteEventVars) => {
      const refresh = () => queryClient.invalidateQueries({ queryKey: ["gcal", "events"] });
      const cancel = scheduleDelete(vars, {
        send: () => deleteEventRequest(vars),
        onSent: refresh,
        onError: (error) => {
          toast.error("Could not delete the event", { description: error.message });
          refresh();
        },
      });
      queryClient.setQueriesData<{ events: CalendarEvent[] }>(
        { queryKey: ["gcal", "events"] },
        (data) => data && { ...data, events: data.events.filter((e) => !deletesEvent(vars, e)) },
      );
      return () => {
        if (cancel()) refresh();
      };
    },
    [queryClient],
  );
}

/** Revoke the grant and forget the refresh token. */
export function useDisconnectCalendar() {
  const queryClient = useQueryClient();

  return useMutation<{ ok: true }, Error, string | undefined>({
    mutationFn: (account) =>
      request<{ ok: true }>(
        `${API_BASE}/auth/disconnect${account ? `?account=${encodeURIComponent(account)}` : ""}`,
        { method: "POST" },
      ),
    onSuccess: () => {
      clearCalendarCache();
      queryClient.invalidateQueries({ queryKey: ["gcal"] });
    },
  });
}
