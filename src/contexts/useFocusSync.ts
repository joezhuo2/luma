import { useEffect, type RefObject } from "react";
import { hashKey, type QueryClient } from "@tanstack/react-query";
import { APP_DATA_KEYS, EMPTY_TASKS, type Task } from "@/contexts/appData";
import { reportError } from "@/contexts/offlineWrites";
import { db } from "@/lib/data/localDb";
import { ORBIT_QUERY_KEY } from "@/lib/orbit/orbitReview";
import { reconcileFocusTask } from "@/lib/tasks/focusTask";
import { pomodoro } from "@/lib/tasks/pomodoro";

const TASKS_HASH = hashKey(APP_DATA_KEYS.tasks);
const LOADING_HASH = hashKey(APP_DATA_KEYS.loading);

/** PostgREST "column not in schema cache", or Postgres "column does not exist". */
function isMissingColumn(error: { code?: string; message?: string }): boolean {
  return error.code === "PGRST204" || error.code === "42703" || /column/i.test(error.message ?? "");
}

export function useFocusSync(user: unknown, queryClient: QueryClient, allTasksIn: RefObject<boolean>) {
  // ── Focus history for The Orbit ──
  // The Pomodoro store lives outside React; while someone is signed in, each
  // finished focus run is saved as a focus_sessions row, with its linked task.
  useEffect(() => {
    if (!user) return;
    pomodoro.setRecorder(({ startedAt, endedAt, seconds, taskId, taskTitle }) => {
      const row = { started_at: startedAt.toISOString(), ended_at: endedAt.toISOString(), seconds };
      // Observatory topics without a task focus under a "topic:" id, which is not a tasks row.
      const linked = taskId && !taskId.startsWith("topic:") ? { ...row, task_id: taskId, task_title: taskTitle } : row;
      void (async () => {
        let { error } = await db.from("focus_sessions").insert(linked);
        // Before 0008_focus_task_title.sql there is no task_title column; the
        // run still saves, linked by id only.
        if (error && taskId && isMissingColumn(error)) {
          ({ error } = await db.from("focus_sessions").insert({ ...row, task_id: taskId }));
        }
        if (reportError("save your focus time", error)) return;
        queryClient.invalidateQueries({ queryKey: ORBIT_QUERY_KEY });
      })();
    });
    return () => pomodoro.setRecorder(null);
  }, [user, queryClient]);

  // The Pomodoro's linked task follows the task list from every source (this
  // window, the tray, another device): deleted or completed unlinks it,
  // renamed renames it. Skipped while loading, when the list is still empty.
  useEffect(() => {
    if (!user) return;
    const sync = () => {
      if (queryClient.getQueryData<boolean>(APP_DATA_KEYS.loading) !== false) return;
      const tasks = queryClient.getQueryData<Task[]>(APP_DATA_KEYS.tasks) ?? EMPTY_TASKS;
      const linked = pomodoro.getState().task;
      const change = reconcileFocusTask(linked, tasks);
      if (!linked || change.action === "keep") return;
      if (change.action === "unlink") {
        if (allTasksIn.current || tasks.some((t) => t.id === linked.id)) pomodoro.unlinkTask(linked.id);
      } else pomodoro.renameTask(linked.id, change.title);
    };
    sync();
    return queryClient.getQueryCache().subscribe((event) => {
      if (event.type === "updated" && (event.query.queryHash === TASKS_HASH || event.query.queryHash === LOADING_HASH)) sync();
    });
  }, [queryClient, user, allTasksIn]);
}
