import { useCallback, useMemo, useRef } from "react";
import { useAppActions, type Task } from "@/contexts/AppContext";
import { canNest, splitByParent } from "@/lib/tasks/subtasks";
import type { NestHandlers } from "./TaskItem";

/**
 * The drag-to-nest handlers. Stable across renders (they read the latest
 * tasks through a ref), so they never break TaskItem's memo.
 */
export function useNesting(tasks: Task[]): NestHandlers {
  const { updateTask } = useAppActions();
  const latest = useRef(tasks);
  latest.current = tasks;
  const canNestInto = useCallback((childId: string, parentId: string) => canNest(childId, parentId, latest.current), []);
  const nest = useCallback((childId: string, parentId: string) => updateTask(childId, { parentId }), [updateTask]);
  return useMemo(() => ({ canNestInto, nest }), [canNestInto, nest]);
}

/**
 * Top-level tasks and each parent's children. A parent whose children are
 * the same task objects as last render keeps the same array, so its card
 * skips the re-render when some other task changes.
 */
export function useSplitTasks(tasks: Task[]) {
  const previous = useRef(new Map<string, Task[]>());
  return useMemo(() => {
    const { top, children } = splitByParent(tasks);
    for (const [parentId, list] of children) {
      const old = previous.current.get(parentId);
      if (old && old.length === list.length && old.every((t, i) => t === list[i])) children.set(parentId, old);
    }
    previous.current = children;
    return { top, children };
  }, [tasks]);
}
