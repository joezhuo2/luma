import { useStore } from "@/lib/data/store";
import { useSyncExternalStore } from "react";
import { pomodoro, selectFocusMuted } from "@/lib/tasks/pomodoro";

/** Subscribe a component to the shared Pomodoro store. */
export function usePomodoro() {
  return useStore(pomodoro);
}

const focusMuted = () => selectFocusMuted(pomodoro.getState());

/** True while focus is running. Re-renders only when that flips, not every second. */
export function useFocusMuted(): boolean {
  return useSyncExternalStore(pomodoro.subscribe, focusMuted);
}
