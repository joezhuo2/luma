import { useSyncExternalStore } from "react";

export function createListeners() {
  const listeners = new Set<() => void>();
  return {
    emit: () => listeners.forEach((listener) => listener()),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function createStore<T>(initial: T) {
  const { emit, subscribe } = createListeners();
  let state = initial;
  return {
    getState: () => state,
    setState(next: T) {
      state = next;
      emit();
    },
    subscribe,
  };
}

export const useStore = <T>(store: { subscribe: (listener: () => void) => () => void; getState: () => T }) =>
  useSyncExternalStore(store.subscribe, store.getState);
