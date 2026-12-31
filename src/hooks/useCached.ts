import { useCallback, useRef, useSyncExternalStore } from "react";
import { useQueryClient, type QueryKey } from "@tanstack/react-query";

export interface CachedData<T> {
  key: QueryKey;
  data: T;
  at: number;
}

const startsWith = (key: QueryKey, start: readonly string[]) => start.every((part, i) => key[i] === part);

export function useCached<T>(...start: string[]): readonly CachedData<T>[] {
  const cache = useQueryClient().getQueryCache();
  const prefix = start.join("\n");
  const last = useRef<readonly CachedData<T>[]>([]);
  const read = useCallback(() => {
    const next = cache
      .findAll({ queryKey: prefix.split("\n") })
      .flatMap((q) => (q.state.data === undefined ? [] : [{ key: q.queryKey, data: q.state.data as T, at: q.state.dataUpdatedAt }]))
      .sort((a, b) => b.at - a.at);
    const same = next.length === last.current.length && next.every((n, i) => n.data === last.current[i].data && n.at === last.current[i].at);
    if (!same) last.current = next;
    return last.current;
  }, [cache, prefix]);
  const subscribe = useCallback(
    (listener: () => void) => {
      const parts = prefix.split("\n");
      return cache.subscribe((e) => {
        if ((e.type === "updated" || e.type === "removed") && startsWith(e.query.queryKey, parts)) listener();
      });
    },
    [cache, prefix],
  );
  return useSyncExternalStore(subscribe, read, read);
}
