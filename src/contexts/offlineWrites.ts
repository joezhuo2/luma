import { useCallback, useEffect } from "react";
import type { QueryClient } from "@tanstack/react-query";
import { db } from "@/lib/data/localDb";
import { isRetryable, offlineQueue, type QueuedWrite, type QueueTable, type WriteResult } from "@/lib/data/offlineQueue";
import { ORBIT_QUERY_KEY } from "@/lib/orbit/orbitReview";
import { plural } from "@/lib/values";
import { toast } from "@/lib/app/toast";

/**
 * Reports a failed write instead of discarding it. Every mutation below used to
 * check `if (!error)` and do nothing when the write was rejected, which is how a
 * rejected insert could close a form and leave no trace anywhere.
 */
export function reportError(action: string, error: { message: string } | null): boolean {
  if (!error) return false;
  console.error(`[luna] ${action} failed:`, error.message);
  toast.error(`Could not ${action}`, { description: error.message });
  return true;
}

// ── offline queue ──

/** Sends one task, transaction or completion write to the local store. */
async function sendWrite(write: QueuedWrite): Promise<WriteResult> {
  const table = db.from(write.table);
  if (write.op === "insert") return await table.insert({ ...write.row, id: write.id });
  if (write.op === "update") return await table.update(write.row).eq("id", write.id);
  return await table.delete().eq("id", write.id);
}

type WriteSpec =
  | { op: "insert"; table: QueueTable; id: string; row: Record<string, unknown> }
  | { op: "update"; table: QueueTable; id: string; row: Record<string, unknown> }
  | { op: "delete"; table: QueueTable; id: string };

/** How often a non-empty queue is retried, besides the browser's "online" event. */
const RETRY_MS = 30_000;

export function useOfflineWrites(user: unknown, queryClient: QueryClient) {
  // ── Offline queue ──
  //
  // Replays queued writes in order. Rejected ones are reported and dropped;
  // the rest wait for the next try.
  const flushQueue = useCallback(async () => {
    const result = await offlineQueue.flush(sendWrite);
    if (!result) return;
    for (const { write, message } of result.failed) {
      console.error(`[luna] offline ${write.op} on ${write.table} failed:`, message);
    }
    if (result.failed.length) {
      const more = result.failed.length - 1;
      const { message } = result.failed[0];
      toast.error(more ? `Could not sync ${more + 1} changes made offline` : "Could not sync a change made offline", {
        description: more ? `${message} +${more} more` : message,
      });
    }
    if (result.sent.some((w) => w.table === "task_completions")) {
      queryClient.invalidateQueries({ queryKey: ORBIT_QUERY_KEY });
    }
    if (result.sent.length && !result.remaining.length && !offlineQueue.size()) {
      const n = result.sent.length;
      toast.success(`Synced ${plural(n, "offline change")}`);
    }
  }, [queryClient]);

  /**
   * Sends a write, or keeps it for later when the local API cannot be reached.
   * Resolves true when the write was saved or queued (the caller then updates
   * the lists), false when the server rejected it (already reported).
   *
   * While anything is queued, new writes queue behind it rather than going
   * straight out, so an edit never reaches the server before the insert of
   * the row it edits.
   */
  const saveWrite = useCallback(
    async (spec: WriteSpec, action: string): Promise<boolean> => {
      const queue = () => {
        const wasEmpty = offlineQueue.size() === 0;
        offlineQueue.push({ ...spec, queuedAt: new Date().toISOString() });
        if (wasEmpty) {
          toast("Saved on this device", {
            description: "The local API can't be reached. Your changes will be saved when it's back.",
          });
        }
        return true;
      };
      if (offlineQueue.size() > 0) {
        queue();
        void flushQueue();
        return true;
      }
      const result = await sendWrite({ ...spec, queuedAt: "" });
      if (!result.error) return true;
      if (isRetryable(result.status)) return queue();
      reportError(action, result.error);
      return false;
    },
    [flushQueue],
  );

  // Retry when the browser comes back online, and every 30 s while anything
  // is waiting (a stopped local API does not fire "online").
  useEffect(() => {
    if (!user) return;
    const retry = () => {
      if (offlineQueue.size()) void flushQueue();
    };
    window.addEventListener("online", retry);
    const timer = window.setInterval(retry, RETRY_MS);
    return () => {
      window.removeEventListener("online", retry);
      window.clearInterval(timer);
    };
  }, [user, flushQueue]);

  return { flushQueue, saveWrite };
}
