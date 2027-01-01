import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTasks } from "@/contexts/AppContext";
import { calendarEventsQuery, calendarWasConnected, useCalendarStatus } from "@/hooks/useGoogleCalendar";
import { usePomodoro } from "@/hooks/usePomodoro";
import { pickedCalendarId } from "@/hooks/useTodayCapacity";
import { useVaultNotes, useVaultStatus } from "@/hooks/useVault";
import { dictate } from "@/lib/ai/dictation";
import { db } from "@/lib/data/localDb";
import { usesSidecar } from "@/lib/native/platform";
import { pomodoro } from "@/lib/tasks/pomodoro";
import { usePrivacyMode } from "@/lib/settings/privacySettings";
import { toLocalDateStr } from "@/lib/utils";
import { TASKBAR_ACTION_EVENT, taskbarApi } from "./api";
import { writeNote } from "./note";
import { focusTasks, selectUpcoming } from "./snapshot";
import { changeTaskbar } from "./store";
import { pickFolder } from "./tidy";
import type { Snapshot, TaskbarAction } from "./types";
import { useMinute, useToday, useTodayActions } from "./useToday";
import { errorText } from "@/lib/values";

const FOCUS_TODAY_KEY = ["taskbar", "focus-today"];

async function focusToday(day: string): Promise<{ seconds: number; sessions: number }> {
  const since = new Date(`${day}T00:00:00`).toISOString();
  const { data, error } = await db.from("focus_sessions").select("seconds").gte("ended_at", since).limit(1000);
  if (error) throw error;
  const rows = (data ?? []) as Array<{ seconds: number }>;
  return { seconds: rows.reduce((sum, row) => sum + Number(row.seconds), 0), sessions: rows.length };
}

function useSnapshot(wantTags: boolean): Snapshot {
  const queryClient = useQueryClient();
  const tasks = useTasks();
  const timer = usePomodoro();
  const vault = useVaultStatus();
  const now = useMinute(true);

  const status = useCalendarStatus(!usesSidecar() || calendarWasConnected());
  const hour = Math.floor(now / 3_600_000);
  const range = useMemo(
    () => ({
      calendarId: pickedCalendarId(),
      timeMin: new Date(hour * 3_600_000).toISOString(),
      timeMax: new Date((hour + 50) * 3_600_000).toISOString(),
    }),
    [hour],
  );
  const events = useQuery({ ...calendarEventsQuery(range), enabled: status.data?.connected === true });
  const upcoming = useMemo(() => selectUpcoming(events.data?.events ?? [], tasks, new Date(now)), [events.data, tasks, now]);

  const today = toLocalDateStr(new Date(now));
  const focus = useQuery({ queryKey: FOCUS_TODAY_KEY.concat(today), queryFn: () => focusToday(today) });
  useEffect(
    () => pomodoro.onFocusLogged(() => void window.setTimeout(() => void queryClient.invalidateQueries({ queryKey: FOCUS_TODAY_KEY }), 2000)),
    [queryClient],
  );

  const vaultReady = !!vault.data?.path && vault.data.available;
  const notes = useVaultNotes({}, wantTags && vaultReady);

  return {
    pomodoro: { ...timer, remaining: timer.running ? 0 : timer.remaining, endsAt: pomodoro.endsAt() ?? 0 },
    focusTodaySeconds: focus.data?.seconds ?? 0,
    focusTodaySessions: focus.data?.sessions ?? 0,
    upcoming,
    vaultReady,
    tasks: focusTasks(tasks),
    noteTags: (notes.data?.allTags ?? []).slice(0, 12),
  };
}

export default function Bridge() {
  const queryClient = useQueryClient();
  const [wantTags, setWantTags] = useState(false);
  const snapshot = JSON.stringify(useSnapshot(wantTags));
  const today = useToday(true);
  const todayAction = useTodayActions();
  const hidden = usePrivacyMode();

  useEffect(() => {
    void taskbarApi.share("snapshot", JSON.parse(snapshot)).catch(() => undefined);
  }, [snapshot]);
  useEffect(() => {
    void taskbarApi.share("today", today).catch(() => undefined);
  }, [today]);

  const lastHidden = useRef(hidden);
  useEffect(() => {
    if (lastHidden.current === hidden) return;
    lastHidden.current = hidden;
    void changeTaskbar({ private: hidden });
  }, [hidden]);

  const run = async (action: TaskbarAction): Promise<unknown> => {
    switch (action.type) {
      case "pomodoro":
        return pomodoro[action.op]();
      case "pomodoro-duration":
        return pomodoro.setDuration(action.seconds);
      case "pomodoro-task":
        return pomodoro.setTask(action.task);
      case "note-tags":
        return setWantTags(true);
      case "dictate":
        return dictate(action.op);
      case "note": {
        const path = await writeNote(action);
        void queryClient.invalidateQueries({ queryKey: ["vault"] });
        return path;
      }
      case "tidy":
        return pickFolder(action);
      default:
        return todayAction(action);
    }
  };
  const latest = useRef(run);
  latest.current = run;

  useEffect(() => {
    const listening = import("@tauri-apps/api/event").then(({ listen }) =>
      listen<{ id: number; action: TaskbarAction }>(TASKBAR_ACTION_EVENT, ({ payload: { id, action } }) => {
        void latest.current(action).then(
          (value) => taskbarApi.reply(id, value, null),
          (err: unknown) => taskbarApi.reply(id, null, errorText(err)),
        );
      }),
    );
    return () => void listening.then((stop) => stop());
  }, []);

  return null;
}
